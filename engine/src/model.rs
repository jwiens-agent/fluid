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

use std::fmt;

use serde::de::{self, Deserializer, Visitor};
use serde::{Deserialize, Serialize};

/// The only schema version this engine understands.
pub const SCHEMA_VERSION: i64 = 1;

/// A parsed, versioned system description: the engine's only input.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields, remote = "Self")]
pub struct SystemDescription {
    /// Schema version. Anything other than [`SCHEMA_VERSION`] is reported as
    /// `unsupported_version` by validation, not by parsing. Any JSON number
    /// with an integral value that fits in `i64` is accepted (`1.0` is 1).
    #[serde(deserialize_with = "de_version")]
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

/// Parameters of a boiler or chiller.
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

/// Parameters of a coil.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields, remote = "Self")]
pub struct CoilParameters {
    /// Coil load in BTU/hr (must be > 0).
    pub load_btu_hr: f64,
    /// Design temperature difference across the coil in F (must be > 0).
    pub dt_f: f64,
    /// Heating or cooling.
    pub mode: CoilMode,
}

/// Coil mode. Heating: outlet = inlet - dT. Cooling: outlet = inlet + dT.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum CoilMode {
    /// The coil takes heat out of the water.
    Heating,
    /// The coil adds heat to the water.
    Cooling,
}

/// A junction (pipe node): no ports, no parameters.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields, remote = "Self")]
pub struct Junction {
    /// Unique object id.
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

/// One end of a pipe.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields, remote = "Self")]
pub struct Endpoint {
    /// Id of the component or junction.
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
    Position,
    SourceComponent,
    SourceParameters,
    CoilComponent,
    CoilParameters,
    Junction,
    Pipe,
    Endpoint,
);

/// An optional field may be omitted, but an explicit `null` is an error.
fn de_present<'de, D, T>(d: D) -> Result<Option<T>, D::Error>
where
    D: Deserializer<'de>,
    T: Deserialize<'de>,
{
    T::deserialize(d).map(Some)
}

/// `version`: any JSON number with an integral value that fits in `i64`
/// (`1.0` is `1`). Fractions, strings and out-of-range values are errors.
fn de_version<'de, D: Deserializer<'de>>(d: D) -> Result<i64, D::Error> {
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
    Port,
    "a port name string (\"in\" or \"out\")",
    [("in", In), ("out", Out)]
);
string_enum_deserialize!(
    CoilMode,
    "a coil mode string (\"heating\" or \"cooling\")",
    [("heating", Heating), ("cooling", Cooling)]
);
