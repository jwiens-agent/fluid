//! Result and issue types returned by [`crate::calculate`] (sections 2.4 and
//! 2.5 of `docs/PLAN.md`, documented in `docs/SCHEMA.md`).

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

use crate::drawing::AirflowMode;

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
    /// (v3) A room or Air side coil setpoint is on the wrong side of the air.
    SetpointWrongSide,
    /// (v3) A room's air temperature difference is below 0.1 F.
    RoomDtTooSmall,
    /// (v3) An Air side coil cannot reach its setpoint at its maximum water flow.
    CoilCapacityExceeded,
    /// (v3) An Air side coil's entering water cannot reach its setpoint.
    CoilWaterTempUnusable,
    /// (v3) An Air side coil has no air flow (no duct, or no room on its loop).
    CoilNoAirFlow,
    /// (v3) Two or more Air side coils share one water stream.
    AirsideCoilsInSeries,
    /// (v3, warning) A User airflow or Transfer room's resulting temperature
    /// misses its setpoint by more than 0.5 F.
    RoomSetpointMissed,
}

impl IssueCode {
    /// Every code, in the order of the table in `docs/SCHEMA.md` section 3.
    pub const ALL: [IssueCode; 33] = [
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
        IssueCode::SetpointWrongSide,
        IssueCode::RoomDtTooSmall,
        IssueCode::CoilCapacityExceeded,
        IssueCode::CoilWaterTempUnusable,
        IssueCode::CoilNoAirFlow,
        IssueCode::AirsideCoilsInSeries,
        IssueCode::RoomSetpointMissed,
    ];

    /// The seven codes that exist only in the version 3 result schema
    /// (`docs/SCHEMA.md` section 8): six errors and one warning. A v1 or v2
    /// request can never raise one.
    pub const V3_ONLY: [IssueCode; 7] = [
        IssueCode::SetpointWrongSide,
        IssueCode::RoomDtTooSmall,
        IssueCode::CoilCapacityExceeded,
        IssueCode::CoilWaterTempUnusable,
        IssueCode::CoilNoAirFlow,
        IssueCode::AirsideCoilsInSeries,
        IssueCode::RoomSetpointMissed,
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
            IssueCode::SetpointWrongSide => "setpoint_wrong_side",
            IssueCode::RoomDtTooSmall => "room_dt_too_small",
            IssueCode::CoilCapacityExceeded => "coil_capacity_exceeded",
            IssueCode::CoilWaterTempUnusable => "coil_water_temp_unusable",
            IssueCode::CoilNoAirFlow => "coil_no_air_flow",
            IssueCode::AirsideCoilsInSeries => "airside_coils_in_series",
            IssueCode::RoomSetpointMissed => "room_setpoint_missed",
        }
    }

    /// Whether this code is an error or a warning.
    pub fn severity(self) -> Severity {
        match self {
            IssueCode::ModeConflict
            | IssueCode::SourceLoadReversed
            | IssueCode::SeriesDtAdjusted
            | IssueCode::RoomSetpointMissed => Severity::Warning,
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
///
/// A v3 Air side coil is its own variant ([`ObjectResult::AirSideCoil`]) and
/// serializes with `kind: "coil"`. Reading a `coil` object back gives
/// `AirSideCoil` when it has an `air_side` block and `Coil` when it has none.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case", from = "ObjectResultWire")]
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
    /// (v3) Result of an Air side coil: the water side of a coil plus the
    /// `air_side` block. Serialized with `kind: "coil"`.
    #[serde(rename = "coil")]
    AirSideCoil(AirSideCoilResult),
    /// (v3) Result of a room.
    Room(RoomResult),
    /// (v3) Result of a duct junction.
    DuctJunction(DuctJunctionResult),
    /// (v3) Result of a duct.
    Duct(DuctResult),
}

/// Reading form of [`ObjectResult`]: a `coil` with an optional `air_side`.
#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
enum ObjectResultWire {
    Boiler(ComponentResult),
    Chiller(ComponentResult),
    Coil(CoilWire),
    Junction(JunctionResult),
    Pipe(PipeResult),
    Room(RoomResult),
    DuctJunction(DuctJunctionResult),
    Duct(DuctResult),
}

#[derive(Deserialize)]
struct CoilWire {
    #[serde(flatten)]
    water: ComponentResult,
    air_side: Option<AirSideResult>,
}

impl From<ObjectResultWire> for ObjectResult {
    fn from(w: ObjectResultWire) -> Self {
        match w {
            ObjectResultWire::Boiler(c) => ObjectResult::Boiler(c),
            ObjectResultWire::Chiller(c) => ObjectResult::Chiller(c),
            ObjectResultWire::Coil(CoilWire {
                water,
                air_side: None,
            }) => ObjectResult::Coil(water),
            ObjectResultWire::Coil(CoilWire {
                water,
                air_side: Some(air_side),
            }) => ObjectResult::AirSideCoil(AirSideCoilResult { water, air_side }),
            ObjectResultWire::Junction(j) => ObjectResult::Junction(j),
            ObjectResultWire::Pipe(p) => ObjectResult::Pipe(p),
            ObjectResultWire::Room(r) => ObjectResult::Room(r),
            ObjectResultWire::DuctJunction(j) => ObjectResult::DuctJunction(j),
            ObjectResultWire::Duct(d) => ObjectResult::Duct(d),
        }
    }
}

/// The `air_side` block of an Air side coil result (v3, `docs/PLAN.md` 58.5).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct AirSideResult {
    /// Air mass flow, lb/hr.
    pub air_mass_flow_lb_hr: f64,
    /// Air volume flow at the entering air temperature, CFM.
    pub air_cfm: f64,
    /// Entering air temperature, F.
    pub entering_air_temp_f: f64,
    /// Leaving air temperature, F (equal to the setpoint).
    pub leaving_air_temp_f: f64,
    /// Water temperature change across the coil, F (positive).
    pub water_dt_f: f64,
    /// Heat exchanger effectiveness, dimensionless.
    pub effectiveness: f64,
    /// Overall conductance UA, BTU/hr·F.
    pub ua_btu_hr_f: f64,
}

/// Result of an Air side coil: the v2 coil fields plus `air_side`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct AirSideCoilResult {
    /// The water side, exactly as for a Direct load coil.
    #[serde(flatten)]
    pub water: ComponentResult,
    /// The air side.
    pub air_side: AirSideResult,
}

/// Result of a room (v3).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct RoomResult {
    /// Supply air mass flow, lb/hr.
    pub mass_flow_lb_hr: f64,
    /// Supply air volume flow at the supply temperature, CFM.
    pub cfm: f64,
    /// Supply air temperature, F.
    pub supply_temp_f: f64,
    /// Return air temperature, F.
    pub return_temp_f: f64,
    /// Room load, BTU/hr.
    pub load_btu_hr: f64,
    /// The effective airflow mode. In User airflow and Transfer modes
    /// `return_temp_f` is the resulting room temperature (R21.5).
    pub airflow_mode: AirflowMode,
}

/// Result of a duct junction (v3).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct DuctJunctionResult {
    /// Total throughput, lb/hr.
    pub mass_flow_lb_hr: f64,
    /// Mixed air temperature, F.
    pub temp_f: f64,
}

/// Result of a duct (v3).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct DuctResult {
    /// Which way the air runs relative to the request's `a`/`b` ends.
    pub direction: Direction,
    /// Mass flow, lb/hr.
    pub mass_flow_lb_hr: f64,
    /// Volume flow at the duct temperature, CFM.
    pub cfm: f64,
    /// Air temperature in the duct, F.
    pub temp_f: f64,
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

    /// The same result with the envelope `version` set (3 for a v3 request).
    pub fn with_version(mut self, version: u64) -> Self {
        self.version = version;
        self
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
