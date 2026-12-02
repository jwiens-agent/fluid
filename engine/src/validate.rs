//! Validation of a parsed `SystemDescription`: value/reference/port checks,
//! reachability and upstream-source tracking (section 4.1 of
//! `docs/PLAN.md`).
//!
//! [`validate`] collects every problem it can find (never fail-fast) and
//! either returns the validated [`Graph`] or all the issues.
//!
//! The checks run in two stages:
//!
//! 1. Document checks: version, empty system, duplicate ids, parameter
//!    values, pipe endpoints and port rules, one pipe per component port,
//!    junction inlets and outlets. All issues from this stage are reported
//!    together.
//! 2. Graph checks: reachability downstream of a source (`no_source`). These
//!    run unless stage 1 found a *topology* issue (`empty_system`,
//!    `duplicate_id`, `unknown_reference`, `invalid_port`, `invalid_pipe`,
//!    `port_unconnected`, `port_multiple_pipes`, `node_no_inlet`,
//!    `node_no_outlet`), because a missing pipe or a bad reference would
//!    cascade into a `no_source` on everything downstream of the gap.
//!    `unsupported_version` and `invalid_parameter` do not affect
//!    connectivity, so they do not suppress stage 2: their issues and any
//!    `no_source` issues are returned together, stage 1 first. Fix the
//!    topology issues and the `no_source` issues (if any) appear next.
//!
//! The graph (with upstream sources) is returned only when there are no
//! issues at all.

use std::collections::{HashMap, HashSet};

use crate::graph::{
    ComponentData, Graph, GraphComponent, GraphJunction, GraphPipe, ObjectRef, PipeIdx, Vertex,
};
use crate::model::Port;
use crate::model::v1::{Component, Endpoint, Pipe, SCHEMA_VERSION, SystemDescription};
use crate::result::{Issue, IssueCode};
use crate::water::{T_MAX_F, T_MIN_F};

/// Which end of a pipe an endpoint is.
#[derive(Clone, Copy)]
enum End {
    From,
    To,
}

impl End {
    fn field(self) -> &'static str {
        match self {
            End::From => "from",
            End::To => "to",
        }
    }

    /// The only component port allowed at this end of a pipe.
    fn port(self) -> Port {
        match self {
            End::From => Port::Out,
            End::To => Port::In,
        }
    }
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

fn object_label(desc: &SystemDescription, r: ObjectRef) -> String {
    match r {
        ObjectRef::Component(i) => component_label(&desc.components[i]),
        ObjectRef::Junction(i) => format!("Junction {}", desc.nodes[i].id),
        ObjectRef::Pipe(i) => format!("Pipe {}", desc.pipes[i].id),
    }
}

/// Validates a parsed system description.
///
/// Returns the [`Graph`] when there are no errors, otherwise every error
/// found (document order within each check, checks in the order of
/// section 4.1 of the plan). Never panics.
pub fn validate(desc: &SystemDescription) -> Result<Graph, Vec<Issue>> {
    let mut issues = Vec::new();

    if desc.version != SCHEMA_VERSION {
        issues.push(Issue::system(
            IssueCode::UnsupportedVersion,
            format!(
                "This engine only understands system description version {SCHEMA_VERSION}, \
                 but the document says version {}. Set `version` to {SCHEMA_VERSION}.",
                desc.version
            ),
        ));
    }
    if desc.components.is_empty() {
        issues.push(Issue::system(
            IssueCode::EmptySystem,
            "The system has no components. Add at least one boiler or chiller and one coil.",
        ));
    }

    let index = check_ids(desc, &mut issues);
    check_parameters(desc, &mut issues);

    let mut conn = Connections::new(desc);
    for (i, pipe) in desc.pipes.iter().enumerate() {
        check_pipe(&index, i, pipe, &mut conn, &mut issues);
    }
    check_ports(desc, &conn, &mut issues);

    // Stage 2 only needs a trustworthy topology. Bad parameter values or an
    // unsupported version do not change connectivity, so they must not hide
    // `no_source`; any topology issue might, so those do.
    if issues.iter().any(|i| is_topology_issue(i.code)) {
        return Err(issues);
    }

    let mut graph = build_graph(desc, &conn);
    check_reachability(&graph, &mut issues);
    if !issues.is_empty() {
        return Err(issues);
    }
    for c in graph.coils().collect::<Vec<_>>() {
        graph.components[c].upstream_sources = upstream_sources(&graph, c);
    }
    Ok(graph)
}

/// Issues that mean the connection graph cannot be trusted, so reachability
/// is not checked. `unsupported_version` and `invalid_parameter` are not
/// topology issues.
fn is_topology_issue(code: IssueCode) -> bool {
    matches!(
        code,
        IssueCode::EmptySystem
            | IssueCode::DuplicateId
            | IssueCode::UnknownReference
            | IssueCode::InvalidPort
            | IssueCode::InvalidPipe
            | IssueCode::PortUnconnected
            | IssueCode::PortMultiplePipes
            | IssueCode::NodeNoInlet
            | IssueCode::NodeNoOutlet
    )
}

/// Ids must be unique across components, junctions and pipes together.
/// Returns the id lookup (first occurrence wins). Each later object that
/// reuses an id gets one `duplicate_id`.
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

/// Pipes attached to each component port and junction side, collected while
/// the pipe endpoints are checked. Only endpoints that passed every check are
/// recorded, so one bad pipe does not also produce confusing follow-on issues
/// at the object it touches. The two ends of a pipe are recorded
/// independently, except that a pipe whose two ends are the same object is
/// recorded nowhere.
struct Connections {
    comp_in: Vec<Vec<PipeIdx>>,
    comp_out: Vec<Vec<PipeIdx>>,
    node_in: Vec<Vec<PipeIdx>>,
    node_out: Vec<Vec<PipeIdx>>,
    /// Resolved ends per pipe (both `Some` when the pipe is fully valid).
    ends: Vec<(Option<Vertex>, Option<Vertex>)>,
}

impl Connections {
    fn new(desc: &SystemDescription) -> Self {
        Connections {
            comp_in: vec![Vec::new(); desc.components.len()],
            comp_out: vec![Vec::new(); desc.components.len()],
            node_in: vec![Vec::new(); desc.nodes.len()],
            node_out: vec![Vec::new(); desc.nodes.len()],
            ends: vec![(None, None); desc.pipes.len()],
        }
    }
}

fn check_pipe(
    index: &HashMap<&str, ObjectRef>,
    i: PipeIdx,
    pipe: &Pipe,
    conn: &mut Connections,
    issues: &mut Vec<Issue>,
) {
    let from = resolve_end(index, pipe, End::From, issues);
    let to = resolve_end(index, pipe, End::To, issues);
    if let (Some(a), Some(b)) = (from, to)
        && a == b
    {
        issues.push(
            Issue::on_object(
                IssueCode::InvalidPipe,
                format!(
                    "Pipe {}: it starts and ends at `{}`. Connect the pipe to two different \
                     objects.",
                    pipe.id, pipe.from.id
                ),
                &pipe.id,
                None,
            )
            .with_related([pipe.from.id.clone()]),
        );
        return;
    }
    conn.ends[i] = (from, to);
    match from {
        Some(Vertex::Component(c)) => conn.comp_out[c].push(i),
        Some(Vertex::Junction(j)) => conn.node_out[j].push(i),
        None => {}
    }
    match to {
        Some(Vertex::Component(c)) => conn.comp_in[c].push(i),
        Some(Vertex::Junction(j)) => conn.node_in[j].push(i),
        None => {}
    }
}

/// Resolves one pipe end. Returns the vertex only if the id exists and the
/// port rules hold; otherwise reports one issue and returns `None`.
fn resolve_end(
    index: &HashMap<&str, ObjectRef>,
    pipe: &Pipe,
    end: End,
    issues: &mut Vec<Issue>,
) -> Option<Vertex> {
    let ep: &Endpoint = match end {
        End::From => &pipe.from,
        End::To => &pipe.to,
    };
    let field = end.field();
    let label = format!("Pipe {}", pipe.id);
    let mut report = |code: IssueCode, msg: String| {
        issues.push(Issue::on_object(code, msg, &pipe.id, Some(field)));
    };
    match index.get(ep.id.as_str()) {
        None => {
            report(
                IssueCode::UnknownReference,
                format!(
                    "{label}: its `{field}` end refers to `{}`, which does not exist. \
                     Point it at an existing component or junction, or delete the pipe.",
                    ep.id
                ),
            );
            None
        }
        Some(ObjectRef::Pipe(_)) => {
            report(
                IssueCode::UnknownReference,
                format!(
                    "{label}: its `{field}` end refers to `{}`, which is a pipe. Pipes connect \
                     to components and junctions, not to other pipes.",
                    ep.id
                ),
            );
            None
        }
        Some(&ObjectRef::Component(c)) => {
            let want = end.port();
            match ep.port {
                Some(p) if p == want => Some(Vertex::Component(c)),
                Some(p) => {
                    let (side, verb) = match end {
                        End::From => ("start", "an `out` port"),
                        End::To => ("end", "an `in` port"),
                    };
                    report(
                        IssueCode::InvalidPort,
                        format!(
                            "{label}: a pipe must {side} at {verb}, but its `{field}` end uses \
                             the `{}` port of `{}`. Use the `{}` port.",
                            port_name(p),
                            ep.id,
                            port_name(want)
                        ),
                    );
                    None
                }
                None => {
                    report(
                        IssueCode::InvalidPort,
                        format!(
                            "{label}: its `{field}` end is on component `{}` but names no port. \
                             Set `port` to `{}`.",
                            ep.id,
                            port_name(want)
                        ),
                    );
                    None
                }
            }
        }
        Some(&ObjectRef::Junction(j)) => {
            if let Some(p) = ep.port {
                report(
                    IssueCode::InvalidPort,
                    format!(
                        "{label}: its `{field}` end is on junction `{}`, which has no ports, \
                         but names the `{}` port. Remove `port` from that end.",
                        ep.id,
                        port_name(p)
                    ),
                );
                None
            } else {
                Some(Vertex::Junction(j))
            }
        }
    }
}

/// One pipe per component port; every junction has an inlet and an outlet.
fn check_ports(desc: &SystemDescription, conn: &Connections, issues: &mut Vec<Issue>) {
    let pipe_ids =
        |ps: &[PipeIdx]| -> Vec<String> { ps.iter().map(|&p| desc.pipes[p].id.clone()).collect() };
    for (c, comp) in desc.components.iter().enumerate() {
        let label = component_label(comp);
        let id = comp.id();
        let is_source = !matches!(comp, Component::Coil(_));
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
        if conn.node_in[j].is_empty() {
            issues.push(Issue::on_object(
                IssueCode::NodeNoInlet,
                format!(
                    "Junction {}: no pipe flows into it. Connect at least one pipe that ends \
                     at this junction, or delete the junction.",
                    node.id
                ),
                &node.id,
                None,
            ));
        }
        if conn.node_out[j].is_empty() {
            issues.push(Issue::on_object(
                IssueCode::NodeNoOutlet,
                format!(
                    "Junction {}: no pipe flows out of it. Connect at least one pipe that \
                     starts at this junction, or delete the junction.",
                    node.id
                ),
                &node.id,
                None,
            ));
        }
    }
}

/// Builds the graph from a document that passed stage 1. Every pipe has two
/// resolved ends and every port exactly one pipe.
fn build_graph(desc: &SystemDescription, conn: &Connections) -> Graph {
    let components = desc
        .components
        .iter()
        .enumerate()
        .map(|(c, comp)| {
            let data = match comp {
                Component::Boiler(s) => ComponentData::Boiler {
                    supply_temp_f: s.parameters.supply_temp_f,
                },
                Component::Chiller(s) => ComponentData::Chiller {
                    supply_temp_f: s.parameters.supply_temp_f,
                },
                Component::Coil(s) => ComponentData::Coil {
                    load_btu_hr: s.parameters.load_btu_hr,
                    dt_f: s.parameters.dt_f,
                    mode: s.parameters.mode,
                },
            };
            GraphComponent {
                id: comp.id().to_owned(),
                data,
                in_pipe: conn.comp_in[c][0],
                out_pipe: conn.comp_out[c][0],
                upstream_sources: Vec::new(),
            }
        })
        .collect();
    let junctions = desc
        .nodes
        .iter()
        .enumerate()
        .map(|(j, n)| GraphJunction {
            id: n.id.clone(),
            inlets: conn.node_in[j].clone(),
            outlets: conn.node_out[j].clone(),
        })
        .collect();
    let pipes = desc
        .pipes
        .iter()
        .zip(&conn.ends)
        .map(|(p, &(from, to))| GraphPipe {
            id: p.id.clone(),
            // Stage 1 passed, so both ends are present.
            from: from.expect("validated pipe has a from end"),
            to: to.expect("validated pipe has a to end"),
        })
        .collect();
    Graph::new(components, junctions, pipes)
}

/// Forward search from every source `out` port, passing through components
/// (in to out) and junctions. Everything not reached gets `no_source`.
fn check_reachability(g: &Graph, issues: &mut Vec<Issue>) {
    let mut comp = vec![false; g.components.len()];
    let mut node = vec![false; g.junctions.len()];
    let mut pipe = vec![false; g.pipes.len()];
    let mut stack = Vec::new();
    for s in g.sources() {
        comp[s] = true;
        stack.push(g.components[s].out_pipe);
    }
    while let Some(p) = stack.pop() {
        if std::mem::replace(&mut pipe[p], true) {
            continue;
        }
        match g.pipes[p].to {
            Vertex::Component(c) => {
                comp[c] = true;
                stack.push(g.components[c].out_pipe);
            }
            Vertex::Junction(j) => {
                node[j] = true;
                stack.extend(g.junctions[j].outlets.iter().copied());
            }
        }
    }
    for (c, reached) in comp.iter().enumerate() {
        if !reached {
            issues.push(Issue::on_object(
                IssueCode::NoSource,
                format!(
                    "Coil {}: no boiler or chiller feeds this coil. Connect its `in` port, \
                     through pipes and junctions, to the `out` port of a boiler or chiller.",
                    g.components[c].id
                ),
                &g.components[c].id,
                None,
            ));
        }
    }
    for (j, reached) in node.iter().enumerate() {
        if !reached {
            issues.push(Issue::on_object(
                IssueCode::NoSource,
                format!(
                    "Junction {}: no boiler or chiller feeds this junction. Connect it, \
                     through pipes, to the `out` port of a boiler or chiller.",
                    g.junctions[j].id
                ),
                &g.junctions[j].id,
                None,
            ));
        }
    }
    for (p, reached) in pipe.iter().enumerate() {
        if !reached {
            issues.push(Issue::on_object(
                IssueCode::NoSource,
                format!(
                    "Pipe {}: it carries no water from a boiler or chiller. Connect it, \
                     through pipes and junctions, to the `out` port of a boiler or chiller.",
                    g.pipes[p].id
                ),
                &g.pipes[p].id,
                None,
            ));
        }
    }
}

/// Sources upstream of a coil, ascending. A backward search from the coil's
/// inlet that stops at each source's `out` port, then continues through that
/// source's `in` port without crossing any coil. See
/// [`GraphComponent::upstream_sources`].
fn upstream_sources(g: &Graph, coil: usize) -> Vec<usize> {
    // State: (pipe, past_a_source). Once the walk has gone through a source,
    // coils are a wall: beyond one lies the system's return path, which says
    // nothing about what feeds this coil.
    let mut seen: HashSet<(PipeIdx, bool)> = HashSet::new();
    let mut found = Vec::new();
    let mut stack = vec![(g.components[coil].in_pipe, false)];
    while let Some((p, past)) = stack.pop() {
        if !seen.insert((p, past)) {
            continue;
        }
        match g.pipes[p].from {
            Vertex::Component(c) => {
                if g.components[c].is_source() {
                    if !found.contains(&c) {
                        found.push(c);
                    }
                    stack.push((g.components[c].in_pipe, true));
                } else if !past {
                    stack.push((g.components[c].in_pipe, false));
                }
            }
            Vertex::Junction(j) => {
                stack.extend(g.junctions[j].inlets.iter().map(|&i| (i, past)));
            }
        }
    }
    found.sort_unstable();
    found
}
