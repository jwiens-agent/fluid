//! `fluid-engine`: the pure calculation library for the fluid hydronic design
//! tool. No HTTP, no I/O, no UI knowledge — see `docs/PLAN.md` section 1.
//!
//! Public API is fixed by T2 (section 2.3 of the plan) and implemented across
//! T2–T6. `parse_system` and `calculate_json` are real as of T2; `calculate`
//! is real as of T6.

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

use model::SystemDescription;
use result::{CalculationResult, Issue, IssueCode};

/// Parses a system description JSON document into a [`SystemDescription`].
///
/// Structural errors (bad JSON, missing/mistyped/unknown fields, unknown
/// `type`) are reported as a single system-level `schema_violation`
/// [`Issue`] whose message includes the JSON path. Value problems (for
/// example `dt_f = 0` or `version = 2`) parse successfully; validation
/// reports them per object.
pub fn parse_system(json: &str) -> Result<SystemDescription, Issue> {
    let mut de = serde_json::Deserializer::from_str(json);
    let decoded = serde_path_to_error::deserialize::<_, SystemDescription>(&mut de);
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
/// Validates, then iterates (flow solve, temperature solve, coil flows) until
/// the coil flows settle, then builds the result.
///
/// Never panics on any parsed input. Any error gives `status: invalid` with
/// empty `results`; warnings are returned next to valid results.
pub fn calculate(desc: &SystemDescription) -> CalculationResult {
    match validate::validate(desc) {
        Ok(graph) => solve::solve(&graph, solve::MAX_ITERATIONS),
        Err(issues) => CalculationResult::invalid(issues, Vec::new()),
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
