//! The calculation of a version 3 drawing with Airside objects (stages 1 to 3
//! of `docs/PLAN.md` 58.1 and 58.2, V2.1-T6).
//!
//! The stages, in order:
//!
//! 1. **Across the drawings.** Unique ids over all six arrays and the right
//!    kind of object at every pipe and duct end
//!    ([`crate::drawing::cross_network_issues`]). Any issue here ends the
//!    calculation, because the two networks cannot be built from references
//!    that name the wrong kind of object.
//! 2. **Structure of both networks.** The water network (boilers, chillers
//!    and every coil, an Air side coil as a rated coil) and the air network
//!    (Air side coil air outlets, rooms, duct junctions and ducts) each go
//!    through [`crate::orient::analyze_network`], and the Air side coil inputs
//!    are checked, so a drawing with problems in both views reports them
//!    together.
//! 3. **The air solve.** Orient → validate → iterate, with the same
//!    [`crate::flow::solve_flows`] and [`crate::thermal::solve_thermal`] as
//!    the water network (through [`crate::solve`]'s outer iteration), with
//!    `Medium::Air`. Rooms are loads; each Air side coil is a source whose
//!    outlet is its leaving-air setpoint. Afterwards each Air side coil's
//!    setpoint is checked against its entering air.
//!
//! The water stage that couples the coils to the air solve (58.3) is
//! V2.1-T7. Until then [`calculate`] ends a drawing whose air solve succeeded
//! with the interim `invalid_parameter` on each Air side coil.

use std::collections::{BTreeMap, BTreeSet};

use crate::drawing::{self, AirflowMode, CoilParams, Drawing};
use crate::flow::FlowSolution;
use crate::graph::{ComponentData, ComponentIdx, Graph};
use crate::medium::Medium;
use crate::model::{CoilMode, Port};
use crate::net::{AirNetwork, NetComponent, NetEnd, NetJunction, NetLink, Network};
use crate::orient::{self, Topology};
use crate::result::{
    CalculationResult, Direction, DuctJunctionResult, DuctResult, Issue, IssueCode, ObjectResult,
    RoomResult,
};
use crate::solve::{self, Iterated};
use crate::stage4::{self, Pass};
use crate::thermal::ThermalSolution;
use crate::validate;

/// What the air solve found out about one Air side coil's air side. The
/// water side and the coil model are V2.1-T7.
#[derive(Debug, Clone, PartialEq)]
pub struct CoilAir {
    /// Air mass flow through the coil, lb/hr.
    pub air_mass_flow_lb_hr: f64,
    /// Air volume flow at the entering air temperature, CFM.
    pub air_cfm: f64,
    /// Entering air temperature (the mixed return air), F.
    pub entering_air_temp_f: f64,
    /// Leaving air temperature (the setpoint), F.
    pub leaving_air_temp_f: f64,
    /// Heat the coil moves, BTU/hr (positive): `m · cp · |T_in − T_set|`.
    pub load_btu_hr: f64,
}

/// A successful air solve.
#[derive(Debug, Clone, PartialEq)]
pub struct AirSolution {
    /// Results of every room, duct junction and duct, by id.
    pub results: BTreeMap<String, ObjectResult>,
    /// The air side of every Air side coil, by id.
    pub coils: BTreeMap<String, CoilAir>,
    /// The air warnings (`room_setpoint_missed`, 67.2.6), in room-id order.
    pub warnings: Vec<Issue>,
}

/// Calculates a version 3 drawing that has Airside objects, with a
/// `version: 3` envelope.
///
/// Any structural or air error is returned as `invalid`. A drawing whose air
/// solve succeeds is also `invalid` for now: each Air side coil gets the
/// interim `invalid_parameter` (V2.1-T7 replaces it with the coupled water
/// solve), and there are no numbers.
pub fn calculate(d: &Drawing) -> CalculationResult {
    calculate_with_max_iter(d, solve::MAX_ITERATIONS)
}

/// [`calculate`] with the outer-iteration limit exposed, so tests can force
/// `not_converged`.
#[doc(hidden)]
pub fn calculate_with_max_iter(d: &Drawing, max_iter: usize) -> CalculationResult {
    let issues = match solve_air_with_max_iter(d, max_iter) {
        Ok(_) => drawing::interim_coil_issues(d),
        Err(issues) => issues,
    };
    CalculationResult::invalid(issues, Vec::new()).with_version(3)
}

/// Stages 1 to 3 on a drawing: the structure of both networks, then the air
/// solve. Returns the room, duct junction and duct results and the air side
/// of every Air side coil, or every issue found.
pub fn solve_air(d: &Drawing) -> Result<AirSolution, Vec<Issue>> {
    solve_air_with_max_iter(d, solve::MAX_ITERATIONS)
}

/// [`solve_air`] with the outer-iteration limit exposed.
#[doc(hidden)]
pub fn solve_air_with_max_iter(d: &Drawing, max_iter: usize) -> Result<AirSolution, Vec<Issue>> {
    // Stage 1: across the drawings.
    let across = drawing::cross_network_issues(d);
    if !across.is_empty() {
        return Err(across);
    }

    // Stage 2: the structure of both networks, and the coil inputs.
    let mut issues = drawing::air_side_input_issues(d);
    if !(d.components.is_empty() && d.nodes.is_empty() && d.pipes.is_empty())
        && let Err(water) =
            orient::analyze_network(Network::water_structure_from_drawing(d), Vec::new())
    {
        issues.extend(water);
    }
    let AirNetwork { net, unfed_coils } = Network::air_from_drawing(d);
    issues.extend(unfed_coils.iter().map(|id| no_air_flow_unfed(id)));
    let topo = if net.components.is_empty() && net.junctions.is_empty() && net.links.is_empty() {
        None
    } else {
        match orient::analyze_network(net, Vec::new()) {
            Ok(topo) => Some(topo),
            Err(air) => {
                issues.extend(air);
                None
            }
        }
    };
    if !issues.is_empty() {
        return Err(issues);
    }
    let Some(topo) = topo else {
        return Ok(AirSolution {
            results: BTreeMap::new(),
            coils: BTreeMap::new(),
            warnings: Vec::new(),
        });
    };

    // Stage 3: the air solve.
    let solved =
        solve_network(&topo, max_iter).map_err(|issues| map_air_flow_issues(&topo, issues))?;
    let solution = build_solution(&solved)?;
    check_coil_setpoints(d, &solution)?;
    Ok(solution)
}

// ---------------------------------------------------------------------------
// Orient, validate and iterate on a network (the same code as the water solve).
// ---------------------------------------------------------------------------

/// The directed graph, the flows and the temperatures of a solved network.
struct SolvedNetwork {
    graph: Graph,
    flows: FlowSolution,
    temps: ThermalSolution,
    /// For every link of the topology's network (document order): the end the
    /// air enters at, `0` = `a`, `1` = `b`.
    upstream: Vec<usize>,
    /// Link id → index in the topology's network.
    link_index: BTreeMap<String, usize>,
}

/// Orients every duct, validates the directed network and runs the outer
/// iteration, re-orienting when a pass needs a duct to run backwards. The loop
/// is `stage4::run`, shared with the water solve (`lib.rs`,
/// `calculate_traced`), which calls the stage-3 `orient(&coil_flow, judge)`
/// itself; this is the air side's pass.
fn solve_network(topo: &Topology, max_iter: usize) -> Result<SolvedNetwork, Vec<Issue>> {
    let net = topo.network();
    let mut order: Vec<ComponentIdx> = (0..net.components.len()).collect();
    order.sort_by(|&a, &b| net.components[a].id.cmp(&net.components[b].id));
    let not_converged = Issue::system(
        IssueCode::NotConverged,
        "The flow directions did not settle: the air balance keeps changing which way some \
         ducts run. Check cross-connections between duct junctions that carry almost no flow, \
         and simplify the arrangement.",
    );
    let (outcome, _) = stage4::run(topo, &order, not_converged, |o, warm_start| {
        let directed = directed_network_reversed(net, &o.upstream, &o.reversed, &order);
        let graph = match validate::validate_network(&directed) {
            Ok(graph) => graph,
            Err(issues) => return Pass::Fatal(internal_error(&issues)),
        };
        match solve::iterate_or_reverse(&graph, max_iter, warm_start) {
            Iterated::Done(flows, temps) => Pass::Done {
                load_flow: stage4::load_flows(&graph, &flows.component_flow),
                value: (graph, flows, temps),
            },
            Iterated::Failed(issues) => Pass::Failed(issues),
            Iterated::Reversed {
                issues: _,
                coil_flow,
            } => Pass::Reversed {
                load_flow: coil_flow,
            },
        }
    });
    let ((graph, flows, temps), oriented) = outcome?;
    Ok(SolvedNetwork {
        graph,
        flows,
        temps,
        upstream: oriented.upstream,
        link_index: net
            .links
            .iter()
            .enumerate()
            .map(|(i, l)| (l.id.clone(), i))
            .collect(),
    })
}

fn internal_error(issues: &[Issue]) -> Vec<Issue> {
    let first = issues.first().map_or("none", |i| i.message.as_str());
    vec![Issue::system(
        IssueCode::InternalError,
        format!(
            "Internal error (the oriented air system failed validation: {first}). \
             Please report this."
        ),
    )]
}

/// [`directed_network_reversed`] with no stream reversed.
#[cfg(test)]
fn directed_network(net: &Network, upstream: &[usize], comp_order: &[ComponentIdx]) -> Network {
    directed_network_reversed(
        net,
        upstream,
        &vec![false; net.components.len()],
        comp_order,
    )
}

/// The directed form the core solver consumes: components, junctions and
/// links in id order (so the result cannot depend on the order of the
/// records), each link running from its upstream end to the other. A component
/// of a reversed sensed stream (`reversed[c]`, by position in `net`) has its
/// `in` and `out` ports swapped wherever a link meets it (67.10.11).
fn directed_network_reversed(
    net: &Network,
    upstream: &[usize],
    reversed: &[bool],
    comp_order: &[ComponentIdx],
) -> Network {
    let reversed_ids: BTreeSet<&str> = net
        .components
        .iter()
        .zip(reversed)
        .filter(|&(_, &r)| r)
        .map(|(c, _)| c.id.as_str())
        .collect();
    let mut junction_order: Vec<usize> = (0..net.junctions.len()).collect();
    junction_order.sort_by(|&a, &b| net.junctions[a].id.cmp(&net.junctions[b].id));
    let mut link_order: Vec<usize> = (0..net.links.len()).collect();
    link_order.sort_by(|&a, &b| net.links[a].id.cmp(&net.links[b].id));
    let end = |e: &Option<NetEnd>| {
        let mut end = e.clone().unwrap_or(NetEnd {
            id: String::new(),
            port: None,
        });
        if reversed_ids.contains(end.id.as_str()) {
            end.port = end.port.map(|p| match p {
                Port::In => Port::Out,
                Port::Out => Port::In,
            });
        }
        end
    };
    Network {
        medium: net.medium,
        components: comp_order
            .iter()
            .map(|&c| NetComponent {
                id: net.components[c].id.clone(),
                data: net.components[c].data,
            })
            .collect(),
        junctions: junction_order
            .iter()
            .map(|&j| NetJunction {
                id: net.junctions[j].id.clone(),
            })
            .collect(),
        links: link_order
            .iter()
            .map(|&i| {
                let l = &net.links[i];
                let (a, b) = (end(&l.a), end(&l.b));
                let (from, to) = if upstream[i] == 0 { (a, b) } else { (b, a) };
                NetLink {
                    id: l.id.clone(),
                    a: Some(from),
                    b: Some(to),
                }
            })
            .collect(),
    }
}

// ---------------------------------------------------------------------------
// Results.
// ---------------------------------------------------------------------------

fn internal(message: &str) -> Vec<Issue> {
    vec![Issue::system(
        IssueCode::InternalError,
        format!("Internal error ({message}). Please report this."),
    )]
}

fn build_solution(s: &SolvedNetwork) -> Result<AirSolution, Vec<Issue>> {
    let g = &s.graph;
    let governors = crate::flow::series_governors(g)?;
    let medium = Medium::Air;
    let cfm = |m: f64, t: f64| -> Result<f64, Vec<Issue>> {
        let rho = medium
            .density_lb_ft3(t)
            .map_err(|_| internal("air density out of range"))?;
        Ok(medium.volumetric_flow(m, rho))
    };
    let mut results = BTreeMap::new();
    let mut coils = BTreeMap::new();
    let mut warnings: Vec<Issue> = Vec::new();
    for (c, comp) in g.components.iter().enumerate() {
        let m = s.flows.component_flow[c];
        let t_in = s.temps.pipe_temp[comp.in_pipe];
        let t_out = s.temps.pipe_temp[comp.out_pipe];
        match comp.data {
            ComponentData::Room {
                load_btu_hr,
                setpoint_f,
                mode,
                airflow_mode,
                airflow_cfm,
            } => {
                let room_cfm = cfm(m, t_in)?;
                if let Some(w) = setpoint_warning(
                    &comp.id,
                    airflow_mode,
                    airflow_cfm,
                    (setpoint_f, mode),
                    (t_in, t_out),
                    room_cfm,
                    governors[c].map(|gv| g.components[gv].id.as_str()),
                ) {
                    // A follower names the load that sets its flow (67.2.6).
                    warnings.push(match governors[c] {
                        Some(gv) if airflow_mode == AirflowMode::Calculated => {
                            w.with_related([g.components[gv].id.clone()])
                        }
                        _ => w,
                    });
                }
                results.insert(
                    comp.id.clone(),
                    ObjectResult::Room(RoomResult {
                        mass_flow_lb_hr: m,
                        // At the supply temperature (R21.5).
                        cfm: room_cfm,
                        supply_temp_f: t_in,
                        return_temp_f: t_out,
                        load_btu_hr,
                        airflow_mode,
                    }),
                );
            }
            ComponentData::CoilAirOutlet { .. } => {
                let h = |t: f64| {
                    medium
                        .enthalpy_btu_lb(t)
                        .map_err(|_| internal("air enthalpy out of range"))
                };
                coils.insert(
                    comp.id.clone(),
                    CoilAir {
                        air_mass_flow_lb_hr: m,
                        air_cfm: cfm(m, t_in)?,
                        entering_air_temp_f: t_in,
                        leaving_air_temp_f: t_out,
                        load_btu_hr: (m * (h(t_in)? - h(t_out)?)).abs(),
                    },
                );
            }
            _ => {
                return Err(internal(
                    "an air network holds only rooms and coil air outlets",
                ));
            }
        }
    }
    for (j, junction) in g.junctions.iter().enumerate() {
        results.insert(
            junction.id.clone(),
            ObjectResult::DuctJunction(DuctJunctionResult {
                mass_flow_lb_hr: s.flows.junction_flow[j],
                temp_f: s.temps.pipe_temp[junction.outlets[0]],
            }),
        );
    }
    for (p, pipe) in g.pipes.iter().enumerate() {
        let (m, t) = (s.flows.pipe_flow[p], s.temps.pipe_temp[p]);
        let original = s.link_index[&pipe.id];
        results.insert(
            pipe.id.clone(),
            ObjectResult::Duct(DuctResult {
                direction: if s.upstream[original] == 0 {
                    Direction::AToB
                } else {
                    Direction::BToA
                },
                mass_flow_lb_hr: m,
                cfm: cfm(m, t)?,
                temp_f: t,
            }),
        );
    }
    // The graph's components are in id order; the warnings follow room-id
    // order whatever the record order was.
    warnings.sort_by(|a, b| a.object_id.cmp(&b.object_id));
    Ok(AirSolution {
        results,
        coils,
        warnings,
    })
}

/// The `room_setpoint_missed` warning of any room whose resulting temperature
/// misses its setpoint by more than 0.5 F (67.2.6, amended by 67.10 L51). The
/// rule has no mode condition; only the wording of the lead follows the room's
/// own mode. `governor` is the id of the load that sets the room's flow when
/// the room only follows it (rooms in series).
fn setpoint_warning(
    id: &str,
    airflow_mode: AirflowMode,
    airflow_cfm: Option<f64>,
    (setpoint_f, mode): (f64, CoilMode),
    (t_in, t_ret): (f64, f64),
    room_cfm: f64,
    governor: Option<&str>,
) -> Option<Issue> {
    if (t_ret - setpoint_f).abs() <= solve::ROOM_SETPOINT_WARNING_F + solve::ROOM_AIRFLOW_ROUND_OFF
    {
        return None;
    }
    let (lead, field, its_airflow) = match (airflow_mode, governor) {
        (AirflowMode::User, _) => (
            format!(
                "Room {id}: with its airflow of {:.1} CFM it reaches {t_ret:.1} F, ",
                airflow_cfm.unwrap_or(room_cfm)
            ),
            "parameters.airflow_cfm",
            "its airflow",
        ),
        (AirflowMode::Transfer, _) => (
            format!(
                "Room {id}: in Transfer mode it takes {room_cfm:.1} CFM from its duct stream \
                 and reaches {t_ret:.1} F, "
            ),
            "parameters.airflow_mode",
            "the airflow of its duct stream",
        ),
        (AirflowMode::Calculated, Some(g)) => (
            format!(
                "Room {id}: it carries {room_cfm:.1} CFM, the flow Room {g} sets, and reaches \
                 {t_ret:.1} F, "
            ),
            "parameters.airflow_mode",
            "the airflow of its duct stream",
        ),
        (AirflowMode::Calculated, None) => (
            format!("Room {id}: it sets the flow of its duct stream and reaches {t_ret:.1} F, "),
            "parameters.airflow_mode",
            "the airflow of its duct stream",
        ),
    };
    let above = t_ret > setpoint_f;
    let fix = match (mode, above) {
        (CoilMode::Cooling, true) if t_in < setpoint_f => format!(
            "To reach the setpoint, raise {its_airflow} or lower the supply air temperature."
        ),
        (CoilMode::Cooling, true) => format!(
            "The supply air reaching it is already {t_in:.1} F, so lower the supply air \
             temperature below the setpoint."
        ),
        (CoilMode::Cooling, false) => format!(
            "To reach the setpoint, lower {its_airflow} or raise the supply air temperature."
        ),
        (CoilMode::Heating, false) if t_in > setpoint_f => format!(
            "To reach the setpoint, raise {its_airflow} or raise the supply air temperature."
        ),
        (CoilMode::Heating, false) => format!(
            "The supply air reaching it is already {t_in:.1} F, so raise the supply air \
             temperature above the setpoint."
        ),
        (CoilMode::Heating, true) => format!(
            "To reach the setpoint, lower {its_airflow} or lower the supply air temperature."
        ),
    };
    Some(Issue::on_object(
        IssueCode::RoomSetpointMissed,
        format!("{lead}not its {setpoint_f:.1} F setpoint. {fix}"),
        id,
        Some(field),
    ))
}

/// After the air solve: heating needs the leaving air temperature above the
/// entering air, and cooling below it (`setpoint_wrong_side` on the coil,
/// field `parameters.leaving_air_temp_f`, 58.2).
fn check_coil_setpoints(d: &Drawing, solution: &AirSolution) -> Result<(), Vec<Issue>> {
    let mut issues = Vec::new();
    for c in &d.components {
        let drawing::Component::Coil(k) = c else {
            continue;
        };
        let CoilParams::AirSide(a) = &k.parameters else {
            continue;
        };
        let Some(air) = solution.coils.get(&k.id) else {
            continue;
        };
        let (t_in, t_set) = (air.entering_air_temp_f, a.leaving_air_temp_f);
        let (wrong, name, fix) = match a.mode {
            CoilMode::Heating => (
                t_set <= t_in,
                "heating",
                "Raise the leaving air temperature above the entering air temperature, or set \
                 the coil to cooling.",
            ),
            CoilMode::Cooling => (
                t_set >= t_in,
                "cooling",
                "Lower the leaving air temperature below the entering air temperature, or set \
                 the coil to heating.",
            ),
        };
        if wrong {
            issues.push(Issue::on_object(
                IssueCode::SetpointWrongSide,
                format!(
                    "Coil {}: it is set to {name} with a leaving air temperature of {t_set:.1} F, \
                     but the air entering it is already {t_in:.1} F. {fix}",
                    k.id
                ),
                &k.id,
                Some("parameters.leaving_air_temp_f"),
            ));
        }
    }
    if issues.is_empty() {
        Ok(())
    } else {
        Err(issues)
    }
}

// ---------------------------------------------------------------------------
// Error mapping (58.2).
// ---------------------------------------------------------------------------

/// An Air side coil that no duct touches: one `coil_no_air_flow`, not two
/// `port_unconnected`.
fn no_air_flow_unfed(id: &str) -> Issue {
    Issue::on_object(
        IssueCode::CoilNoAirFlow,
        format!(
            "Coil {id}: no air flows through it, because no duct is connected to its air ports. \
             Connect a duct from its `out` port to a room, and a duct from the room back to its \
             `in` port."
        ),
        id,
        None,
    )
}

/// A `flow_undetermined` or `zero_flow` stream that passes through an Air side
/// coil and no room is replaced by one `coil_no_air_flow` on that coil, with
/// the ducts of the stream as `related_ids`. Every other issue is kept.
///
/// First, 67.2.9: a `flow_undetermined` on a duct whose stream has Transfer
/// rooms is replaced by one `flow_undetermined` on each Transfer room of that
/// stream, and then every other `flow_undetermined` of the list is dropped
/// (they are the same open split seen from the other side).
fn map_air_flow_issues(topo: &Topology, issues: Vec<Issue>) -> Vec<Issue> {
    let net = topo.network();
    let stream_of = |issue: &Issue| {
        issue
            .object_id
            .as_deref()
            .and_then(|id| topo.stream_of_link(id))
    };
    let transfer_rooms = |comps: &[ComponentIdx]| -> Vec<ComponentIdx> {
        let mut rooms: Vec<ComponentIdx> = comps
            .iter()
            .copied()
            .filter(|&c| net.components[c].data.is_pass_through())
            .collect();
        rooms.sort_by(|&a, &b| net.components[a].id.cmp(&net.components[b].id));
        rooms
    };
    let replaced = issues.iter().any(|i| {
        i.code == IssueCode::FlowUndetermined
            && stream_of(i).is_some_and(|(_, comps)| !transfer_rooms(&comps).is_empty())
    });
    if replaced {
        let mut out = Vec::with_capacity(issues.len());
        let mut reported: BTreeSet<ComponentIdx> = BTreeSet::new();
        for issue in issues {
            if issue.code != IssueCode::FlowUndetermined {
                out.push(issue);
                continue;
            }
            let Some((ducts, comps)) = stream_of(&issue) else {
                continue;
            };
            for r in transfer_rooms(&comps) {
                if reported.insert(r) {
                    let id = net.components[r].id.as_str();
                    out.push(
                        Issue::on_object(
                            IssueCode::FlowUndetermined,
                            format!(
                                "Room {id}: it is in Transfer mode, so it takes the air of its \
                                 duct stream, but no room in Calculated or User airflow mode \
                                 sets the flow of that stream. Set this room, or another room \
                                 in series with it, to Calculated or User airflow."
                            ),
                            id,
                            Some("parameters.airflow_mode"),
                        )
                        .with_related(ducts.clone()),
                    );
                }
            }
        }
        return out;
    }
    let mut out = Vec::with_capacity(issues.len());
    let mut reported: BTreeSet<String> = BTreeSet::new();
    for issue in issues {
        let stream = match issue.code {
            IssueCode::FlowUndetermined | IssueCode::ZeroFlow => issue
                .object_id
                .as_deref()
                .and_then(|id| topo.stream_of_link(id)),
            _ => None,
        };
        let Some((ducts, comps)) = stream else {
            out.push(issue);
            continue;
        };
        let has_room = comps
            .iter()
            .any(|&c| matches!(net.components[c].data, ComponentData::Room { .. }));
        let outlets: Vec<&str> = comps
            .iter()
            .filter(|&&c| matches!(net.components[c].data, ComponentData::CoilAirOutlet { .. }))
            .map(|&c| net.components[c].id.as_str())
            .collect();
        if has_room || outlets.is_empty() {
            out.push(issue);
            continue;
        }
        for id in outlets {
            if reported.insert(id.to_owned()) {
                out.push(
                    Issue::on_object(
                        IssueCode::CoilNoAirFlow,
                        format!(
                            "Coil {id}: no air flows through it, because no room is on its air \
                             loop. Connect a room between its `out` and `in` ports with ducts."
                        ),
                        id,
                        None,
                    )
                    .with_related(ducts.clone()),
                );
            }
        }
    }
    out
}

#[cfg(test)]
mod proxy_tests {
    //! V2.1-T17, criterion 6: stage 3's orientation proxies are the seed
    //! step's flows, bit for bit (`docs/PLAN.md` 67.10.10).
    use std::fs;
    use std::path::Path;

    use super::*;
    use crate::drawing::parse_drawing;

    fn example(dir: &str, name: &str) -> String {
        let path = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../schema/examples")
            .join(dir)
            .join(name);
        fs::read_to_string(&path).unwrap_or_else(|e| panic!("{}: {e}", path.display()))
    }

    fn water_net(json: &str) -> Network {
        Network::water_from_v2(&crate::parse_system(json).unwrap())
    }

    fn air_net(name: &str) -> Network {
        let d = parse_drawing(&example("v3/valid", name)).unwrap();
        Network::air_from_drawing(&d).net
    }

    /// The air drawing `name` with the duct `D2` renamed `D0`.
    fn air_net_d2_renamed(name: &str) -> Network {
        let mut v: serde_json::Value = serde_json::from_str(&example("v3/valid", name)).unwrap();
        let ducts = v["ducts"].as_array_mut().unwrap();
        let d2 = ducts.iter_mut().find(|d| d["id"] == "D2").unwrap();
        d2["id"] = serde_json::json!("D0");
        let d = parse_drawing(&v.to_string()).unwrap();
        Network::air_from_drawing(&d).net
    }

    /// Example R of `docs/PLAN.md` 15.2 as a version 2 document, with C3 set
    /// to `q3` BTU/hr at `dt3` F.
    fn example_r(q3: f64, dt3: f64) -> String {
        let comp = |id: &str, q: f64, dt: f64| {
            format!(
                r#"{{"id":"{id}","type":"coil","position":{{"x":0,"y":0}},
                "parameters":{{"load_btu_hr":{q},"dt_f":{dt},"mode":"heating"}}}}"#
            )
        };
        let node = |id: &str| format!(r#"{{"id":"{id}","position":{{"x":0,"y":0}}}}"#);
        let pipe = |id: &str, a: &str, b: &str| {
            let end = |s: &str| match s.split_once('.') {
                Some((i, p)) => format!(r#"{{"id":"{i}","port":"{p}"}}"#),
                None => format!(r#"{{"id":"{s}"}}"#),
            };
            format!(
                r#"{{"id":"{id}","a":{},"b":{},"route":[{{"x":0,"y":0}},{{"x":1,"y":0}}]}}"#,
                end(a),
                end(b)
            )
        };
        let components = [
            r#"{"id":"B1","type":"boiler","position":{"x":0,"y":0},"parameters":{"supply_temp_f":180}}"#
                .to_owned(),
            comp("C1", 60000.0, 20.0),
            comp("C2", 40000.0, 20.0),
            comp("C3", q3, dt3),
        ];
        let nodes = [node("Ja"), node("Jb"), node("Jr")];
        let pipes = [
            pipe("P1", "B1.out", "Ja"),
            pipe("P2", "Ja", "C1.in"),
            pipe("P3", "C1.out", "Jr"),
            pipe("P4", "Ja", "C2.in"),
            pipe("P5", "C2.out", "Jb"),
            pipe("P6", "Jb", "C3.in"),
            pipe("P7", "C3.out", "Jr"),
            pipe("P8", "Jr", "B1.in"),
            pipe("X", "Ja", "Jb"),
        ];
        format!(
            r#"{{"version":2,"components":[{}],"nodes":[{}],"pipes":[{}]}}"#,
            components.join(","),
            nodes.join(","),
            pipes.join(",")
        )
    }

    /// The directions stage 3 gives `net` from its own proxies.
    fn upstream_of(net: &Network) -> Vec<usize> {
        let topo = orient::analyze_network(net.clone(), Vec::new()).unwrap();
        let proxy = topo.proxy_flows().unwrap();
        topo.orient(&proxy, false).unwrap()
    }

    /// Asserts that every proxy of `net` equals, bit for bit, the flow the
    /// seed step gives the same load on the graph oriented by `upstream`.
    /// Returns how many loads were compared.
    fn assert_proxies_are_seed_flows(what: &str, net: &Network, upstream: &[usize]) -> usize {
        let topo = orient::analyze_network(net.clone(), Vec::new()).unwrap();
        let proxy = topo.proxy_flows().unwrap();
        let mut order: Vec<ComponentIdx> = (0..net.components.len()).collect();
        order.sort_by(|&a, &b| net.components[a].id.cmp(&net.components[b].id));
        let directed = directed_network(net, upstream, &order);
        let graph = validate::validate_network(&directed).unwrap();
        let seed = solve::seed_step(&graph).unwrap();
        let mut compared = 0;
        for (s, &c) in order.iter().enumerate() {
            if proxy[c] != 0.0 {
                assert_eq!(
                    proxy[c].to_bits(),
                    seed[s].to_bits(),
                    "{what}: {} proxy {} vs seed {}",
                    net.components[c].id,
                    proxy[c],
                    seed[s]
                );
                compared += 1;
            }
        }
        assert!(compared > 0, "{what}: nothing was compared");
        compared
    }

    #[test]
    fn every_stage_3_proxy_is_the_seed_steps_flow_bit_for_bit() {
        let r = water_net(&example_r(80000.0, 40.0));
        let r_up = upstream_of(&r);
        assert_eq!(assert_proxies_are_seed_flows("R", &r, &r_up), 3);

        // R0 has no orientation of its own (its proxies cancel), so it is
        // compared on R's directions: same drawing, one load changed.
        let r0 = water_net(&example_r(40000.0, 20.0));
        assert_eq!(assert_proxies_are_seed_flows("R0", &r0, &r_up), 3);

        for name in [
            "rc-v16-transfer-branch-forward.json",
            "rc-v20-equal-room-loads.json",
        ] {
            let net = air_net(name);
            let up = upstream_of(&net);
            // R1, R2 and C1's air outlet is a source: two loads.
            assert_eq!(assert_proxies_are_seed_flows(name, &net, &up), 2);
        }

        let ac5 = water_net(&example("v2/valid", "ac5-parallel-coils.json"));
        let up = upstream_of(&ac5);
        assert!(assert_proxies_are_seed_flows("ac5-parallel-coils", &ac5, &up) >= 2);
    }

    #[test]
    fn a_ring_with_a_lead_in_gives_the_seed_flow_whatever_a_duct_is_called() {
        // Stage 3 takes the governor and the lead-in of a ring from the same
        // start as stage 4, so renaming D2 to D0 changes nothing (R19.4).
        for name in [
            "rc-v10-transfer-lead-in.json",
            "rc-v8-series-calculated-match.json",
        ] {
            let named = air_net(name);
            let renamed = air_net_d2_renamed(name);
            let n = assert_proxies_are_seed_flows(name, &named, &upstream_of(&named));
            let r = assert_proxies_are_seed_flows(
                &format!("{name} (D2 -> D0)"),
                &renamed,
                &upstream_of(&renamed),
            );
            assert_eq!(n, r, "{name}");
        }
    }

    #[test]
    fn a_transfer_room_and_a_source_have_no_proxy() {
        let net = air_net("rc-v20-equal-room-loads.json");
        let topo = orient::analyze_network(net.clone(), Vec::new()).unwrap();
        let proxy = topo.proxy_flows().unwrap();
        for (c, comp) in net.components.iter().enumerate() {
            if !comp.data.is_load() {
                assert_eq!(proxy[c], 0.0, "{}", comp.id);
            }
        }
    }
}
