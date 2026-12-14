//! Temperature solve: a linear system in pipe enthalpies, with the sources
//! breaking the cycle (section 4.3 of `docs/PLAN.md`).
//!
//! Given every pipe's mass flow, there is one unknown per pipe: the specific
//! enthalpy `h_p` (BTU/lb) of the water leaving the pipe's `from` object. One
//! equation per pipe, by what the pipe leaves:
//!
//! | pipe leaves      | equation                                                |
//! |------------------|---------------------------------------------------------|
//! | boiler / chiller | `h_p = h(T_supply)` (the source fixes its outlet)       |
//! | heating coil     | `h_p = h_in − Q/m` (Q: the load, or a rated coil's air side) |
//! | cooling coil     | `h_p = h_in + Q/m`                                      |
//! | junction         | `h_p = Σ (m_i / M) · h_i` over its inlet pipes, `M = Σ m_i` |
//!
//! The junction row is the plan's `M·h_p − Σ m_i·h_i = 0` divided by `M`, so
//! every matrix entry has magnitude at most 1 and [`crate::linalg`]'s
//! 1e-9 pivot threshold applies unscaled, whatever the flow magnitudes are
//! (architect decision on PR #10). Validation guarantees every object is
//! reachable from a source and the flow solve guarantees positive flows, so
//! the matrix is non-singular (an absorbing Markov chain). A singular matrix
//! is therefore reported as `internal_error`.
//!
//! Properties come only from the graph's [`crate::medium::Medium`].

use crate::flow::FlowSolution;
use crate::graph::{Duty, Graph, Vertex};
use crate::linalg;
use crate::medium::Medium;
use crate::net::{fluid_word, junction_word, link_word};
use crate::result::{Issue, IssueCode};
use crate::solve::{RatedState, load_ref, rated_state};

/// Enthalpies that miss the 32/250 F limits by no more than this (BTU/lb) are
/// round-off from the linear solve, and are clamped to the limit.
const H_ROUND_OFF: f64 = 1e-7;

/// Solved enthalpy and temperature of the water in every pipe.
#[derive(Debug, Clone, PartialEq)]
pub struct ThermalSolution {
    /// Specific enthalpy in each pipe (by pipe index), BTU/lb.
    pub pipe_h: Vec<f64>,
    /// Temperature in each pipe (by pipe index), F.
    pub pipe_temp: Vec<f64>,
}

fn internal(message: &str) -> Vec<Issue> {
    vec![Issue::system(
        IssueCode::InternalError,
        format!("Internal error in the temperature solve ({message}). Please report this."),
    )]
}

/// Solves the temperature of every pipe for the given flows.
///
/// Returns every issue found instead of a partial answer:
/// `temperature_out_of_range` on the object that produces an out-of-range
/// temperature, or `internal_error` if the system is singular or a source
/// supply temperature is not valid (neither can happen for validated input).
pub fn solve_thermal(graph: &Graph, flow: &FlowSolution) -> Result<ThermalSolution, Vec<Issue>> {
    let mut duty: Vec<Option<f64>> = vec![None; graph.components.len()];
    let mut pipe_h = solve_enthalpies(graph, flow, &duty)?;
    // A rated coil that cannot reach its setpoint in this pass gives the heat
    // it can actually give at its maximum flow, so a saturated pass never
    // invents a temperature; the error itself comes at convergence
    // (`docs/PLAN.md` 58.3, L16).
    if !graph.rated.is_empty() {
        for _ in 0..RATED_DUTY_PASSES {
            let mut changed = false;
            for c in graph.loads() {
                let Some(t_in) = coil_inlet_temp(graph, c, &pipe_h) else {
                    continue;
                };
                let next = saturated_duty(graph, c, t_in, flow.component_flow[c]);
                let same = match (duty[c], next) {
                    (None, None) => true,
                    (Some(a), Some(b)) => (a - b).abs() <= 1e-12 * a.abs().max(b.abs()).max(1.0),
                    _ => false,
                };
                if !same {
                    duty[c] = next;
                    changed = true;
                }
            }
            if !changed {
                break;
            }
            pipe_h = solve_enthalpies(graph, flow, &duty)?;
        }
    }
    finish(graph, pipe_h)
}

/// The linear enthalpy solve, with no range check. `duty` overrides the heat a
/// load puts into its stream (`None`: the load's own heat).
fn solve_enthalpies(
    graph: &Graph,
    flow: &FlowSolution,
    duty: &[Option<f64>],
) -> Result<Vec<f64>, Vec<Issue>> {
    let n = graph.pipes.len();
    if flow.pipe_flow.len() != n || flow.component_flow.len() != graph.components.len() {
        return Err(internal("flow solution does not match the graph"));
    }
    let mut a = vec![vec![0.0; n]; n];
    let mut b = vec![0.0; n];
    for (p, pipe) in graph.pipes.iter().enumerate() {
        a[p][p] = 1.0;
        match pipe.from {
            Vertex::Component(c) => {
                let comp = &graph.components[c];
                if let Some(t) = comp.data.source_temp_f() {
                    b[p] = graph
                        .medium
                        .enthalpy_btu_lb(t)
                        .map_err(|_| internal("source supply temperature out of range"))?;
                } else if let Some(load_btu_hr) = match duty[c] {
                    // A saturated rated coil gives a magnitude; its duty is the sign.
                    Some(q) if graph.duty(c) == Some(Duty::Heating) => Some(-q),
                    Some(q) => Some(q),
                    None => graph.heat_load_btu_hr(c),
                } {
                    let m = flow.component_flow[c];
                    if !(m.is_finite() && m > 0.0) {
                        return Err(internal("non-positive coil flow"));
                    }
                    a[p][comp.in_pipe] -= 1.0;
                    b[p] = load_btu_hr / m;
                } else {
                    return Err(internal("a load without a heat input"));
                }
            }
            Vertex::Junction(j) => {
                let inlets = &graph.junctions[j].inlets;
                let total: f64 = inlets.iter().map(|&i| flow.pipe_flow[i]).sum();
                if !(total.is_finite() && total > 0.0) {
                    return Err(internal("non-positive junction flow"));
                }
                for &i in inlets {
                    a[p][i] -= flow.pipe_flow[i] / total;
                }
            }
        }
    }

    linalg::solve_unique(&a, &b).map_err(|_| internal("singular system"))
}

/// Most passes of the saturated-duty fixed point (it settles in two or three).
const RATED_DUTY_PASSES: usize = 50;

/// The temperature of the water entering the load `c`, clamped to the
/// medium's range, for a rated coil; `None` for every other load.
fn coil_inlet_temp(graph: &Graph, c: usize, pipe_h: &[f64]) -> Option<f64> {
    graph.components[c].data.rated_index()?;
    let medium = graph.medium;
    let h = pipe_h[graph.components[c].in_pipe];
    let (lo, hi) = (medium.t_min_f(), medium.t_max_f());
    let h = h.clamp(
        medium.enthalpy_btu_lb(lo).ok()?,
        medium.enthalpy_btu_lb(hi).ok()?,
    );
    medium
        .temperature_from_enthalpy_f(h)
        .ok()
        .map(|t| t.clamp(lo, hi))
}

/// The heat a rated coil gives in this pass when it is saturated, `None` when
/// it can reach its setpoint. It is what the coil gives at the water flow its
/// enthalpy row uses in this pass (`row_flow`; the row divides the duty by that
/// flow, so the outlet stays between the water and air inlets), capped at the
/// load it needs, and zero when the entering water is on the wrong side of the
/// entering air for its mode.
fn saturated_duty(graph: &Graph, c: usize, t_w_in: f64, row_flow: f64) -> Option<f64> {
    let comp = &graph.components[c];
    let rated = graph.rated.get(comp.data.rated_index()?)?;
    let duty = graph.duty(c)?;
    let cp_w = graph.medium.cp_btu_lb_f(t_w_in).ok()?;
    // The one flow rule (`solve::rated_state`) decides whether it is saturated.
    match rated_state(graph.medium, load_ref(graph, c), t_w_in) {
        Ok(RatedState::Saturated(_)) => {}
        _ => return None,
    }
    let wrong_side = match duty {
        Duty::Heating => t_w_in <= rated.t_a_in_f,
        Duty::Cooling => t_w_in >= rated.t_a_in_f,
        Duty::None => return Some(0.0),
    };
    if wrong_side {
        return Some(0.0);
    }
    let q = rated
        .model
        .operate(row_flow, rated.m_a_lb_hr, cp_w, t_w_in, rated.t_a_in_f)
        .q_btu_hr;
    Some(q.min(rated.q_btu_hr))
}

/// The range check of the solved enthalpies and their temperatures.
fn finish(graph: &Graph, mut pipe_h: Vec<f64>) -> Result<ThermalSolution, Vec<Issue>> {
    let n = graph.pipes.len();
    let medium = graph.medium;
    let h_lo = medium
        .enthalpy_btu_lb(medium.t_min_f())
        .map_err(|_| internal("property range"))?;
    let h_hi = medium
        .enthalpy_btu_lb(medium.t_max_f())
        .map_err(|_| internal("property range"))?;
    let mut issues = Vec::new();
    let mut pipe_temp = vec![0.0; n];
    for p in 0..n {
        let h = pipe_h[p];
        if h.is_finite() && h < h_lo && h_lo - h <= H_ROUND_OFF {
            pipe_h[p] = h_lo;
        } else if h.is_finite() && h > h_hi && h - h_hi <= H_ROUND_OFF {
            pipe_h[p] = h_hi;
        }
        match medium.temperature_from_enthalpy_f(pipe_h[p]) {
            Ok(t) => pipe_temp[p] = t,
            Err(_) => {
                let producer = graph.vertex_id(graph.pipes[p].from);
                let what = match graph.pipes[p].from {
                    Vertex::Component(c) => graph.components[c].data.kind().name(),
                    Vertex::Junction(_) => junction_word(medium),
                };
                let advice = match medium {
                    Medium::Water => "Change the supply temperature, load or dT",
                    Medium::Air => {
                        "Change a leaving air temperature, or a room's load, setpoint or airflow"
                    }
                };
                issues.push(Issue::on_object(
                    IssueCode::TemperatureOutOfRange,
                    format!(
                        "{what} {producer}: the {fluid} leaving it would be outside the supported \
                         {range} range ({} {}). {advice} \
                         so every temperature stays within {range}.",
                        link_word(medium).to_lowercase(),
                        graph.pipes[p].id,
                        fluid = fluid_word(medium),
                        range = medium.range_text()
                    ),
                    producer.to_owned(),
                    None,
                ));
            }
        }
    }
    if issues.is_empty() {
        Ok(ThermalSolution { pipe_h, pipe_temp })
    } else {
        Err(issues)
    }
}
