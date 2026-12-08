//! The one stage-4 loop, shared by the water and the air solve
//! (`docs/PLAN.md` 67.10.2, 67.10.11; audit A10, SPEC R19.4).
//!
//! Stage 4 runs the outer iteration on a directed graph. When a pass needs a
//! stream to run against its orientation, the orientation is redone on that
//! pass's load flows and the iteration continues, warm-started. Each medium
//! passes in a closure that builds its directed system for an orientation,
//! validates it and runs one iteration (`Pass`); this module owns everything
//! else:
//!
//! * the first orientation, on proxy flows (`judge = false`);
//! * the re-orientations in **follow mode**: open streams and sensed streams
//!   take the direction of their real flow, and a sensed stream running
//!   against its drawn sense is *reversed* (its components' `in` and `out`
//!   ports are swapped by the medium's directed builder);
//! * the **verdict at convergence**: with a sensed stream reversed, the result
//!   is `reverse_flow` on the converged flows (the 67.10.3 text);
//! * the **fallback**: the judged run of the first pass that showed a sensed
//!   stream backwards is kept, and is the result when the iteration then fails
//!   with a stream reversed (no steady state);
//! * the re-orientation limit, [`MAX_REORIENTATIONS`], defined once.
//!
//! Nothing here depends on a component's kind or on the medium: a reversal is
//! decided by the roles of the components in the stream (`Topology::orient`).

use crate::graph::{ComponentIdx, Graph};
use crate::orient::{Oriented, Topology};
use crate::result::{Issue, IssueCode};

/// Most re-orientations after the first orientation (section 15.1, stage 4).
/// The spike (`docs/tasks/t_cb2685ee/SPIKE.md`) needed 2 for every gate case.
pub(crate) const MAX_REORIENTATIONS: usize = 2;

/// What one pass of the iteration on a directed system gave.
pub(crate) enum Pass<T> {
    /// The iteration converged. `load_flow` holds the converged flow of every
    /// load, by position in the id-ordered components (zero elsewhere).
    Done { value: T, load_flow: Vec<f64> },
    /// The iteration failed with errors (not a reversal).
    Failed(Vec<Issue>),
    /// The iteration failed in a way that is never a user's drawing, such as
    /// an oriented system that fails validation. Returned as it is.
    Fatal(Vec<Issue>),
    /// A pass needed a stream to run backwards. `load_flow` holds that pass's
    /// load flows, in the same indexing.
    Reversed { load_flow: Vec<f64> },
}

/// The flow of every load of a converged iteration, by position in the
/// id-ordered components, and zero for every other component. A follower
/// carries its governor's flow, as in the iteration.
pub(crate) fn load_flows(graph: &Graph, component_flow: &[f64]) -> Vec<f64> {
    let mut out = vec![0.0; component_flow.len()];
    for c in graph.loads() {
        out[c] = component_flow[c];
    }
    out
}

/// Runs stage 4. `order[s]` is the index in the topology of the component at
/// sorted position `s`; the passes see sorted indexing, stage 3 sees the
/// topology's. Returns the value of the converged pass with the orientation it
/// ran on, or the issues, and the number of re-orientations made.
pub(crate) fn run<T>(
    topo: &Topology,
    order: &[ComponentIdx],
    not_converged: Issue,
    mut pass: impl FnMut(&Oriented, Option<&[f64]>) -> Pass<T>,
) -> (Result<(T, Oriented), Vec<Issue>>, usize) {
    let mut coil_flow = match topo.proxy_flows() {
        Ok(flows) => flows,
        Err(issues) => return (Err(issues), 0),
    };
    let to_topology = |sorted: &[f64], coil_flow: &mut [f64]| {
        for (s, &c) in order.iter().enumerate() {
            coil_flow[c] = sorted[s];
        }
    };
    let mut follow = false;
    let mut warm_start: Option<Vec<f64>> = None;
    // The judged run of the first pass that showed a sensed stream backwards:
    // T15's verdict for the drawing, and the result when no steady state with
    // that stream reversed exists.
    let mut kept: Option<Vec<Issue>> = None;
    // Whether the last orientation used had a sensed stream reversed.
    let mut reversed_now = false;
    for attempt in 0..=MAX_REORIENTATIONS {
        let oriented = if follow {
            topo.orient_follow(&coil_flow)
        } else {
            topo.orient_first(&coil_flow)
        };
        let oriented = match oriented {
            Ok(o) => o,
            Err(issues) => return (Err(fail(issues, reversed_now, &kept)), attempt),
        };
        reversed_now = oriented.any_reversed();
        let load_flow = match pass(&oriented, warm_start.as_deref()) {
            Pass::Fatal(issues) => return (Err(issues), attempt),
            Pass::Failed(issues) => return (Err(fail(issues, reversed_now, &kept)), attempt),
            Pass::Done { value, load_flow } => {
                if !reversed_now {
                    return (Ok((value, oriented)), attempt);
                }
                // The verdict at convergence: a sensed stream runs against
                // its drawn sense, so the converged flows decide whether that
                // is the answer (`reverse_flow`) or a stream that is forward.
                to_topology(&load_flow, &mut coil_flow);
                if let Err(issues) = topo.orient_judged(&coil_flow) {
                    return (Err(issues), attempt);
                }
                load_flow
            }
            Pass::Reversed { load_flow } => {
                to_topology(&load_flow, &mut coil_flow);
                if kept.is_none() {
                    match topo.orient_judged(&coil_flow) {
                        Err(issues) if issues.iter().any(|i| i.code == IssueCode::ReverseFlow) => {
                            kept = Some(issues);
                        }
                        // Zero flows or a conflict on real flows: as T15.
                        Err(issues) => return (Err(issues), attempt),
                        Ok(_) => {}
                    }
                }
                load_flow
            }
        };
        if attempt == MAX_REORIENTATIONS {
            // The limit is reached with a pass that still needs a different
            // orientation.
            if reversed_now && let Some(issues) = kept {
                return (Err(issues), attempt);
            }
            // One last judged run on the failing pass's flows: its issues are
            // returned if it has any, otherwise the result is `not_converged`.
            if let Err(issues) = topo.orient_judged(&coil_flow) {
                return (Err(issues), attempt);
            }
            break;
        }
        follow = true;
        warm_start = Some(load_flow);
    }
    (Err(vec![not_converged]), MAX_REORIENTATIONS)
}

/// The issues of a failed pass or orientation: the kept verdict when a sensed
/// stream is reversed (there is no steady state with it reversed), otherwise
/// the issues themselves.
fn fail(issues: Vec<Issue>, reversed_now: bool, kept: &Option<Vec<Issue>>) -> Vec<Issue> {
    match kept {
        Some(verdict) if reversed_now => verdict.clone(),
        _ => issues,
    }
}
