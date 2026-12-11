//! Outer fixed-point iteration on coil flows, and building results and
//! warnings (sections 4.4–4.5 of `docs/PLAN.md`).
//!
//! Coil flows depend on coil inlet temperatures, and inlet temperatures depend
//! on flows through mixing. [`solve`] iterates:
//!
//! ```text
//! m_c  = Q / |h(T_in) − h(T_in ∓ dT)|      T_in seeded from the nearest upstream source
//! repeat (at most MAX_ITERATIONS times):
//!     flows = flow solve (m_c)
//!     temps = thermal solve (flows)
//!     m_c'  = Q / |h(T_in) − h(T_in ∓ dT)|  with T_in from temps
//!     converged when max_c |m_c' − m_c| / m_c < CONVERGENCE_TOLERANCE
//! ```
//!
//! Every error ends the calculation with `status: invalid` and empty results
//! (no partial numbers next to errors). Warnings never block results.
//!
//! Properties come only from the graph's [`Medium`]; this module holds no
//! property formula.

use std::collections::{BTreeMap, VecDeque};

use crate::drawing::AirflowMode;
use crate::drycoil::Rated;
use crate::flow::{self, FlowSolution};
use crate::graph::{ComponentData, ComponentIdx, Graph, PipeIdx, RatedLoad, SeriesRule, Vertex};
use crate::medium::Medium;
use crate::model::CoilMode;
use crate::model::v1::SystemDescription;
use crate::result::{
    AirSideCoilResult, AirSideResult, CalculationResult, ComponentResult, Direction, Issue,
    IssueCode, JunctionResult, ObjectResult, PipeResult,
};
use crate::thermal::{self, ThermalSolution};
use crate::units;
use crate::validate;

/// Maximum outer iterations before `not_converged`.
pub const MAX_ITERATIONS: usize = 50;

/// Convergence: largest relative change of any coil flow between passes.
pub const CONVERGENCE_TOLERANCE: f64 = 1e-10;

/// A series coil's actual dT must differ from its input by more than this (F)
/// to get `series_dt_adjusted`.
pub const SERIES_DT_WARNING_F: f64 = 0.01;

/// Temperatures recomputed from enthalpy (Newton inverse) can miss an exact
/// 32 F or 250 F bound by round-off. An excursion this small (F) is snapped to
/// the bound before calling the strict water API; anything larger is a real
/// out-of-range error.
pub const T_ROUND_OFF_F: f64 = 1e-7;

/// Snaps `t` to the medium's supported range when it is outside by no more
/// than [`T_ROUND_OFF_F`].
fn snap_to_range(medium: Medium, t: f64) -> f64 {
    let (lo, hi) = (medium.t_min_f(), medium.t_max_f());
    if t < lo && lo - t <= T_ROUND_OFF_F {
        lo
    } else if t > hi && t - hi <= T_ROUND_OFF_F {
        hi
    } else {
        t
    }
}

fn internal(message: &str) -> Vec<Issue> {
    vec![Issue::system(
        IssueCode::InternalError,
        format!("Internal error ({message}). Please report this."),
    )]
}

/// Validates and solves `desc`, allowing at most `max_iter` outer iterations.
///
/// This is [`crate::calculate`] with the iteration limit exposed. It exists so
/// tests can force `not_converged`; applications should call
/// [`crate::calculate`].
#[doc(hidden)]
pub fn calculate_with_max_iter(desc: &SystemDescription, max_iter: usize) -> CalculationResult {
    match validate::validate(desc) {
        Ok(graph) => solve(&graph, max_iter),
        Err(issues) => CalculationResult::invalid(issues, Vec::new()),
    }
}

/// A room's supply air must differ from its setpoint by at least this much
/// (F); closer than that, `m = Q / (cp · dT)` is unusably large (`room_dt_too_small`).
pub const ROOM_MIN_DT_F: f64 = 0.1;

/// Slack on the `ROOM_MIN_DT_F` comparison (F). It absorbs decimal-input and
/// T(h) round-off, so an exact 0.1 F gap such as 65.1 vs 65
/// (`|65.1 - 65| = 0.09999999999999432` in binary64) is allowed, as §56 says.
pub const ROOM_MIN_DT_TOLERANCE_F: f64 = 1e-9;

/// Rooms in series match when their flows, both as volumetric flow at the
/// follower's supply temperature, differ by at most this much (CFM for air;
/// owner decision Q-V2.1-10, `docs/PLAN.md` L38).
pub const SERIES_MATCH_VOLUME: f64 = 0.5;

/// Any room whose resulting temperature misses its
/// setpoint by more than this gets `room_setpoint_missed` (F; 0.28 K; owner
/// decision Q-V2.1-11, L40).
pub const ROOM_SETPOINT_WARNING_F: f64 = 0.5;

/// Round-off allowance on the 0.5 CFM and 0.5 F comparisons.
pub const ROOM_AIRFLOW_ROUND_OFF: f64 = 1e-9;

/// A load named by what its flow rule reads: its id and its parameters. The
/// flow rules take this, never a directed [`Graph`], so stage 3 (on the
/// topology) and the iteration (on the graph) call the same code.
#[derive(Debug, Clone, Copy)]
pub(crate) struct LoadRef<'a> {
    pub(crate) id: &'a str,
    pub(crate) data: &'a ComponentData,
    /// The load's rated model and air side, for a load that has one.
    pub(crate) rated: Option<&'a RatedLoad>,
}

impl<'a> LoadRef<'a> {
    /// A load of a network or graph whose table of rated loads is `table`.
    pub(crate) fn new(id: &'a str, data: &'a ComponentData, table: &'a [RatedLoad]) -> Self {
        LoadRef {
            id,
            data,
            rated: data.rated_index().and_then(|i| table.get(i)),
        }
    }
}

pub(crate) fn load_ref(graph: &Graph, c: ComponentIdx) -> LoadRef<'_> {
    LoadRef::new(
        &graph.components[c].id,
        &graph.components[c].data,
        &graph.rated,
    )
}

fn lead_refs<'a>(graph: &'a Graph, lead: &flow::LeadIn) -> Vec<LoadRef<'a>> {
    lead.rooms.iter().map(|&r| load_ref(graph, r)).collect()
}

/// The seed flow of a load (`docs/PLAN.md` 67.10.10): its own flow rule at
/// its seed temperature `t_seed`, with the lead-in's elements `lead` (empty
/// for a load with none). The iteration's seed step and stage 3's orientation
/// proxies both call this function, so no flow rule exists twice (R19.1) and
/// a proxy is bit for bit the flow of the first pass.
pub(crate) fn seed_flow(
    medium: Medium,
    load: LoadRef<'_>,
    lead: &[LoadRef<'_>],
    t_seed: f64,
) -> Result<f64, Issue> {
    if lead.is_empty() {
        required_flow(medium, load, t_seed, None)
    } else {
        lead_in_room_flow(medium, load, lead, t_seed)
    }
}

/// The mass flow (lb/hr) a load needs. This is the only place that knows each
/// load's flow rule. A direct-load coil needs `Q / |h(T_in) − h(T_in ∓ dT)|`;
/// a room in Calculated mode needs `Q / |h(T_room) − h(T_in)|` (section 56); a
/// room in User airflow mode needs its airflow as a mass flow at the supply
/// temperature (`docs/PLAN.md` 67.2.1); a rated coil (V2.1-T7) needs the flow
/// its dry-coil model gives for the heat its air side needs, at the water
/// temperature entering it, or its maximum water flow when no flow reaches the
/// setpoint (L16). A room in Transfer mode is not a load and has no rule.
///
/// `series_up` is the id of the room just upstream of a room that is in
/// series with it, for the wording of 67.2.5 (`None` everywhere else).
///
/// `temperature_out_of_range` on the coil when the outlet (or the inlet)
/// would leave the medium's range.
fn required_flow(
    medium: Medium,
    comp: LoadRef<'_>,
    t_in: f64,
    series_up: Option<&str>,
) -> Result<f64, Issue> {
    if let ComponentData::Room {
        load_btu_hr,
        setpoint_f,
        mode,
        airflow_mode,
        airflow_cfm,
    } = *comp.data
    {
        return match (airflow_mode, airflow_cfm) {
            (AirflowMode::Calculated, _) => room_flow(
                medium,
                comp.id,
                load_btu_hr,
                setpoint_f,
                mode,
                t_in,
                series_up,
            ),
            (AirflowMode::User, Some(cfm)) => user_room_flow(medium, comp.id, cfm, t_in),
            // A User airflow room with no airflow was stopped by the input
            // check, and a Transfer room is not a load.
            _ => Err(Issue::system(
                IssueCode::InternalError,
                format!(
                    "Internal error (room {} has no flow rule). Please report this.",
                    comp.id
                ),
            )),
        };
    }
    if comp.data.rated_index().is_some() {
        return rated_state(medium, comp, t_in).map(|state| match state {
            RatedState::Flow(m) => m,
            // The pass uses the maximum flow and the coil is recorded as
            // saturated; its error is raised at convergence (58.3, L16).
            RatedState::Saturated(_) => comp.rated.map_or(0.0, |r| r.model.max_water_lb_hr()),
        });
    }
    let ComponentData::Coil {
        load_btu_hr,
        dt_f,
        mode,
    } = *comp.data
    else {
        return Err(Issue::system(
            IssueCode::InternalError,
            format!(
                "Internal error (component {} is not a coil). Please report this.",
                comp.id
            ),
        ));
    };
    let t_in = snap_to_range(medium, t_in);
    let t_out = snap_to_range(
        medium,
        match mode {
            CoilMode::Heating => t_in - dt_f,
            CoilMode::Cooling => t_in + dt_f,
        },
    );
    let out_of_range = || {
        Issue::on_object(
            IssueCode::TemperatureOutOfRange,
            format!(
                "Coil {}: with an inlet of {:.1} F and a dT of {} F the outlet would be {:.1} F, \
                 outside the supported {} range. Lower the dT or change the supply \
                 temperature.",
                comp.id,
                t_in,
                dt_f,
                t_out,
                medium.range_text()
            ),
            comp.id,
            None,
        )
    };
    let h_in = medium.enthalpy_btu_lb(t_in).map_err(|_| out_of_range())?;
    let h_out = medium.enthalpy_btu_lb(t_out).map_err(|_| out_of_range())?;
    let dh = (h_in - h_out).abs();
    let m = load_btu_hr / dh;
    if m.is_finite() && m > 0.0 {
        Ok(m)
    } else {
        Err(Issue::on_object(
            IssueCode::InvalidParameter,
            format!(
                "Coil {}: load {load_btu_hr} BTU/hr with a dT of {dt_f} F does not give a usable \
                 flow. Check the load and dT.",
                comp.id
            ),
            comp.id,
            Some("parameters"),
        ))
    }
}

/// Why a rated coil cannot reach its setpoint (`docs/PLAN.md` 57.5, 58.3).
#[derive(Debug, Clone, Copy, PartialEq)]
pub(crate) enum Saturation {
    /// Even at the maximum water flow the coil gives only `q_max_btu_hr`.
    CapacityExceeded { q_max_btu_hr: f64 },
    /// The entering water is on the wrong side of the leaving-air setpoint.
    WaterTempUnusable,
}

/// What a rated coil's flow rule finds at one water inlet temperature.
#[derive(Debug, Clone, Copy, PartialEq)]
pub(crate) enum RatedState {
    /// The water flow that gives the coil's load, lb/hr.
    Flow(f64),
    /// No flow gives it (L16).
    Saturated(Saturation),
}

/// The flow rule of a rated coil (`docs/PLAN.md` 57.5, 58.3): the water flow
/// that gives the heat its air side needs, at the water inlet temperature
/// `t_in`, or the reason there is none.
pub(crate) fn rated_state(
    medium: Medium,
    comp: LoadRef<'_>,
    t_in: f64,
) -> Result<RatedState, Issue> {
    let Some(rated) = comp.rated else {
        return Err(Issue::system(
            IssueCode::InternalError,
            format!(
                "Internal error (coil {} has no rated model). Please report this.",
                comp.id
            ),
        ));
    };
    let t_in = snap_to_range(medium, t_in);
    let cp_w = medium.cp_btu_lb_f(t_in).map_err(|_| {
        Issue::on_object(
            IssueCode::TemperatureOutOfRange,
            format!(
                "Coil {}: the water entering it would be {t_in:.1} F, outside the supported {} \
                 range. Change the supply water temperature.",
                comp.id,
                medium.range_text()
            ),
            comp.id,
            None,
        )
    })?;
    Ok(
        match rated.model.water_flow_for(
            rated.q_btu_hr,
            rated.m_a_lb_hr,
            cp_w,
            t_in,
            rated.t_a_in_f,
            rated.t_set_f,
        ) {
            Rated::Flow(m) => RatedState::Flow(m),
            Rated::CapacityExceeded { q_max_btu_hr } => {
                RatedState::Saturated(Saturation::CapacityExceeded { q_max_btu_hr })
            }
            Rated::WaterTempUnusable => RatedState::Saturated(Saturation::WaterTempUnusable),
        },
    )
}

/// The errors of the rated coils that are still saturated at convergence
/// (`docs/PLAN.md` 58.3): `coil_capacity_exceeded` and
/// `coil_water_temp_unusable`, in component-id order (graph order).
fn saturated_coil_issues(graph: &Graph, temps: &ThermalSolution) -> Vec<Issue> {
    let medium = graph.medium;
    let mut out = Vec::new();
    for c in graph.loads() {
        let comp = &graph.components[c];
        let (Some(rated), Some(mode)) = (
            comp.data.rated_index().and_then(|i| graph.rated.get(i)),
            comp.data.mode(),
        ) else {
            continue;
        };
        let t_w = temps.pipe_temp[comp.in_pipe];
        let state = match rated_state(medium, load_ref(graph, c), t_w) {
            Ok(state) => state,
            Err(issue) => {
                out.push(issue);
                continue;
            }
        };
        let RatedState::Saturated(why) = state else {
            continue;
        };
        let (id, t_set) = (comp.id.as_str(), rated.t_set_f);
        let (verb, short, raise, lower) = match mode {
            CoilMode::Heating => (
                "heat",
                "short of",
                "Raise the supply water temperature",
                "lower the setpoint",
            ),
            CoilMode::Cooling => (
                "cool",
                "above",
                "Lower the supply water temperature",
                "raise the setpoint",
            ),
        };
        out.push(match why {
            Saturation::CapacityExceeded { q_max_btu_hr } => {
                let sign = if mode == CoilMode::Heating { 1.0 } else { -1.0 };
                let t_best = Medium::Air
                    .enthalpy_btu_lb(rated.t_a_in_f)
                    .and_then(|h| {
                        Medium::Air.temperature_from_enthalpy_f(h + sign * q_max_btu_hr / rated.m_a_lb_hr)
                    })
                    .unwrap_or(f64::NAN);
                let source = if rated.limit_set_on_coil {
                    "set on the coil"
                } else {
                    "2 × nominal"
                };
                Issue::on_object(
                    IssueCode::CoilCapacityExceeded,
                    format!(
                        "Coil {id}: even at its maximum water flow of {:.2} GPM ({source}) it can \
                         only {verb} the air to {t_best:.1} F, {short} its {t_set:.1} F leaving air \
                         temperature. {raise}, increase the nominal capacity or the maximum water \
                         flow, or {lower}.",
                        rated.limit_gpm
                    ),
                    id,
                    Some("parameters.leaving_air_temp_f"),
                )
            }
            Saturation::WaterTempUnusable => {
                let (advice, cannot) = match mode {
                    CoilMode::Heating => (
                        "Raise the hot water temperature or lower the leaving air temperature.",
                        "heat",
                    ),
                    CoilMode::Cooling => (
                        "Lower the chilled water temperature or raise the leaving air temperature.",
                        "cool",
                    ),
                };
                Issue::on_object(
                    IssueCode::CoilWaterTempUnusable,
                    format!(
                        "Coil {id}: its entering water is {t_w:.1} F, which cannot {cannot} the \
                         air to its {t_set:.1} F leaving air temperature. {advice}"
                    ),
                    id,
                    None,
                )
                .with_related(graph.upstream_source_ids(c).into_iter().map(str::to_owned))
            }
        });
    }
    out
}

thread_local! {
    pub(crate) static CLAMP: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}

/// The flow rule of a room (section 56): the air must leave at the room
/// setpoint, so `m = Q / |h(T_room) − h(T_in)|` with `T_in` the supply air.
///
/// - `room_dt_too_small` when `|T_room − T_in| < ROOM_MIN_DT_F` (checked
///   first, so a supply exactly at the setpoint is this error);
/// - `setpoint_wrong_side` when a cooling room's supply is not below the room
///   setpoint, or a heating room's is not above it;
/// - `temperature_out_of_range` when the supply air is outside the medium's
///   range.
fn room_flow(
    medium: Medium,
    id: &str,
    load_btu_hr: f64,
    setpoint_f: f64,
    mode: CoilMode,
    t_in: f64,
    series_up: Option<&str>,
) -> Result<f64, Issue> {
    let t_in = snap_to_range(medium, t_in);
    // Spike (rule 2 variant): at a transient pass a refusing room is evaluated
    // at the nearest supply its rule accepts.
    let t_in = if CLAMP.with(|c| c.get()) {
        match mode {
            CoilMode::Cooling => t_in.min(setpoint_f - ROOM_MIN_DT_F - 1e-6),
            CoilMode::Heating => t_in.max(setpoint_f + ROOM_MIN_DT_F + 1e-6),
        }
    } else {
        t_in
    };
    let h = |t: f64| {
        medium.enthalpy_btu_lb(t).map_err(|_| {
            Issue::on_object(
                IssueCode::TemperatureOutOfRange,
                format!(
                    "Room {id}: the supply air reaching it would be {t_in:.1} F, outside the \
                     supported {} range. Change the leaving air temperature of the coil that \
                     feeds it.",
                    medium.range_text()
                ),
                id,
                None,
            )
        })
    };
    let (h_room, h_in) = (h(setpoint_f)?, h(t_in)?);
    if (setpoint_f - t_in).abs() < ROOM_MIN_DT_F - ROOM_MIN_DT_TOLERANCE_F {
        let advice = match series_up {
            Some(up) => format!(
                "Its supply air is the return air of Room {up} (rooms in series), so set \
                 this room to Transfer or User airflow, or move the two room setpoints at \
                 least {ROOM_MIN_DT_F} F apart."
            ),
            None => format!(
                "Move the room setpoint or the leaving air temperature of the coil that \
                 feeds it at least {ROOM_MIN_DT_F} F apart."
            ),
        };
        return Err(Issue::on_object(
            IssueCode::RoomDtTooSmall,
            format!(
                "Room {id}: its setpoint of {setpoint_f:.2} F is within {ROOM_MIN_DT_F} F of \
                 the supply air reaching it ({t_in:.2} F), so it would need an enormous air \
                 flow. {advice}"
            ),
            id,
            Some("parameters.setpoint_f"),
        ));
    }
    let (wrong, name, relation, fix) = match mode {
        CoilMode::Cooling => (
            t_in > setpoint_f,
            "cooling",
            "warmer",
            "Lower the leaving air temperature of the coil that feeds it below the room setpoint, \
             or set the room to heating.",
        ),
        CoilMode::Heating => (
            t_in < setpoint_f,
            "heating",
            "cooler",
            "Raise the leaving air temperature of the coil that feeds it above the room setpoint, \
             or set the room to cooling.",
        ),
    };
    if wrong {
        let fix = match series_up {
            Some(up) => format!(
                "Its supply air is the return air of Room {up} (rooms in series), so set \
                 this room to Transfer or User airflow, or change the setpoints."
            ),
            None => fix.to_owned(),
        };
        return Err(Issue::on_object(
            IssueCode::SetpointWrongSide,
            format!(
                "Room {id}: it is set to {name} at {setpoint_f:.1} F, but the supply air \
                 reaching it is {t_in:.1} F, which is {relation} than the room. {fix}"
            ),
            id,
            Some("parameters.setpoint_f"),
        ));
    }
    let m = load_btu_hr / (h_room - h_in).abs();
    if m.is_finite() && m > 0.0 {
        Ok(m)
    } else {
        Err(usable_flow_issue(id, load_btu_hr))
    }
}

/// `invalid_parameter` for a room whose load and setpoint give no usable flow.
fn usable_flow_issue(id: &str, load_btu_hr: f64) -> Issue {
    Issue::on_object(
        IssueCode::InvalidParameter,
        format!(
            "Room {id}: load {load_btu_hr} BTU/hr does not give a usable air flow. Check \
             the load and the setpoint."
        ),
        id,
        Some("parameters"),
    )
}

/// The supply-air `temperature_out_of_range` of a room (T6 wording).
fn room_supply_out_of_range(medium: Medium, id: &str, t_in: f64) -> Issue {
    Issue::on_object(
        IssueCode::TemperatureOutOfRange,
        format!(
            "Room {id}: the supply air reaching it would be {t_in:.1} F, outside the \
             supported {} range. Change the leaving air temperature of the coil that \
             feeds it.",
            medium.range_text()
        ),
        id,
        None,
    )
}

/// The flow rule of a room in User airflow mode (`docs/PLAN.md` 67.2.1):
/// `m = airflow_cfm × ρ(T_in) × 60`, with `T_in` the supply air.
fn user_room_flow(medium: Medium, id: &str, cfm: f64, t_in: f64) -> Result<f64, Issue> {
    let t_in = snap_to_range(medium, t_in);
    let rho = medium
        .density_lb_ft3(t_in)
        .map_err(|_| room_supply_out_of_range(medium, id, t_in))?;
    let m = units::mass_flow_from_cfm(cfm, rho);
    if m.is_finite() && m > 0.0 {
        Ok(m)
    } else {
        Err(Issue::on_object(
            IssueCode::InvalidParameter,
            format!(
                "Room {id}: airflow {cfm} CFM does not give a usable air flow. Enter a \
                 positive airflow."
            ),
            id,
            Some("parameters.airflow_cfm"),
        ))
    }
}

/// The flow rule of a Calculated governor with a lead-in of Transfer rooms
/// (`docs/PLAN.md` 67.2.8): one energy balance over the lead-in and the
/// governor, `m = q_net / (h(T_set) − h(T_e))`, with `t_e` the air temperature
/// at the lead-in's entry duct.
fn lead_in_room_flow(
    medium: Medium,
    comp: LoadRef<'_>,
    lead: &[LoadRef<'_>],
    t_e: f64,
) -> Result<f64, Issue> {
    let (Some(setpoint_f), Some(load_btu_hr), Some(mode)) = (
        comp.data.outlet_setpoint_f(),
        comp.data.load_btu_hr(),
        comp.data.mode(),
    ) else {
        return Err(Issue::system(
            IssueCode::InternalError,
            "Internal error (a lead-in on a component with no outlet target). Please report this.",
        ));
    };
    let id = comp.id;
    let t_e = snap_to_range(medium, t_e);
    let heat = |mode: CoilMode, q: f64| match mode {
        CoilMode::Cooling => q,
        CoilMode::Heating => -q,
    };
    let (mut q_net, mut q_abs) = (heat(mode, load_btu_hr), load_btu_hr);
    let lead_ids: Vec<String> = lead.iter().map(|r| r.id.to_owned()).collect();
    for r in lead {
        if let (Some(q), Some(rm)) = (r.data.load_btu_hr(), r.data.mode()) {
            q_net += heat(rm, q);
            q_abs += q;
        }
    }
    let tol = 1e-9 * q_abs;
    let (Ok(h_set), Ok(h_e)) = (
        medium.enthalpy_btu_lb(setpoint_f),
        medium.enthalpy_btu_lb(t_e),
    ) else {
        return Err(room_supply_out_of_range(medium, id, t_e));
    };
    let lead_text = format!(
        "{} (Transfer, upstream of it)",
        flow::names_phrase(&lead_ids)
    );
    if (setpoint_f - t_e).abs() < ROOM_MIN_DT_F - ROOM_MIN_DT_TOLERANCE_F {
        return Err(Issue::on_object(
            IssueCode::RoomDtTooSmall,
            format!(
                "Room {id}: its setpoint of {setpoint_f:.2} F is within {ROOM_MIN_DT_F} F of \
                 the {t_e:.2} F air before {lead_text}, so it would need an enormous air \
                 flow. Move the room setpoint or that air temperature at least {ROOM_MIN_DT_F} \
                 F apart, or set this room to User airflow."
            ),
            id,
            Some("parameters.setpoint_f"),
        )
        .with_related(lead_ids));
    }
    let dh = h_set - h_e;
    if q_net.abs() <= tol || (q_net > 0.0) != (dh > 0.0) {
        let name = match mode {
            CoilMode::Cooling => "cooling",
            CoilMode::Heating => "heating",
        };
        let effect = if q_net > tol {
            format!("warm the air by a net {q_net:.0} BTU/hr")
        } else if q_net < -tol {
            format!("cool the air by a net {:.0} BTU/hr", -q_net)
        } else {
            "neither warm nor cool the air".to_owned()
        };
        return Err(Issue::on_object(
            IssueCode::SetpointWrongSide,
            format!(
                "Room {id}: it is set to {name} at {setpoint_f:.1} F, but no airflow can bring \
                 it there. The air is {t_e:.1} F before {lead_text}, and together with this \
                 room they {effect}. Set this room to User airflow, or change the loads or \
                 setpoints."
            ),
            id,
            Some("parameters.setpoint_f"),
        )
        .with_related(lead_ids));
    }
    let m = q_net / dh;
    if m.is_finite() && m > 0.0 {
        Ok(m)
    } else {
        Err(usable_flow_issue(id, load_btu_hr))
    }
}

/// Supply temperature of the source nearest upstream of a coil (fewest pipes
/// back; ties go to the source whose id sorts first, byte-wise). Validation
/// guarantees one exists.
fn seed_temperature(graph: &Graph, coil: ComponentIdx) -> Option<f64> {
    let mut seen = vec![false; graph.pipes.len()];
    let mut queue: VecDeque<PipeIdx> = VecDeque::new();
    let start = graph.components[coil].in_pipe;
    seen[start] = true;
    queue.push_back(start);
    let mut level: Vec<PipeIdx> = Vec::new();
    while !queue.is_empty() {
        level.clear();
        level.extend(queue.drain(..));
        // Equal-depth ties: the source whose id sorts first (byte-wise), so the
        // seed does not depend on the order components appear in the file.
        let mut best: Option<(ComponentIdx, f64)> = None;
        let mut next: Vec<PipeIdx> = Vec::new();
        for &p in &level {
            match graph.pipes[p].from {
                Vertex::Component(c) => match graph.components[c].data.source_temp_f() {
                    Some(supply_temp_f) => {
                        if best.is_none_or(|(b, _)| graph.components[c].id < graph.components[b].id)
                        {
                            best = Some((c, supply_temp_f));
                        }
                    }
                    None => next.push(graph.components[c].in_pipe),
                },
                Vertex::Junction(j) => next.extend(graph.junctions[j].inlets.iter().copied()),
            }
        }
        if let Some((_, t)) = best {
            return Some(t);
        }
        for p in next {
            if !seen[p] {
                seen[p] = true;
                queue.push_back(p);
            }
        }
    }
    None
}

/// Runs the outer iteration on a validated graph and builds the result.
pub fn solve(graph: &Graph, max_iter: usize) -> CalculationResult {
    match solve_or_reverse(graph, max_iter, None) {
        Solved::Done(result) => result,
        Solved::Reversed { issues, .. } => CalculationResult::invalid(issues, Vec::new()),
    }
}

/// Outcome of [`solve_or_reverse`].
pub(crate) enum Solved {
    /// A finished result (valid or invalid).
    Done(CalculationResult),
    /// A pass of the iteration needed a pipe to run backwards. The direction
    /// solve re-orients with `coil_flow`, the coil flows of that pass
    /// (section 15.1, stage 4).
    Reversed {
        issues: Vec<Issue>,
        coil_flow: Vec<f64>,
    },
}

/// Outcome of [`iterate_or_reverse`].
pub(crate) enum Iterated {
    /// The iteration converged.
    Done(FlowSolution, ThermalSolution),
    /// Errors: nothing to report but the issues.
    Failed(Vec<Issue>),
    /// A pass needed a pipe to run backwards; the coil flows of that pass
    /// are handed back for re-orientation.
    Reversed {
        issues: Vec<Issue>,
        coil_flow: Vec<f64>,
    },
}

/// The outer iteration of [`solve_or_reverse`] without building a result, so
/// the air solve can build its own.
pub(crate) fn iterate_or_reverse(
    graph: &Graph,
    max_iter: usize,
    warm_start: Option<&[f64]>,
) -> Iterated {
    match iterate(graph, max_iter, warm_start) {
        Ok((flows, temps)) => Iterated::Done(flows, temps),
        Err(Failure {
            issues,
            coil_flow: Some(coil_flow),
        }) if issues.iter().any(|i| i.code == IssueCode::ReverseFlow) => {
            Iterated::Reversed { issues, coil_flow }
        }
        Err(failure) => Iterated::Failed(failure.issues),
    }
}

/// [`solve`], but a `reverse_flow` failure is handed back with the coil flows
/// of the failing pass instead of being turned into an invalid result.
pub(crate) fn solve_or_reverse(
    graph: &Graph,
    max_iter: usize,
    warm_start: Option<&[f64]>,
) -> Solved {
    match iterate_or_reverse(graph, max_iter, warm_start) {
        Iterated::Done(flows, temps) => Solved::Done(match build(graph, &flows, &temps) {
            Ok((results, warnings)) => CalculationResult::ok(results, warnings),
            Err(errors) => CalculationResult::invalid(errors, Vec::new()),
        }),
        Iterated::Reversed { issues, coil_flow } => Solved::Reversed { issues, coil_flow },
        Iterated::Failed(issues) => Solved::Done(CalculationResult::invalid(issues, Vec::new())),
    }
}

/// Why the iteration stopped. `coil_flow` is set when the flow solve failed,
/// and holds the coil flows it was given.
struct Failure {
    issues: Vec<Issue>,
    coil_flow: Option<Vec<f64>>,
}

impl From<Vec<Issue>> for Failure {
    fn from(issues: Vec<Issue>) -> Self {
        Failure {
            issues,
            coil_flow: None,
        }
    }
}

/// What the iteration needs to know about rooms in series and Transfer rooms
/// (`docs/PLAN.md` 67.2.2). Both lists are empty for every water graph, so the
/// iteration then runs as it always did.
struct SeriesPlan {
    /// For every component: `Some(governor)` for a `MustMatch` follower. Its
    /// flow is its governor's and its own rule is judged at convergence.
    deferred: Vec<Option<ComponentIdx>>,
    /// For every component: the lead-in of a Calculated governor that has
    /// Transfer rooms just upstream of it.
    lead: Vec<Option<flow::LeadIn>>,
    /// Governors and their followers, in order of the governor's id.
    streams: Vec<flow::SeriesStream>,
}

impl SeriesPlan {
    fn new(graph: &Graph) -> Result<Self, Vec<Issue>> {
        let ncomp = graph.components.len();
        let mut plan = SeriesPlan {
            deferred: vec![None; ncomp],
            lead: vec![None; ncomp],
            streams: Vec::new(),
        };
        if !graph.components.iter().any(|c| {
            c.data.series_rule() == SeriesRule::MustMatch
                || c.data.sets_outlet_state()
                || c.data.is_pass_through()
        }) {
            return Ok(plan);
        }
        plan.streams = flow::series_streams(graph)?;
        plan.streams.sort_by(|a, b| {
            graph.components[a.governor]
                .id
                .cmp(&graph.components[b.governor].id)
        });
        let governors = flow::series_governors(graph)?;
        for (f, g) in governors.iter().enumerate() {
            if g.is_some() && graph.components[f].data.series_rule() == SeriesRule::MustMatch {
                plan.deferred[f] = *g;
            }
        }
        for c in graph.loads() {
            if plan.deferred[c].is_none() && graph.components[c].data.sets_outlet_state() {
                let l = flow::lead_in(graph, c);
                if !l.rooms.is_empty() {
                    plan.lead[c] = Some(l);
                }
            }
        }
        Ok(plan)
    }

    /// The flow a non-deferred load needs, given the pass's temperatures
    /// (`temp_of`, by pipe).
    fn flow(
        &self,
        graph: &Graph,
        c: ComponentIdx,
        temp_of: impl Fn(PipeIdx) -> f64,
    ) -> Result<f64, Issue> {
        let medium = graph.medium;
        let load = load_ref(graph, c);
        match &self.lead[c] {
            Some(l) => lead_in_room_flow(medium, load, &lead_refs(graph, l), temp_of(l.entry_pipe)),
            None => required_flow(medium, load, temp_of(graph.components[c].in_pipe), None),
        }
    }

    /// The seed flow of a non-deferred load: the one function of the seed
    /// step, shared with stage 3 (`docs/PLAN.md` 67.10.10).
    fn seed_flow(&self, graph: &Graph, c: ComponentIdx) -> Result<f64, Issue> {
        let lead = match &self.lead[c] {
            Some(l) => lead_refs(graph, l),
            None => Vec::new(),
        };
        // The nearest upstream source of the lead-in's first room when it has
        // a lead-in, else of the load itself.
        let from = self.lead[c].as_ref().map_or(c, |l| l.rooms[0]);
        let Some(t0) = seed_temperature(graph, from) else {
            return Err(Issue::system(
                IssueCode::InternalError,
                "Internal error (a coil has no upstream source). Please report this.",
            ));
        };
        seed_flow(graph.medium, load_ref(graph, c), &lead, t0)
    }

    /// The seed step: the seed flow of every non-deferred load, with the
    /// deferred followers carrying their governor's. Every rule error is
    /// reported, in component-id order.
    fn seed_flows(&self, graph: &Graph) -> Result<Vec<f64>, Vec<Issue>> {
        let mut m = vec![0.0; graph.components.len()];
        let mut errors = Vec::new();
        for c in graph.loads().filter(|&c| self.deferred[c].is_none()) {
            match self.seed_flow(graph, c) {
                Ok(v) => m[c] = v,
                Err(e) => errors.push(e),
            }
        }
        if !errors.is_empty() {
            return Err(errors);
        }
        self.carry(&mut m);
        Ok(m)
    }

    /// Gives every deferred follower its governor's flow.
    fn carry(&self, m: &mut [f64]) {
        for (f, g) in self.deferred.iter().enumerate() {
            if let Some(g) = *g {
                m[f] = m[g];
            }
        }
    }
}

/// The iteration's seed step on a validated graph: the flow every load gets
/// before the first pass. Tests compare it bit for bit with stage 3's proxies.
#[cfg(test)]
pub(crate) fn seed_step(graph: &Graph) -> Result<Vec<f64>, Vec<Issue>> {
    SeriesPlan::new(graph)?.seed_flows(graph)
}

fn iterate(
    graph: &Graph,
    max_iter: usize,
    warm_start: Option<&[f64]>,
) -> Result<(FlowSolution, ThermalSolution), Failure> {
    let ncomp = graph.components.len();
    let plan = SeriesPlan::new(graph)?;
    let mut m = vec![0.0; ncomp];
    let mut errors = Vec::new();
    if let Some(start) = warm_start {
        // After a re-orientation the iteration continues from the coil flows
        // the orientation was solved with, so its first pass agrees with it.
        m.copy_from_slice(start);
    } else {
        m = plan.seed_flows(graph)?;
    }
    if !errors.is_empty() {
        return Err(errors.into());
    }
    plan.carry(&mut m);

    // The change of each load's flow in the last pass (for `not_converged`).
    let mut last_change: Vec<(ComponentIdx, f64)> = Vec::new();
    for _ in 0..max_iter {
        let flows = flow::solve_flows(graph, &m).map_err(|issues| Failure {
            issues,
            coil_flow: Some(m.clone()),
        })?;
        let temps = thermal::solve_thermal(graph, &flows)?;
        let mut next = m.clone();
        let mut worst = 0.0_f64;
        let mut change: Vec<(ComponentIdx, f64)> = Vec::new();
        for c in graph.loads().filter(|&c| plan.deferred[c].is_none()) {
            match plan.flow(graph, c, |p| temps.pipe_temp[p]) {
                Ok(v) => {
                    let rel = (v - m[c]).abs() / m[c];
                    worst = worst.max(rel);
                    change.push((c, rel));
                    next[c] = v;
                }
                Err(e) => errors.push(e),
            }
        }
        if !errors.is_empty() {
            return Err(errors.into());
        }
        if worst < CONVERGENCE_TOLERANCE {
            // A coil that still cannot reach its setpoint at the maximum flow
            // is an error now, not in the pass that clamped it (58.3, L16).
            let saturated = saturated_coil_issues(graph, &temps);
            if !saturated.is_empty() {
                return Err(saturated.into());
            }
            let followers = check_followers(graph, &plan, &flows, &temps);
            if !followers.is_empty() {
                return Err(followers.into());
            }
            return Ok((flows, temps));
        }
        m = next;
        plan.carry(&mut m);
        last_change = change;
    }
    Err(pass_limit_issue_abs(graph, max_iter, &last_change).into())
}

/// The `not_converged` of an iteration that reached the pass limit; `last_change`
/// is the last pass's relative change of each load.
fn pass_limit_issue_abs(
    graph: &Graph,
    max_iter: usize,
    last_change: &[(ComponentIdx, f64)],
) -> Vec<Issue> {
    // With Air side coils the object is the coil with the largest change in
    // the last pass (water, 58.3); on the air network it is the room (T6). The
    // other loads still above the tolerance are related to it.
    let rated_water = graph.medium == Medium::Water && !graph.rated.is_empty();
    if graph.medium == Medium::Air || rated_water {
        let worst = last_change
            .iter()
            .copied()
            .filter(|&(c, _)| !rated_water || graph.components[c].data.rated_index().is_some())
            .max_by(|a, b| a.1.total_cmp(&b.1))
            .map(|(c, _)| c);
        let related: Vec<String> = last_change
            .iter()
            .filter(|&&(c, rel)| Some(c) != worst && rel >= CONVERGENCE_TOLERANCE)
            .map(|&(c, _)| graph.components[c].id.clone())
            .collect();
        let issue = match worst {
            Some(c) if rated_water => Issue::on_object(
                IssueCode::NotConverged,
                format!(
                    "Coil {}: its water flow did not settle after {max_iter} iterations. Check \
                     for loops where mixed water feeds back into Air side coils, and simplify \
                     the arrangement.",
                    graph.components[c].id
                ),
                graph.components[c].id.clone(),
                None,
            )
            .with_related(related),
            Some(c) => Issue::on_object(
                IssueCode::NotConverged,
                format!(
                    "{} {}: its air flow did not settle after {max_iter} iterations. Check for \
                     loops where mixed air feeds back into the room flows, and simplify the \
                     arrangement.",
                    graph.components[c].data.kind().name(),
                    graph.components[c].id
                ),
                graph.components[c].id.clone(),
                None,
            )
            .with_related(related),
            None => Issue::system(
                IssueCode::NotConverged,
                format!(
                    "The {} calculation did not settle after {max_iter} iterations.",
                    crate::net::fluid_word(graph.medium)
                ),
            ),
        };
        return vec![issue];
    }
    vec![Issue::system(
        IssueCode::NotConverged,
        format!(
            "The calculation did not settle after {max_iter} iterations. Check for loops where \
             mixed temperatures feed back into the coil flows, and simplify the arrangement."
        ),
    )]
}

// ---------------------------------------------------------------------------
// Pass-level API of the shared stage-4 loop (`stage4.rs`, 67.10.13).
// ---------------------------------------------------------------------------

/// What the loop keeps for one directed graph: its series plan.
pub(crate) struct Prepared {
    plan: SeriesPlan,
}

impl Prepared {
    pub(crate) fn new(graph: &Graph) -> Result<Self, Vec<Issue>> {
        Ok(Prepared {
            plan: SeriesPlan::new(graph)?,
        })
    }

    /// The seed step's flows (the iteration's first `m`).
    pub(crate) fn seed(&self, graph: &Graph) -> Result<Vec<f64>, Vec<Issue>> {
        self.plan.seed_flows(graph)
    }
}

/// One pass of the outer iteration on a directed graph.
pub(crate) struct PassResult {
    pub(crate) flows: FlowSolution,
    pub(crate) temps: ThermalSolution,
    /// Each load's flow rule at this pass's supply: the flow it asks for, or
    /// the last flow kept when its rule refuses the supply (rule 2).
    pub(crate) wanted: Vec<f64>,
    /// Signed relative change of each load's flow, `(wanted − m) / m`; zero for
    /// a load whose rule refused the pass's supply.
    pub(crate) signed: Vec<(ComponentIdx, f64)>,
    /// Largest `|signed|`.
    pub(crate) worst: f64,
    /// The rule errors of loads that kept their last flow (rule 2).
    pub(crate) refused: Vec<Issue>,
}

/// Why a pass gave no result.
pub(crate) enum PassFailure {
    /// The flow solve needed a pipe to run backwards.
    Reverse,
    /// Any other error.
    Other(Vec<Issue>),
}

/// Runs one pass at the load flows `m`.
pub(crate) fn run_pass(
    graph: &Graph,
    prepared: &Prepared,
    m: &[f64],
) -> Result<PassResult, PassFailure> {
    let plan = &prepared.plan;
    let flows = flow::solve_flows(graph, m).map_err(|issues| {
        if issues.iter().any(|i| i.code == IssueCode::ReverseFlow) {
            PassFailure::Reverse
        } else {
            PassFailure::Other(issues)
        }
    })?;
    let temps = thermal::solve_thermal(graph, &flows).map_err(PassFailure::Other)?;
    let mut wanted = m.to_vec();
    let mut signed = Vec::new();
    let mut worst = 0.0_f64;
    let mut refused = Vec::new();
    let clamp = std::env::var("FLUID_SPIKE_REFUSE").is_ok_and(|s| s == "clamp")
        || std::env::var("FLUID_SPIKE_REFUSE").is_err();
    for c in graph.loads().filter(|&c| plan.deferred[c].is_none()) {
        match plan.flow(graph, c, |p| temps.pipe_temp[p]) {
            Ok(v) => {
                let d = (v - m[c]) / m[c];
                worst = worst.max(d.abs());
                signed.push((c, d));
                wanted[c] = v;
            }
            Err(e) => {
                refused.push(e);
                // Variant: the flow at the nearest accepted supply, which the
                // load then keeps until the supply moves back.
                CLAMP.with(|k| k.set(clamp));
                let v = if clamp {
                    plan.flow(graph, c, |p| temps.pipe_temp[p]).ok()
                } else {
                    None
                };
                CLAMP.with(|k| k.set(false));
                match v {
                    Some(v) => {
                        let d = (v - m[c]) / m[c];
                        worst = worst.max(d.abs());
                        signed.push((c, d));
                        wanted[c] = v;
                    }
                    None => signed.push((c, 0.0)),
                }
            }
        }
    }
    plan.carry(&mut wanted);
    Ok(PassResult {
        flows,
        temps,
        wanted,
        signed,
        worst,
        refused,
    })
}

/// The next `m`: `wanted`, or `m` moved by `alpha` of the way to it.
pub(crate) fn next_flows(prepared: &Prepared, m: &[f64], p: &PassResult, alpha: f64) -> Vec<f64> {
    if alpha >= 1.0 {
        return p.wanted.clone();
    }
    let mut next = m.to_vec();
    for &(c, _) in &p.signed {
        next[c] = m[c] + alpha * (p.wanted[c] - m[c]);
    }
    prepared.plan.carry(&mut next);
    next
}

/// The checks at a settled state, in the order of rule 2 (67.10.13): the rule
/// errors of loads that kept their flow, saturated coils (L16), followers.
pub(crate) fn settled_checks(
    graph: &Graph,
    prepared: &Prepared,
    p: &PassResult,
) -> Result<(), Vec<Issue>> {
    if !p.refused.is_empty() {
        return Err(p.refused.clone());
    }
    let saturated = saturated_coil_issues(graph, &p.temps);
    if !saturated.is_empty() {
        return Err(saturated);
    }
    let followers = check_followers(graph, &prepared.plan, &p.flows, &p.temps);
    if !followers.is_empty() {
        return Err(followers);
    }
    Ok(())
}

/// The `not_converged` of a run that reached the pass limit; `signed` is the
/// last pass's change of each load.
pub(crate) fn pass_limit_issue(
    graph: &Graph,
    max_iter: usize,
    signed: &[(ComponentIdx, f64)],
) -> Vec<Issue> {
    let last_change: Vec<(ComponentIdx, f64)> = signed.iter().map(|&(c, d)| (c, d.abs())).collect();
    pass_limit_issue_abs(graph, max_iter, &last_change)
}

/// The id of the room just upstream of the load `c` on its stream, when the
/// nearest component upstream is a room of any mode: pass-through junctions
/// are skipped, and a coil, a source or a branching junction ends the search
/// (`docs/PLAN.md` 67.2.5).
fn upstream_room(graph: &Graph, c: ComponentIdx) -> Option<String> {
    let mut seen = vec![false; graph.pipes.len()];
    let mut pipe = graph.components[c].in_pipe;
    loop {
        if std::mem::replace(&mut seen[pipe], true) {
            return None;
        }
        match graph.pipes[pipe].from {
            Vertex::Component(u) => {
                return matches!(graph.components[u].data, ComponentData::Room { .. })
                    .then(|| graph.components[u].id.clone());
            }
            Vertex::Junction(j) => {
                let junction = &graph.junctions[j];
                if junction.inlets.len() == 1 && junction.outlets.len() == 1 {
                    pipe = junction.inlets[0];
                } else {
                    return None;
                }
            }
        }
    }
}

/// The follower check at convergence (`docs/PLAN.md` 67.2.3 and 67.2.4): each
/// `MustMatch` follower's own demand is evaluated once, at its converged supply
/// temperature, and compared with its stream's flow (the governor's).
fn check_followers(
    graph: &Graph,
    plan: &SeriesPlan,
    flows: &FlowSolution,
    temps: &ThermalSolution,
) -> Vec<Issue> {
    let medium = graph.medium;
    let mut out = Vec::new();
    for stream in &plan.streams {
        let g = stream.governor;
        let m_s = flows.component_flow[g];
        let mut mismatched: Vec<String> = Vec::new();
        let mut follower_issues: Vec<Issue> = Vec::new();
        for &f in &stream.followers {
            if plan.deferred[f].is_none() {
                continue;
            }
            let comp = &graph.components[f];
            let t_f = temps.pipe_temp[comp.in_pipe];
            let up = upstream_room(graph, f);
            let m_f = match required_flow(medium, load_ref(graph, f), t_f, up.as_deref()) {
                Ok(v) => v,
                Err(e) => {
                    follower_issues.push(e);
                    continue;
                }
            };
            let Ok(rho) = medium.density_lb_ft3(snap_to_range(medium, t_f)) else {
                follower_issues.push(Issue::system(
                    IssueCode::InternalError,
                    "Internal error (air density out of range). Please report this.",
                ));
                continue;
            };
            let v_s = medium.volumetric_flow(m_s, rho);
            let v_f = medium.volumetric_flow(m_f, rho);
            if (v_f - v_s).abs() <= SERIES_MATCH_VOLUME + ROOM_AIRFLOW_ROUND_OFF {
                continue;
            }
            mismatched.push(comp.id.clone());
            follower_issues.push(follower_mismatch(graph, f, g, m_s, m_f, v_s, t_f));
        }
        if !mismatched.is_empty() {
            out.push(governor_mismatch(graph, g, m_s, &mismatched));
        }
        out.extend(follower_issues);
    }
    out
}

/// The `flow_conflict` of a follower that does not match (67.2.4).
fn follower_mismatch(
    graph: &Graph,
    f: ComponentIdx,
    g: ComponentIdx,
    m_s: f64,
    m_f: f64,
    v_s: f64,
    t_f: f64,
) -> Issue {
    let (fid, gid) = (&graph.components[f].id, &graph.components[g].id);
    let ComponentData::Room {
        setpoint_f,
        airflow_mode: f_mode,
        airflow_cfm,
        ..
    } = graph.components[f].data
    else {
        return Issue::system(
            IssueCode::InternalError,
            "Internal error (a follower that is not a room). Please report this.",
        );
    };
    let g_mode = match graph.components[g].data {
        ComponentData::Room { airflow_mode, .. } => airflow_mode,
        _ => AirflowMode::Calculated,
    };
    let lead = format!(
        "Room {fid}: it is in series with Room {gid} (transfer air), so both carry the same \
         air. Room {gid} sets {m_s:.1} lb/hr, which is {v_s:.1} CFM at this room's {t_f:.1} F \
         supply air, "
    );
    let (need, field) = match f_mode {
        AirflowMode::User => (
            format!(
                "but this room's airflow of {:.1} CFM is {m_f:.1} lb/hr.",
                airflow_cfm.unwrap_or(0.0)
            ),
            "parameters.airflow_cfm",
        ),
        _ => (
            format!("but this room needs {m_f:.1} lb/hr to hold its {setpoint_f:.1} F setpoint."),
            "parameters.airflow_mode",
        ),
    };
    let fix = match (f_mode, g_mode) {
        (AirflowMode::User, _) => format!(
            " Flows in series must match: set this room's airflow to {v_s:.1} CFM, set it to \
             Transfer, or give the difference another path, such as a bypass duct."
        ),
        (_, AirflowMode::User) => format!(
            " Flows in series must match: set this room to Transfer, or to User airflow at \
             {v_s:.1} CFM, change the airflow of Room {gid}, or give the difference another \
             path, such as a bypass duct."
        ),
        _ => format!(
            " Flows in series must match: set this room to Transfer, or to User airflow at \
             {v_s:.1} CFM, or give the difference another path, such as a bypass duct."
        ),
    };
    Issue::on_object(
        IssueCode::FlowConflict,
        format!("{lead}{need}{fix}"),
        fid.clone(),
        Some(field),
    )
    .with_related([gid.clone()])
}

/// The `flow_conflict` of a governor whose followers do not match (67.2.4).
fn governor_mismatch(graph: &Graph, g: ComponentIdx, m_s: f64, followers: &[String]) -> Issue {
    let gid = &graph.components[g].id;
    let g_user = matches!(
        graph.components[g].data,
        ComponentData::Room {
            airflow_mode: AirflowMode::User,
            ..
        }
    );
    let names = flow::names_phrase(followers);
    let (need, those) = if followers.len() == 1 {
        ("needs", "that room")
    } else {
        ("need", "those rooms")
    };
    let fix = if g_user {
        format!("change this room's airflow, set {those} to Transfer,")
    } else {
        format!("set {those} to Transfer, or to User airflow with the flow this room sets,")
    };
    let field = if g_user {
        "parameters.airflow_cfm"
    } else {
        "parameters.airflow_mode"
    };
    Issue::on_object(
        IssueCode::FlowConflict,
        format!(
            "Room {gid}: it sets the air of its duct stream to {m_s:.1} lb/hr, but {names} in \
             series with it {need} a different flow (transfer air). Flows in series must \
             match: {fix} or give the difference another path, such as a bypass duct."
        ),
        gid.clone(),
        Some(field),
    )
    .with_related(followers.iter().cloned())
}

/// Result map and warnings of a successful calculation.
type Built = (BTreeMap<String, ObjectResult>, Vec<Issue>);

/// `mode_conflict` for a coil of either kind: it is set to heating but no
/// boiler feeds it, or to cooling and no chiller does.
fn mode_conflict_warning(graph: &Graph, c: ComponentIdx, mode: CoilMode) -> Option<Issue> {
    let comp = &graph.components[c];
    let (needed, needed_name) = match mode {
        CoilMode::Heating => ("boiler", "heating"),
        CoilMode::Cooling => ("chiller", "cooling"),
    };
    let has_match = comp.upstream_sources.iter().any(|&s| {
        matches!(
            (&graph.components[s].data, mode),
            (ComponentData::Boiler { .. }, CoilMode::Heating)
                | (ComponentData::Chiller { .. }, CoilMode::Cooling)
        )
    });
    (!has_match).then(|| {
        Issue::on_object(
            IssueCode::ModeConflict,
            format!(
                "Coil {}: it is set to {needed_name} but no {needed} feeds it. Change \
                 the coil's mode or connect it to a {needed}.",
                comp.id
            ),
            comp.id.clone(),
            Some("parameters.mode"),
        )
    })
}

/// Builds the result map (section 2.4) and the warnings (section 4.5).
pub(crate) fn build(
    graph: &Graph,
    flows: &FlowSolution,
    temps: &ThermalSolution,
) -> Result<Built, Vec<Issue>> {
    let gpm = |m: f64, t: f64| -> Result<f64, Vec<Issue>> {
        let rho = graph
            .medium
            .density_lb_ft3(t)
            .map_err(|_| internal("density out of range"))?;
        Ok(graph.medium.volumetric_flow(m, rho))
    };
    let mut results = BTreeMap::new();
    let mut warnings = Vec::new();

    for (c, comp) in graph.components.iter().enumerate() {
        let m = flows.component_flow[c];
        let t_in = temps.pipe_temp[comp.in_pipe];
        let t_out = temps.pipe_temp[comp.out_pipe];
        let h_in = temps.pipe_h[comp.in_pipe];
        let h_out = temps.pipe_h[comp.out_pipe];
        match comp.data {
            ComponentData::Boiler { .. } | ComponentData::Chiller { .. } => {
                let is_boiler = matches!(comp.data, ComponentData::Boiler { .. });
                let load = if is_boiler {
                    m * (h_out - h_in)
                } else {
                    m * (h_in - h_out)
                };
                let r = ComponentResult {
                    mass_flow_lb_hr: m,
                    gpm: gpm(m, t_out)?,
                    inlet_temp_f: t_in,
                    outlet_temp_f: t_out,
                    load_btu_hr: load,
                };
                let tol = 1e-9 * (m * h_in.abs().max(h_out.abs())).max(1.0);
                if load < -tol {
                    let (kind, did) = if is_boiler {
                        ("Boiler", "removes")
                    } else {
                        ("Chiller", "adds")
                    };
                    warnings.push(Issue::on_object(
                        IssueCode::SourceLoadReversed,
                        format!(
                            "{kind} {}: it {did} {:.0} BTU/hr of heat instead of doing its normal \
                             job (its return water is {:.1} F against a supply of {:.1} F). Check \
                             for another source in series with it.",
                            comp.id,
                            load.abs(),
                            t_in,
                            t_out
                        ),
                        comp.id.clone(),
                        None,
                    ));
                }
                results.insert(
                    comp.id.clone(),
                    if is_boiler {
                        ObjectResult::Boiler(r)
                    } else {
                        ObjectResult::Chiller(r)
                    },
                );
            }
            ComponentData::Coil {
                load_btu_hr,
                dt_f,
                mode,
            } => {
                results.insert(
                    comp.id.clone(),
                    ObjectResult::Coil(ComponentResult {
                        mass_flow_lb_hr: m,
                        gpm: gpm(m, t_in)?,
                        inlet_temp_f: t_in,
                        outlet_temp_f: t_out,
                        load_btu_hr,
                    }),
                );
                warnings.extend(mode_conflict_warning(graph, c, mode));
                if flows.series_governor[c].is_some() {
                    let actual = (t_in - t_out).abs();
                    if (actual - dt_f).abs() > SERIES_DT_WARNING_F {
                        warnings.push(
                            Issue::on_object(
                                IssueCode::SeriesDtAdjusted,
                                format!(
                                    "Coil {}: it shares its flow with an upstream coil, so its \
                                     actual dT is {:.2} F instead of the {} F entered.",
                                    comp.id, actual, dt_f
                                ),
                                comp.id.clone(),
                                Some("parameters.dt_f"),
                            )
                            .with_related(
                                flows.series_governor[c].map(|g| graph.components[g].id.clone()),
                            ),
                        );
                    }
                }
            }
            // The water side of an Air side coil (58.5): the same fields as a
            // Direct load coil, plus the `air_side` block from the model at
            // the converged flows. `mode_conflict` applies as it does to a
            // Direct load coil; `series_dt_adjusted` does not, because the dT
            // of an Air side coil is a result.
            ComponentData::RatedCoil { mode, .. } => {
                let Some(rated) = comp.data.rated_index().and_then(|i| graph.rated.get(i)) else {
                    return Err(internal("a rated coil has no rated load"));
                };
                let cp_w = graph
                    .medium
                    .cp_btu_lb_f(snap_to_range(graph.medium, t_in))
                    .map_err(|_| internal("water cp out of range"))?;
                let op = rated
                    .model
                    .operate(m, rated.m_a_lb_hr, cp_w, t_in, rated.t_a_in_f);
                results.insert(
                    comp.id.clone(),
                    ObjectResult::AirSideCoil(AirSideCoilResult {
                        water: ComponentResult {
                            mass_flow_lb_hr: m,
                            gpm: gpm(m, t_in)?,
                            inlet_temp_f: t_in,
                            outlet_temp_f: t_out,
                            load_btu_hr: rated.q_btu_hr,
                        },
                        air_side: AirSideResult {
                            air_mass_flow_lb_hr: rated.m_a_lb_hr,
                            air_cfm: rated.air_cfm,
                            entering_air_temp_f: rated.t_a_in_f,
                            leaving_air_temp_f: rated.t_set_f,
                            water_dt_f: (t_in - t_out).abs(),
                            effectiveness: op.effectiveness,
                            ua_btu_hr_f: op.ua_btu_hr_f,
                        },
                    }),
                );
                warnings.extend(mode_conflict_warning(graph, c, mode));
            }
            // Air kinds are built by the air solver (V2.1-T6), never here.
            ComponentData::CoilAirOutlet { .. } | ComponentData::Room { .. } => {
                return Err(internal("this component has no water result"));
            }
        }
    }

    for (j, junction) in graph.junctions.iter().enumerate() {
        let out = junction.outlets[0];
        results.insert(
            junction.id.clone(),
            ObjectResult::Junction(JunctionResult {
                mass_flow_lb_hr: flows.junction_flow[j],
                temp_f: temps.pipe_temp[out],
            }),
        );
    }
    for (p, pipe) in graph.pipes.iter().enumerate() {
        let m = flows.pipe_flow[p];
        let t = temps.pipe_temp[p];
        results.insert(
            pipe.id.clone(),
            ObjectResult::Pipe(PipeResult {
                // The directed core runs a pipe from its upstream end; `calculate`
                // maps this back to the request's a/b ends.
                direction: Direction::AToB,
                mass_flow_lb_hr: m,
                gpm: gpm(m, t)?,
                temp_f: t,
            }),
        );
    }

    if !all_finite(&results) {
        return Err(internal("a result was not a finite number"));
    }
    Ok((results, warnings))
}

fn all_finite(results: &BTreeMap<String, ObjectResult>) -> bool {
    results.values().all(|r| match r {
        ObjectResult::AirSideCoil(c) => [
            c.water.mass_flow_lb_hr,
            c.water.gpm,
            c.water.inlet_temp_f,
            c.water.outlet_temp_f,
            c.water.load_btu_hr,
            c.air_side.air_mass_flow_lb_hr,
            c.air_side.air_cfm,
            c.air_side.water_dt_f,
            c.air_side.effectiveness,
            c.air_side.ua_btu_hr_f,
        ]
        .iter()
        .all(|v| v.is_finite()),
        ObjectResult::Boiler(c) | ObjectResult::Chiller(c) | ObjectResult::Coil(c) => [
            c.mass_flow_lb_hr,
            c.gpm,
            c.inlet_temp_f,
            c.outlet_temp_f,
            c.load_btu_hr,
        ]
        .iter()
        .all(|v| v.is_finite()),
        ObjectResult::Junction(j) => j.mass_flow_lb_hr.is_finite() && j.temp_f.is_finite(),
        ObjectResult::Pipe(p) => {
            p.mass_flow_lb_hr.is_finite() && p.gpm.is_finite() && p.temp_f.is_finite()
        }
        // The water solver never produces the v3 air kinds.
        ObjectResult::Room(_) | ObjectResult::DuctJunction(_) | ObjectResult::Duct(_) => true,
    })
}
