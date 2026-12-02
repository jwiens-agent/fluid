//! `fluid-engine`: the pure calculation library for the fluid hydronic design
//! tool. No HTTP, no I/O, no UI knowledge — see `docs/PLAN.md` section 1.
//!
//! The public API is fixed by P2-T2 (section 14.3 of the plan): requests are
//! version 2 (undirected pipes) or version 1 (converted on parse), results are
//! always version 2. Until P2-T3 lands, `calculate` is an interim bridge: it
//! reads end `a` as the upstream end, runs the unchanged v1 pipeline and
//! reports every pipe as `a_to_b`.

pub mod flow;
pub mod graph;
pub mod linalg;
pub mod model;
pub mod result;
pub mod solve;
pub mod thermal;
pub mod units;
pub mod validate;
pub mod water;

use model::{SystemDescription, v1};
use result::{CalculationResult, Issue, IssueCode};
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

/// Runs the full calculation on an already-parsed system description.
///
/// Interim bridge (P2-T2, replaced by the direction solve in P2-T3):
/// - an unsupported `version` gives `unsupported_version`;
/// - any open pipe end gives `status: invalid` with `pipe_open_end` issues;
/// - otherwise `a` is read as `from` and `b` as `to`, the unchanged v1
///   pipeline runs, and every pipe reports `direction: a_to_b`.
///
/// Never panics on any parsed input. Any error gives `status: invalid` with
/// empty `results`; warnings are returned next to valid results.
pub fn calculate(desc: &SystemDescription) -> CalculationResult {
    let mut issues = Vec::new();
    if !matches!(desc.version, 1 | 2) {
        issues.push(unsupported_version(desc.version));
    }
    for pipe in &desc.pipes {
        for (field, end) in [("a", &pipe.a), ("b", &pipe.b)] {
            if end.is_none() {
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
            }
        }
    }
    if issues.iter().any(|i| i.code == IssueCode::PipeOpenEnd) {
        return CalculationResult::invalid(issues, Vec::new());
    }

    match validate::validate(&directed(desc)) {
        Ok(_) if !issues.is_empty() => CalculationResult::invalid(issues, Vec::new()),
        Ok(graph) => {
            let mut result = solve::solve(&graph, solve::MAX_ITERATIONS);
            for issue in result.errors.iter_mut().chain(result.warnings.iter_mut()) {
                rename_ends(issue);
            }
            result
        }
        Err(errors) => {
            let mut errors: Vec<Issue> = errors
                .into_iter()
                .filter(|i| i.code != IssueCode::UnsupportedVersion)
                .collect();
            errors.splice(0..0, issues);
            for issue in &mut errors {
                rename_ends(issue);
            }
            CalculationResult::invalid(errors, Vec::new())
        }
    }
}

/// The directed v1 form the core solver consumes: `a` is `from`, `b` is `to`.
/// Callers have already rejected open ends.
fn directed(desc: &SystemDescription) -> v1::SystemDescription {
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
            .map(|p| v1::Pipe {
                id: p.id.clone(),
                name: p.name.clone(),
                from: end(&p.a),
                to: end(&p.b),
            })
            .collect(),
    }
}

fn unsupported_version(version: i64) -> Issue {
    Issue::system(
        IssueCode::UnsupportedVersion,
        format!(
            "This engine understands system description versions 1 and 2, but the document \
             says version {version}. Set `version` to 2."
        ),
    )
}

/// The v1 core names pipe ends `from`/`to`; the v2 contract calls them `a`/`b`.
fn rename_ends(issue: &mut Issue) {
    match issue.field.as_deref() {
        Some("from") => issue.field = Some("a".to_owned()),
        Some("to") => issue.field = Some("b".to_owned()),
        _ => {}
    }
    if issue.field.is_some() || issue.code == IssueCode::InvalidPipe {
        issue.message = issue
            .message
            .replace("`from` end", "`a` end")
            .replace("`to` end", "`b` end");
    }
}

/// Convenience wrapper: parse then calculate in one call. A structural parse
/// failure becomes an `invalid` result with the single `schema_violation`.
pub fn calculate_json(json: &str) -> CalculationResult {
    match parse_system(json) {
        Ok(desc) => calculate(&desc),
        Err(issue) => CalculationResult::invalid(vec![issue], Vec::new()),
    }
}
