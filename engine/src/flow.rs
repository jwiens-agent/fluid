//! Mass flow solve: streams, the series-coil rule, junction balance and
//! error mapping (section 4.2 of `docs/PLAN.md`).
//!
//! Input is a validated [`Graph`] plus the mass flow each coil requires
//! (lb/hr, indexed by component index; entries for boilers and chillers are
//! ignored). No water properties are involved: the caller (T6's outer
//! iteration) turns each coil's load and dT into a flow.
//!
//! Steps, as in the plan:
//!
//! 1. **Streams.** Pipes are joined (union-find) through every component and
//!    through every junction with exactly one inlet and one outlet. Each
//!    stream is a path (or a closed ring) of pipes that carries one mass flow.
//!    A closed ring with no branching junction has no natural start; its entry
//!    is the `out` pipe of the source whose id sorts first (byte-wise), or,
//!    with no source on it, the pipe whose id sorts first, so the result does
//!    not depend on the order of the records.
//! 2. **Fixed streams.** A stream with loads is fixed. Walking in flow
//!    direction, the first load governs, unless a load with the `Exclusive`
//!    series rule (a rated coil) is on the stream: it governs wherever it sits. A later load follows the governor's
//!    series rule (`ComponentData::series_rule`): a `WithinTolerance` load
//!    (a water coil) must agree within [`SERIES_FLOW_TOLERANCE`] or it gets
//!    `flow_conflict`; a `MustMatch` load (a room in series) carries the
//!    governor's flow, and the outer iteration checks it once at convergence
//!    (`docs/PLAN.md` 67.2). A Transfer room is not a load and takes the flow
//!    of its stream.
//! 3. **Junction balance.** Every branching junction gives one equation
//!    `Σ inlet streams − Σ outlet streams = 0`, with fixed streams moved to the
//!    right-hand side. The unknowns are the free (coil-less) streams.
//! 4. **Solve** with [`crate::linalg::eliminate`]. Undetermined streams map
//!    to `flow_undetermined`; inconsistent rows map, through their
//!    provenance, to `flow_conflict` on junctions.
//! 5. **Sign check.** Negative flow is `reverse_flow`, zero is `zero_flow`.
//!
//! Errors are collected, never fail-fast within a step; a later step does not
//! run if an earlier one found errors that would make its answer meaningless
//! (balance errors are reported together with series conflicts, sign errors
//! only when the solve itself succeeded).

use std::collections::BTreeSet;

use crate::graph::{ComponentIdx, Graph, JunctionIdx, PipeIdx, SeriesRule, Vertex};
use crate::linalg;
use crate::medium::Medium;
use crate::result::{Issue, IssueCode};

/// Series coils must agree within this relative amount (0.5 %).
pub const SERIES_FLOW_TOLERANCE: f64 = 0.005;

/// Zero-flow threshold factor: ε = this × max(1, largest coil flow), lb/hr.
pub const ZERO_FLOW_FACTOR: f64 = 1e-9;

/// The solved mass flows (lb/hr), all non-negative-checked and indexed like
/// the graph's vectors.
#[derive(Debug, Clone, PartialEq)]
pub struct FlowSolution {
    /// Flow in each pipe (by pipe index).
    pub pipe_flow: Vec<f64>,
    /// Flow through each component (by component index): the flow in its
    /// `in` pipe, equal to the flow in its `out` pipe.
    pub component_flow: Vec<f64>,
    /// Throughput of each junction (by junction index): the sum of its inlet
    /// pipe flows, equal to the sum of its outlet pipe flows.
    pub junction_flow: Vec<f64>,
    /// For each component: `Some(governing load)` if this is a series load
    /// whose flow was set by an upstream load, `None` otherwise (including
    /// every non-load and every governing load). Always set for a `MustMatch`
    /// follower (a room in series); for a `WithinTolerance` coil only when it
    /// agreed with its governor.
    pub series_governor: Vec<Option<ComponentIdx>>,
}

/// Union-find over pipe indices.
struct Dsu(Vec<usize>);

impl Dsu {
    fn new(n: usize) -> Self {
        Dsu((0..n).collect())
    }

    fn find(&mut self, mut x: usize) -> usize {
        while self.0[x] != x {
            self.0[x] = self.0[self.0[x]];
            x = self.0[x];
        }
        x
    }

    fn union(&mut self, a: usize, b: usize) {
        let (ra, rb) = (self.find(a), self.find(b));
        if ra != rb {
            // Keep the smaller index as the root so ids follow pipe order.
            self.0[ra.max(rb)] = ra.min(rb);
        }
    }
}

/// A junction that is not a simple pass-through (one inlet, one outlet).
fn is_branching(graph: &Graph, j: JunctionIdx) -> bool {
    let junction = &graph.junctions[j];
    !(junction.inlets.len() == 1 && junction.outlets.len() == 1)
}

struct Stream {
    /// Pipes in flow order.
    pipes: Vec<PipeIdx>,
    /// Coils met while walking, in flow order.
    coils: Vec<ComponentIdx>,
}

fn comp_label(graph: &Graph, c: ComponentIdx) -> String {
    let comp = &graph.components[c];
    format!("{} {}", comp.data.kind().name(), comp.id)
}

/// Builds the streams and the pipe → stream map.
fn build_streams(graph: &Graph) -> Result<(Vec<Stream>, Vec<usize>), Issue> {
    let np = graph.pipes.len();
    let mut dsu = Dsu::new(np);
    for c in &graph.components {
        dsu.union(c.in_pipe, c.out_pipe);
    }
    for (j, junction) in graph.junctions.iter().enumerate() {
        if !is_branching(graph, j) {
            dsu.union(junction.inlets[0], junction.outlets[0]);
        }
    }

    let mut stream_of_pipe = vec![usize::MAX; np];
    let mut roots: Vec<usize> = Vec::new();
    for (p, slot) in stream_of_pipe.iter_mut().enumerate() {
        let r = dsu.find(p);
        let s = match roots.iter().position(|&x| x == r) {
            Some(s) => s,
            None => {
                roots.push(r);
                roots.len() - 1
            }
        };
        *slot = s;
    }
    let mut size = vec![0usize; roots.len()];
    for &s in &stream_of_pipe {
        size[s] += 1;
    }

    let internal = |what: &str| {
        Issue::system(
            IssueCode::InternalError,
            format!("Internal error while tracing the pipe streams ({what}). Please report this."),
        )
    };

    let mut streams = Vec::with_capacity(roots.len());
    for (s, &want) in size.iter().enumerate() {
        let sop = &stream_of_pipe;
        let members = || (0..np).filter(move |&p| sop[p] == s);
        // Open stream: starts at the pipe leaving a branching junction.
        // Closed ring (no branching junction on it): start at the out pipe of
        // the source with the smallest id, else at the pipe with the smallest
        // id (byte-wise), so the entry does not depend on record order.
        let entry = members()
            .find(|&p| matches!(graph.pipes[p].from, Vertex::Junction(j) if is_branching(graph, j)))
            .or_else(|| {
                members()
                    .filter_map(|p| match graph.pipes[p].from {
                        Vertex::Component(c) if graph.components[c].is_source() => Some((c, p)),
                        _ => None,
                    })
                    .min_by(|a, b| graph.components[a.0].id.cmp(&graph.components[b.0].id))
                    .map(|(_, p)| p)
            })
            .or_else(|| members().min_by(|&a, &b| graph.pipes[a].id.cmp(&graph.pipes[b].id)))
            .ok_or_else(|| internal("empty stream"))?;

        let mut pipes = Vec::new();
        let mut coils = Vec::new();
        let mut cur = entry;
        loop {
            pipes.push(cur);
            if pipes.len() > want {
                return Err(internal("stream walk did not terminate"));
            }
            match graph.pipes[cur].to {
                Vertex::Component(c) => {
                    if graph.components[c].is_load() {
                        coils.push(c);
                    }
                    cur = graph.components[c].out_pipe;
                }
                Vertex::Junction(j) => {
                    if is_branching(graph, j) {
                        break;
                    }
                    cur = graph.junctions[j].outlets[0];
                }
            }
            if cur == entry {
                break;
            }
        }
        if pipes.len() != want {
            return Err(internal("stream walk missed pipes"));
        }
        streams.push(Stream { pipes, coils });
    }
    Ok((streams, stream_of_pipe))
}

/// `Room R2`, `Rooms R2 and R3` or `Rooms R2, R3 and R4` (`docs/PLAN.md`
/// 67.2.4). The ids are given in the order they should be named.
pub(crate) fn names_phrase(ids: &[String]) -> String {
    match ids {
        [] => String::new(),
        [one] => format!("Room {one}"),
        [init @ .., last] => format!("Rooms {} and {last}", init.join(", ")),
    }
}

/// The rooms of one duct stream that are in series: its governor and its
/// followers in flow order (`docs/PLAN.md` 67.2).
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct SeriesStream {
    /// The first load of the stream in flow order.
    pub governor: ComponentIdx,
    /// Every later load of the stream, in flow order.
    pub followers: Vec<ComponentIdx>,
}

/// Splits a stream's loads (in flow order) into its governor and its
/// followers (`docs/PLAN.md` L17, 58.4). A load whose series rule is
/// `Exclusive` governs its stream wherever it sits; with none, the first
/// load in flow order governs. Every other load follows, in flow order. The
/// choice reads the role only, never the kind.
fn split_governor(
    graph: &Graph,
    coils: &[ComponentIdx],
) -> Option<(ComponentIdx, Vec<ComponentIdx>)> {
    let at = coils
        .iter()
        .position(|&c| graph.components[c].data.series_rule() == SeriesRule::Exclusive)
        .unwrap_or(0);
    let governor = *coils.get(at)?;
    let followers = coils
        .iter()
        .enumerate()
        .filter(|&(i, _)| i != at)
        .map(|(_, &c)| c)
        .collect();
    Some((governor, followers))
}

/// Every stream with more than one load, as governor and followers. Transfer
/// rooms are not loads and are skipped (`build_streams` lists loads only).
pub(crate) fn series_streams(graph: &Graph) -> Result<Vec<SeriesStream>, Vec<Issue>> {
    let (streams, _) = build_streams(graph).map_err(|i| vec![i])?;
    Ok(streams
        .into_iter()
        .filter(|s| s.coils.len() > 1)
        .filter_map(|s| split_governor(graph, &s.coils))
        .map(|(governor, followers)| SeriesStream {
            governor,
            followers,
        })
        .collect())
}

/// For every component: `Some(governor)` for a load after the first one of its
/// stream, `None` otherwise.
pub(crate) fn series_governors(graph: &Graph) -> Result<Vec<Option<ComponentIdx>>, Vec<Issue>> {
    let mut out = vec![None; graph.components.len()];
    for s in series_streams(graph)? {
        for f in s.followers {
            out[f] = Some(s.governor);
        }
    }
    Ok(out)
}

/// The Transfer rooms just upstream of a governor, and the duct where the
/// walk back stopped (`docs/PLAN.md` 67.2.8).
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct LeadIn {
    /// The duct whose temperature is T_e: the one leaving the coil air outlet
    /// or the branching junction the walk stopped at, or the governor's own
    /// inlet duct when it has no lead-in.
    pub entry_pipe: PipeIdx,
    /// The Transfer rooms passed, in flow order. Empty for every water load
    /// and every governor with no Transfer room just upstream.
    pub rooms: Vec<ComponentIdx>,
}

/// Walks upstream from the load `g`, through Transfer rooms and pass-through
/// junctions, and stops at any other component or at a branching junction.
pub(crate) fn lead_in(graph: &Graph, g: ComponentIdx) -> LeadIn {
    let own = graph.components[g].in_pipe;
    let mut rooms: Vec<ComponentIdx> = Vec::new();
    let mut pipe = own;
    let mut seen = vec![false; graph.pipes.len()];
    loop {
        if seen[pipe] {
            break;
        }
        seen[pipe] = true;
        match graph.pipes[pipe].from {
            Vertex::Component(c) if graph.components[c].data.is_pass_through() => {
                rooms.push(c);
                pipe = graph.components[c].in_pipe;
            }
            Vertex::Component(_) => break,
            Vertex::Junction(j) if !is_branching(graph, j) => {
                pipe = graph.junctions[j].inlets[0];
            }
            Vertex::Junction(_) => break,
        }
    }
    if rooms.is_empty() {
        return LeadIn {
            entry_pipe: own,
            rooms,
        };
    }
    rooms.reverse();
    LeadIn {
        entry_pipe: pipe,
        rooms,
    }
}

/// Solves the mass flow in every pipe, component and junction.
///
/// `coil_flow` has one entry per component (by component index); only load
/// entries are read, and each must be finite and positive. A Transfer room is
/// not a load (L44): it takes the flow of its stream. Returns every issue
/// found instead of a partial answer.
pub fn solve_flows(graph: &Graph, coil_flow: &[f64]) -> Result<FlowSolution, Vec<Issue>> {
    if coil_flow.len() != graph.components.len() {
        return Err(vec![Issue::system(
            IssueCode::InternalError,
            "Internal error: the coil flow list does not match the components. Please report this.",
        )]);
    }
    let bad_inputs: Vec<Issue> = graph
        .loads()
        .filter(|&c| !(coil_flow[c].is_finite() && coil_flow[c] > 0.0))
        .map(|c| {
            Issue::system(
                IssueCode::InternalError,
                format!(
                    "Internal error: {} was given a flow of {} lb/hr, which is not a positive number. Please report this.",
                    comp_label(graph, c),
                    coil_flow[c]
                ),
            )
        })
        .collect();
    if !bad_inputs.is_empty() {
        return Err(bad_inputs);
    }

    let (streams, stream_of_pipe) = build_streams(graph).map_err(|i| vec![i])?;
    let largest = graph.loads().map(|c| coil_flow[c]).fold(1.0_f64, f64::max);
    let eps = ZERO_FLOW_FACTOR * largest;

    let medium = graph.medium;
    let (jword, lword, load) = (
        crate::net::junction_word(medium),
        crate::net::link_word(medium),
        crate::net::load_word(medium),
    );
    let mut issues = Vec::new();
    let mut series_governor = vec![None; graph.components.len()];

    // Step 2: fixed streams and the series rule.
    let mut fixed: Vec<Option<f64>> = vec![None; streams.len()];
    for (s, stream) in streams.iter().enumerate() {
        let Some((governor, followers)) = split_governor(graph, &stream.coils) else {
            continue;
        };
        let g_flow = coil_flow[governor];
        fixed[s] = Some(g_flow);
        for c in followers {
            if graph.components[c].data.series_rule() == SeriesRule::MustMatch {
                // Rooms in series (transfer air): the follower carries the
                // governor's flow and is checked once, at convergence, by the
                // outer iteration (`solve::check_followers`, 67.2.3).
                series_governor[c] = Some(governor);
                continue;
            }
            let rel = (coil_flow[c] - g_flow).abs() / g_flow;
            if rel > SERIES_FLOW_TOLERANCE {
                let fix = "Give them matching loads and dTs, or put them in parallel branches.";
                issues.push(
                    Issue::on_object(
                        IssueCode::FlowConflict,
                        format!(
                            "{} is in series with {}, but needs {:.1} lb/hr while {} sets {:.1} lb/hr (more than {:.1}% apart). {fix}",
                            comp_label(graph, c),
                            comp_label(graph, governor),
                            coil_flow[c],
                            comp_label(graph, governor),
                            g_flow,
                            SERIES_FLOW_TOLERANCE * 100.0,
                        ),
                        graph.components[c].id.clone(),
                        None,
                    )
                    .with_related([graph.components[governor].id.clone()]),
                );
            } else {
                series_governor[c] = Some(governor);
            }
        }
    }

    // Step 3: junction balance over the branching junctions.
    let free_streams: Vec<usize> = (0..streams.len()).filter(|&s| fixed[s].is_none()).collect();
    let column_of: Vec<Option<usize>> = {
        let mut col = vec![None; streams.len()];
        for (k, &s) in free_streams.iter().enumerate() {
            col[s] = Some(k);
        }
        col
    };
    let rows: Vec<JunctionIdx> = (0..graph.junctions.len())
        .filter(|&j| is_branching(graph, j))
        .collect();
    let mut a = vec![vec![0.0; free_streams.len()]; rows.len()];
    let mut b = vec![0.0; rows.len()];
    for (r, &j) in rows.iter().enumerate() {
        let junction = &graph.junctions[j];
        let terms = junction
            .inlets
            .iter()
            .map(|&p| (p, 1.0))
            .chain(junction.outlets.iter().map(|&p| (p, -1.0)));
        for (p, sign) in terms {
            let s = stream_of_pipe[p];
            match (fixed[s], column_of[s]) {
                (Some(flow), _) => b[r] -= sign * flow,
                (None, Some(col)) => a[r][col] += sign,
                (None, None) => {}
            }
        }
    }

    // Step 4: solve and map the outcome to issues.
    // Consistency is judged per row, not with the system-wide `eps`: a large
    // unrelated loop must not hide a real imbalance. A zero row is a conflict
    // iff |residual| > 1e-9 x max(1, sum of the fixed-flow magnitudes of the
    // junction rows in its provenance).
    let row_scale: Vec<f64> = rows
        .iter()
        .map(|&j| {
            let junction = &graph.junctions[j];
            junction
                .inlets
                .iter()
                .chain(&junction.outlets)
                .filter_map(|&p| fixed[stream_of_pipe[p]])
                .map(f64::abs)
                .sum()
        })
        .collect();
    let elim = linalg::eliminate(&a, free_streams.len(), &b, 0.0);

    let mut seen_conflict: BTreeSet<JunctionIdx> = BTreeSet::new();
    for bad in elim.inconsistent.iter().filter(|bad| {
        let scale: f64 = bad.provenance.iter().map(|&r| row_scale[r]).sum();
        bad.residual.abs() > ZERO_FLOW_FACTOR * scale.max(1.0)
    }) {
        for &r in &bad.provenance {
            seen_conflict.insert(rows[r]);
        }
    }
    for &j in &seen_conflict {
        let junction = &graph.junctions[j];
        let mut coils: Vec<ComponentIdx> = Vec::new();
        for &p in junction.inlets.iter().chain(&junction.outlets) {
            let s = stream_of_pipe[p];
            if fixed[s].is_some() {
                for &c in &streams[s].coils {
                    if !coils.contains(&c) {
                        coils.push(c);
                    }
                }
            }
        }
        coils.sort_unstable();
        let (what, check) = match medium {
            Medium::Water => ("coil flows", "loads and dTs of the coils"),
            Medium::Air => ("room flows", "loads and setpoints of the rooms"),
        };
        issues.push(
            Issue::on_object(
                IssueCode::FlowConflict,
                format!(
                    "{jword} {}: the {what} around it cannot balance (what flows in must equal what flows out). Check the {check} connected to it, or the {} layout.",
                    junction.id,
                    lword.to_lowercase()
                ),
                junction.id.clone(),
                None,
            )
            .with_related(coils.iter().map(|&c| graph.components[c].id.clone())),
        );
    }

    for &col in &elim.undetermined {
        let s = free_streams[col];
        let stream = &streams[s];
        let mut adjacent: Vec<JunctionIdx> = Vec::new();
        for &p in &stream.pipes {
            for v in [graph.pipes[p].from, graph.pipes[p].to] {
                if let Vertex::Junction(j) = v
                    && is_branching(graph, j)
                    && !adjacent.contains(&j)
                {
                    adjacent.push(j);
                }
            }
        }
        adjacent.sort_unstable();
        for &p in &stream.pipes {
            let message = match medium {
                Medium::Water => format!(
                    "Pipe {}: the flow here is not set by any coil, so the flow split cannot be determined (parallel sources, a bypass, or a decoupler). Put a coil in this branch or remove the extra path.",
                    graph.pipes[p].id
                ),
                Medium::Air => format!(
                    "Duct {}: the flow here is not set by any room, so the air split cannot be determined (parallel coils, a bypass, or a loop with no room). Put a room in this branch or remove the extra path.",
                    graph.pipes[p].id
                ),
            };
            issues.push(
                Issue::on_object(
                    IssueCode::FlowUndetermined,
                    message,
                    graph.pipes[p].id.clone(),
                    None,
                )
                .with_related(adjacent.iter().map(|&j| graph.junctions[j].id.clone())),
            );
        }
    }
    if !issues.is_empty() {
        return Err(issues);
    }

    // Step 5: signs.
    let flow_of_stream: Vec<f64> = (0..streams.len())
        .map(|s| match (fixed[s], column_of[s]) {
            (Some(f), _) => f,
            (None, Some(col)) => elim.x[col],
            (None, None) => 0.0,
        })
        .collect();
    for (s, stream) in streams.iter().enumerate() {
        let f = flow_of_stream[s];
        let (code, what) = if f < -eps {
            (IssueCode::ReverseFlow, "would have to flow backwards")
        } else if f.abs() <= eps {
            (IssueCode::ZeroFlow, "carries no flow")
        } else {
            continue;
        };
        for &p in &stream.pipes {
            let fix = if code == IssueCode::ReverseFlow {
                match medium {
                    Medium::Water => "Redraw the pipe in the direction the water flows.".to_owned(),
                    Medium::Air => "Redraw the duct in the direction the air flows.".to_owned(),
                }
            } else {
                format!("Remove the dead branch or give it a {load}.")
            };
            issues.push(Issue::on_object(
                code,
                format!(
                    "{lword} {}: the solved flow is {:.3} lb/hr, so it {what}. {fix}",
                    graph.pipes[p].id, f
                ),
                graph.pipes[p].id.clone(),
                None,
            ));
        }
    }
    if !issues.is_empty() {
        return Err(issues);
    }

    let pipe_flow: Vec<f64> = (0..graph.pipes.len())
        .map(|p| flow_of_stream[stream_of_pipe[p]])
        .collect();
    let component_flow = graph
        .components
        .iter()
        .map(|c| pipe_flow[c.in_pipe])
        .collect();
    let junction_flow = graph
        .junctions
        .iter()
        .map(|j| j.inlets.iter().map(|&p| pipe_flow[p]).sum())
        .collect();
    Ok(FlowSolution {
        pipe_flow,
        component_flow,
        junction_flow,
        series_governor,
    })
}
