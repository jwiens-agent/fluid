//! The one stage-4 loop, shared by the water and the air solve (spike for
//! V2.1-T18, `docs/PLAN.md` 67.10.13; audit A10, SPEC R19.4). Throw-away code.
//!
//! Stage 4 runs the outer iteration pass by pass (`solve::run_pass`). Each
//! medium passes in a closure that builds and validates its directed system
//! for an orientation; this module owns everything else: the first
//! orientation, the re-orientations on the real flows of a pass that needs a
//! stream backwards, the settled-state test, the verdicts of rules 4 and 5,
//! and the oscillation trigger of rule 6. Nothing here names a kind, a medium
//! or a layout: a reversal is decided by the roles of the components in the
//! stream (`Topology::orient_follow`), and the medium appears only in the
//! wording of the `not_converged` direction message, which the caller passes.

use crate::flow::{self, FlowSolution};
use crate::graph::{ComponentIdx, Graph};
use crate::orient::{Oriented, Topology};
use crate::result::Issue;
use crate::solve::{self, PassFailure, PassResult, Prepared};
use crate::thermal::ThermalSolution;

/// Spike knobs, read from the environment (spike code only; T18b has none).
#[derive(Debug, Clone)]
pub(crate) struct Knobs {
    /// Most re-orientations.
    pub max_reorientations: usize,
    /// Oscillation trigger on.
    pub trigger: bool,
    /// Relaxation factor once triggered.
    pub alpha: f64,
    /// Smallest ratio |d_k| / |d_(k-1)| of an alternating change that counts
    /// as "not shrinking enough".
    pub rho: f64,
    /// Number of consecutive passes that must alternate.
    pub window: usize,
    /// Mechanism: 0 = per-pass follow (d); 1 = (d) + a feasible forward
    /// restart (b).
    pub mech: u32,
}

impl Knobs {
    pub(crate) fn from_env() -> Knobs {
        fn num<T: std::str::FromStr>(k: &str, d: T) -> T {
            std::env::var(k)
                .ok()
                .and_then(|s| s.parse().ok())
                .unwrap_or(d)
        }
        Knobs {
            max_reorientations: num("FLUID_SPIKE_MAXREO", 4),
            trigger: std::env::var("FLUID_SPIKE_TRIGGER").is_ok_and(|s| s != "off")
                || std::env::var("FLUID_SPIKE_TRIGGER").is_err(),
            alpha: num("FLUID_SPIKE_ALPHA", 0.5),
            rho: num("FLUID_SPIKE_RHO", 0.8),
            window: num("FLUID_SPIKE_WINDOW", 4),
            mech: num("FLUID_SPIKE_MECH", 1),
        }
    }
}

/// A settled state.
pub(crate) struct Settled {
    pub(crate) graph: Graph,
    pub(crate) flows: FlowSolution,
    pub(crate) temps: ThermalSolution,
    pub(crate) oriented: Oriented,
}

/// Statistics of the last stage-4 run on this thread (spike only).
#[derive(Debug, Clone, Default)]
pub struct Stats {
    /// Passes over all attempts.
    pub passes_total: usize,
    /// Most passes of one attempt.
    pub max_attempt: usize,
    /// Re-orientations made.
    pub reorientations: usize,
    /// Whether the oscillation trigger fired.
    pub trigger_fired: bool,
    /// How often the trigger fired (the first time and every halving).
    pub firings: usize,
}

thread_local! {
    static LAST: std::cell::RefCell<Stats> = std::cell::RefCell::new(Stats::default());
}

/// The statistics of the last stage-4 run on this thread (spike only).
pub fn last_stats() -> Stats {
    LAST.with(|s| s.borrow().clone())
}

fn log_trigger() {
    if let Ok(path) = std::env::var("FLUID_SPIKE_TRIGGER_LOG") {
        use std::io::Write;
        let exe = std::env::current_exe()
            .ok()
            .and_then(|p| p.file_name().map(|n| n.to_string_lossy().into_owned()))
            .unwrap_or_default();
        let thread = std::thread::current().name().unwrap_or("?").to_owned();
        if let Ok(mut f) = std::fs::OpenOptions::new()
            .create(true)
            .append(true)
            .open(path)
        {
            let _ = writeln!(f, "{exe}\t{thread}");
        }
    }
}

/// Whether some load's change alternated in sign over the last `window`
/// passes, each time keeping at least `rho` of the size of the one before
/// (rule 6: a numeric symptom in the iteration's own history).
fn oscillating(hist: &[Vec<f64>], window: usize, rho: f64) -> bool {
    if hist.len() < window || window < 2 {
        return false;
    }
    let tail = &hist[hist.len() - window..];
    (0..tail[0].len()).any(|i| {
        let alternates = tail.windows(2).all(|w| w[0][i] * w[1][i] < 0.0);
        // Not shrinking over a full cycle (two passes).
        let holds = (2..tail.len()).all(|k| tail[k][i].abs() >= rho * tail[k - 2][i].abs());
        alternates && holds
    })
}

/// A start for the drawn orientation whose flow solve keeps every sensed
/// stream forward: the flows of `m` with one load's flow raised, doubling it
/// until the solve accepts. No kind, medium or layout is named: the loads are
/// tried in order and the flow solve itself decides.
fn feasible_start(graph: &Graph, m: &[f64]) -> Option<Vec<f64>> {
    for c in graph.loads() {
        let mut t = m.to_vec();
        if t[c] <= 0.0 {
            continue;
        }
        for _ in 0..8 {
            t[c] *= 2.0;
            if flow::solve_flows(graph, &t).is_ok() {
                return Some(t);
            }
        }
    }
    None
}

enum Outcome {
    /// Settled; the pass and the load flows it settled at.
    Settled(PassResult, Vec<f64>),
    /// A pass needed a stream backwards; the flows of that pass.
    Reverse(Vec<f64>),
    /// The pass limit.
    Limit(Vec<(ComponentIdx, f64)>),
    /// Errors.
    Fail(Vec<Issue>),
}

/// One attempt: the passes on one directed graph from the start `m`.
/// `starts` collects the flows of every pass whose flow solve succeeded.
fn attempt(
    graph: &Graph,
    prepared: &Prepared,
    mut m: Vec<f64>,
    max_iter: usize,
    knobs: &Knobs,
    stats: &mut Stats,
    starts: &mut Vec<Vec<f64>>,
    relax: &mut (Vec<Vec<f64>>, f64),
) -> Outcome {
    let (hist, alpha) = relax;
    let mut last: Vec<(ComponentIdx, f64)> = Vec::new();
    for pass in 1..=max_iter {
        match solve::run_pass(graph, prepared, &m) {
            Err(PassFailure::Reverse) => return Outcome::Reverse(m),
            Err(PassFailure::Other(issues)) => return Outcome::Fail(issues),
            Ok(p) => {
                stats.passes_total += 1;
                if std::env::var("FLUID_SPIKE_DEBUG").is_ok() {
                    eprintln!(
                        "pass {pass} m={m:?} wanted={:?} refused={}",
                        p.wanted,
                        p.refused.len()
                    );
                }
                stats.max_attempt = stats.max_attempt.max(pass);
                starts.push(m.clone());
                if p.worst < solve::CONVERGENCE_TOLERANCE {
                    return match solve::settled_checks(graph, prepared, &p) {
                        Ok(()) => Outcome::Settled(p, m),
                        Err(issues) => Outcome::Fail(issues),
                    };
                }
                hist.push(p.signed.iter().map(|&(_, d)| d).collect());
                if knobs.trigger && oscillating(hist, knobs.window, knobs.rho) {
                    // First firing: the factor. A later firing (the damped
                    // iteration still alternates): half of the last factor.
                    *alpha = if *alpha >= 1.0 {
                        knobs.alpha
                    } else {
                        (*alpha * 0.5).max(0.02)
                    };
                    hist.clear();
                    stats.trigger_fired = true;
                    stats.firings += 1;
                    log_trigger();
                }
                last = p.signed.iter().map(|&(c, d)| (c, d.abs())).collect();
                m = solve::next_flows(prepared, &m, &p, *alpha);
            }
        }
    }
    Outcome::Limit(last)
}

/// Runs stage 4. `order[s]` is the index in the topology of the component at
/// sorted position `s`; graphs and flows are in sorted indexing, stage 3 in
/// the topology's. Returns the settled state or the issues, and the number of
/// re-orientations made.
pub(crate) fn run(
    topo: &Topology,
    order: &[ComponentIdx],
    max_iter: usize,
    not_converged: Issue,
    mut build: impl FnMut(&Oriented) -> Result<Graph, Vec<Issue>>,
) -> (Result<Settled, Vec<Issue>>, usize) {
    let knobs = Knobs::from_env();
    let mut stats = Stats::default();
    let out = search(
        topo,
        order,
        max_iter,
        not_converged,
        &mut build,
        &knobs,
        &mut stats,
    );
    let n = stats.reorientations;
    LAST.with(|s| *s.borrow_mut() = stats);
    (out, n)
}

fn search(
    topo: &Topology,
    order: &[ComponentIdx],
    max_iter: usize,
    not_converged: Issue,
    build: &mut impl FnMut(&Oriented) -> Result<Graph, Vec<Issue>>,
    knobs: &Knobs,
    stats: &mut Stats,
) -> Result<Settled, Vec<Issue>> {
    let mut coil_flow = topo.proxy_flows()?;
    let to_topology = |sorted: &[f64], coil_flow: &mut [f64]| {
        for (s, &c) in order.iter().enumerate() {
            coil_flow[c] = sorted[s];
        }
    };
    let drawn = topo.orient_first(&coil_flow)?;
    let mut oriented = drawn.clone();
    let mut graph = build(&oriented)?;
    let mut prepared = Prepared::new(&graph)?;
    let mut m = prepared.seed(&graph)?;

    // Rule 5 (ii): the flows of the last forward pass that needed a sensed
    // stream backwards.
    let mut forward_need: Option<Vec<f64>> = None;
    let mut forward_retried = false;
    let mut starts: Vec<Vec<f64>> = Vec::new();
    let mut relax: (Vec<Vec<f64>>, f64) = (Vec::new(), 1.0);
    loop {
        starts.clear();
        let out = attempt(
            &graph,
            &prepared,
            m.clone(),
            max_iter,
            knobs,
            stats,
            &mut starts,
            &mut relax,
        );
        let reversed = oriented.any_reversed();
        // The verdict of a search that ends without a forward settled state.
        let verdict = |flows: &[f64], cf: &mut Vec<f64>| -> Vec<Issue> {
            to_topology(flows, cf);
            match topo.orient_judged(cf) {
                Err(issues) => issues,
                Ok(_) => vec![not_converged.clone()],
            }
        };
        match out {
            Outcome::Settled(p, _) if !reversed => {
                return Ok(Settled {
                    graph,
                    flows: p.flows,
                    temps: p.temps,
                    oriented,
                });
            }
            Outcome::Fail(issues) if !reversed => return Err(issues),
            Outcome::Limit(last) if !reversed => {
                if let Some(need) = &forward_need {
                    return Err(verdict(need, &mut coil_flow));
                }
                return Err(solve::pass_limit_issue(&graph, max_iter, &last));
            }
            Outcome::Reverse(fm) if !reversed => {
                // Rule 5 (ii): remember the forward pass that needed it.
                forward_need = Some(fm.clone());
                // Mechanism (b): a start that keeps every sensed stream
                // forward; one load's flow at a time is raised until the
                // flow solve of the drawn orientation accepts it.
                if knobs.mech >= 2 && !forward_retried {
                    forward_retried = true;
                    if let Some(start) = feasible_start(&graph, &fm) {
                        stats.reorientations += 1;
                        m = start;
                        continue;
                    }
                }
                if forward_retried || stats.reorientations >= knobs.max_reorientations {
                    return Err(verdict(&fm, &mut coil_flow));
                }
                to_topology(&fm, &mut coil_flow);
                oriented = topo.orient_follow(&coil_flow)?;
                stats.reorientations += 1;
                graph = build(&oriented)?;
                prepared = Prepared::new(&graph)?;
                m = fm;
            }
            // A reversed attempt that needs another stream flipped.
            Outcome::Reverse(rm) => {
                if stats.reorientations >= knobs.max_reorientations {
                    return Err(settle_verdict(&forward_need, &rm, &verdict, &mut coil_flow));
                }
                to_topology(&rm, &mut coil_flow);
                let next = topo.orient_follow(&coil_flow)?;
                stats.reorientations += 1;
                if !next.any_reversed() {
                    // Back to the drawn orientation on real flows.
                    forward_need = forward_need.or(Some(rm.clone()));
                }
                oriented = next;
                graph = build(&oriented)?;
                prepared = Prepared::new(&graph)?;
                m = rm;
            }
            // A reversed attempt that settled, ran out of passes or failed.
            other => {
                let (flows_for_verdict, last_state) = match &other {
                    Outcome::Settled(_, f) => (Some(f.clone()), None),
                    _ => (None, Some(())),
                };
                let _ = last_state;
                // Mechanism (b): the drawn orientation once more, from a
                // start whose first pass keeps every sensed stream forward.
                if knobs.mech >= 1
                    && !forward_retried
                    && stats.reorientations < knobs.max_reorientations
                {
                    forward_retried = true;
                    let fgraph = build(&drawn)?;
                    let start = starts
                        .iter()
                        .rev()
                        .find(|s| flow::solve_flows(&fgraph, s).is_ok())
                        .cloned();
                    if let Some(start) = start {
                        stats.reorientations += 1;
                        oriented = drawn.clone();
                        prepared = Prepared::new(&fgraph)?;
                        graph = fgraph;
                        m = start;
                        continue;
                    }
                }
                // No forward settled state was found.
                return Err(match flows_for_verdict {
                    // Rule 5 (i): the settled reversed flows.
                    Some(f) => verdict(&f, &mut coil_flow),
                    // Rule 5 (ii): the last forward pass that needed it.
                    None => match &forward_need {
                        Some(need) => verdict(need, &mut coil_flow),
                        None => match other {
                            Outcome::Fail(issues) => issues,
                            Outcome::Limit(last) => {
                                solve::pass_limit_issue(&graph, max_iter, &last)
                            }
                            _ => vec![not_converged.clone()],
                        },
                    },
                });
            }
        }
    }
}

fn settle_verdict(
    forward_need: &Option<Vec<f64>>,
    rm: &[f64],
    verdict: &dyn Fn(&[f64], &mut Vec<f64>) -> Vec<Issue>,
    coil_flow: &mut Vec<f64>,
) -> Vec<Issue> {
    match forward_need {
        Some(need) => verdict(need, coil_flow),
        None => verdict(rm, coil_flow),
    }
}
