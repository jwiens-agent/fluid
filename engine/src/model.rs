//! Serde model of the `SystemDescription` request document (section 2.1 of
//! `docs/PLAN.md`, documented in `docs/SCHEMA.md`).
//!
//! Parsing is *structural* only: a document with a missing field, an unknown
//! field or an unknown component `type` fails to deserialize. Value problems
//! (out-of-range numbers, bad references, bad ports, bad topology) parse fine
//! and are reported per object by validation (T4).
//!
//! `deny_unknown_fields` does not combine with `#[serde(flatten)]`, so the
//! component kind uses internal tagging (`#[serde(tag = "type")]`) with one
//! struct per kind. Every struct rejects unknown fields.

use serde::{Deserialize, Serialize};

/// The only schema version this engine understands.
pub const SCHEMA_VERSION: u64 = 1;

/// A parsed, versioned system description: the engine's only input.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SystemDescription {
    /// Schema version. Anything other than [`SCHEMA_VERSION`] is reported as
    /// `unsupported_version` by validation, not by parsing.
    pub version: u64,
    /// Boilers, chillers and coils.
    pub components: Vec<Component>,
    /// Junctions where pipes converge or diverge.
    pub nodes: Vec<Junction>,
    /// Directed pipes.
    pub pipes: Vec<Pipe>,
}

/// Canvas position in pixels. Ignored by the engine.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Position {
    /// Horizontal canvas position.
    pub x: f64,
    /// Vertical canvas position.
    pub y: f64,
}

/// A boiler, chiller or coil. The JSON `type` field selects the variant.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum Component {
    /// Heat source with a fixed supply temperature.
    Boiler(SourceComponent),
    /// Cooling source with a fixed supply temperature.
    Chiller(SourceComponent),
    /// Heating or cooling coil; fixes its own mass flow.
    Coil(CoilComponent),
}

/// Fields of a boiler or chiller.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SourceComponent {
    /// Unique object id.
    pub id: String,
    /// Optional display label. Ignored by the engine.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    /// Canvas position. Ignored by the engine.
    pub position: Position,
    /// Supply temperature.
    pub parameters: SourceParameters,
}

/// Parameters of a boiler or chiller.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SourceParameters {
    /// Supply water temperature in F (valid 32..=250).
    pub supply_temp_f: f64,
}

/// Fields of a coil.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct CoilComponent {
    /// Unique object id.
    pub id: String,
    /// Optional display label. Ignored by the engine.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    /// Canvas position. Ignored by the engine.
    pub position: Position,
    /// Load, design dT and mode.
    pub parameters: CoilParameters,
}

/// Parameters of a coil.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct CoilParameters {
    /// Coil load in BTU/hr (must be > 0).
    pub load_btu_hr: f64,
    /// Design temperature difference across the coil in F (must be > 0).
    pub dt_f: f64,
    /// Heating or cooling.
    pub mode: CoilMode,
}

/// Coil mode. Heating: outlet = inlet - dT. Cooling: outlet = inlet + dT.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CoilMode {
    /// The coil takes heat out of the water.
    Heating,
    /// The coil adds heat to the water.
    Cooling,
}

/// A junction (pipe node): no ports, no parameters.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Junction {
    /// Unique object id.
    pub id: String,
    /// Optional display label. Ignored by the engine.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    /// Canvas position. Ignored by the engine.
    pub position: Position,
}

/// A directed pipe. Flow runs from `from` to `to`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Pipe {
    /// Unique object id.
    pub id: String,
    /// Optional display label. Ignored by the engine.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    /// Upstream end: a component `out` port or a junction.
    pub from: Endpoint,
    /// Downstream end: a component `in` port or a junction.
    pub to: Endpoint,
}

/// One end of a pipe.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Endpoint {
    /// Id of the component or junction.
    pub id: String,
    /// Port on a component; absent on a junction.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub port: Option<Port>,
}

/// A component port. A boiler or chiller's `out` is supply and `in` is return.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Port {
    /// Inlet port.
    In,
    /// Outlet port.
    Out,
}

impl Component {
    /// The component's id.
    pub fn id(&self) -> &str {
        match self {
            Component::Boiler(c) | Component::Chiller(c) => &c.id,
            Component::Coil(c) => &c.id,
        }
    }
}
