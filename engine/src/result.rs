//! Result and issue types returned by [`crate::calculate`] (sections 2.4 and
//! 2.5 of `docs/PLAN.md`, documented in `docs/SCHEMA.md`).

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

/// Whether an issue blocks results.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Severity {
    /// Makes the result `invalid`.
    Error,
    /// Reported next to valid results.
    Warning,
}

/// The closed set of issue codes. Adding a code is a contract change: update
/// `schema/calculation-result.v2.schema.json`, `docs/SCHEMA.md` and
/// `ui/src/model/schema.ts` together.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum IssueCode {
    /// Body is not JSON, or structurally not a v1 or v2 description.
    SchemaViolation,
    /// `version` is not 1 or 2.
    UnsupportedVersion,
    /// No components.
    EmptySystem,
    /// An id is used more than once.
    DuplicateId,
    /// Non-finite value, load <= 0, dT <= 0, supply temperature out of range.
    InvalidParameter,
    /// A pipe endpoint id does not exist.
    UnknownReference,
    /// A component end has no port, or a junction end has one.
    InvalidPort,
    /// Both ends of a pipe are the same object.
    InvalidPipe,
    /// A pipe end is open (omitted).
    PipeOpenEnd,
    /// A component port has no pipe.
    PortUnconnected,
    /// A component port has more than one pipe.
    PortMultiplePipes,
    /// A junction has fewer than two pipes.
    JunctionDeadEnd,
    /// Component ports disagree along a stretch of pipe.
    DirectionConflict,
    /// A junction has no incoming pipe.
    NodeNoInlet,
    /// A junction has no outgoing pipe.
    NodeNoOutlet,
    /// Object not reachable downstream of a source.
    NoSource,
    /// Flow split not fixed by any coil.
    FlowUndetermined,
    /// Coil flows that cannot be satisfied together.
    FlowConflict,
    /// Solved flow is negative.
    ReverseFlow,
    /// Solved flow is zero.
    ZeroFlow,
    /// A computed temperature is outside 32..=250 F.
    TemperatureOutOfRange,
    /// The outer iteration did not converge.
    NotConverged,
    /// A defensive check failed (a bug).
    InternalError,
    /// Coil mode does not match the sources upstream of it.
    ModeConflict,
    /// A boiler removes heat or a chiller adds heat.
    SourceLoadReversed,
    /// A series coil's actual dT differs from its input.
    SeriesDtAdjusted,
}

impl IssueCode {
    /// Every code, in the order of the table in `docs/SCHEMA.md` section 3.
    pub const ALL: [IssueCode; 26] = [
        IssueCode::SchemaViolation,
        IssueCode::UnsupportedVersion,
        IssueCode::EmptySystem,
        IssueCode::DuplicateId,
        IssueCode::InvalidParameter,
        IssueCode::UnknownReference,
        IssueCode::InvalidPort,
        IssueCode::InvalidPipe,
        IssueCode::PipeOpenEnd,
        IssueCode::PortUnconnected,
        IssueCode::PortMultiplePipes,
        IssueCode::JunctionDeadEnd,
        IssueCode::DirectionConflict,
        IssueCode::NodeNoInlet,
        IssueCode::NodeNoOutlet,
        IssueCode::NoSource,
        IssueCode::FlowUndetermined,
        IssueCode::FlowConflict,
        IssueCode::ReverseFlow,
        IssueCode::ZeroFlow,
        IssueCode::TemperatureOutOfRange,
        IssueCode::NotConverged,
        IssueCode::InternalError,
        IssueCode::ModeConflict,
        IssueCode::SourceLoadReversed,
        IssueCode::SeriesDtAdjusted,
    ];

    /// The snake_case string used on the wire.
    pub fn as_str(self) -> &'static str {
        match self {
            IssueCode::SchemaViolation => "schema_violation",
            IssueCode::UnsupportedVersion => "unsupported_version",
            IssueCode::EmptySystem => "empty_system",
            IssueCode::DuplicateId => "duplicate_id",
            IssueCode::InvalidParameter => "invalid_parameter",
            IssueCode::UnknownReference => "unknown_reference",
            IssueCode::InvalidPort => "invalid_port",
            IssueCode::InvalidPipe => "invalid_pipe",
            IssueCode::PipeOpenEnd => "pipe_open_end",
            IssueCode::PortUnconnected => "port_unconnected",
            IssueCode::PortMultiplePipes => "port_multiple_pipes",
            IssueCode::JunctionDeadEnd => "junction_dead_end",
            IssueCode::DirectionConflict => "direction_conflict",
            IssueCode::NodeNoInlet => "node_no_inlet",
            IssueCode::NodeNoOutlet => "node_no_outlet",
            IssueCode::NoSource => "no_source",
            IssueCode::FlowUndetermined => "flow_undetermined",
            IssueCode::FlowConflict => "flow_conflict",
            IssueCode::ReverseFlow => "reverse_flow",
            IssueCode::ZeroFlow => "zero_flow",
            IssueCode::TemperatureOutOfRange => "temperature_out_of_range",
            IssueCode::NotConverged => "not_converged",
            IssueCode::InternalError => "internal_error",
            IssueCode::ModeConflict => "mode_conflict",
            IssueCode::SourceLoadReversed => "source_load_reversed",
            IssueCode::SeriesDtAdjusted => "series_dt_adjusted",
        }
    }

    /// Whether this code is an error or a warning.
    pub fn severity(self) -> Severity {
        match self {
            IssueCode::ModeConflict
            | IssueCode::SourceLoadReversed
            | IssueCode::SeriesDtAdjusted => Severity::Warning,
            _ => Severity::Error,
        }
    }
}

/// A single validation or computation issue attached to an object, or to the
/// system as a whole.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Issue {
    /// Machine-readable code.
    pub code: IssueCode,
    /// One plain-English sentence naming the object and what to fix.
    pub message: String,
    /// Object to highlight, or `None` for a system-level issue.
    pub object_id: Option<String>,
    /// Dotted path within that object, or `None`.
    pub field: Option<String>,
    /// Other objects involved.
    pub related_ids: Vec<String>,
}

impl Issue {
    /// A system-level issue (no object, no field, no related ids).
    pub fn system(code: IssueCode, message: impl Into<String>) -> Self {
        Issue {
            code,
            message: message.into(),
            object_id: None,
            field: None,
            related_ids: Vec::new(),
        }
    }

    /// An issue attached to one object.
    pub fn on_object(
        code: IssueCode,
        message: impl Into<String>,
        object_id: impl Into<String>,
        field: Option<&str>,
    ) -> Self {
        Issue {
            code,
            message: message.into(),
            object_id: Some(object_id.into()),
            field: field.map(str::to_owned),
            related_ids: Vec::new(),
        }
    }

    /// Adds related object ids.
    pub fn with_related<I, S>(mut self, ids: I) -> Self
    where
        I: IntoIterator<Item = S>,
        S: Into<String>,
    {
        self.related_ids = ids.into_iter().map(Into::into).collect();
        self
    }
}

/// `"ok"` iff there are no errors.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Status {
    /// Calculation succeeded; `results` is populated.
    Ok,
    /// At least one error; `results` is empty.
    Invalid,
}

/// Result fields shared by boiler, chiller and coil.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ComponentResult {
    /// Mass flow through the component, lb/hr.
    pub mass_flow_lb_hr: f64,
    /// Volumetric flow in GPM (coil: at inlet temperature; source: at supply).
    pub gpm: f64,
    /// Inlet temperature in F (a source's return temperature).
    pub inlet_temp_f: f64,
    /// Outlet temperature in F.
    pub outlet_temp_f: f64,
    /// Load in BTU/hr (coil: the input load; source: positive when it does
    /// its normal job).
    pub load_btu_hr: f64,
}

/// Result of a junction.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct JunctionResult {
    /// Total throughput, lb/hr.
    pub mass_flow_lb_hr: f64,
    /// Mixed outlet temperature, F.
    pub temp_f: f64,
}

/// Flow direction of a pipe: `a_to_b` when water enters at end `a` and leaves
/// at end `b` (for a v1 request `a` is `from`), otherwise `b_to_a`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Direction {
    /// Water enters at `a` and leaves at `b`.
    AToB,
    /// Water enters at `b` and leaves at `a`.
    BToA,
}

/// Result of a pipe.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PipeResult {
    /// Which way the water runs relative to the request's `a`/`b` ends.
    pub direction: Direction,
    /// Mass flow, lb/hr.
    pub mass_flow_lb_hr: f64,
    /// Volumetric flow at the pipe temperature, GPM.
    pub gpm: f64,
    /// Water temperature in the pipe, F.
    pub temp_f: f64,
}

/// One entry of the `results` map; `kind` selects the variant.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum ObjectResult {
    /// Boiler result.
    Boiler(ComponentResult),
    /// Chiller result.
    Chiller(ComponentResult),
    /// Coil result.
    Coil(ComponentResult),
    /// Junction result.
    Junction(JunctionResult),
    /// Pipe result.
    Pipe(PipeResult),
}

/// The full response of a calculation (version 2). The body of every API
/// response has this shape.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct CalculationResult {
    /// Schema version, always 2.
    pub version: u64,
    /// `ok` iff `errors` is empty.
    pub status: Status,
    /// Per-object results keyed by id. Empty when `status` is `invalid`.
    pub results: BTreeMap<String, ObjectResult>,
    /// Errors. Non-empty iff `status` is `invalid`.
    pub errors: Vec<Issue>,
    /// Warnings. Never block results.
    pub warnings: Vec<Issue>,
}

impl CalculationResult {
    /// A successful result. `warnings` may be empty.
    pub fn ok(results: BTreeMap<String, ObjectResult>, warnings: Vec<Issue>) -> Self {
        CalculationResult {
            version: 2,
            status: Status::Ok,
            results,
            errors: Vec::new(),
            warnings,
        }
    }

    /// A failed result: no results, the given errors, and any warnings.
    pub fn invalid(errors: Vec<Issue>, warnings: Vec<Issue>) -> Self {
        CalculationResult {
            version: 2,
            status: Status::Invalid,
            results: BTreeMap::new(),
            errors,
            warnings,
        }
    }
}
