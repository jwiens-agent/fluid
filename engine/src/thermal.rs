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
//! | heating coil     | `h_p = h_in − Q/m`                                      |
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
//! Only the US-unit functions of [`crate::water`] are used.

use crate::flow::FlowSolution;
use crate::graph::{ComponentData, Graph, Vertex};
use crate::linalg;
use crate::model::CoilMode;
use crate::result::{Issue, IssueCode};
use crate::water;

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
                match comp.data {
                    ComponentData::Boiler { supply_temp_f }
                    | ComponentData::Chiller { supply_temp_f } => {
                        b[p] = water::enthalpy_btu_lb(supply_temp_f)
                            .map_err(|_| internal("source supply temperature out of range"))?;
                    }
                    ComponentData::Coil {
                        load_btu_hr, mode, ..
                    } => {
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
                    }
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

    let h_lo = water::enthalpy_btu_lb(water::T_MIN_F).map_err(|_| internal("property range"))?;
    let h_hi = water::enthalpy_btu_lb(water::T_MAX_F).map_err(|_| internal("property range"))?;
    let mut issues = Vec::new();
    let mut pipe_temp = vec![0.0; n];
    for p in 0..n {
        let h = pipe_h[p];
        if h.is_finite() && h < h_lo && h_lo - h <= H_ROUND_OFF {
            pipe_h[p] = h_lo;
        } else if h.is_finite() && h > h_hi && h - h_hi <= H_ROUND_OFF {
            pipe_h[p] = h_hi;
        }
        match water::temperature_from_enthalpy_f(pipe_h[p]) {
            Ok(t) => pipe_temp[p] = t,
            Err(_) => {
                let producer = graph.vertex_id(graph.pipes[p].from);
                let what = match graph.pipes[p].from {
                    Vertex::Component(c) => match graph.components[c].data {
                        ComponentData::Boiler { .. } => "Boiler",
                        ComponentData::Chiller { .. } => "Chiller",
                        ComponentData::Coil { .. } => "Coil",
                    },
                    Vertex::Junction(_) => "Junction",
                };
                issues.push(Issue::on_object(
                    IssueCode::TemperatureOutOfRange,
                    format!(
                        "{what} {producer}: the water leaving it would be outside the supported \
                         32 to 250 F range (pipe {}). Change the supply temperature, load or dT \
                         so every temperature stays within 32 to 250 F.",
                        graph.pipes[p].id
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
