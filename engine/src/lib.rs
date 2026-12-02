//! `fluid-engine`: the pure calculation library for the fluid hydronic design
//! tool. No HTTP, no I/O, no UI knowledge — see `docs/PLAN.md` section 1.
//!
//! The public API is fixed by P2-T2 (section 14.3 of the plan): requests are
//! version 2 (undirected pipes) or version 1 (converted on parse), results are
//! always version 2. `calculate` finds every pipe's flow direction (section 15,
//! module [`orient`]) and then runs the v1 directed solver.

pub mod flow;
pub mod graph;
pub mod linalg;
pub mod model;
pub mod orient;
pub mod result;
pub mod solve;
pub mod thermal;
pub mod units;
pub mod validate;
pub mod water;

use model::{SystemDescription, v1};
use result::{CalculationResult, Direction, Issue, IssueCode, ObjectResult};
use serde::Deserialize;

/// Parses a system description JSON document into a [`SystemDescription`]
/// (version 2).
///
/// `version` is read first, by a lightweight pass that ignores every other
/// field. If it is `1`, the document is parsed with the v1 types (keeping all
/// v1 structural rules) and converted: `from` becomes `a`, `to` becomes `b`
/// and geometry is dropped. Otherwise it is parsed with the v2 types, so a
/// non-1, non-2 version that parses gives `unsupported_version` from
/// validation.
///
/// Structural errors (bad JSON, missing/mistyped/unknown fields, unknown
/// `type`, a fractional coordinate) are reported as a single system-level
/// `schema_violation` [`Issue`] whose message includes the JSON path. Value
/// problems (for example `dt_f = 0` or `version = 3`) parse successfully;
/// validation reports them per object.
pub fn parse_system(json: &str) -> Result<SystemDescription, Issue> {
    if probe_version(json) == Some(v1::SCHEMA_VERSION) {
        v1::parse_system(json).map(SystemDescription::from)
    } else {
        parse_doc(json)
    }
}

/// Reads only `version`. `None` when the document has no readable version
/// (the full parse then reports the real problem).
fn probe_version(json: &str) -> Option<i64> {
    #[derive(Deserialize)]
    struct Probe {
        #[serde(deserialize_with = "model::de_integral")]
        version: i64,
    }
    // Only the first JSON value is read and there is no end-of-input check, so
    // a valid v1 document followed by trailing text still dispatches to v1;
    // `parse_doc` then reports the trailing input at the document root.
    let mut de = serde_json::Deserializer::from_str(json);
    Probe::deserialize(&mut de).ok().map(|p| p.version)
}

/// Parses one JSON document into `T`, reporting any structural failure as a
/// single `schema_violation` with the JSON path.
pub(crate) fn parse_doc<T: serde::de::DeserializeOwned>(json: &str) -> Result<T, Issue> {
    let mut de = serde_json::Deserializer::from_str(json);
    let decoded = serde_path_to_error::deserialize::<_, T>(&mut de);
    let result = match decoded {
        // One value must be the whole input: only whitespace may follow.
        Ok(desc) => de.end().map(|()| desc).map_err(|e| (".".to_owned(), e)),
        Err(err) => Err((known_path(err.path()), err.into_inner())),
    };
    result.map_err(|(path, inner)| {
        let message = if inner.is_data() {
            format!(
                "The system description is not valid at `{path}`: {inner}. \
                 Fix that field and try again."
            )
        } else {
            format!(
                "The request body is not valid JSON at `{path}` ({inner}). \
                 Send exactly one JSON system description."
            )
        };
        Issue::system(IssueCode::SchemaViolation, message)
    })
}

/// Renders the JSON path of a parse error, dropping unknown segments (shown
/// as `?` by `serde_path_to_error`). Falls back to `.` when nothing is known.
fn known_path(path: &serde_path_to_error::Path) -> String {
    use serde_path_to_error::Segment;
    let mut out = String::new();
    for seg in path.iter() {
        match seg {
            Segment::Seq { index } => out.push_str(&format!("[{index}]")),
            Segment::Map { key } => {
                if !out.is_empty() {
                    out.push('.');
                }
                out.push_str(key);
            }
            Segment::Enum { variant } => {
                if !out.is_empty() {
                    out.push('.');
                }
                out.push_str(variant);
            }
            _ => {}
        }
    }
    if out.is_empty() { ".".to_owned() } else { out }
}

/// Most re-orientations after the first orientation (section 15.1, stage 4).
const MAX_REORIENTATIONS: usize = 2;

/// Runs the full calculation on an already-parsed system description.
///
/// The stages of section 15 of the plan: document and topology checks, the
/// orientation solve (every pipe's flow direction), then the unchanged v1
/// directed solver. `direction` on each pipe result is relative to the
/// request's `a` and `b` ends.
///
/// Never panics on any parsed input. Any error gives `status: invalid` with
/// empty `results`; warnings are returned next to valid results.
pub fn calculate(desc: &SystemDescription) -> CalculationResult {
    calculate_traced(desc, solve::MAX_ITERATIONS).0
}

/// [`calculate`] with the outer-iteration limit exposed, so tests can force
/// `not_converged`. Applications should call [`calculate`].
#[doc(hidden)]
pub fn calculate_with_max_iter(desc: &SystemDescription, max_iter: usize) -> CalculationResult {
    calculate_traced(desc, max_iter).0
}

/// [`calculate_with_max_iter`] that also returns how many times the flow
/// directions were re-oriented in stage 4 (0 for almost every system). Tests
/// use it to check that the re-orientation really ran.
#[doc(hidden)]
pub fn calculate_traced(desc: &SystemDescription, max_iter: usize) -> (CalculationResult, usize) {
    let topo = match orient::analyze(desc) {
        Ok(topo) => topo,
        Err(issues) => return (CalculationResult::invalid(issues, Vec::new()), 0),
    };
    // Stage 3 starts from proxy flows `Q / dT`. If a pass of the iteration
    // (stage 4) needs a pipe to run backwards, the orientation is redone with
    // the coil flows of that pass, and the iteration continues from them.
    let mut coil_flow = topo.proxy_flows();
    let mut warm_start: Option<Vec<f64>> = None;
    for attempt in 0..=MAX_REORIENTATIONS {
        let upstream = match topo.orient(&coil_flow) {
            Ok(upstream) => upstream,
            Err(issues) => return (CalculationResult::invalid(issues, Vec::new()), attempt),
        };
        let graph = match validate::validate(&directed(desc, &upstream)) {
            Ok(graph) => graph,
            Err(issues) => return (internal_error(&issues), attempt),
        };
        match solve::solve_or_reverse(&graph, max_iter, warm_start.as_deref()) {
            solve::Solved::Done(mut result) => {
                set_directions(&mut result, desc, &upstream);
                return (result, attempt);
            }
            solve::Solved::Reversed { coil_flow: m, .. } if attempt < MAX_REORIENTATIONS => {
                warm_start = Some(m.clone());
                coil_flow = m;
            }
            solve::Solved::Reversed { .. } => break,
        }
    }
    let result = CalculationResult::invalid(
        vec![Issue::system(
            IssueCode::NotConverged,
            "The flow directions did not settle: the water balance keeps changing which way \
             some pipes run. Check cross-connections between headers that carry almost no \
             flow, and simplify the arrangement.",
        )],
        Vec::new(),
    );
    (result, MAX_REORIENTATIONS)
}

/// An `internal_error` for a directed system that stages 1 to 3 should have
/// made valid, naming the first issue that was found.
fn internal_error(issues: &[Issue]) -> CalculationResult {
    let first = issues.first().map_or("none", |i| i.message.as_str());
    CalculationResult::invalid(
        vec![Issue::system(
            IssueCode::InternalError,
            format!(
                "Internal error (the oriented system failed validation: {first}). \
                 Please report this."
            ),
        )],
        Vec::new(),
    )
}

/// Reports every pipe's direction relative to the request's `a` and `b`.
fn set_directions(result: &mut CalculationResult, desc: &SystemDescription, upstream: &[usize]) {
    for (pipe, &up) in desc.pipes.iter().zip(upstream) {
        if let Some(ObjectResult::Pipe(p)) = result.results.get_mut(&pipe.id) {
            p.direction = if up == 0 {
                Direction::AToB
            } else {
                Direction::BToA
            };
        }
    }
}

/// The directed v1 form the core solver consumes: each pipe runs from its
/// upstream end (`upstream[p]`: 0 = `a`, 1 = `b`) to the other. Stages 1 to 3
/// have already rejected open ends.
fn directed(desc: &SystemDescription, upstream: &[usize]) -> v1::SystemDescription {
    use model::Component as C;
    let origin = v1::Position { x: 0.0, y: 0.0 };
    let end = |e: &Option<model::PipeEnd>| {
        e.clone().unwrap_or(model::PipeEnd {
            id: String::new(),
            port: None,
        })
    };
    v1::SystemDescription {
        version: v1::SCHEMA_VERSION,
        components: desc
            .components
            .iter()
            .map(|c| match c {
                C::Boiler(s) => v1::Component::Boiler(v1::SourceComponent {
                    id: s.id.clone(),
                    name: s.name.clone(),
                    position: origin,
                    parameters: s.parameters.clone(),
                }),
                C::Chiller(s) => v1::Component::Chiller(v1::SourceComponent {
                    id: s.id.clone(),
                    name: s.name.clone(),
                    position: origin,
                    parameters: s.parameters.clone(),
                }),
                C::Coil(k) => v1::Component::Coil(v1::CoilComponent {
                    id: k.id.clone(),
                    name: k.name.clone(),
                    position: origin,
                    parameters: k.parameters.clone(),
                }),
            })
            .collect(),
        nodes: desc
            .nodes
            .iter()
            .map(|j| v1::Junction {
                id: j.id.clone(),
                name: j.name.clone(),
                position: origin,
            })
            .collect(),
        pipes: desc
            .pipes
            .iter()
            .zip(upstream)
            .map(|(p, &up)| {
                let (a, b) = (end(&p.a), end(&p.b));
                let (from, to) = if up == 0 { (a, b) } else { (b, a) };
                v1::Pipe {
                    id: p.id.clone(),
                    name: p.name.clone(),
                    from,
                    to,
                }
            })
            .collect(),
    }
}

pub(crate) fn unsupported_version(version: i64) -> Issue {
    Issue::system(
        IssueCode::UnsupportedVersion,
        format!(
            "This engine understands system description versions 1 and 2, but the document \
             says version {version}. Set `version` to 2."
        ),
    )
}

/// Convenience wrapper: parse then calculate in one call. A structural parse
/// failure becomes an `invalid` result with the single `schema_violation`.
pub fn calculate_json(json: &str) -> CalculationResult {
    match parse_system(json) {
        Ok(desc) => calculate(&desc),
        Err(issue) => CalculationResult::invalid(vec![issue], Vec::new()),
    }
}
