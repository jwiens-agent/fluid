//! Serde model of the `SystemDescription` request document, version 2
//! (`docs/PLAN.md` section 14.1, documented in `docs/SCHEMA.md`), plus
//! [`v1`], the version 1 types the core solver still consumes.
//!
//! Parsing is *structural* only: a document with a missing field, an unknown
//! field or an unknown component `type` fails to deserialize. Value problems
//! (out-of-range numbers, bad references, bad ports, open ends, bad topology)
//! parse fine and are reported per object by validation.
//!
//! `deny_unknown_fields` does not combine with `#[serde(flatten)]`, so the
//! component kind uses internal tagging (`#[serde(tag = "type")]`) with one
//! struct per kind. Every struct rejects unknown fields.

use std::fmt;

use serde::de::{self, Deserializer, Visitor};
use serde::{Deserialize, Serialize};

/// The newest schema version this engine understands. Version 1 is also
/// accepted (converted on parse).
pub const SCHEMA_VERSION: i64 = 2;

/// A parsed, versioned system description (version 2): the engine's input.
/// A version-1 document is converted to this type on parse.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields, remote = "Self")]
pub struct SystemDescription {
    /// Schema version. Anything other than 1 or 2 is reported as
    /// `unsupported_version` by validation, not by parsing. Any JSON number
    /// with an integral value that fits in `i64` is accepted (`2.0` is 2).
    #[serde(deserialize_with = "de_integral")]
    pub version: i64,
    /// Boilers, chillers and coils.
    pub components: Vec<Component>,
    /// Junctions where pipes converge or diverge.
    pub nodes: Vec<Junction>,
    /// Undirected pipes.
    pub pipes: Vec<Pipe>,
}

/// A point in integer grid units (1 unit = 20 px). Ignored by the engine.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields, remote = "Self")]
pub struct GridPoint {
    /// Grid units to the right.
    #[serde(deserialize_with = "de_integral")]
    pub x: i64,
    /// Grid units downwards.
    #[serde(deserialize_with = "de_integral")]
    pub y: i64,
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

/// Connector layout of a boiler, chiller or coil (SCHEMA 1.4). The engine
/// parses it so the schema and the engine agree, and then ignores it.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields, remote = "Self")]
pub struct Connectors {
    /// Which sides of the box carry the in and out connectors.
    pub sides: ConnectorSides,
    /// Whether the in and out connectors are swapped. Omitted is `None`.
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "de_present"
    )]
    pub switched: Option<bool>,
}

/// The six allowed `sides` values.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum ConnectorSides {
    /// In on the left, out on the right (the default).
    LeftRight,
    /// In on the top, out on the bottom.
    TopBottom,
    /// Both on the top.
    Top,
    /// Both on the right.
    Right,
    /// Both on the bottom.
    Bottom,
    /// Both on the left.
    Left,
}

/// Fields of a boiler or chiller.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields, remote = "Self")]
pub struct SourceComponent {
    /// Unique object id.
    #[serde(deserialize_with = "de_id")]
    pub id: String,
    /// Optional display label. Ignored by the engine.
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "de_present"
    )]
    pub name: Option<String>,
    /// Optional `#rrggbb` colour. Ignored by the engine.
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "de_present"
    )]
    pub color: Option<String>,
    /// Optional connector layout. Parsed and kept, never read by the engine.
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "de_connectors"
    )]
    pub connectors: Option<Connectors>,
    /// Centre of the component box in grid units. Ignored by the engine.
    pub position: GridPoint,
    /// Supply temperature.
    pub parameters: SourceParameters,
}

/// Parameters of a boiler or chiller (shared by v1 and v2).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields, remote = "Self")]
pub struct SourceParameters {
    /// Supply water temperature in F (valid 32..=250).
    pub supply_temp_f: f64,
}

/// Fields of a coil.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields, remote = "Self")]
pub struct CoilComponent {
    /// Unique object id.
    #[serde(deserialize_with = "de_id")]
    pub id: String,
    /// Optional display label. Ignored by the engine.
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "de_present"
    )]
    pub name: Option<String>,
    /// Optional `#rrggbb` colour. Ignored by the engine.
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "de_present"
    )]
    pub color: Option<String>,
    /// Optional connector layout. Parsed and kept, never read by the engine.
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "de_connectors"
    )]
    pub connectors: Option<Connectors>,
    /// Centre of the component box in grid units. Ignored by the engine.
    pub position: GridPoint,
    /// Load, design dT and mode.
    pub parameters: CoilParameters,
}

/// Parameters of a coil (shared by v1 and v2).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields, remote = "Self")]
pub struct CoilParameters {
    /// Coil load in BTU/hr (must be > 0).
    pub load_btu_hr: f64,
    /// Design temperature difference across the coil in F (must be > 0).
    pub dt_f: f64,
    /// Heating or cooling.
    pub mode: LegacyMode,
    /// The signed load of a version 4 coil (`docs/PLAN.md` 70.1.2). Never in a
    /// document; set when a version 4 drawing is converted, and then it
    /// replaces `mode` and `load_btu_hr`.
    #[serde(skip)]
    pub signed_load: Option<f64>,
}

impl CoilParameters {
    /// The signed internal load and the legacy-invalid flag (see
    /// [`LegacyMode::signed_load`]); a version 4 load is used as entered.
    pub fn signed(&self) -> (f64, bool) {
        match self.signed_load {
            Some(q) => (q, false),
            None => self.mode.signed_load(self.load_btu_hr),
        }
    }
}

/// The legacy (v1 and v2) coil mode, kept only to read those formats and the
/// v3 Air side `mode` field, which is ignored (V2.1.1-T3). Heating: outlet = inlet - dT. Cooling: outlet = inlet + dT.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum LegacyMode {
    /// The coil takes heat out of the water.
    Heating,
    /// The coil adds heat to the water.
    Cooling,
}

impl LegacyMode {
    /// The signed internal load of an entered load `entered` (R31.3,
    /// `docs/PLAN.md` 70.4.1): `+Q` for Cooling (the load adds heat), `-Q` for
    /// Heating. The second value is `true` when the entered number is not a
    /// positive finite number (the legacy formats require one); such a value
    /// is kept as entered so the input check can quote it.
    pub fn signed_load(self, entered: f64) -> (f64, bool) {
        if !(entered.is_finite() && entered > 0.0) {
            return (entered, true);
        }
        match self {
            LegacyMode::Cooling => (entered, false),
            LegacyMode::Heating => (-entered, false),
        }
    }

    /// The duty this legacy mode names.
    pub fn duty(self) -> crate::graph::Duty {
        match self {
            LegacyMode::Cooling => crate::graph::Duty::Cooling,
            LegacyMode::Heating => crate::graph::Duty::Heating,
        }
    }
}

/// A junction (pipe node): no ports, no parameters, no colour.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields, remote = "Self")]
pub struct Junction {
    /// Unique object id.
    #[serde(deserialize_with = "de_id")]
    pub id: String,
    /// Optional display label. Ignored by the engine.
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "de_present"
    )]
    pub name: Option<String>,
    /// The junction's grid point. Ignored by the engine.
    pub position: GridPoint,
}

/// An undirected pipe. Its ends `a` and `b` have no flow meaning; an omitted
/// end is an open end.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields, remote = "Self")]
pub struct Pipe {
    /// Unique object id.
    #[serde(deserialize_with = "de_id")]
    pub id: String,
    /// Optional display label. Ignored by the engine.
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "de_present"
    )]
    pub name: Option<String>,
    /// Optional `#rrggbb` colour. Ignored by the engine.
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "de_present"
    )]
    pub color: Option<String>,
    /// One end, or `None` for an open end.
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "de_present"
    )]
    pub a: Option<PipeEnd>,
    /// The other end, or `None` for an open end.
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "de_present"
    )]
    pub b: Option<PipeEnd>,
    /// Grid points from end `a` to end `b`. Ignored by the engine.
    pub route: Vec<GridPoint>,
}

/// One end of a pipe (shared by v1 `from`/`to` and v2 `a`/`b`).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields, remote = "Self")]
pub struct PipeEnd {
    /// Id of the component or junction.
    #[serde(deserialize_with = "de_id")]
    pub id: String,
    /// Port on a component; absent on a junction.
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "de_present"
    )]
    pub port: Option<Port>,
}

/// A component port. A boiler or chiller's `out` is supply and `in` is return.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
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

// ---------------------------------------------------------------------------
// Strict decoding helpers.
//
// Derived serde structs also accept a JSON array (positional fields) and turn
// an explicit `null` on an `Option` into "absent". Neither matches the JSON
// Schema, so the object-shaped types decode through `MapOnly` (map only) and
// optional fields through `de_present` (omitted is fine, `null` is not).
// Each object type derives with `remote = "Self"`, which makes the derive emit
// inherent `deserialize` / `serialize` functions; the `object_only!` impls
// below call them. (`Component` is internally tagged, which already needs a
// map, so it needs no wrapper.)
// ---------------------------------------------------------------------------

/// Deserializer adapter that decodes any struct request as a JSON map only.
struct MapOnly<D>(D);

impl<'de, D: Deserializer<'de>> Deserializer<'de> for MapOnly<D> {
    type Error = D::Error;

    fn deserialize_any<V: Visitor<'de>>(self, v: V) -> Result<V::Value, Self::Error> {
        self.0.deserialize_any(v)
    }

    fn deserialize_struct<V: Visitor<'de>>(
        self,
        _name: &'static str,
        _fields: &'static [&'static str],
        v: V,
    ) -> Result<V::Value, Self::Error> {
        self.0.deserialize_map(v)
    }

    fn deserialize_map<V: Visitor<'de>>(self, v: V) -> Result<V::Value, Self::Error> {
        self.0.deserialize_map(v)
    }

    serde::forward_to_deserialize_any! {
        bool i8 i16 i32 i64 i128 u8 u16 u32 u64 u128 f32 f64 char str string
        bytes byte_buf option unit unit_struct newtype_struct seq tuple
        tuple_struct enum identifier ignored_any
    }
}

macro_rules! object_only {
    ($($t:ident),+ $(,)?) => {$(
        impl<'de> Deserialize<'de> for $t {
            fn deserialize<D: Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
                $t::deserialize(MapOnly(d))
            }
        }
        impl Serialize for $t {
            fn serialize<S: serde::Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
                $t::serialize(self, s)
            }
        }
    )+};
}

object_only!(
    SystemDescription,
    GridPoint,
    SourceComponent,
    SourceParameters,
    CoilComponent,
    CoilParameters,
    Connectors,
    Junction,
    Pipe,
    PipeEnd,
);

/// An optional field may be omitted, but an explicit `null` is an error.
fn de_present<'de, D, T>(d: D) -> Result<Option<T>, D::Error>
where
    D: Deserializer<'de>,
    T: Deserialize<'de>,
{
    T::deserialize(d).map(Some)
}

/// The optional `connectors` field of a component. The internally tagged
/// `Component` buffers its content, so the outer path tracker cannot see inside
/// it; decode here with its own tracker and prefix the message with the field
/// path (`connectors.sides`, ...). Omitted is `None`; `null` is an error.
fn de_connectors<'de, D>(d: D) -> Result<Option<Connectors>, D::Error>
where
    D: Deserializer<'de>,
{
    serde_path_to_error::deserialize::<_, Connectors>(d)
        .map(Some)
        .map_err(|e| {
            let inner = e.path().to_string();
            let prefix = if inner == "." {
                "`connectors`".to_string()
            } else {
                format!("`connectors.{inner}`")
            };
            de::Error::custom(format!("{prefix}: {}", e.inner()))
        })
}

/// The `$defs/id` pattern of every request and result schema (v1, v2, v3).
pub const ID_PATTERN: &str = "^[A-Za-z][A-Za-z0-9_-]{0,63}$";

/// True when `s` matches [`ID_PATTERN`] with ECMA-262 semantics (what Ajv and the schema use):
/// 1 to 64 characters, all ASCII; the first is A-Z or a-z, the rest A-Z, a-z, 0-9, `_` or `-`.
/// `$` is the end of input, so a trailing newline is refused. No regex crate (L27).
pub fn is_valid_id(s: &str) -> bool {
    let b = s.as_bytes();
    if b.is_empty() || b.len() > 64 || !b[0].is_ascii_alphabetic() {
        return false;
    }
    b[1..]
        .iter()
        .all(|c| c.is_ascii_alphanumeric() || *c == b'_' || *c == b'-')
}

/// `deserialize_with` helper for every id field: a string that matches [`ID_PATTERN`].
/// A non-string keeps serde's "invalid type" message.
pub(crate) fn de_id<'de, D: Deserializer<'de>>(d: D) -> Result<String, D::Error> {
    let s = String::deserialize(d)?;
    if is_valid_id(&s) {
        return Ok(s);
    }
    let n = s.chars().count();
    let shown = if n <= 64 {
        format!("{s:?}")
    } else {
        let first: String = s.chars().take(64).collect();
        format!("{first:?}... ({n} characters)")
    };
    Err(de::Error::custom(format!(
        "invalid id {shown}: an id must start with a letter (A-Z or a-z) followed by at most 63 letters, digits, underscores or hyphens"
    )))
}

/// `version` and grid coordinates: any JSON number with an integral value that fits in `i64`
/// (`1.0` is `1`). Fractions, strings and out-of-range values are errors.
pub(crate) fn de_integral<'de, D: Deserializer<'de>>(d: D) -> Result<i64, D::Error> {
    struct V;
    impl Visitor<'_> for V {
        type Value = i64;

        fn expecting(&self, f: &mut fmt::Formatter) -> fmt::Result {
            f.write_str("an integer that fits in a signed 64-bit value")
        }

        fn visit_i64<E: de::Error>(self, v: i64) -> Result<i64, E> {
            Ok(v)
        }

        fn visit_u64<E: de::Error>(self, v: u64) -> Result<i64, E> {
            i64::try_from(v).map_err(|_| E::custom("integer is outside the signed 64-bit range"))
        }

        fn visit_f64<E: de::Error>(self, v: f64) -> Result<i64, E> {
            // -2^63 <= v < 2^63 is exactly the f64 range that converts to i64.
            if v.fract() == 0.0
                && (-9_223_372_036_854_775_808.0..9_223_372_036_854_775_808.0).contains(&v)
            {
                Ok(v as i64)
            } else {
                Err(E::invalid_value(de::Unexpected::Float(v), &self))
            }
        }
    }
    d.deserialize_any(V)
}

// ---------------------------------------------------------------------------
// String-only enums. The derived enum `Deserialize` also accepts the
// externally tagged object form (`{"out": null}`); the schema says these
// fields are strings, so decode them with `deserialize_str` only.
// ---------------------------------------------------------------------------

macro_rules! string_enum_deserialize {
    ($ty:ident, $expecting:literal, [$(($name:literal, $variant:ident)),+ $(,)?]) => {
        impl<'de> Deserialize<'de> for $ty {
            fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
                struct V;
                impl Visitor<'_> for V {
                    type Value = $ty;
                    fn expecting(&self, f: &mut fmt::Formatter) -> fmt::Result {
                        f.write_str($expecting)
                    }
                    fn visit_str<E: de::Error>(self, s: &str) -> Result<$ty, E> {
                        match s {
                            $($name => Ok($ty::$variant),)+
                            _ => Err(E::unknown_variant(s, &[$($name),+])),
                        }
                    }
                    fn visit_borrowed_str<E: de::Error>(self, s: &str) -> Result<$ty, E> {
                        self.visit_str(s)
                    }
                    fn visit_string<E: de::Error>(self, s: String) -> Result<$ty, E> {
                        self.visit_str(&s)
                    }
                }
                deserializer.deserialize_str(V)
            }
        }
    };
}

string_enum_deserialize!(
    ConnectorSides,
    "a connector sides string (\"left-right\", \"top-bottom\", \"top\", \"right\", \"bottom\" or \"left\")",
    [
        ("left-right", LeftRight),
        ("top-bottom", TopBottom),
        ("top", Top),
        ("right", Right),
        ("bottom", Bottom),
        ("left", Left)
    ]
);
string_enum_deserialize!(
    Port,
    "a port name string (\"in\" or \"out\")",
    [("in", In), ("out", Out)]
);
string_enum_deserialize!(
    LegacyMode,
    "a coil mode string (\"heating\" or \"cooling\")",
    [("heating", Heating), ("cooling", Cooling)]
);

/// Version 1 types: the directed form the core solver consumes, plus the
/// conversion to version 2 (`docs/PLAN.md` section 14.3).
pub mod v1 {
    use super::*;

    pub use super::{CoilParameters, LegacyMode, Port, SourceParameters};

    /// One end of a v1 pipe (same shape as a v2 [`PipeEnd`]).
    pub type Endpoint = PipeEnd;

    /// The only v1 schema version.
    pub const SCHEMA_VERSION: i64 = 1;

    /// Parses a version-1 document with the v1 types only (no conversion and
    /// no version dispatch). Errors are reported as in
    /// [`crate::parse_system`].
    pub fn parse_system(json: &str) -> Result<SystemDescription, crate::result::Issue> {
        crate::parse_doc(json)
    }

    /// A parsed v1 system description. Pipes are directed.
    #[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
    #[serde(deny_unknown_fields, remote = "Self")]
    pub struct SystemDescription {
        /// Schema version (1 for a real v1 document).
        #[serde(deserialize_with = "de_integral")]
        pub version: i64,
        /// Boilers, chillers and coils.
        pub components: Vec<Component>,
        /// Junctions where pipes converge or diverge.
        pub nodes: Vec<Junction>,
        /// Directed pipes.
        pub pipes: Vec<Pipe>,
    }

    /// Canvas position in pixels. Ignored by the engine.
    #[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
    #[serde(deny_unknown_fields, remote = "Self")]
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
    #[serde(deny_unknown_fields, remote = "Self")]
    pub struct SourceComponent {
        /// Unique object id.
        #[serde(deserialize_with = "de_id")]
        pub id: String,
        /// Optional display label. Ignored by the engine.
        #[serde(
            default,
            skip_serializing_if = "Option::is_none",
            deserialize_with = "de_present"
        )]
        pub name: Option<String>,
        /// Canvas position. Ignored by the engine.
        pub position: Position,
        /// Supply temperature.
        pub parameters: SourceParameters,
    }

    /// Fields of a coil.
    #[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
    #[serde(deny_unknown_fields, remote = "Self")]
    pub struct CoilComponent {
        /// Unique object id.
        #[serde(deserialize_with = "de_id")]
        pub id: String,
        /// Optional display label. Ignored by the engine.
        #[serde(
            default,
            skip_serializing_if = "Option::is_none",
            deserialize_with = "de_present"
        )]
        pub name: Option<String>,
        /// Canvas position. Ignored by the engine.
        pub position: Position,
        /// Load, design dT and mode.
        pub parameters: CoilParameters,
    }

    /// A junction (pipe node): no ports, no parameters.
    #[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
    #[serde(deny_unknown_fields, remote = "Self")]
    pub struct Junction {
        /// Unique object id.
        #[serde(deserialize_with = "de_id")]
        pub id: String,
        /// Optional display label. Ignored by the engine.
        #[serde(
            default,
            skip_serializing_if = "Option::is_none",
            deserialize_with = "de_present"
        )]
        pub name: Option<String>,
        /// Canvas position. Ignored by the engine.
        pub position: Position,
    }

    /// A directed pipe. Flow runs from `from` to `to`.
    #[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
    #[serde(deny_unknown_fields, remote = "Self")]
    pub struct Pipe {
        /// Unique object id.
        #[serde(deserialize_with = "de_id")]
        pub id: String,
        /// Optional display label. Ignored by the engine.
        #[serde(
            default,
            skip_serializing_if = "Option::is_none",
            deserialize_with = "de_present"
        )]
        pub name: Option<String>,
        /// Upstream end: a component `out` port or a junction.
        pub from: Endpoint,
        /// Downstream end: a component `in` port or a junction.
        pub to: Endpoint,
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

    object_only!(
        SystemDescription,
        Position,
        SourceComponent,
        CoilComponent,
        Junction,
        Pipe,
    );

    impl From<SystemDescription> for super::SystemDescription {
        /// Converts on parse (E5): `from` becomes `a`, `to` becomes `b`, and
        /// the pixel geometry is dropped (positions become the grid origin
        /// and routes are empty, because the engine ignores geometry).
        fn from(d: SystemDescription) -> Self {
            let origin = GridPoint { x: 0, y: 0 };
            let components = d
                .components
                .into_iter()
                .map(|c| match c {
                    Component::Boiler(s) => super::Component::Boiler(super::SourceComponent {
                        id: s.id,
                        name: s.name,
                        color: None,
                        connectors: None,
                        position: origin,
                        parameters: s.parameters,
                    }),
                    Component::Chiller(s) => super::Component::Chiller(super::SourceComponent {
                        id: s.id,
                        name: s.name,
                        color: None,
                        connectors: None,
                        position: origin,
                        parameters: s.parameters,
                    }),
                    Component::Coil(k) => super::Component::Coil(super::CoilComponent {
                        id: k.id,
                        name: k.name,
                        color: None,
                        connectors: None,
                        position: origin,
                        parameters: k.parameters,
                    }),
                })
                .collect();
            let nodes = d
                .nodes
                .into_iter()
                .map(|j| super::Junction {
                    id: j.id,
                    name: j.name,
                    position: origin,
                })
                .collect();
            let pipes = d
                .pipes
                .into_iter()
                .map(|p| super::Pipe {
                    id: p.id,
                    name: p.name,
                    color: None,
                    a: Some(p.from),
                    b: Some(p.to),
                    route: Vec::new(),
                })
                .collect();
            super::SystemDescription {
                version: d.version,
                components,
                nodes,
                pipes,
            }
        }
    }
}
