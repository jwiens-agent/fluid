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
//!    `reverse_flow`, `zero_flow`). A free stream whose proxy flow is zero is
//!    not rejected here: it is *provisional*, takes a sense from an outward
//!    search from the sources (so every object is reachable and every
//!    junction has an inlet and an outlet), and stage 4's real flows decide it.
//!
//! Every tie-break uses ids, never record order or which end is called `a`,
//! so the answer does not depend on how the document was written.

use std::collections::{BTreeSet, HashMap};

use crate::flow::ZERO_FLOW_FACTOR;
use crate::graph::{ComponentIdx, JunctionIdx, ObjectRef, PipeIdx, Vertex};
use crate::linalg;
use crate::model::{Component, Pipe, PipeEnd, Port, SystemDescription};
use crate::result::{Issue, IssueCode};
use crate::water::{T_MAX_F, T_MIN_F};

/// Index of the `a` end of a pipe.
const A: usize = 0;
/// Index of the `b` end of a pipe.
const B: usize = 1;

fn field_name(end: usize) -> &'static str {
    if end == A { "a" } else { "b" }
}

fn port_name(p: Port) -> &'static str {
    match p {
        Port::In => "in",
        Port::Out => "out",
    }
}

fn component_label(c: &Component) -> String {
    match c {
        Component::Boiler(s) => format!("Boiler {}", s.id),
        Component::Chiller(s) => format!("Chiller {}", s.id),
        Component::Coil(s) => format!("Coil {}", s.id),
    }
}

fn is_coil(c: &Component) -> bool {
    matches!(c, Component::Coil(_))
}

/// What a stream is, which decides what is known about its flow.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Kind {
    /// At least one coil: sense and flow are fixed.
    Coil,
    /// Sources but no coil: sense fixed, flow unknown and must be positive.
    Source,
    /// No component: sense unknown, flow unknown and may take either sign.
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

/// A document that passed stages 1 and 2: resolved pipe ends and the streams.
#[derive(Debug)]
pub(crate) struct Topology<'a> {
    desc: &'a SystemDescription,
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
pub(crate) fn analyze(desc: &SystemDescription) -> Result<Topology<'_>, Vec<Issue>> {
    let mut issues = Vec::new();
    if !matches!(desc.version, 1 | 2) {
        issues.push(crate::unsupported_version(desc.version));
    }
    if desc.components.is_empty() {
        issues.push(Issue::system(
            IssueCode::EmptySystem,
            "The system has no components. Add at least one boiler or chiller and one coil.",
        ));
    }
    let index = check_ids(desc, &mut issues);
    check_parameters(desc, &mut issues);
    let conn = check_pipes(desc, &index, &mut issues);
    check_ports(desc, &conn, &mut issues);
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
        desc,
        ends,
        streams: Vec::new(),
        stream_of: vec![usize::MAX; desc.pipes.len()],
        node_pipes: conn.node_pipes,
    };
    let comp_pipe: Vec<[PipeIdx; 2]> = (0..desc.components.len())
        .map(|c| [conn.comp_in[c][0], conn.comp_out[c][0]])
        .collect();
    topo.check_sources(&mut issues);
    topo.build_streams(&comp_pipe, &mut issues);
    topo.check_one_way_junctions(&mut issues);
    if issues.is_empty() {
        Ok(topo)
    } else {
        Err(issues)
    }
}

// ---------------------------------------------------------------------------
// Stage 1: document checks.
// ---------------------------------------------------------------------------

fn object_label(desc: &SystemDescription, r: ObjectRef) -> String {
    match r {
        ObjectRef::Component(i) => component_label(&desc.components[i]),
        ObjectRef::Junction(i) => format!("Junction {}", desc.nodes[i].id),
        ObjectRef::Pipe(i) => format!("Pipe {}", desc.pipes[i].id),
    }
}

/// Ids must be unique across components, junctions and pipes together.
/// Returns the id lookup (first occurrence wins).
fn check_ids<'a>(
    desc: &'a SystemDescription,
    issues: &mut Vec<Issue>,
) -> HashMap<&'a str, ObjectRef> {
    let mut index: HashMap<&str, ObjectRef> = HashMap::new();
    let all = desc
        .components
        .iter()
        .enumerate()
        .map(|(i, c)| (c.id(), ObjectRef::Component(i)))
        .chain(
            desc.nodes
                .iter()
                .enumerate()
                .map(|(i, n)| (n.id.as_str(), ObjectRef::Junction(i))),
        )
        .chain(
            desc.pipes
                .iter()
                .enumerate()
                .map(|(i, p)| (p.id.as_str(), ObjectRef::Pipe(i))),
        );
    for (id, r) in all {
        match index.get(id) {
            None => {
                index.insert(id, r);
            }
            Some(&first) => issues.push(Issue::on_object(
                IssueCode::DuplicateId,
                format!(
                    "{} uses the id `{id}`, which already belongs to {}. \
                     Give every component, junction and pipe its own id.",
                    object_label(desc, r),
                    object_label(desc, first)
                ),
                id,
                Some("id"),
            )),
        }
    }
    index
}

fn check_parameters(desc: &SystemDescription, issues: &mut Vec<Issue>) {
    for c in &desc.components {
        let label = component_label(c);
        match c {
            Component::Boiler(s) | Component::Chiller(s) => {
                let t = s.parameters.supply_temp_f;
                if !(t.is_finite() && (T_MIN_F..=T_MAX_F).contains(&t)) {
                    issues.push(Issue::on_object(
                        IssueCode::InvalidParameter,
                        format!(
                            "{label}: supply temperature must be a number from {T_MIN_F} to \
                             {T_MAX_F} F (got {t}). Set a temperature in that range."
                        ),
                        &s.id,
                        Some("parameters.supply_temp_f"),
                    ));
                }
            }
            Component::Coil(s) => {
                let p = &s.parameters;
                if !(p.load_btu_hr.is_finite() && p.load_btu_hr > 0.0) {
                    issues.push(Issue::on_object(
                        IssueCode::InvalidParameter,
                        format!(
                            "{label}: load must be a number greater than 0 BTU/hr (got {}). \
                             Enter a positive load.",
                            p.load_btu_hr
                        ),
                        &s.id,
                        Some("parameters.load_btu_hr"),
                    ));
                }
                if !(p.dt_f.is_finite() && p.dt_f > 0.0) {
                    issues.push(Issue::on_object(
                        IssueCode::InvalidParameter,
                        format!(
                            "{label}: design dT must be a number greater than 0 F (got {}). \
                             Enter a positive dT.",
                            p.dt_f
                        ),
                        &s.id,
                        Some("parameters.dt_f"),
                    ));
                }
            }
        }
    }
}

/// Resolves both ends of every pipe and records the valid ones.
fn check_pipes(
    desc: &SystemDescription,
    index: &HashMap<&str, ObjectRef>,
    issues: &mut Vec<Issue>,
) -> Connections {
    let mut conn = Connections {
        comp_in: vec![Vec::new(); desc.components.len()],
        comp_out: vec![Vec::new(); desc.components.len()],
        node_pipes: vec![Vec::new(); desc.nodes.len()],
        ends: vec![[None, None]; desc.pipes.len()],
        links: vec![[None, None]; desc.pipes.len()],
        open_touched: Vec::new(),
    };
    for (i, pipe) in desc.pipes.iter().enumerate() {
        let a = resolve_end(index, pipe, A, issues);
        let b = resolve_end(index, pipe, B, issues);
        let has_open = [&a, &b].iter().any(|r| matches!(r, Resolved::Open));
        if let (Resolved::Ok(va, _), Resolved::Ok(vb, _)) = (&a, &b)
            && va == vb
        {
            let id = pipe.a.as_ref().map_or("", |e| e.id.as_str());
            issues.push(
                Issue::on_object(
                    IssueCode::InvalidPipe,
                    format!(
                        "Pipe {}: both of its ends are on `{id}`. Connect the pipe to two \
                         different objects.",
                        pipe.id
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
    index: &HashMap<&str, ObjectRef>,
    pipe: &Pipe,
    end: usize,
    issues: &mut Vec<Issue>,
) -> Resolved {
    let field = field_name(end);
    let label = format!("Pipe {}", pipe.id);
    let ep: &PipeEnd = match if end == A { &pipe.a } else { &pipe.b } {
        Some(ep) => ep,
        None => {
            issues.push(Issue::on_object(
                IssueCode::PipeOpenEnd,
                format!(
                    "Pipe {} has an open end; connect it to a connector, a junction or \
                     another pipe, or delete it.",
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
                 Point it at an existing component or junction, or delete the pipe.",
                ep.id
            ),
        ),
        Some(ObjectRef::Pipe(_)) => report(
            IssueCode::UnknownReference,
            format!(
                "{label}: its `{field}` end refers to `{}`, which is a pipe. Pipes connect \
                 to components and junctions, not to other pipes.",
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
                        "{label}: its `{field}` end is on junction `{}`, which has no ports, \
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
fn check_ports(desc: &SystemDescription, conn: &Connections, issues: &mut Vec<Issue>) {
    let nc = desc.components.len();
    let vidx = |v: Vertex| match v {
        Vertex::Component(c) => c,
        Vertex::Junction(j) => nc + j,
    };
    let mut parent: Vec<usize> = (0..nc + desc.nodes.len()).collect();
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
        |ps: &[PipeIdx]| -> Vec<String> { ps.iter().map(|&p| desc.pipes[p].id.clone()).collect() };
    for (c, comp) in desc.components.iter().enumerate() {
        let label = component_label(comp);
        let id = comp.id();
        let is_source = !is_coil(comp);
        for (port, pipes) in [(Port::In, &conn.comp_in[c]), (Port::Out, &conn.comp_out[c])] {
            let name = port_name(port);
            let field = format!("ports.{name}");
            let role = match (is_source, port) {
                (true, Port::Out) => " (supply)",
                (true, Port::In) => " (return)",
                _ => "",
            };
            match pipes.len() {
                1 => {}
                0 if near_open_end(Vertex::Component(c)) => {}
                0 => issues.push(Issue::on_object(
                    IssueCode::PortUnconnected,
                    format!(
                        "{label}: the `{name}` port{role} has no pipe. Connect a pipe to it, \
                         or delete the component."
                    ),
                    id,
                    Some(&field),
                )),
                n => issues.push(
                    Issue::on_object(
                        IssueCode::PortMultiplePipes,
                        format!(
                            "{label}: the `{name}` port{role} has {n} pipes. A component port \
                             takes exactly one pipe; use a junction to branch."
                        ),
                        id,
                        Some(&field),
                    )
                    .with_related(pipe_ids(pipes)),
                ),
            }
        }
    }
    for (j, node) in desc.nodes.iter().enumerate() {
        if conn.node_pipes[j].len() < 2 && !near_open_end(Vertex::Junction(j)) {
            let pipes: Vec<PipeIdx> = conn.node_pipes[j].iter().map(|&(p, _)| p).collect();
            issues.push(
                Issue::on_object(
                    IssueCode::JunctionDeadEnd,
                    format!(
                        "Junction {} has {} pipe(s); a junction joins at least two. Connect \
                         another pipe to it, or delete it.",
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

impl Topology<'_> {
    fn vertex_id(&self, v: Vertex) -> &str {
        match v {
            Vertex::Component(c) => self.desc.components[c].id(),
            Vertex::Junction(j) => &self.desc.nodes[j].id,
        }
    }

    fn is_branching(&self, j: JunctionIdx) -> bool {
        self.node_pipes[j].len() >= 3
    }

    /// Every object in a connected part with no boiler or chiller gets
    /// `no_source` (section 15.3: connectivity is enough).
    fn check_sources(&self, issues: &mut Vec<Issue>) {
        let nc = self.desc.components.len();
        let nj = self.desc.nodes.len();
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
        for (c, comp) in self.desc.components.iter().enumerate() {
            if !is_coil(comp) {
                let r = find(&mut parent, c);
                has_source[r] = true;
            }
        }
        let mut sourceless = |v: Vertex| {
            let r = find(&mut parent, vidx(v));
            !has_source[r]
        };
        for (c, comp) in self.desc.components.iter().enumerate() {
            if sourceless(Vertex::Component(c)) {
                issues.push(Issue::on_object(
                    IssueCode::NoSource,
                    format!(
                        "{}: no boiler or chiller is connected to it. Connect its pipes, \
                         through pipes and junctions, to a boiler or chiller.",
                        component_label(comp)
                    ),
                    comp.id(),
                    None,
                ));
            }
        }
        for (j, node) in self.desc.nodes.iter().enumerate() {
            if sourceless(Vertex::Junction(j)) {
                issues.push(Issue::on_object(
                    IssueCode::NoSource,
                    format!(
                        "Junction {}: no boiler or chiller is connected to this junction. \
                         Connect it, through pipes, to a boiler or chiller.",
                        node.id
                    ),
                    &node.id,
                    None,
                ));
            }
        }
        for (p, pipe) in self.desc.pipes.iter().enumerate() {
            if sourceless(self.ends[p][A]) {
                issues.push(Issue::on_object(
                    IssueCode::NoSource,
                    format!(
                        "Pipe {}: it is not connected to any boiler or chiller. Connect it, \
                         through pipes and junctions, to a boiler or chiller.",
                        pipe.id
                    ),
                    &pipe.id,
                    None,
                ));
            }
        }
    }

    /// The far vertex of a walk step, and the port used there.
    fn far(&self, p: PipeIdx, from_end: usize) -> (Vertex, Option<Port>) {
        let e = 1 - from_end;
        let port = match (&self.desc.pipes[p].a, &self.desc.pipes[p].b, e) {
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
            if walk.len() > self.desc.pipes.len() {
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
        let np = self.desc.pipes.len();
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
        order.sort_by(|&a, &b| self.desc.pipes[a].id.cmp(&self.desc.pipes[b].id));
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
                    self.desc.nodes[x.2]
                        .id
                        .cmp(&self.desc.nodes[y.2].id)
                        .then_with(|| self.desc.pipes[x.0].id.cmp(&self.desc.pipes[y.0].id))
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
                .any(|&(_, c, _)| is_coil(&self.desc.components[c]))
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
                        self.desc.components[ci].id().to_owned(),
                        self.desc.components[cj].id().to_owned(),
                    );
                    // Id order, so the answer does not depend on the walk.
                    if x <= y { (x, y) } else { (y, x) }
                };
                let (la, lb) = (
                    component_label(&self.desc.components[ci]),
                    component_label(&self.desc.components[cj]),
                );
                let help = if port == "out" {
                    "Water leaves a component through its `out` port, so connect an `out` \
                     port to an `in` port."
                } else {
                    "Water enters a component through its `in` port, so connect an `in` port \
                     to an `out` port."
                };
                for k in steps {
                    let pid = &self.desc.pipes[stream.walk[k].0].id;
                    conflicts.push(
                        Issue::on_object(
                            IssueCode::DirectionConflict,
                            format!(
                                "Pipe {pid}: it joins the `{port}` port of {la} to the `{port}` \
                                 port of {lb}, so no water can flow through it. {help}"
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

    /// Whether the pipe with this id is in a stream with no component (a free
    /// stream, whose flow sense is unknown until the water balance is solved).
    pub(crate) fn is_free_pipe(&self, id: &str) -> bool {
        self.desc
            .pipes
            .iter()
            .position(|p| p.id == id)
            .is_some_and(|p| self.streams[self.stream_of[p]].kind == Kind::Free)
    }

    /// The boilers and chillers on the stream of the pipe with this id, when
    /// it is a source stream (sources but no coil).
    pub(crate) fn source_stream_sources(&self, id: &str) -> Option<Vec<String>> {
        let p = self.desc.pipes.iter().position(|p| p.id == id)?;
        let stream = &self.streams[self.stream_of[p]];
        (stream.kind == Kind::Source).then(|| {
            stream
                .comps
                .iter()
                .map(|&(_, c, _)| self.desc.components[c].id().to_owned())
                .collect()
        })
    }

    /// The pipes of a stream in id order, so reports do not depend on the walk.
    fn pipes_by_id(&self, stream: &Stream) -> Vec<PipeIdx> {
        let mut pipes: Vec<PipeIdx> = stream.walk.iter().map(|&(p, _)| p).collect();
        pipes.sort_by(|&a, &b| self.desc.pipes[a].id.cmp(&self.desc.pipes[b].id));
        pipes
    }

    /// The end of a pipe the water enters at, when its stream has a fixed
    /// sense.
    fn upstream_ends(&self) -> Vec<Option<usize>> {
        let mut up = vec![None; self.desc.pipes.len()];
        for s in &self.streams {
            if let Some(sense) = s.sense {
                for &(p, e) in &s.walk {
                    up[p] = Some(if sense == 1 { e } else { 1 - e });
                }
            }
        }
        up
    }

    /// A branching junction whose attached streams all have a fixed sense and
    /// all point into it (or all out of it) cannot balance.
    fn check_one_way_junctions(&self, issues: &mut Vec<Issue>) {
        let up = self.upstream_ends();
        for (j, node) in self.desc.nodes.iter().enumerate() {
            if !self.is_branching(j) {
                continue;
            }
            // `Some(true)`: the pipe brings water into the junction.
            let into: Option<Vec<bool>> = self.node_pipes[j]
                .iter()
                .map(|&(p, e)| up[p].map(|u| u != e))
                .collect();
            let Some(into) = into else { continue };
            let (code, what) = if into.iter().all(|&i| i) {
                (IssueCode::NodeNoOutlet, "only receives water")
            } else if into.iter().all(|&i| !i) {
                (IssueCode::NodeNoInlet, "only sends water out")
            } else {
                continue;
            };
            let pipes: Vec<String> = self.node_pipes[j]
                .iter()
                .map(|&(p, _)| self.desc.pipes[p].id.clone())
                .collect();
            issues.push(
                Issue::on_object(
                    code,
                    format!(
                        "Junction {}: every pipe on it {what} (judging by the ports at the \
                         far ends), so it cannot balance. Reconnect one of its pipes to the \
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

    /// The proxy flow of every component for the first orientation:
    /// `Q / dT` for a coil (lb/hr with a unit heat capacity), 0 otherwise.
    pub(crate) fn proxy_flows(&self) -> Vec<f64> {
        self.desc
            .components
            .iter()
            .map(|c| match c {
                Component::Coil(k) => k.parameters.load_btu_hr / k.parameters.dt_f,
                _ => 0.0,
            })
            .collect()
    }

    /// Solves the junction balance over the streams with the given coil flows
    /// and returns, for every pipe, the end the water enters at (`0` = `a`,
    /// `1` = `b`).
    pub(crate) fn orient(&self, coil_flow: &[f64]) -> Result<Vec<usize>, Vec<Issue>> {
        let desc = self.desc;
        let streams = &self.streams;
        let ns = streams.len();

        // Fixed flow of a coil stream: the first coil in the flow sense.
        let fixed: Vec<Option<f64>> = streams
            .iter()
            .map(|s| {
                if s.kind != Kind::Coil {
                    return None;
                }
                let mut coils = s
                    .comps
                    .iter()
                    .filter(|&&(_, c, _)| is_coil(&desc.components[c]));
                let governor = if s.sense == Some(-1) {
                    coils.next_back()
                } else {
                    coils.next()
                };
                governor.map(|&(_, c, _)| coil_flow[c])
            })
            .collect();
        let free: Vec<usize> = (0..ns).filter(|&s| fixed[s].is_none()).collect();
        let mut column_of = vec![None; ns];
        for (k, &s) in free.iter().enumerate() {
            column_of[s] = Some(k);
        }
        let largest = desc
            .components
            .iter()
            .enumerate()
            .filter(|(_, c)| is_coil(c))
            .map(|(i, _)| coil_flow[i])
            .fold(1.0_f64, f64::max);
        let eps = ZERO_FLOW_FACTOR * largest;

        // Rows: branching junctions in id order.
        let mut rows: Vec<JunctionIdx> = (0..desc.nodes.len())
            .filter(|&j| self.is_branching(j))
            .collect();
        rows.sort_by(|&a, &b| desc.nodes[a].id.cmp(&desc.nodes[b].id));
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
                            if is_coil(&desc.components[c]) {
                                row_coils[r].insert(desc.components[c].id());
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
            .map(|&r| (desc.nodes[rows[r]].id.as_str(), r))
            .collect();
        conflicts.sort();
        for (id, r) in conflicts {
            issues.push(
                Issue::on_object(
                    IssueCode::FlowConflict,
                    format!(
                        "Junction {id}: the coil flows around it cannot balance (what flows in \
                         must equal what flows out). Check the loads and dTs of the coils \
                         connected to it, or the pipe layout."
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
                .map(|j| desc.nodes[j].id.as_str())
                .collect();
            adjacent.sort_unstable();
            adjacent.dedup();
            for p in self.pipes_by_id(stream) {
                issues.push(
                    Issue::on_object(
                        IssueCode::FlowUndetermined,
                        format!(
                            "Pipe {}: the flow here is not set by any coil, so the flow split \
                             cannot be determined (parallel sources, a bypass, or a decoupler). \
                             Put a coil in this branch or remove the extra path.",
                            desc.pipes[p].id
                        ),
                        &desc.pipes[p].id,
                        None,
                    )
                    .with_related(adjacent.iter().copied()),
                );
            }
        }
        if !issues.is_empty() {
            return Err(issues);
        }

        // Signs.
        // A free stream with no flow in the proxies is provisional (section
        // 15.1): the real flows decide it in stage 4.
        let provisional: Vec<bool> = streams
            .iter()
            .enumerate()
            .map(|(s, stream)| {
                stream.kind == Kind::Free
                    && stream.start.is_some()
                    && stream.start != stream.end
                    && match (fixed[s], column_of[s]) {
                        (Some(f), _) => f,
                        (None, Some(col)) => elim.x[col],
                        (None, None) => 0.0,
                    }
                    .abs()
                        <= eps
            })
            .collect();
        let flow_of = |s: usize| match (fixed[s], column_of[s]) {
            (Some(f), _) => f,
            (None, Some(col)) => elim.x[col],
            (None, None) => 0.0,
        };
        for (s, stream) in streams.iter().enumerate() {
            let f = flow_of(s);
            if f.abs() <= eps {
                if provisional[s] {
                    continue;
                }
                for p in self.pipes_by_id(stream) {
                    issues.push(Issue::on_object(
                        IssueCode::ZeroFlow,
                        format!(
                            "Pipe {}: the solved flow is {:.3} lb/hr, so it carries no flow. \
                             Remove the dead branch or give it a coil.",
                            desc.pipes[p].id, f
                        ),
                        &desc.pipes[p].id,
                        None,
                    ));
                }
            } else if f < 0.0 && stream.kind == Kind::Source {
                let sources: Vec<String> = stream
                    .comps
                    .iter()
                    .map(|&(_, c, _)| desc.components[c].id().to_owned())
                    .collect();
                for p in self.pipes_by_id(stream) {
                    issues.push(
                        Issue::on_object(
                            IssueCode::ReverseFlow,
                            format!(
                                "Pipe {}: the flow balance needs {:.3} lb/hr to run backwards \
                                 through a boiler or chiller. Reconnect the source so the \
                                 coils are fed from its `out` port.",
                                desc.pipes[p].id, -f
                            ),
                            &desc.pipes[p].id,
                            None,
                        )
                        .with_related(sources.clone()),
                    );
                }
            }
        }
        if !issues.is_empty() {
            return Err(issues);
        }

        let mut upstream = vec![A; desc.pipes.len()];
        for (s, stream) in streams.iter().enumerate() {
            // +1: the water runs along the walk.
            let along = match stream.sense {
                Some(sense) => sense == 1,
                None if provisional[s] => continue,
                None => flow_of(s) > 0.0,
            };
            for &(p, e) in &stream.walk {
                upstream[p] = if along { e } else { 1 - e };
            }
        }
        self.orient_provisional(&mut upstream, &provisional);
        Ok(upstream)
    }

    /// The outward search of section 15.1. Every non-provisional pipe is
    /// already oriented; this gives each provisional stream a sense so that
    /// every object is reachable from a source and every junction has an
    /// inlet and an outlet (so stage 4's v1 validation cannot fail).
    ///
    /// Reach rule: a junction, when first reached, orients all its unoriented
    /// provisional streams away from itself (smallest pipe id first,
    /// depth-first) if it was reached through a provisional stream or has no
    /// fixed outlet. Search loop: (1) follow the smallest-id oriented pipe
    /// from a reached end to an unreached object; (2) else take the unoriented
    /// provisional stream with a reached end and the smallest pipe id: one end
    /// reached orients it away from that end, both ends reached give it its
    /// reference sense; (3) else stop. Every tie-break uses ids.
    fn orient_provisional(&self, upstream: &mut [usize], provisional: &[bool]) {
        let desc = self.desc;
        let n_comp = desc.components.len();
        let index = |v: Vertex| match v {
            Vertex::Component(c) => c,
            Vertex::Junction(j) => n_comp + j,
        };
        // Smallest pipe id of every provisional stream; `None` once oriented.
        let mut pending: Vec<Option<&str>> = self
            .streams
            .iter()
            .enumerate()
            .map(|(s, stream)| {
                if provisional[s] {
                    let first = self.pipes_by_id(stream)[0];
                    Some(desc.pipes[first].id.as_str())
                } else {
                    None
                }
            })
            .collect();
        let mut state = Search {
            topo: self,
            provisional,
            pending: &mut pending,
            upstream,
            reached: vec![false; n_comp + desc.nodes.len()],
        };
        for (i, c) in desc.components.iter().enumerate() {
            if !is_coil(c) {
                state.reached[i] = true;
            }
        }
        loop {
            // 1. Follow the smallest-id oriented pipe out of the reached part.
            let mut follow: Option<(&str, Vertex)> = None;
            for (p, ends) in self.ends.iter().enumerate() {
                if state.pending[self.stream_of[p]].is_some() {
                    continue;
                }
                let up = state.upstream[p];
                let (from, to) = (ends[up], ends[1 - up]);
                if state.reached[index(from)] && !state.reached[index(to)] {
                    let id = desc.pipes[p].id.as_str();
                    if follow.is_none_or(|(b, _)| id < b) {
                        follow = Some((id, to));
                    }
                }
            }
            if let Some((_, to)) = follow {
                state.reach(to, false);
                continue;
            }
            // 2. The unoriented provisional stream with a reached end and the
            // smallest pipe id.
            let mut pick: Option<(&str, usize)> = None;
            for (s, stream) in self.streams.iter().enumerate() {
                let Some(id) = state.pending[s] else { continue };
                let touched = [stream.start, stream.end]
                    .into_iter()
                    .flatten()
                    .any(|j| state.reached[n_comp + j]);
                if touched && pick.is_none_or(|(b, _)| id < b) {
                    pick = Some((id, s));
                }
            }
            let Some((_, s)) = pick else { break };
            let stream = &self.streams[s];
            let (Some(start), Some(end)) = (stream.start, stream.end) else {
                break;
            };
            match (state.reached[n_comp + start], state.reached[n_comp + end]) {
                (true, false) => state.orient_from(s, start),
                (false, true) => state.orient_from(s, end),
                _ => {
                    let smaller = if desc.nodes[start].id <= desc.nodes[end].id {
                        start
                    } else {
                        end
                    };
                    state.orient_from(s, smaller);
                }
            }
        }
        // Not reachable for a drawing that passed stages 1-2 (section 15.1);
        // keep any leftover stream in its reference sense.
        for s in 0..self.streams.len() {
            if state.pending[s].is_some()
                && let (Some(a), Some(b)) = (self.streams[s].start, self.streams[s].end)
            {
                let smaller = if desc.nodes[a].id <= desc.nodes[b].id {
                    a
                } else {
                    b
                };
                state.orient_from(s, smaller);
            }
        }
    }
}

/// State of the outward search for provisional senses
/// ([`Topology::orient_provisional`]).
struct Search<'a, 'b> {
    topo: &'b Topology<'a>,
    provisional: &'b [bool],
    /// Smallest pipe id of each provisional stream not yet oriented.
    pending: &'b mut [Option<&'b str>],
    upstream: &'b mut [usize],
    /// Per object: components first, then junctions.
    reached: Vec<bool>,
}

impl Search<'_, '_> {
    /// Marks an object reached. A junction applies the reach rule.
    fn reach(&mut self, v: Vertex, through_provisional: bool) {
        let n_comp = self.topo.desc.components.len();
        match v {
            Vertex::Component(c) => self.reached[c] = true,
            Vertex::Junction(j) => {
                if self.reached[n_comp + j] {
                    return;
                }
                self.reached[n_comp + j] = true;
                if !through_provisional && self.has_fixed_outlet(j) {
                    return;
                }
                let mut streams: Vec<(&str, usize)> = self
                    .topo
                    .streams
                    .iter()
                    .enumerate()
                    .filter(|(_, st)| st.start == Some(j) || st.end == Some(j))
                    .filter_map(|(s, _)| self.pending[s].map(|id| (id, s)))
                    .collect();
                streams.sort_unstable();
                for (_, s) in streams {
                    // A deeper step may have oriented it already.
                    if self.pending[s].is_some() {
                        self.orient_from(s, j);
                    }
                }
            }
        }
    }

    /// Whether a non-provisional stream leaves the junction.
    fn has_fixed_outlet(&self, j: JunctionIdx) -> bool {
        self.topo.node_pipes[j]
            .iter()
            .any(|&(p, e)| !self.provisional[self.topo.stream_of[p]] && self.upstream[p] == e)
    }

    /// Orients a provisional stream away from its end junction `from`, then
    /// reaches its far end through a provisional stream.
    fn orient_from(&mut self, s: usize, from: JunctionIdx) {
        let stream = &self.topo.streams[s];
        let along = stream.start == Some(from);
        for &(p, e) in &stream.walk {
            self.upstream[p] = if along { e } else { 1 - e };
        }
        self.pending[s] = None;
        let n_comp = self.topo.desc.components.len();
        // The whole stream is reached, interior junctions included.
        for &(p, _) in &stream.walk {
            for v in self.topo.ends[p] {
                if let Vertex::Junction(j) = v
                    && Some(j) != stream.start
                    && Some(j) != stream.end
                {
                    self.reached[n_comp + j] = true;
                }
            }
        }
        if let (Some(a), Some(b)) = (stream.start, stream.end) {
            let far = if along { b } else { a };
            self.reach(Vertex::Junction(far), true);
        }
    }
}
