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
use crate::graph::{Graph, Vertex};
use crate::linalg;
use crate::medium::Medium;
use crate::model::CoilMode;
use crate::net::{fluid_word, junction_word, link_word};
use crate::result::{Issue, IssueCode};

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
                } else if let (Some(load_btu_hr), Some(mode)) =
                    (graph.heat_load_btu_hr(c), comp.data.mode())
                {
                    let m = flow.component_flow[c];
                    if !(m.is_finite() && m > 0.0) {
                        return Err(internal("non-positive coil flow"));
                    }
                    a[p][comp.in_pipe] -= 1.0;
                    let dh = load_btu_hr / m;
                    b[p] = match mode {
                        CoilMode::Heating => -dh,
                        CoilMode::Cooling => dh,
                    };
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

    let mut pipe_h = linalg::solve_unique(&a, &b).map_err(|_| internal("singular system"))?;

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
