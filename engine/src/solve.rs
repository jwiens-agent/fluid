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

use crate::flow::{self, FlowSolution};
use crate::graph::{ComponentData, ComponentIdx, Graph, PipeIdx, Vertex};
use crate::medium::Medium;
use crate::model::CoilMode;
use crate::model::v1::SystemDescription;
use crate::result::{
    CalculationResult, ComponentResult, Direction, Issue, IssueCode, JunctionResult, ObjectResult,
    PipeResult,
};
use crate::thermal::{self, ThermalSolution};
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

/// The mass flow (lb/hr) a load needs. This is the only place that knows each
/// load's flow rule. A direct-load coil needs `Q / |h(T_in) − h(T_in ∓ dT)|`;
/// a room needs `Q / |h(T_room) − h(T_in)|` (section 56); rated coils get
/// their rule in V2.1-T7.
///
/// `temperature_out_of_range` on the coil when the outlet (or the inlet)
/// would leave the medium's range.
fn required_flow(graph: &Graph, coil: ComponentIdx, t_in: f64) -> Result<f64, Issue> {
    let comp = &graph.components[coil];
    if let ComponentData::Room {
        load_btu_hr,
        setpoint_f,
        mode,
    } = comp.data
    {
        return room_flow(graph, &comp.id, load_btu_hr, setpoint_f, mode, t_in);
    }
    let ComponentData::Coil {
        load_btu_hr,
        dt_f,
        mode,
    } = comp.data
    else {
        return Err(Issue::system(
            IssueCode::InternalError,
            format!(
                "Internal error (component {} is not a coil). Please report this.",
                comp.id
            ),
        ));
    };
    let medium = graph.medium;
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
            comp.id.clone(),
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
            comp.id.clone(),
            Some("parameters"),
        ))
    }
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
    graph: &Graph,
    id: &str,
    load_btu_hr: f64,
    setpoint_f: f64,
    mode: CoilMode,
    t_in: f64,
) -> Result<f64, Issue> {
    let medium = graph.medium;
    let t_in = snap_to_range(medium, t_in);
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
        return Err(Issue::on_object(
            IssueCode::RoomDtTooSmall,
            format!(
                "Room {id}: its setpoint of {setpoint_f:.2} F is within {ROOM_MIN_DT_F} F of \
                 the supply air reaching it ({t_in:.2} F), so it would need an enormous air \
                 flow. Move the room setpoint or the leaving air temperature of the coil that \
                 feeds it at least {ROOM_MIN_DT_F} F apart."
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
        Err(Issue::on_object(
            IssueCode::InvalidParameter,
            format!(
                "Room {id}: load {load_btu_hr} BTU/hr does not give a usable air flow. Check \
                 the load and the setpoint."
            ),
            id,
            Some("parameters"),
        ))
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

fn iterate(
    graph: &Graph,
    max_iter: usize,
    warm_start: Option<&[f64]>,
) -> Result<(FlowSolution, ThermalSolution), Failure> {
    let ncomp = graph.components.len();
    let mut m = vec![0.0; ncomp];
    let mut errors = Vec::new();
    if let Some(start) = warm_start {
        // After a re-orientation the iteration continues from the coil flows
        // the orientation was solved with, so its first pass agrees with it.
        m.copy_from_slice(start);
    } else {
        for c in graph.loads() {
            let Some(t0) = seed_temperature(graph, c) else {
                return Err(internal("a coil has no upstream source").into());
            };
            match required_flow(graph, c, t0) {
                Ok(v) => m[c] = v,
                Err(e) => errors.push(e),
            }
        }
    }
    if !errors.is_empty() {
        return Err(errors.into());
    }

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
        for c in graph.loads() {
            let t_in = temps.pipe_temp[graph.components[c].in_pipe];
            match required_flow(graph, c, t_in) {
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
            return Ok((flows, temps));
        }
        m = next;
        last_change = change;
    }
    if graph.medium == Medium::Air {
        // The room with the largest change in the last pass is named; the
        // other rooms still above the tolerance are related to it.
        let worst = last_change
            .iter()
            .copied()
            .max_by(|a, b| a.1.total_cmp(&b.1))
            .map(|(c, _)| c);
        let related: Vec<String> = last_change
            .iter()
            .filter(|&&(c, rel)| Some(c) != worst && rel >= CONVERGENCE_TOLERANCE)
            .map(|&(c, _)| graph.components[c].id.clone())
            .collect();
        let issue = match worst {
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
                format!("The air calculation did not settle after {max_iter} iterations."),
            ),
        };
        return Err(vec![issue].into());
    }
    Err(vec![Issue::system(
        IssueCode::NotConverged,
        format!(
            "The calculation did not settle after {max_iter} iterations. Check for loops where \
             mixed temperatures feed back into the coil flows, and simplify the arrangement."
        ),
    )]
    .into())
}

/// Result map and warnings of a successful calculation.
type Built = (BTreeMap<String, ObjectResult>, Vec<Issue>);

/// Builds the result map (section 2.4) and the warnings (section 4.5).
fn build(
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
                if !has_match {
                    warnings.push(Issue::on_object(
                        IssueCode::ModeConflict,
                        format!(
                            "Coil {}: it is set to {needed_name} but no {needed} feeds it. Change \
                             the coil's mode or connect it to a {needed}.",
                            comp.id
                        ),
                        comp.id.clone(),
                        Some("parameters.mode"),
                    ));
                }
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
            // Air kinds are built by the air solver (V2.1-T6/T7), never here.
            ComponentData::RatedCoil { .. }
            | ComponentData::CoilAirOutlet { .. }
            | ComponentData::Room { .. } => {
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
        ObjectResult::AirSideCoil(_)
        | ObjectResult::Room(_)
        | ObjectResult::DuctJunction(_)
        | ObjectResult::Duct(_) => true,
    })
}
