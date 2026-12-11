//! Direction-free solve, stages 1 to 3 (section 15 of `docs/PLAN.md`).
//!
//! A version 2 pipe has two ends and no flow direction. This module finds the
//! direction of every pipe so that the unchanged v1 directed solver can run:
//!
//! 1. **Document checks** ([`analyze`]): version, empty system, duplicate ids,
//!    parameters, pipe ends and ports, one pipe per component port, junction
//!    dead ends. No topology is needed.
//! 2. **Topology checks** ([`analyze`]), on the undirected multigraph:
//!    connected parts without a source (`no_source`), streams and their
//!    sense (`direction_conflict`), junctions that only receive or only send
//!    (`node_no_outlet` / `node_no_inlet`).
//! 3. **Orientation solve** ([`Topology::orient`]): the v1 junction mass
//!    balance over the streams, with coil streams at a proxy flow, which gives
//!    every pipe's direction (or `flow_undetermined`, `flow_conflict`,
//!    `reverse_flow`, `zero_flow`).
//!
//! Every tie-break uses ids, never record order or which end is called `a`,
//! so the answer does not depend on how the document was written.

use std::collections::{BTreeSet, HashMap};

use crate::flow::ZERO_FLOW_FACTOR;
use crate::graph::{
    ComponentData, ComponentIdx, JunctionIdx, ObjectRef, PipeIdx, SeriesRule, Vertex,
};
use crate::linalg;
use crate::medium::Medium;
use crate::model::{Port, SystemDescription};
use crate::net::{
    NetEnd, NetLink, Network, fluid_word, junction_word, link_word, load_word, port_name,
    source_word,
};
use crate::result::{Issue, IssueCode};
use crate::solve;

/// `Water`/`Air` with a capital, for the start of a sentence.
fn fluid_cap(medium: Medium) -> &'static str {
    match medium {
        Medium::Water => "Water",
        Medium::Air => "Air",
    }
}

/// Index of the `a` end of a pipe.
const A: usize = 0;
/// Index of the `b` end of a pipe.
const B: usize = 1;

fn field_name(end: usize) -> &'static str {
    if end == A { "a" } else { "b" }
}

/// What a stream is, which decides what is known about its flow. Defined by the
/// roles its components declare, never by their kind (`docs/PLAN.md` L48).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Kind {
    /// Fixed flow: at least one component fixes a flow (`is_load()`). Sense and
    /// flow are fixed.
    Coil,
    /// Sensed: no such component, but at least one with an in → out sense.
    /// Sense fixed, flow unknown; judged on real flows only (67.10.2).
    Source,
    /// Open: no component. Sense unknown, flow unknown, either sign.
    Free,
}

/// A path between branching junctions, or a closed cycle, that carries one
/// flow.
#[derive(Debug)]
struct Stream {
    /// Pipes in walk order, each with the end the walk enters it at.
    walk: Vec<(PipeIdx, usize)>,
    /// Whether the walk came back to where it started (no branching junction).
    closed: bool,
    /// Branching junction the walk starts at (`None` for a closed stream).
    start: Option<JunctionIdx>,
    /// Branching junction the walk ends at (`None` for a closed stream).
    end: Option<JunctionIdx>,
    /// Components met along the walk: (step the component is reached after,
    /// component, +1 if the walk enters it at `in`, −1 at `out`).
    comps: Vec<(usize, ComponentIdx, i8)>,
    kind: Kind,
    /// +1 if the water runs along the walk, −1 against it. `None` when the
    /// stream has no component or its components disagree.
    sense: Option<i8>,
}

/// How [`Topology::orient_mode`] treats a sensed stream (`docs/PLAN.md`
/// 67.10.2, 67.10.11).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Mode {
    /// The first orientation, on proxy flows: a sensed stream enters stage 4
    /// in its drawn sense whatever its flow.
    First,
    /// A later orientation on real flows: a sensed stream whose flow runs
    /// against its sense is `reverse_flow` (R19.5).
    Judged,
    /// Stage 4's re-orientation: open and sensed streams take the direction
    /// of their real flow, and a sensed stream running against its drawn
    /// sense is reversed.
    Follow,
}

/// The result of an orientation: the end every link is entered at, and the
/// components of the sensed streams that run against their drawn sense.
#[derive(Debug, Clone)]
pub(crate) struct Oriented {
    /// For every link, the end the fluid enters at (`0` = `a`, `1` = `b`).
    pub(crate) upstream: Vec<usize>,
    /// For every component, whether it sits on a sensed stream that runs
    /// against its drawn sense. A directed builder swaps the `in` and `out`
    /// ports of these components (R19.4: a property of the role, not the kind).
    pub(crate) reversed: Vec<bool>,
}

impl Oriented {
    /// Whether any sensed stream is reversed.
    pub(crate) fn any_reversed(&self) -> bool {
        self.reversed.iter().any(|&r| r)
    }
}

/// What stage 3 knows of a load that gets a proxy: the pass-through elements
/// just upstream of it (its lead-in), in flow order. Empty for most loads.
#[derive(Debug, Clone)]
struct LoadRole {
    lead: Vec<ComponentIdx>,
}

/// A document that passed stages 1 and 2: resolved pipe ends and the streams.
#[derive(Debug)]
pub(crate) struct Topology {
    net: Network,
    /// Resolved ends of every pipe: `[a, b]`.
    ends: Vec<[Vertex; 2]>,
    streams: Vec<Stream>,
    /// Stream of every pipe.
    stream_of: Vec<usize>,
    /// Junction id → pipes attached, with the end of the pipe at the junction.
    node_pipes: Vec<Vec<(PipeIdx, usize)>>,
}

/// Resolution of one pipe end during the document checks.
enum Resolved {
    /// Omitted end.
    Open,
    /// Reported as an issue already.
    Bad,
    /// Reported as `invalid_port`, but the end names an existing object.
    BadPort(Vertex),
    Ok(Vertex, Option<Port>),
}

/// Pipe connections collected during the document checks. Only ends that
/// passed every check are recorded, so one bad pipe does not also produce
/// confusing follow-on issues at the object it touches.
struct Connections {
    comp_in: Vec<Vec<PipeIdx>>,
    comp_out: Vec<Vec<PipeIdx>>,
    node_pipes: Vec<Vec<(PipeIdx, usize)>>,
    /// Resolved ends and ports per pipe (both `Some` when fully valid).
    ends: Vec<[Option<Vertex>; 2]>,
    /// Existing object at every end, whether or not its port is valid. Used
    /// only for the open-end suppression (connectivity by object identity).
    links: Vec<[Option<Vertex>; 2]>,
    /// Objects at the resolved end of every pipe that has an open end: the
    /// connected parts containing them may be missing a pipe on purpose.
    open_touched: Vec<Vertex>,
}

/// Runs stages 1 and 2. Returns the [`Topology`] when no stage produced an
/// error, otherwise every error of the first stage that did.
pub(crate) fn analyze(desc: &SystemDescription) -> Result<Topology, Vec<Issue>> {
    let mut issues = Vec::new();
    if !matches!(desc.version, 1 | 2) {
        issues.push(crate::unsupported_version(desc.version));
    }
    analyze_network(Network::water_from_v2(desc), issues)
}

/// [`analyze`] on a medium-neutral network, after any document-level
/// `issues`.
pub(crate) fn analyze_network(
    net: Network,
    mut issues: Vec<Issue>,
) -> Result<Topology, Vec<Issue>> {
    if net.components.is_empty() {
        issues.push(Issue::system(
            IssueCode::EmptySystem,
            match net.medium {
                Medium::Water => {
                    "The system has no components. Add at least one boiler or chiller and one coil."
                }
                Medium::Air => {
                    "The Airside drawing has no Air side coil or room. Add at least one Air \
                     side coil and one room."
                }
            },
        ));
    }
    let index = net.check_ids(&mut issues);
    net.check_parameters(&mut issues);
    let conn = check_pipes(&net, &index, &mut issues);
    check_ports(&net, &conn, &mut issues);
    if !issues.is_empty() {
        return Err(issues);
    }

    // Stage 2: every pipe end is resolved, every component port has exactly
    // one pipe and every junction at least two.
    let ends: Vec<[Vertex; 2]> = conn
        .ends
        .iter()
        .map(|e| [e[A].expect("resolved end"), e[B].expect("resolved end")])
        .collect();
    let mut topo = Topology {
        stream_of: vec![usize::MAX; net.links.len()],
        net,
        ends,
        streams: Vec::new(),
        node_pipes: conn.node_pipes,
    };
    let comp_pipe: Vec<[PipeIdx; 2]> = (0..topo.net.components.len())
        .map(|c| [conn.comp_in[c][0], conn.comp_out[c][0]])
        .collect();
    topo.check_sources(&mut issues);
    topo.build_streams(&comp_pipe, &mut issues);
    topo.check_one_way_junctions(&mut issues);
    topo.check_exclusive_series(&mut issues);
    if issues.is_empty() {
        Ok(topo)
    } else {
        Err(issues)
    }
}

// ---------------------------------------------------------------------------
// Stage 1: document checks.
// ---------------------------------------------------------------------------

/// Resolves both ends of every pipe and records the valid ones.
fn check_pipes(
    net: &Network,
    index: &HashMap<&str, ObjectRef>,
    issues: &mut Vec<Issue>,
) -> Connections {
    let mut conn = Connections {
        comp_in: vec![Vec::new(); net.components.len()],
        comp_out: vec![Vec::new(); net.components.len()],
        node_pipes: vec![Vec::new(); net.junctions.len()],
        ends: vec![[None, None]; net.links.len()],
        links: vec![[None, None]; net.links.len()],
        open_touched: Vec::new(),
    };
    for (i, pipe) in net.links.iter().enumerate() {
        let a = resolve_end(net.medium, index, pipe, A, issues);
        let b = resolve_end(net.medium, index, pipe, B, issues);
        let has_open = [&a, &b].iter().any(|r| matches!(r, Resolved::Open));
        if let (Resolved::Ok(va, _), Resolved::Ok(vb, _)) = (&a, &b)
            && va == vb
        {
            let id = pipe.a.as_ref().map_or("", |e| e.id.as_str());
            let word = link_word(net.medium);
            issues.push(
                Issue::on_object(
                    IssueCode::InvalidPipe,
                    format!(
                        "{word} {}: both of its ends are on `{id}`. Connect the {} to two \
                         different objects.",
                        pipe.id,
                        word.to_lowercase()
                    ),
                    &pipe.id,
                    None,
                )
                .with_related([id.to_owned()]),
            );
            continue;
        }
        for (end, resolved) in [(A, &a), (B, &b)] {
            if let Resolved::Ok(v, _) | Resolved::BadPort(v) = resolved {
                conn.links[i][end] = Some(*v);
            }
            let &Resolved::Ok(v, port) = resolved else {
                continue;
            };
            conn.ends[i][end] = Some(v);
            match (v, port) {
                (Vertex::Component(c), Some(Port::In)) => conn.comp_in[c].push(i),
                (Vertex::Component(c), Some(Port::Out)) => conn.comp_out[c].push(i),
                (Vertex::Component(_), None) => {}
                (Vertex::Junction(j), _) => conn.node_pipes[j].push((i, end)),
            }
        }
        if has_open {
            conn.open_touched
                .extend(conn.links[i].iter().flatten().copied());
        }
    }
    conn
}

/// Resolves one pipe end. Returns the vertex only if the end exists, the id
/// exists and the port rules hold; otherwise reports one issue.
fn resolve_end(
    medium: Medium,
    index: &HashMap<&str, ObjectRef>,
    pipe: &NetLink,
    end: usize,
    issues: &mut Vec<Issue>,
) -> Resolved {
    let field = field_name(end);
    let (word, junction) = (link_word(medium), junction_word(medium).to_lowercase());
    let word_lc = word.to_lowercase();
    let label = format!("{word} {}", pipe.id);
    let ep: &NetEnd = match if end == A { &pipe.a } else { &pipe.b } {
        Some(ep) => ep,
        None => {
            issues.push(Issue::on_object(
                IssueCode::PipeOpenEnd,
                format!(
                    "{word} {} has an open end; connect it to a connector, a {junction} or \
                     another {word_lc}, or delete it.",
                    pipe.id
                ),
                &pipe.id,
                Some(field),
            ));
            return Resolved::Open;
        }
    };
    let mut report = |code: IssueCode, msg: String| {
        issues.push(Issue::on_object(code, msg, &pipe.id, Some(field)));
        Resolved::Bad
    };
    match index.get(ep.id.as_str()) {
        None => report(
            IssueCode::UnknownReference,
            format!(
                "{label}: its `{field}` end refers to `{}`, which does not exist. \
                 Point it at an existing component or {junction}, or delete the {word_lc}.",
                ep.id
            ),
        ),
        Some(ObjectRef::Pipe(_)) => report(
            IssueCode::UnknownReference,
            format!(
                "{label}: its `{field}` end refers to `{}`, which is a {word_lc}. {word}s \
                 connect to components and {junction}s, not to other {word_lc}s.",
                ep.id
            ),
        ),
        Some(&ObjectRef::Component(c)) => match ep.port {
            Some(p) => Resolved::Ok(Vertex::Component(c), Some(p)),
            None => {
                report(
                    IssueCode::InvalidPort,
                    format!(
                        "{label}: its `{field}` end is on component `{}` but names no port. \
                         Set `port` to `in` or `out`.",
                        ep.id
                    ),
                );
                Resolved::BadPort(Vertex::Component(c))
            }
        },
        Some(&ObjectRef::Junction(j)) => match ep.port {
            Some(p) => {
                report(
                    IssueCode::InvalidPort,
                    format!(
                        "{label}: its `{field}` end is on {junction} `{}`, which has no ports, \
                         but names the `{}` port. Remove `port` from that end.",
                        ep.id,
                        port_name(p)
                    ),
                );
                Resolved::BadPort(Vertex::Junction(j))
            }
            None => Resolved::Ok(Vertex::Junction(j), None),
        },
    }
}

/// One pipe per component port; every junction at least two pipes.
///
/// A component port with no pipe, or a junction with fewer than two, is
/// usually just the other side of an open pipe end. So those two checks skip
/// objects in the same connected part (joined through pipes; open and
/// unresolved ends join nothing) as a pipe with an open end. Unrelated parts
/// are still checked.
fn check_ports(net: &Network, conn: &Connections, issues: &mut Vec<Issue>) {
    let nc = net.components.len();
    let vidx = |v: Vertex| match v {
        Vertex::Component(c) => c,
        Vertex::Junction(j) => nc + j,
    };
    let mut parent: Vec<usize> = (0..nc + net.junctions.len()).collect();
    fn find(parent: &mut [usize], mut x: usize) -> usize {
        while parent[x] != x {
            parent[x] = parent[parent[x]];
            x = parent[x];
        }
        x
    }
    for [a, b] in &conn.links {
        if let (Some(a), Some(b)) = (a, b) {
            let (ra, rb) = (find(&mut parent, vidx(*a)), find(&mut parent, vidx(*b)));
            parent[ra] = rb;
        }
    }
    let mut touched = vec![false; parent.len()];
    for &v in &conn.open_touched {
        let r = find(&mut parent, vidx(v));
        touched[r] = true;
    }
    let mut near_open_end = |v: Vertex| {
        let r = find(&mut parent, vidx(v));
        touched[r]
    };
    let pipe_ids =
        |ps: &[PipeIdx]| -> Vec<String> { ps.iter().map(|&p| net.links[p].id.clone()).collect() };
    let medium = net.medium;
    let (word_lc, junction) = (
        link_word(medium).to_lowercase(),
        junction_word(medium).to_lowercase(),
    );
    for (c, comp) in net.components.iter().enumerate() {
        let label = net.component_label(c);
        let id = comp.id.as_str();
        let is_source = comp.data.is_source();
        let is_room = matches!(comp.data, ComponentData::Room { .. });
        let delete = match medium {
            Medium::Water => "component".to_owned(),
            Medium::Air => comp.data.kind().name().to_lowercase(),
        };
        for (port, pipes) in [(Port::In, &conn.comp_in[c]), (Port::Out, &conn.comp_out[c])] {
            let name = port_name(port);
            let field = format!("ports.{name}");
            let role = match (is_source, is_room, port) {
                (true, _, Port::Out) => " (supply)",
                (true, _, Port::In) => " (return)",
                (_, true, Port::In) => " (supply air)",
                (_, true, Port::Out) => " (return air)",
                _ => "",
            };
            match pipes.len() {
                1 => {}
                0 if near_open_end(Vertex::Component(c)) => {}
                0 => issues.push(Issue::on_object(
                    IssueCode::PortUnconnected,
                    format!(
                        "{label}: the `{name}` port{role} has no {word_lc}. Connect a \
                         {word_lc} to it, or delete the {delete}."
                    ),
                    id,
                    Some(&field),
                )),
                n => issues.push(
                    Issue::on_object(
                        IssueCode::PortMultiplePipes,
                        format!(
                            "{label}: the `{name}` port{role} has {n} {word_lc}s. A component \
                             port takes exactly one {word_lc}; use a {junction} to branch."
                        ),
                        id,
                        Some(&field),
                    )
                    .with_related(pipe_ids(pipes)),
                ),
            }
        }
    }
    for (j, node) in net.junctions.iter().enumerate() {
        if conn.node_pipes[j].len() < 2 && !near_open_end(Vertex::Junction(j)) {
            let pipes: Vec<PipeIdx> = conn.node_pipes[j].iter().map(|&(p, _)| p).collect();
            let jword = junction_word(medium);
            issues.push(
                Issue::on_object(
                    IssueCode::JunctionDeadEnd,
                    format!(
                        "{jword} {} has {} {word_lc}(s); a {junction} joins at least two. \
                         Connect another {word_lc} to it, or delete it.",
                        node.id,
                        pipes.len()
                    ),
                    &node.id,
                    None,
                )
                .with_related(pipe_ids(&pipes)),
            );
        }
    }
}

// ---------------------------------------------------------------------------
// Stage 2: topology checks.
// ---------------------------------------------------------------------------

impl Topology {
    fn vertex_id(&self, v: Vertex) -> &str {
        match v {
            Vertex::Component(c) => &self.net.components[c].id,
            Vertex::Junction(j) => &self.net.junctions[j].id,
        }
    }

    fn is_branching(&self, j: JunctionIdx) -> bool {
        self.node_pipes[j].len() >= 3
    }

    /// Every object in a connected part with no boiler or chiller gets
    /// `no_source` (section 15.3: connectivity is enough).
    fn check_sources(&self, issues: &mut Vec<Issue>) {
        let nc = self.net.components.len();
        let nj = self.net.junctions.len();
        let vidx = |v: Vertex| match v {
            Vertex::Component(c) => c,
            Vertex::Junction(j) => nc + j,
        };
        let mut parent: Vec<usize> = (0..nc + nj).collect();
        fn find(parent: &mut [usize], mut x: usize) -> usize {
            while parent[x] != x {
                parent[x] = parent[parent[x]];
                x = parent[x];
            }
            x
        }
        for [a, b] in &self.ends {
            let (ra, rb) = (find(&mut parent, vidx(*a)), find(&mut parent, vidx(*b)));
            parent[ra] = rb;
        }
        let mut has_source = vec![false; nc + nj];
        for (c, comp) in self.net.components.iter().enumerate() {
            if comp.data.is_source() {
                let r = find(&mut parent, c);
                has_source[r] = true;
            }
        }
        let mut sourceless = |v: Vertex| {
            let r = find(&mut parent, vidx(v));
            !has_source[r]
        };
        let medium = self.net.medium;
        let air = medium == Medium::Air;
        let (src, jword, lword) = (
            source_word(medium),
            junction_word(medium),
            link_word(medium),
        );
        for (c, comp) in self.net.components.iter().enumerate() {
            if sourceless(Vertex::Component(c)) {
                let message = if air {
                    format!(
                        "{} is not connected to any Air side coil. Connect it with ducts to a \
                         coil's air ports.",
                        self.net.component_label(c)
                    )
                } else {
                    format!(
                        "{}: no {src} is connected to it. Connect its pipes, \
                         through pipes and junctions, to a {src}.",
                        self.net.component_label(c)
                    )
                };
                issues.push(Issue::on_object(
                    IssueCode::NoSource,
                    message,
                    &comp.id,
                    None,
                ));
            }
        }
        for (j, node) in self.net.junctions.iter().enumerate() {
            if sourceless(Vertex::Junction(j)) {
                let message = if air {
                    format!(
                        "{jword} {} is in a part of the Airside drawing with no Air side coil. \
                         Connect it, through ducts, to a coil's air ports.",
                        node.id
                    )
                } else {
                    format!(
                        "Junction {}: no {src} is connected to this junction. \
                         Connect it, through pipes, to a {src}.",
                        node.id
                    )
                };
                issues.push(Issue::on_object(
                    IssueCode::NoSource,
                    message,
                    &node.id,
                    None,
                ));
            }
        }
        for (p, pipe) in self.net.links.iter().enumerate() {
            if sourceless(self.ends[p][A]) {
                let message = if air {
                    format!(
                        "{lword} {} is in a part of the Airside drawing with no Air side coil. \
                         Connect it, through ducts and duct junctions, to a coil's air ports.",
                        pipe.id
                    )
                } else {
                    format!(
                        "Pipe {}: it is not connected to any {src}. Connect it, \
                         through pipes and junctions, to a {src}.",
                        pipe.id
                    )
                };
                issues.push(Issue::on_object(
                    IssueCode::NoSource,
                    message,
                    &pipe.id,
                    None,
                ));
            }
        }
    }

    /// The far vertex of a walk step, and the port used there.
    fn far(&self, p: PipeIdx, from_end: usize) -> (Vertex, Option<Port>) {
        let e = 1 - from_end;
        let port = match (&self.net.links[p].a, &self.net.links[p].b, e) {
            (Some(x), _, A) | (_, Some(x), B) => x.port,
            _ => None,
        };
        (self.ends[p][e], port)
    }

    /// Walks a stream from `(p0, e0)` (pipe, end the walk enters it at).
    fn walk_from(
        &self,
        comp_pipe: &[[PipeIdx; 2]],
        p0: PipeIdx,
        e0: usize,
    ) -> (Vec<(PipeIdx, usize)>, bool, Option<JunctionIdx>) {
        let mut walk = Vec::new();
        let (mut p, mut e) = (p0, e0);
        loop {
            walk.push((p, e));
            if walk.len() > self.net.links.len() {
                // Cannot happen for a valid topology; stop rather than loop.
                return (walk, false, None);
            }
            let (far, port) = self.far(p, e);
            let next = match far {
                Vertex::Component(c) => {
                    let other = if port == Some(Port::In) {
                        comp_pipe[c][1]
                    } else {
                        comp_pipe[c][0]
                    };
                    let ne = if self.ends[other][A] == far { A } else { B };
                    (other, ne)
                }
                Vertex::Junction(j) => {
                    if self.is_branching(j) {
                        return (walk, false, Some(j));
                    }
                    match self.node_pipes[j].iter().find(|&&(q, _)| q != p) {
                        Some(&(q, qe)) => (q, qe),
                        None => return (walk, false, None),
                    }
                }
            };
            if next == (p0, e0) {
                return (walk, true, None);
            }
            (p, e) = next;
        }
    }

    /// Groups pipes into streams, walks each one, fixes its sense and reports
    /// `direction_conflict`.
    fn build_streams(&mut self, comp_pipe: &[[PipeIdx; 2]], issues: &mut Vec<Issue>) {
        let np = self.net.links.len();
        let mut parent: Vec<usize> = (0..np).collect();
        fn find(parent: &mut [usize], mut x: usize) -> usize {
            while parent[x] != x {
                parent[x] = parent[parent[x]];
                x = parent[x];
            }
            x
        }
        let union = |parent: &mut Vec<usize>, a: PipeIdx, b: PipeIdx| {
            let (ra, rb) = (find(parent, a), find(parent, b));
            parent[ra] = rb;
        };
        for &[i, o] in comp_pipe {
            union(&mut parent, i, o);
        }
        for (j, pipes) in self.node_pipes.iter().enumerate() {
            if !self.is_branching(j) {
                union(&mut parent, pipes[0].0, pipes[1].0);
            }
        }
        // Groups ordered by their smallest pipe id.
        let mut order: Vec<PipeIdx> = (0..np).collect();
        order.sort_by(|&a, &b| self.net.links[a].id.cmp(&self.net.links[b].id));
        let mut group_of_root: HashMap<usize, usize> = HashMap::new();
        let mut groups: Vec<Vec<PipeIdx>> = Vec::new();
        for p in order {
            let r = find(&mut parent, p);
            let g = *group_of_root.entry(r).or_insert_with(|| {
                groups.push(Vec::new());
                groups.len() - 1
            });
            groups[g].push(p);
        }

        let mut streams = Vec::with_capacity(groups.len());
        for (s, members) in groups.iter().enumerate() {
            // Entry: the end of a member pipe at a branching junction, with
            // the smaller junction id (then the smaller pipe id). A closed
            // stream starts at its first pipe, at the end with the smaller
            // vertex id.
            let mut candidates: Vec<(PipeIdx, usize, JunctionIdx)> = Vec::new();
            for &p in members {
                for e in [A, B] {
                    if let Vertex::Junction(j) = self.ends[p][e]
                        && self.is_branching(j)
                    {
                        candidates.push((p, e, j));
                    }
                }
            }
            let (p0, e0) = candidates
                .iter()
                .min_by(|x, y| {
                    self.net.junctions[x.2]
                        .id
                        .cmp(&self.net.junctions[y.2].id)
                        .then_with(|| self.net.links[x.0].id.cmp(&self.net.links[y.0].id))
                })
                .map(|&(p, e, _)| (p, e))
                .unwrap_or_else(|| {
                    let p = members[0];
                    let e = if self.vertex_id(self.ends[p][A]) <= self.vertex_id(self.ends[p][B]) {
                        A
                    } else {
                        B
                    };
                    (p, e)
                });
            let start = match self.ends[p0][e0] {
                Vertex::Junction(j) if self.is_branching(j) => Some(j),
                _ => None,
            };
            let (walk, closed, end) = self.walk_from(comp_pipe, p0, e0);
            for &(p, _) in &walk {
                self.stream_of[p] = s;
            }
            let mut comps = Vec::new();
            for (k, &(p, e)) in walk.iter().enumerate() {
                if let (Vertex::Component(c), Some(port)) = self.far(p, e) {
                    comps.push((k, c, if port == Port::In { 1 } else { -1 }));
                }
            }
            let kind = if comps
                .iter()
                .any(|&(_, c, _)| self.net.components[c].data.is_load())
            {
                Kind::Coil
            } else if comps.is_empty() {
                Kind::Free
            } else {
                Kind::Source
            };
            streams.push(Stream {
                walk,
                closed,
                start,
                end,
                comps,
                kind,
                sense: None,
            });
        }

        let mut conflicts: Vec<Issue> = Vec::new();
        for stream in &mut streams {
            let mut conflict = false;
            let n = stream.comps.len();
            let pairs = if stream.closed {
                n
            } else {
                n.saturating_sub(1)
            };
            for i in 0..pairs {
                let (ki, ci, si) = stream.comps[i];
                let (kj, cj, sj) = stream.comps[(i + 1) % n];
                if si == sj {
                    continue;
                }
                conflict = true;
                // Pipes between the two components: steps ki+1 ..= kj, wrapping
                // round the end of a closed walk.
                let len = stream.walk.len();
                let steps: Vec<usize> = if kj > ki {
                    (ki + 1..=kj).collect()
                } else {
                    (ki + 1..len).chain(0..=kj).collect()
                };
                let port = if si == 1 { "out" } else { "in" };
                let (ida, idb) = {
                    let (x, y) = (
                        self.net.components[ci].id.to_owned(),
                        self.net.components[cj].id.to_owned(),
                    );
                    // Id order, so the answer does not depend on the walk.
                    if x <= y { (x, y) } else { (y, x) }
                };
                let (la, lb) = (self.net.component_label(ci), self.net.component_label(cj));
                let medium = self.net.medium;
                let (word, fluid, fluid_up) =
                    (link_word(medium), fluid_word(medium), fluid_cap(medium));
                let help = if port == "out" {
                    format!(
                        "{fluid_up} leaves a component through its `out` port, so connect an \
                         `out` port to an `in` port."
                    )
                } else {
                    format!(
                        "{fluid_up} enters a component through its `in` port, so connect an \
                         `in` port to an `out` port."
                    )
                };
                for k in steps {
                    let pid = &self.net.links[stream.walk[k].0].id;
                    conflicts.push(
                        Issue::on_object(
                            IssueCode::DirectionConflict,
                            format!(
                                "{word} {pid}: it joins the `{port}` port of {la} to the `{port}` \
                                 port of {lb}, so no {fluid} can flow through it. {help}"
                            ),
                            pid,
                            None,
                        )
                        .with_related([ida.clone(), idb.clone()]),
                    );
                }
            }
            if !conflict {
                stream.sense = stream.comps.first().map(|&(_, _, s)| s);
            }
        }
        conflicts.sort_by(|x, y| x.object_id.cmp(&y.object_id));
        issues.extend(conflicts);
        self.streams = streams;
    }

    /// The network this topology was built from (document order).
    pub(crate) fn network(&self) -> &Network {
        &self.net
    }

    /// The stream of the link with this id: the ids of all its links (id
    /// order) and the indices of the components met along it.
    pub(crate) fn stream_of_link(&self, id: &str) -> Option<(Vec<String>, Vec<ComponentIdx>)> {
        let p = self.net.links.iter().position(|p| p.id == id)?;
        let stream = &self.streams[self.stream_of[p]];
        let links = self
            .pipes_by_id(stream)
            .into_iter()
            .map(|q| self.net.links[q].id.clone())
            .collect();
        Some((links, stream.comps.iter().map(|&(_, c, _)| c).collect()))
    }

    /// The pipes of a stream in id order, so reports do not depend on the walk.
    fn pipes_by_id(&self, stream: &Stream) -> Vec<PipeIdx> {
        let mut pipes: Vec<PipeIdx> = stream.walk.iter().map(|&(p, _)| p).collect();
        pipes.sort_by(|&a, &b| self.net.links[a].id.cmp(&self.net.links[b].id));
        pipes
    }

    /// The end of a pipe the water enters at, when its stream has a fixed
    /// sense.
    fn upstream_ends(&self) -> Vec<Option<usize>> {
        let mut up = vec![None; self.net.links.len()];
        for s in &self.streams {
            if let Some(sense) = s.sense {
                for &(p, e) in &s.walk {
                    up[p] = Some(if sense == 1 { e } else { 1 - e });
                }
            }
        }
        up
    }

    /// The series rule (`docs/PLAN.md` 58.4, R23.4): any stream that holds two
    /// or more components whose series rule is `Exclusive` (Air side coils)
    /// gives `airside_coils_in_series` on each of them, with the others as
    /// `related_ids`. It is a structural error, so no iteration runs. The rule
    /// reads the role, never the kind; only the wording names the kind.
    fn check_exclusive_series(&self, issues: &mut Vec<Issue>) {
        let net = &self.net;
        let mut found: Vec<Issue> = Vec::new();
        for stream in &self.streams {
            let mut ids: Vec<&str> = stream
                .comps
                .iter()
                .map(|&(_, c, _)| &net.components[c])
                .filter(|comp| comp.data.series_rule() == SeriesRule::Exclusive)
                .map(|comp| comp.id.as_str())
                .collect();
            ids.sort_unstable();
            ids.dedup();
            if ids.len() < 2 {
                continue;
            }
            for &id in &ids {
                let others: Vec<String> = ids
                    .iter()
                    .filter(|&&o| o != id)
                    .map(|&o| o.to_owned())
                    .collect();
                let word = if others.len() == 1 {
                    "Air side coil"
                } else {
                    "Air side coils"
                };
                let named = match others.as_slice() {
                    [one] => one.clone(),
                    [init @ .., last] => format!("{} and {last}", init.join(", ")),
                    [] => String::new(),
                };
                found.push(
                    Issue::on_object(
                        IssueCode::AirsideCoilsInSeries,
                        format!(
                            "Coil {id}: it is in series with {word} {named} on the water side. \
                             Air side coils in series are not supported yet; put them in \
                             parallel."
                        ),
                        id,
                        None,
                    )
                    .with_related(others),
                );
            }
        }
        found.sort_by(|a, b| a.object_id.cmp(&b.object_id));
        issues.extend(found);
    }

    /// A branching junction whose attached streams all have a fixed sense and
    /// all point into it (or all out of it) cannot balance.
    fn check_one_way_junctions(&self, issues: &mut Vec<Issue>) {
        let up = self.upstream_ends();
        for (j, node) in self.net.junctions.iter().enumerate() {
            if !self.is_branching(j) {
                continue;
            }
            // `Some(true)`: the pipe brings water into the junction.
            let into: Option<Vec<bool>> = self.node_pipes[j]
                .iter()
                .map(|&(p, e)| up[p].map(|u| u != e))
                .collect();
            let Some(into) = into else { continue };
            let medium = self.net.medium;
            let fluid = fluid_word(medium);
            let (code, what) = if into.iter().all(|&i| i) {
                (IssueCode::NodeNoOutlet, format!("only receives {fluid}"))
            } else if into.iter().all(|&i| !i) {
                (IssueCode::NodeNoInlet, format!("only sends {fluid} out"))
            } else {
                continue;
            };
            let pipes: Vec<String> = self.node_pipes[j]
                .iter()
                .map(|&(p, _)| self.net.links[p].id.clone())
                .collect();
            let (jword, lword) = (junction_word(medium), link_word(medium).to_lowercase());
            issues.push(
                Issue::on_object(
                    code,
                    format!(
                        "{jword} {}: every {lword} on it {what} (judging by the ports at the \
                         far ends), so it cannot balance. Reconnect one of its {lword}s to the \
                         other kind of port.",
                        node.id
                    ),
                    &node.id,
                    None,
                )
                .with_related(pipes),
            );
        }
    }

    // -----------------------------------------------------------------------
    // Stage 3: orientation solve.
    // -----------------------------------------------------------------------

    /// The orientation proxy of every component (`docs/PLAN.md` 67.10.10): the
    /// **seed flow** of each load, its own flow rule at its seed temperature,
    /// computed by [`solve::seed_flow`], the function the iteration's seed
    /// step calls too. Sources, pass-through elements, deferred followers and
    /// junctions have none (0). There is no proxy formula per kind: a load
    /// gets a proxy by having a flow rule (R19.4).
    ///
    /// When a load's rule refuses its seed temperature, the answer is the
    /// issues of the precedence of 67.10.10 (L55): a rank-deficient balance
    /// gives its `flow_undetermined` issues, otherwise the rule errors, in
    /// component-id order, exactly as the seed step reports them.
    pub(crate) fn proxy_flows(&self) -> Result<Vec<f64>, Vec<Issue>> {
        let net = &self.net;
        let roles = self.load_roles();
        let ports = self.component_ports();
        let up = self.upstream_ends();
        let mut proxy = vec![0.0; net.components.len()];
        let mut errors: Vec<(&str, Issue)> = Vec::new();
        for (c, role) in roles.iter().enumerate() {
            let Some(role) = role else { continue };
            let comp = &net.components[c];
            // The seed walk starts at the first element of the lead-in.
            let from = role.lead.first().copied().unwrap_or(c);
            let t_seed = self
                .seed_temperature(from, &ports, &up, false)
                .or_else(|| self.seed_temperature(from, &ports, &up, true));
            let result = match t_seed {
                Some(t) => {
                    let lead: Vec<solve::LoadRef<'_>> = role
                        .lead
                        .iter()
                        .map(|&r| {
                            solve::LoadRef::new(
                                &net.components[r].id,
                                &net.components[r].data,
                                &net.rated,
                            )
                        })
                        .collect();
                    let load = solve::LoadRef::new(&comp.id, &comp.data, &net.rated);
                    solve::seed_flow(net.medium, load, &lead, t)
                }
                None => Err(Issue::system(
                    IssueCode::InternalError,
                    "Internal error (a coil has no upstream source). Please report this.",
                )),
            };
            match result {
                Ok(flow) => proxy[c] = flow,
                Err(issue) => errors.push((comp.id.as_str(), issue)),
            }
        }
        if errors.is_empty() {
            return Ok(proxy);
        }
        // A balance cannot be judged with a load whose flow is undefined, but
        // whether it is rank deficient does not depend on any flow value.
        let unit: Vec<f64> = net
            .components
            .iter()
            .map(|c| if c.data.is_load() { 1.0 } else { 0.0 })
            .collect();
        if let Err(issues) = self.orient(&unit, false) {
            let undetermined: Vec<Issue> = issues
                .into_iter()
                .filter(|i| i.code == IssueCode::FlowUndetermined)
                .collect();
            if !undetermined.is_empty() {
                return Err(undetermined);
            }
        }
        errors.sort_by(|a, b| a.0.cmp(b.0));
        Err(errors.into_iter().map(|(_, issue)| issue).collect())
    }

    /// The components of `stream` in flow order for the flow sense `sense`.
    /// A closed stream has no natural start, so it takes stage 4's: the order
    /// begins just after the out port of the source with the smallest id
    /// (byte-wise), else just after the pipe with the smallest id
    /// (`flow::build_streams`). No id of a duct or link decides it when the
    /// ring has a source (SPEC R19.4).
    fn flow_order(&self, stream: &Stream, sense: i8) -> Vec<ComponentIdx> {
        let net = &self.net;
        let mut comps: Vec<(usize, ComponentIdx)> =
            stream.comps.iter().map(|&(k, c, _)| (k, c)).collect();
        if sense == -1 {
            comps.reverse();
        }
        if stream.closed && !comps.is_empty() {
            let source = comps
                .iter()
                .enumerate()
                .filter(|&(_, &(_, c))| net.components[c].data.is_source())
                .min_by(|a, b| net.components[a.1.1].id.cmp(&net.components[b.1.1].id))
                .map(|(i, _)| i);
            let start = match source {
                Some(i) => (i + 1) % comps.len(),
                None => {
                    let w = stream
                        .walk
                        .iter()
                        .enumerate()
                        .min_by(|a, b| net.links[a.1.0].id.cmp(&net.links[b.1.0].id))
                        .map_or(0, |(w, _)| w);
                    comps
                        .iter()
                        .position(|&(k, _)| if sense == 1 { k >= w } else { k < w })
                        .unwrap_or(0)
                }
            };
            comps.rotate_left(start);
        }
        comps.into_iter().map(|(_, c)| c).collect()
    }

    /// For every component that gets a proxy (a load that is not a deferred
    /// follower), the pass-through elements just upstream of it in its
    /// stream, in flow order. Decided by roles only (`is_load`,
    /// `series_rule`, `is_pass_through`, `sets_outlet_state`), as
    /// `solve::SeriesPlan` does on the directed graph.
    fn load_roles(&self) -> Vec<Option<LoadRole>> {
        let net = &self.net;
        let mut roles: Vec<Option<LoadRole>> = vec![None; net.components.len()];
        for stream in &self.streams {
            let Some(sense) = stream.sense else { continue };
            let ordered = self.flow_order(stream, sense);
            let n = ordered.len();
            let mut governor_seen = false;
            for (i, &c) in ordered.iter().enumerate() {
                let data = &net.components[c].data;
                if !data.is_load() {
                    continue;
                }
                let is_governor = !std::mem::replace(&mut governor_seen, true);
                if !is_governor && data.series_rule() == SeriesRule::MustMatch {
                    continue;
                }
                let mut lead: Vec<ComponentIdx> = Vec::new();
                if data.sets_outlet_state() {
                    // Upstream of the load, round the ring when it is closed
                    // (`flow::lead_in` does not stop at the walk's start).
                    let reach = if stream.closed { n - 1 } else { i };
                    lead = (1..=reach)
                        .map(|t| ordered[(i + n - t) % n])
                        .take_while(|&r| net.components[r].data.is_pass_through())
                        .collect();
                    lead.reverse();
                }
                roles[c] = Some(LoadRole { lead });
            }
        }
        roles
    }

    /// For every component, its `in` and `out` connection: the pipe and the
    /// end of that pipe at the component.
    fn component_ports(&self) -> Vec<[Option<(PipeIdx, usize)>; 2]> {
        let mut ports = vec![[None; 2]; self.net.components.len()];
        for (p, link) in self.net.links.iter().enumerate() {
            for (e, end) in [(A, &link.a), (B, &link.b)] {
                if let (
                    Vertex::Component(c),
                    Some(NetEnd {
                        port: Some(port), ..
                    }),
                ) = (self.ends[p][e], end)
                {
                    ports[c][usize::from(*port == Port::Out)] = Some((p, e));
                }
            }
        }
        ports
    }

    /// The supply temperature of the source nearest upstream of component
    /// `from`: the iteration's walk (`solve::seed_temperature`: fewest links
    /// back, ties to the source whose id sorts first, byte-wise) on the
    /// topology, which has no direction yet on its open streams
    /// (`docs/PLAN.md` 67.10.10, L54). A link of a stream with a fixed sense
    /// is walked only against that sense, and a link of an open stream both
    /// ways. With `any_direction` every link is walked both ways.
    fn seed_temperature(
        &self,
        from: ComponentIdx,
        ports: &[[Option<(PipeIdx, usize)>; 2]],
        up: &[Option<usize>],
        any_direction: bool,
    ) -> Option<f64> {
        let net = &self.net;
        let mut seen = vec![false; net.links.len()];
        // (pipe, the end of it that the walk came in at); the walk looks at
        // the other end.
        let mut queue: Vec<(PipeIdx, usize)> = Vec::new();
        let (p0, e0) = ports[from][0]?;
        seen[p0] = true;
        queue.push((p0, e0));
        while !queue.is_empty() {
            let level = std::mem::take(&mut queue);
            let mut best: Option<(&str, f64)> = None;
            let mut next: Vec<(PipeIdx, usize)> = Vec::new();
            for (p, near) in level {
                let far = 1 - near;
                match self.ends[p][far] {
                    Vertex::Component(c) => match net.components[c].data.source_temp_f() {
                        Some(t) => {
                            let id = net.components[c].id.as_str();
                            if best.is_none_or(|(b, _)| id < b) {
                                best = Some((id, t));
                            }
                        }
                        None => {
                            // Through the component, to its other connection.
                            let came_in = ports[c].iter().position(|&x| x == Some((p, far)));
                            if let Some(i) = came_in
                                && let Some(other) = ports[c][1 - i]
                            {
                                next.push(other);
                            }
                        }
                    },
                    Vertex::Junction(j) => {
                        for &(q, eq) in &self.node_pipes[j] {
                            if (q, eq) == (p, far) {
                                continue;
                            }
                            // The water must be able to run from the far end
                            // of `q` to its end at this junction.
                            let possible = any_direction || up[q].is_none_or(|u| u == 1 - eq);
                            if possible {
                                next.push((q, eq));
                            }
                        }
                    }
                }
            }
            if let Some((_, t)) = best {
                return Some(t);
            }
            for (q, eq) in next {
                if !seen[q] {
                    seen[q] = true;
                    queue.push((q, eq));
                }
            }
        }
        None
    }

    /// Solves the junction balance over the streams with the given load flows
    /// and returns, for every pipe, the end the fluid enters at (`0` = `a`,
    /// `1` = `b`).
    ///
    /// `judge` is the one policy point on the direction of a sensed stream
    /// (`docs/PLAN.md` 67.10.2, 67.10.8). With `judge = false` (the first
    /// orientation, on proxy flows) a sensed stream enters stage 4 in its drawn
    /// sense whatever its proxy flow, because proxies are a guess. With
    /// `judge = true` (every later orientation, on the real flows of a stage-4
    /// pass) a sensed stream whose flow runs against its sense is
    /// `reverse_flow` (R19.5), with the one text of 67.10.3.
    pub(crate) fn orient(&self, coil_flow: &[f64], judge: bool) -> Result<Vec<usize>, Vec<Issue>> {
        let mode = if judge { Mode::Judged } else { Mode::First };
        self.orient_mode(coil_flow, mode).map(|o| o.upstream)
    }

    /// The first orientation, on proxy flows (`judge = false`).
    pub(crate) fn orient_first(&self, coil_flow: &[f64]) -> Result<Oriented, Vec<Issue>> {
        self.orient_mode(coil_flow, Mode::First)
    }

    /// The judged orientation on real flows (`judge = true`): T15's verdict,
    /// and the verdict at convergence (67.10.11).
    pub(crate) fn orient_judged(&self, coil_flow: &[f64]) -> Result<Oriented, Vec<Issue>> {
        self.orient_mode(coil_flow, Mode::Judged)
    }

    /// Follow mode (67.10.11): open streams and sensed streams take the
    /// direction of their real flow. The zero rule is unchanged.
    pub(crate) fn orient_follow(&self, coil_flow: &[f64]) -> Result<Oriented, Vec<Issue>> {
        self.orient_mode(coil_flow, Mode::Follow)
    }

    fn orient_mode(&self, coil_flow: &[f64], mode: Mode) -> Result<Oriented, Vec<Issue>> {
        let net = &self.net;
        let streams = &self.streams;
        let ns = streams.len();

        // Fixed flow of a coil stream: the first coil in the flow sense.
        let fixed: Vec<Option<f64>> = streams
            .iter()
            .map(|s| {
                if s.kind != Kind::Coil {
                    return None;
                }
                // On a ring, from the same start as stage 4 (`flow_order`).
                self.flow_order(s, s.sense.unwrap_or(1))
                    .into_iter()
                    .find(|&c| net.components[c].data.is_load())
                    .map(|c| coil_flow[c])
            })
            .collect();
        let free: Vec<usize> = (0..ns).filter(|&s| fixed[s].is_none()).collect();
        let mut column_of = vec![None; ns];
        for (k, &s) in free.iter().enumerate() {
            column_of[s] = Some(k);
        }
        let largest = net
            .components
            .iter()
            .enumerate()
            .filter(|(_, c)| c.data.is_load())
            .map(|(i, _)| coil_flow[i])
            .fold(1.0_f64, f64::max);
        let eps = ZERO_FLOW_FACTOR * largest;

        // Rows: branching junctions in id order.
        let mut rows: Vec<JunctionIdx> = (0..net.junctions.len())
            .filter(|&j| self.is_branching(j))
            .collect();
        rows.sort_by(|&a, &b| net.junctions[a].id.cmp(&net.junctions[b].id));
        let row_of: HashMap<JunctionIdx, usize> =
            rows.iter().enumerate().map(|(r, &j)| (j, r)).collect();
        let mut a = vec![vec![0.0; free.len()]; rows.len()];
        let mut b = vec![0.0; rows.len()];
        let mut row_scale = vec![0.0_f64; rows.len()];
        let mut row_coils: Vec<BTreeSet<&str>> = vec![BTreeSet::new(); rows.len()];
        for (s, stream) in streams.iter().enumerate() {
            // The reference sense of a stream is its flow sense; a free
            // stream runs from its start junction (the smaller id) to its end.
            let reference = stream.sense.unwrap_or(1);
            let (Some(start), Some(end)) = (stream.start, stream.end) else {
                continue;
            };
            let (tail, head) = if reference == 1 {
                (start, end)
            } else {
                (end, start)
            };
            for (j, sign) in [(tail, -1.0), (head, 1.0)] {
                let r = row_of[&j];
                match (fixed[s], column_of[s]) {
                    (Some(flow), _) => {
                        b[r] -= sign * flow;
                        row_scale[r] += flow.abs();
                        for &(_, c, _) in &stream.comps {
                            if net.components[c].data.is_load() {
                                row_coils[r].insert(net.components[c].id.as_str());
                            }
                        }
                    }
                    (None, Some(col)) => a[r][col] += sign,
                    (None, None) => {}
                }
            }
        }

        let elim = linalg::eliminate(&a, free.len(), &b, 0.0);
        let mut issues = Vec::new();

        // Consistency is judged per row (see `flow::solve_flows`).
        let mut conflict_rows: BTreeSet<usize> = BTreeSet::new();
        for bad in elim.inconsistent.iter().filter(|bad| {
            let scale: f64 = bad.provenance.iter().map(|&r| row_scale[r]).sum();
            bad.residual.abs() > ZERO_FLOW_FACTOR * scale.max(1.0)
        }) {
            conflict_rows.extend(bad.provenance.iter().copied());
        }
        let mut conflicts: Vec<(&str, usize)> = conflict_rows
            .iter()
            .map(|&r| (net.junctions[rows[r]].id.as_str(), r))
            .collect();
        conflicts.sort();
        let medium = net.medium;
        let (jword, lword, load) = (junction_word(medium), link_word(medium), load_word(medium));
        for (id, r) in conflicts {
            let (what, check) = match medium {
                Medium::Water => ("coil flows", "loads and dTs of the coils"),
                Medium::Air => ("room flows", "loads and setpoints of the rooms"),
            };
            issues.push(
                Issue::on_object(
                    IssueCode::FlowConflict,
                    format!(
                        "{jword} {id}: the {what} around it cannot balance (what flows in \
                         must equal what flows out). Check the {check} \
                         connected to it, or the {} layout.",
                        lword.to_lowercase()
                    ),
                    id,
                    None,
                )
                .with_related(row_coils[r].iter().copied()),
            );
        }

        let mut undetermined: Vec<usize> = elim.undetermined.iter().map(|&c| free[c]).collect();
        undetermined.sort_unstable();
        for s in undetermined {
            let stream = &streams[s];
            let mut adjacent: Vec<&str> = [stream.start, stream.end]
                .into_iter()
                .flatten()
                .map(|j| net.junctions[j].id.as_str())
                .collect();
            adjacent.sort_unstable();
            adjacent.dedup();
            for p in self.pipes_by_id(stream) {
                let message = match medium {
                    Medium::Water => format!(
                        "Pipe {}: the flow here is not set by any coil, so the flow split \
                         cannot be determined (parallel sources, a bypass, or a decoupler). \
                         Put a coil in this branch or remove the extra path.",
                        net.links[p].id
                    ),
                    Medium::Air => format!(
                        "Duct {}: the flow here is not set by any room, so the air split \
                         cannot be determined (parallel coils, a bypass, or a loop with no \
                         room). Put a room in this branch or remove the extra path.",
                        net.links[p].id
                    ),
                };
                issues.push(
                    Issue::on_object(IssueCode::FlowUndetermined, message, &net.links[p].id, None)
                        .with_related(adjacent.iter().copied()),
                );
            }
        }
        if !issues.is_empty() {
            return Err(issues);
        }

        // Signs.
        let flow_of = |s: usize| match (fixed[s], column_of[s]) {
            (Some(f), _) => f,
            (None, Some(col)) => elim.x[col],
            (None, None) => 0.0,
        };
        let flows: Vec<f64> = (0..ns).map(flow_of).collect();
        for (s, stream) in streams.iter().enumerate() {
            let f = flows[s];
            if f.abs() <= eps {
                for p in self.pipes_by_id(stream) {
                    issues.push(Issue::on_object(
                        IssueCode::ZeroFlow,
                        format!(
                            "{lword} {}: the solved flow is {:.3} lb/hr, so it carries no flow. \
                             Remove the dead branch or give it a {load}.",
                            net.links[p].id, f
                        ),
                        &net.links[p].id,
                        None,
                    ));
                }
            } else if mode == Mode::Judged && f < 0.0 && stream.kind == Kind::Source {
                issues.extend(self.reverse_flow_issues(s, &flows));
            }
        }
        if !issues.is_empty() {
            return Err(issues);
        }

        let mut upstream = vec![A; net.links.len()];
        let mut reversed = vec![false; net.components.len()];
        for (s, stream) in streams.iter().enumerate() {
            // A sensed stream runs against its drawn sense only in follow
            // mode, when its real flow is negative.
            let against = mode == Mode::Follow && stream.kind == Kind::Source && flows[s] < 0.0;
            // +1: the water runs along the walk.
            let along = match stream.sense {
                Some(sense) => (sense == 1) != against,
                None => flows[s] > 0.0,
            };
            if against {
                for &(_, c, _) in &stream.comps {
                    reversed[c] = true;
                }
            }
            for &(p, e) in &stream.walk {
                upstream[p] = if along { e } else { 1 - e };
            }
        }
        Ok(Oriented { upstream, reversed })
    }

    /// One `reverse_flow` per link of the sensed stream `s`, whose real flow
    /// is negative (`docs/PLAN.md` 67.10.3, R19.5). `flows` holds the real flow
    /// of every stream along its reference sense. The text is the same for
    /// every kind of component: it names the components of the stream and the
    /// junction balance that forces the flow backwards.
    fn reverse_flow_issues(&self, s: usize, flows: &[f64]) -> Vec<Issue> {
        let net = &self.net;
        let stream = &self.streams[s];
        let medium = net.medium;
        let (link, junction) = (link_word(medium), junction_word(medium).to_lowercase());
        let link_lc = link.to_lowercase();
        let sense = stream.sense.unwrap_or(1);

        // Components in flow order (the drawn sense), and by id.
        let mut in_flow_order: Vec<ComponentIdx> =
            stream.comps.iter().map(|&(_, c, _)| c).collect();
        if sense == -1 {
            in_flow_order.reverse();
        }
        let labels: Vec<String> = in_flow_order
            .iter()
            .map(|&c| net.component_label(c))
            .collect();
        let elements = match labels.as_slice() {
            [] => String::new(),
            [one] => one.clone(),
            [init @ .., last] => format!("{} and {last}", init.join(", ")),
        };
        let mut related: Vec<String> = in_flow_order
            .iter()
            .map(|&c| net.components[c].id.clone())
            .collect();
        related.sort_unstable();

        // The junction where the stream's flow should come from, and what the
        // other streams there take out and bring in.
        let upstream = if sense == 1 { stream.start } else { stream.end };
        let balance = upstream.map(|j| {
            let (mut out, mut inn) = (0.0_f64, 0.0_f64);
            for (t, other) in self.streams.iter().enumerate() {
                let (Some(start), Some(end)) = (other.start, other.end) else {
                    continue;
                };
                if t == s || start == end {
                    continue;
                }
                let (tail, head) = if other.sense.unwrap_or(1) == 1 {
                    (start, end)
                } else {
                    (end, start)
                };
                let f = flows[t];
                if tail == j {
                    if f > 0.0 {
                        out += f;
                    } else {
                        inn -= f;
                    }
                }
                if head == j {
                    if f > 0.0 {
                        inn += f;
                    } else {
                        out -= f;
                    }
                }
            }
            (net.junctions[j].id.as_str(), out, inn)
        });

        self.pipes_by_id(stream)
            .into_iter()
            .map(|p| {
                let id = &net.links[p].id;
                let because = match balance {
                    Some((j, out, inn)) => format!(
                        " At {junction} {j}, where this {link_lc}'s stream starts, the other \
                         {link_lc}s take {out:.3} lb/hr out but bring only {inn:.3} lb/hr in, \
                         and the difference can only come back through this stream. Reverse \
                         flow through a component is not allowed: lower the flow taken out at \
                         {j}, or give {j} another supply."
                    ),
                    None => " Reverse flow through a component is not allowed.".to_owned(),
                };
                Issue::on_object(
                    IssueCode::ReverseFlow,
                    format!(
                        "{link} {id}: the real flows need {:.3} lb/hr to run backwards through \
                         {elements} (out port to in port).{because}",
                        -flows[s]
                    ),
                    id,
                    None,
                )
                .with_related(related.clone())
            })
            .collect()
    }
}
