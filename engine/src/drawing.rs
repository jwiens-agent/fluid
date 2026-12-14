//! Serde model of the version 3 request document, [`Drawing`]
//! (`docs/PLAN.md` section 59.1, documented in `docs/SCHEMA.md` section 8),
//! the migration [`Drawing::from_v2`] (59.5) and the calculation dispatch
//! [`calculate_drawing`].
//!
//! A version 3 document is a version 2 document (the water network) plus three
//! arrays (`rooms`, `duct_nodes`, `ducts`) and two coil fields (`airside` and
//! `parameters.coil_type`). Parsing is structural only, with the same strict
//! decoding rules as [`crate::model`]: unknown fields, arrays in place of
//! objects and explicit `null` on an optional field are refused.
//!
//! [`calculate_drawing`] solves a drawing with no Airside objects through
//! today's water path (a v3 envelope). Any other drawing goes through
//! [`crate::system`]: the structure of both networks, the air solve and the
//! coupled water solve (V2.1-T6, V2.1-T7).

use std::collections::BTreeMap;
use std::fmt;

use serde::de::{self, Deserializer, Visitor};
use serde::{Deserialize, Serialize};

use crate::model::{
    self, CoilParameters, Connectors, GridPoint, Junction, LegacyMode, Pipe, SourceComponent,
    SystemDescription,
};
use crate::result::{CalculationResult, Issue, IssueCode};

/// The version 3 schema version.
pub const SCHEMA_VERSION: i64 = 3;

/// Lowest air temperature the air medium is valid for, F (200 K).
const AIR_T_MIN_F: f64 = -99.67;
/// Highest air temperature the air medium is valid for, F (423.15 K).
const AIR_T_MAX_F: f64 = 302.0;
/// Water temperature range, F.
const WATER_T_MIN_F: f64 = 32.0;
const WATER_T_MAX_F: f64 = 250.0;

/// A parsed version 3 document.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields, remote = "Self")]
pub struct Drawing {
    /// Schema version. Anything other than 3 never reaches this type through
    /// [`crate::calculate_json`].
    #[serde(deserialize_with = "model::de_integral")]
    pub version: i64,
    /// Boilers, chillers and coils (the water network and the coils' air ports).
    pub components: Vec<Component>,
    /// Water junctions.
    pub nodes: Vec<Junction>,
    /// Water pipes.
    pub pipes: Vec<Pipe>,
    /// Rooms (the Airside loads). Required, possibly empty.
    pub rooms: Vec<Room>,
    /// Duct junctions. Required, possibly empty.
    pub duct_nodes: Vec<Junction>,
    /// Ducts. Required, possibly empty.
    pub ducts: Vec<Pipe>,
}

/// A boiler, chiller or coil. The JSON `type` field selects the variant.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum Component {
    /// Heat source with a fixed supply temperature.
    Boiler(SourceComponent),
    /// Cooling source with a fixed supply temperature.
    Chiller(SourceComponent),
    /// Direct load or Air side coil.
    Coil(CoilComponent),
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

/// A coil of a v3 document: the v2 coil plus `airside` and a typed
/// `parameters`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields, remote = "Self")]
pub struct CoilComponent {
    /// Unique object id.
    #[serde(deserialize_with = "crate::model::de_id")]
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
    /// Optional water-side connector layout. Parsed and kept.
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "de_connectors"
    )]
    pub connectors: Option<Connectors>,
    /// Water-side position. Ignored by the engine.
    pub position: GridPoint,
    /// Airside placement and air-port layout. Required on every coil.
    pub airside: Airside,
    /// `direct_load` or `air_side` parameters, selected by `coil_type`.
    pub parameters: CoilParams,
}

/// A coil's Airside placement.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields, remote = "Self")]
pub struct Airside {
    /// Centre of the coil box on the Airside canvas. Ignored by the engine.
    pub position: GridPoint,
    /// Optional air-port connector layout. Parsed and kept.
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "de_connectors"
    )]
    pub connectors: Option<Connectors>,
}

/// The two closed coil parameter shapes, selected by `coil_type`.
///
/// Read through a JSON value so that an error inside the shape names the field
/// (an internally tagged enum buffers its content and loses the path).
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(tag = "coil_type", rename_all = "snake_case")]
pub enum CoilParams {
    /// A fixed load and design dT (the v2 coil).
    DirectLoad(CoilParameters),
    /// A rated coil with a leaving-air setpoint (`docs/PLAN.md` 57.2).
    AirSide(AirSideParameters),
}

impl<'de> Deserialize<'de> for CoilParams {
    fn deserialize<D: Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
        let value = serde_json::Value::deserialize(d)?;
        let serde_json::Value::Object(mut map) = value else {
            return Err(de::Error::custom(
                "`parameters`: invalid type, expected an object",
            ));
        };
        let tag = match map.remove("coil_type") {
            Some(serde_json::Value::String(s)) => s,
            Some(_) => {
                return Err(de::Error::custom(
                    "`parameters.coil_type`: invalid type, expected a string",
                ));
            }
            None => return Err(de::Error::missing_field("coil_type")),
        };
        let rest = serde_json::Value::Object(map);
        let wrap = |e: serde_path_to_error::Error<serde_json::Error>| {
            let inner = e.path().to_string();
            let prefix = if inner == "." {
                "`parameters`".to_string()
            } else {
                format!("`parameters.{inner}`")
            };
            de::Error::custom(format!("{prefix}: {}", e.inner()))
        };
        match tag.as_str() {
            "direct_load" => serde_path_to_error::deserialize::<_, CoilParameters>(rest)
                .map(CoilParams::DirectLoad)
                .map_err(wrap),
            "air_side" => serde_path_to_error::deserialize::<_, AirSideParameters>(rest)
                .map(CoilParams::AirSide)
                .map_err(wrap),
            other => Err(de::Error::unknown_variant(
                other,
                &["direct_load", "air_side"],
            )),
        }
    }
}

/// Parameters of an Air side coil (`docs/PLAN.md` 57.2). All fields are
/// required except `max_water_gpm`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields, remote = "Self")]
pub struct AirSideParameters {
    /// Heating or cooling.
    pub mode: LegacyMode,
    /// Leaving-air setpoint, F (−99.67…302).
    pub leaving_air_temp_f: f64,
    /// The rating point.
    pub nominal: Nominal,
    /// Heat exchanger configuration.
    pub configuration: Configuration,
    /// Air-to-water convective coefficient ratio, 0 < r ≤ 1.
    pub r_nominal: f64,
    /// Water-side flow exponent, 0 < n ≤ 1.
    pub n_w: f64,
    /// Air-side flow exponent, 0 < n ≤ 1.
    pub n_a: f64,
    /// Optional maximum water flow in GPM (same basis as `nominal.water_gpm`).
    /// Absent means 2 × `nominal.water_gpm`; an explicit `null` is refused.
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "de_present"
    )]
    pub max_water_gpm: Option<f64>,
}

/// The rating point of an Air side coil.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields, remote = "Self")]
pub struct Nominal {
    /// Capacity magnitude, BTU/hr (> 0).
    pub capacity_btu_hr: f64,
    /// Water flow, GPM at `entering_water_temp_f` (> 0).
    pub water_gpm: f64,
    /// Air flow, CFM at `entering_air_temp_f` (> 0).
    pub air_cfm: f64,
    /// Entering water temperature, F (32…250).
    pub entering_water_temp_f: f64,
    /// Entering air temperature, F (−99.67…302).
    pub entering_air_temp_f: f64,
}

/// The five heat exchanger configurations (`docs/PLAN.md` L11).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Configuration {
    /// Parallel flow.
    ParallelFlow,
    /// Counter flow (the default in the UI).
    CounterFlow,
    /// Cross flow, both streams unmixed.
    CrossFlowUnmixed,
    /// Cross flow, water mixed, air unmixed.
    CrossFlowWaterMixedAirUnmixed,
    /// Cross flow, water unmixed, air mixed.
    CrossFlowWaterUnmixedAirMixed,
}

/// A room: an Airside load. Its `in` port is supply air and `out` is return air.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields, remote = "Self")]
pub struct Room {
    /// Unique object id.
    #[serde(deserialize_with = "crate::model::de_id")]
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
    /// Optional connector layout. Parsed and kept.
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "de_connectors"
    )]
    pub connectors: Option<Connectors>,
    /// Centre of the room box. Ignored by the engine.
    pub position: GridPoint,
    /// Mode, load and temperature setpoint.
    pub parameters: RoomParameters,
}

/// Parameters of a room.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields, remote = "Self")]
pub struct RoomParameters {
    /// Heating or cooling.
    pub mode: LegacyMode,
    /// Room load, BTU/hr (> 0).
    pub load_btu_hr: f64,
    /// Room temperature setpoint, F (−99.67…302).
    pub setpoint_f: f64,
    /// Airflow mode (`docs/PLAN.md` 67.4.1). Absent means Calculated; an
    /// explicit `null` is refused.
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "de_present"
    )]
    pub airflow_mode: Option<AirflowMode>,
    /// Airflow in CFM at the room's supply-air temperature (> 0). Used only
    /// in User airflow mode; the engine checks it in any mode. An explicit
    /// `null` is refused.
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "de_present"
    )]
    pub airflow_cfm: Option<f64>,
    /// The signed load of a version 4 room (`docs/PLAN.md` 70.1.2). Never in a
    /// document; set when a version 4 drawing is converted, and then it
    /// replaces `mode` and `load_btu_hr`.
    #[serde(skip)]
    pub signed_load: Option<f64>,
}

impl RoomParameters {
    /// The signed internal load and the legacy-invalid flag (see
    /// [`LegacyMode::signed_load`]); a version 4 load is used as entered.
    pub fn signed(&self) -> (f64, bool) {
        match self.signed_load {
            Some(q) => (q, false),
            None => self.mode.signed_load(self.load_btu_hr),
        }
    }
    /// The effective airflow mode: an absent `airflow_mode` is Calculated.
    pub fn airflow_mode(&self) -> AirflowMode {
        self.airflow_mode.unwrap_or(AirflowMode::Calculated)
    }
}

/// How a room gets its air flow (`docs/PLAN.md` 67, R21.2).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum AirflowMode {
    /// The room needs the flow that brings its return air to its setpoint.
    Calculated,
    /// The room's flow is its `airflow_cfm` at its supply-air temperature.
    User,
    /// The room fixes no flow and takes the flow of its duct stream.
    Transfer,
}

impl<'de> Deserialize<'de> for AirflowMode {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        const NAMES: &[&str] = &["calculated", "user", "transfer"];
        struct V;
        impl Visitor<'_> for V {
            type Value = AirflowMode;
            fn expecting(&self, f: &mut fmt::Formatter) -> fmt::Result {
                f.write_str("an airflow mode string (\"calculated\", \"user\" or \"transfer\")")
            }
            fn visit_str<E: de::Error>(self, s: &str) -> Result<AirflowMode, E> {
                match s {
                    "calculated" => Ok(AirflowMode::Calculated),
                    "user" => Ok(AirflowMode::User),
                    "transfer" => Ok(AirflowMode::Transfer),
                    _ => Err(E::unknown_variant(s, NAMES)),
                }
            }
            fn visit_borrowed_str<E: de::Error>(self, s: &str) -> Result<AirflowMode, E> {
                self.visit_str(s)
            }
            fn visit_string<E: de::Error>(self, s: String) -> Result<AirflowMode, E> {
                self.visit_str(&s)
            }
        }
        deserializer.deserialize_str(V)
    }
}

// ---------------------------------------------------------------------------
// Strict decoding helpers (the same rules as `model.rs`; that module keeps its
// own copies private).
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
    Drawing,
    CoilComponent,
    Airside,
    AirSideParameters,
    Nominal,
    Room,
    RoomParameters,
);

/// An optional field may be omitted, but an explicit `null` is an error.
fn de_present<'de, D, T>(d: D) -> Result<Option<T>, D::Error>
where
    D: Deserializer<'de>,
    T: Deserialize<'de>,
{
    T::deserialize(d).map(Some)
}

/// The optional `connectors` field: decoded with its own path tracker so the
/// message names `connectors.sides`, as in `model.rs`.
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

impl<'de> Deserialize<'de> for Configuration {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        const NAMES: &[&str] = &[
            "parallel_flow",
            "counter_flow",
            "cross_flow_unmixed",
            "cross_flow_water_mixed_air_unmixed",
            "cross_flow_water_unmixed_air_mixed",
        ];
        struct V;
        impl Visitor<'_> for V {
            type Value = Configuration;
            fn expecting(&self, f: &mut fmt::Formatter) -> fmt::Result {
                f.write_str("a coil configuration string")
            }
            fn visit_str<E: de::Error>(self, s: &str) -> Result<Configuration, E> {
                match s {
                    "parallel_flow" => Ok(Configuration::ParallelFlow),
                    "counter_flow" => Ok(Configuration::CounterFlow),
                    "cross_flow_unmixed" => Ok(Configuration::CrossFlowUnmixed),
                    "cross_flow_water_mixed_air_unmixed" => {
                        Ok(Configuration::CrossFlowWaterMixedAirUnmixed)
                    }
                    "cross_flow_water_unmixed_air_mixed" => {
                        Ok(Configuration::CrossFlowWaterUnmixedAirMixed)
                    }
                    _ => Err(E::unknown_variant(s, NAMES)),
                }
            }
            fn visit_borrowed_str<E: de::Error>(self, s: &str) -> Result<Configuration, E> {
                self.visit_str(s)
            }
            fn visit_string<E: de::Error>(self, s: String) -> Result<Configuration, E> {
                self.visit_str(&s)
            }
        }
        deserializer.deserialize_str(V)
    }
}

// ---------------------------------------------------------------------------
// Parsing and migration
// ---------------------------------------------------------------------------

/// Parses a version 3 document. Structural failures are one system-level
/// `schema_violation` with the JSON path, as for [`crate::parse_system`]. The
/// `version` value itself is not checked here.
pub fn parse_drawing(json: &str) -> Result<Drawing, Issue> {
    crate::parse_doc(json)
}

impl Drawing {
    /// Migrates a version 2 document to version 3 (`docs/PLAN.md` 59.5): every
    /// coil becomes `direct_load` with an Airside position equal to its water
    /// position and no air connectors, the three air arrays are empty, and
    /// nothing else changes.
    pub fn from_v2(d: &SystemDescription) -> Drawing {
        Drawing {
            version: SCHEMA_VERSION,
            components: d
                .components
                .iter()
                .map(|c| match c {
                    model::Component::Boiler(s) => Component::Boiler(s.clone()),
                    model::Component::Chiller(s) => Component::Chiller(s.clone()),
                    model::Component::Coil(k) => Component::Coil(CoilComponent {
                        id: k.id.clone(),
                        name: k.name.clone(),
                        color: k.color.clone(),
                        connectors: k.connectors.clone(),
                        position: k.position,
                        airside: Airside {
                            position: k.position,
                            connectors: None,
                        },
                        parameters: CoilParams::DirectLoad(k.parameters.clone()),
                    }),
                })
                .collect(),
            nodes: d.nodes.clone(),
            pipes: d.pipes.clone(),
            rooms: Vec::new(),
            duct_nodes: Vec::new(),
            ducts: Vec::new(),
        }
    }

    /// True when the drawing has any Airside object: a room, a duct, a duct
    /// junction or an Air side coil.
    pub fn has_air_objects(&self) -> bool {
        !self.rooms.is_empty()
            || !self.duct_nodes.is_empty()
            || !self.ducts.is_empty()
            || self.components.iter().any(
                |c| matches!(c, Component::Coil(k) if matches!(k.parameters, CoilParams::AirSide(_))),
            )
    }

    /// The water network as a version 2 document, or `None` when the drawing
    /// has Airside objects (see [`Drawing::has_air_objects`]).
    pub fn to_v2(&self) -> Option<SystemDescription> {
        if self.has_air_objects() {
            return None;
        }
        let mut components = Vec::with_capacity(self.components.len());
        for c in &self.components {
            components.push(match c {
                Component::Boiler(s) => model::Component::Boiler(s.clone()),
                Component::Chiller(s) => model::Component::Chiller(s.clone()),
                Component::Coil(k) => {
                    let CoilParams::DirectLoad(p) = &k.parameters else {
                        return None;
                    };
                    model::Component::Coil(model::CoilComponent {
                        id: k.id.clone(),
                        name: k.name.clone(),
                        color: k.color.clone(),
                        connectors: k.connectors.clone(),
                        position: k.position,
                        parameters: p.clone(),
                    })
                }
            });
        }
        Some(SystemDescription {
            version: model::SCHEMA_VERSION,
            components,
            nodes: self.nodes.clone(),
            pipes: self.pipes.clone(),
        })
    }
}

// ---------------------------------------------------------------------------
// Calculation
// ---------------------------------------------------------------------------

/// Calculates a version 3 drawing, with a `version: 3` envelope.
///
/// A drawing with no Airside objects goes through today's water path
/// unchanged. Any other drawing goes through [`crate::system::calculate`]:
/// the structure checks of both networks, the air solve and the coupled water
/// solve (`docs/PLAN.md` 58).
pub fn calculate_drawing(d: &Drawing) -> CalculationResult {
    if d.version != SCHEMA_VERSION {
        return CalculationResult::invalid(vec![crate::unsupported_version(d.version)], Vec::new())
            .with_version(3);
    }
    match d.to_v2() {
        Some(v2) => crate::calculate(&v2).with_version(3),
        None => crate::system::calculate(d),
    }
}

/// What kind of object an id belongs to (for the cross-network checks).
#[derive(Clone, Copy, PartialEq, Eq)]
enum Kind {
    Boiler,
    Chiller,
    DirectCoil,
    AirCoil,
    Junction,
    Pipe,
    Room,
    DuctJunction,
    Duct,
}

impl Kind {
    fn label(self) -> &'static str {
        match self {
            Kind::Boiler | Kind::Chiller => "a boiler or chiller",
            Kind::DirectCoil | Kind::AirCoil => "a coil",
            Kind::Junction => "a junction",
            Kind::Pipe => "a pipe",
            Kind::Room => "a room",
            Kind::DuctJunction => "a duct junction",
            Kind::Duct => "a duct",
        }
    }

    /// The name used in "ends at …" messages.
    fn short(self) -> &'static str {
        match self {
            Kind::Boiler => "boiler",
            Kind::Chiller => "chiller",
            Kind::DirectCoil | Kind::AirCoil => "coil",
            Kind::Junction => "junction",
            Kind::Pipe => "pipe",
            Kind::Room => "room",
            Kind::DuctJunction => "duct junction",
            Kind::Duct => "duct",
        }
    }
}

/// The checks across the two drawings (`docs/PLAN.md` 58.2), made before
/// either network is built:
///
/// - ids are unique across all six arrays (`duplicate_id`);
/// - a pipe end names only a boiler, chiller, coil or junction, and a duct end
///   only a room, an **Air side** coil or a duct junction (`invalid_port`, on
///   the duct or pipe, field `a` or `b`).
pub(crate) fn cross_network_issues(d: &Drawing) -> Vec<Issue> {
    let mut issues = Vec::new();

    // Ids are unique across all six arrays.
    let mut index: BTreeMap<&str, Kind> = BTreeMap::new();
    let mut all: Vec<(&str, Kind)> = Vec::new();
    for c in &d.components {
        all.push((
            c.id(),
            match c {
                Component::Boiler(_) => Kind::Boiler,
                Component::Chiller(_) => Kind::Chiller,
                Component::Coil(k) => match k.parameters {
                    CoilParams::DirectLoad(_) => Kind::DirectCoil,
                    CoilParams::AirSide(_) => Kind::AirCoil,
                },
            },
        ));
    }
    all.extend(d.nodes.iter().map(|j| (j.id.as_str(), Kind::Junction)));
    all.extend(d.pipes.iter().map(|p| (p.id.as_str(), Kind::Pipe)));
    all.extend(d.rooms.iter().map(|r| (r.id.as_str(), Kind::Room)));
    all.extend(
        d.duct_nodes
            .iter()
            .map(|j| (j.id.as_str(), Kind::DuctJunction)),
    );
    all.extend(d.ducts.iter().map(|p| (p.id.as_str(), Kind::Duct)));
    for (id, kind) in all {
        match index.get(id) {
            None => {
                index.insert(id, kind);
            }
            Some(first) => issues.push(Issue::on_object(
                IssueCode::DuplicateId,
                format!(
                    "{} `{id}` uses an id that already belongs to {}. \
                     Give every object its own id, across the water and Airside drawings.",
                    capitalise(kind.label()),
                    first.label()
                ),
                id,
                Some("id"),
            )),
        }
    }

    // A pipe end may name only a boiler, chiller, coil or junction; a duct end
    // only a room, an Air side coil or a duct junction. An end that names an
    // object of its own network (or nothing) is left to that network's checks.
    let water = [
        Kind::Boiler,
        Kind::Chiller,
        Kind::DirectCoil,
        Kind::AirCoil,
        Kind::Junction,
        Kind::Pipe,
    ];
    let air = [Kind::Room, Kind::AirCoil, Kind::DuctJunction, Kind::Duct];
    for (arr, label, ok, ports) in [
        (&d.pipes, "Pipe", &water[..], "water"),
        (&d.ducts, "Duct", &air[..], "air"),
    ] {
        for p in arr {
            for (field, end) in [("a", &p.a), ("b", &p.b)] {
                let Some(end) = end else { continue };
                let Some(kind) = index.get(end.id.as_str()) else {
                    continue;
                };
                if !ok.contains(kind) {
                    let what = if *kind == Kind::DirectCoil {
                        format!("coil {}, which is a Direct load coil and", end.id)
                    } else {
                        format!("{} {}, which", kind.short(), end.id)
                    };
                    issues.push(Issue::on_object(
                        IssueCode::InvalidPort,
                        format!("{label} {} ends at {what} has no {ports} ports.", p.id),
                        &p.id,
                        Some(field),
                    ));
                }
            }
        }
    }
    issues
}

/// The value rules of the Air side coil inputs (57.2) that need no coil model
/// (`invalid_parameter` with the field).
pub(crate) fn air_side_input_issues(d: &Drawing) -> Vec<Issue> {
    let mut issues = Vec::new();
    for c in &d.components {
        if let Component::Coil(k) = c
            && let CoilParams::AirSide(a) = &k.parameters
        {
            check_air_side(&k.id, a, &mut issues);
        }
    }
    issues
}

fn capitalise(s: &str) -> String {
    let mut c = s.chars();
    c.next()
        .map(|f| f.to_uppercase().collect::<String>() + c.as_str())
        .unwrap_or_default()
}

fn in_range(v: f64, lo: f64, hi: f64) -> bool {
    v.is_finite() && (lo..=hi).contains(&v)
}

fn bad(id: &str, kind: &str, field: &str, what: &str) -> Issue {
    Issue::on_object(
        IssueCode::InvalidParameter,
        format!("{kind} {id}: {what}. Fix `{field}` and try again."),
        id,
        Some(field),
    )
}

/// The field rules of 57.2 that do not need the coil model.
fn check_air_side(id: &str, a: &AirSideParameters, issues: &mut Vec<Issue>) {
    let n = &a.nominal;
    let positive = |v: f64| v.is_finite() && v > 0.0;
    let fraction = |v: f64| v.is_finite() && v > 0.0 && v <= 1.0;
    if !in_range(a.leaving_air_temp_f, AIR_T_MIN_F, AIR_T_MAX_F) {
        issues.push(bad(
            id,
            "Coil",
            "parameters.leaving_air_temp_f",
            "its leaving air temperature must be between -99.67 and 302 F",
        ));
    }
    for (v, field, what) in [
        (
            n.capacity_btu_hr,
            "parameters.nominal.capacity_btu_hr",
            "its nominal capacity must be greater than 0 BTU/hr",
        ),
        (
            n.water_gpm,
            "parameters.nominal.water_gpm",
            "its nominal water flow must be greater than 0 GPM",
        ),
        (
            n.air_cfm,
            "parameters.nominal.air_cfm",
            "its nominal air flow must be greater than 0 CFM",
        ),
    ] {
        if !positive(v) {
            issues.push(bad(id, "Coil", field, what));
        }
    }
    if !in_range(n.entering_water_temp_f, WATER_T_MIN_F, WATER_T_MAX_F) {
        issues.push(bad(
            id,
            "Coil",
            "parameters.nominal.entering_water_temp_f",
            "its nominal entering water temperature must be between 32 and 250 F",
        ));
    }
    if !in_range(n.entering_air_temp_f, AIR_T_MIN_F, AIR_T_MAX_F) {
        issues.push(bad(
            id,
            "Coil",
            "parameters.nominal.entering_air_temp_f",
            "its nominal entering air temperature must be between -99.67 and 302 F",
        ));
    }
    for (v, field, what) in [
        (
            a.r_nominal,
            "parameters.r_nominal",
            "its r_nominal must be greater than 0 and at most 1",
        ),
        (
            a.n_w,
            "parameters.n_w",
            "its n_w must be greater than 0 and at most 1",
        ),
        (
            a.n_a,
            "parameters.n_a",
            "its n_a must be greater than 0 and at most 1",
        ),
    ] {
        if !fraction(v) {
            issues.push(bad(id, "Coil", field, what));
        }
    }
    // The rating gives the same UA in either direction, so only equal
    // temperatures are refused (L81).
    if in_range(n.entering_water_temp_f, WATER_T_MIN_F, WATER_T_MAX_F)
        && in_range(n.entering_air_temp_f, AIR_T_MIN_F, AIR_T_MAX_F)
        && n.entering_water_temp_f == n.entering_air_temp_f
    {
        issues.push(bad(
            id,
            "Coil",
            "parameters.nominal",
            &format!(
                "its nominal entering water and entering air temperatures must differ (both \
                 are {:.1} F)",
                n.entering_water_temp_f
            ),
        ));
    }
    if let Some(max) = a.max_water_gpm {
        if !positive(max) {
            issues.push(bad(
                id,
                "Coil",
                "parameters.max_water_gpm",
                "its maximum water flow must be a number greater than 0 GPM",
            ));
        } else if positive(n.water_gpm) && max < n.water_gpm {
            issues.push(Issue::on_object(
                IssueCode::InvalidParameter,
                format!(
                    "Coil {id}: its maximum water flow of {max:.2} GPM is below its nominal water \
                     flow of {:.2} GPM. Enter at least the nominal flow, or clear the field to \
                     use 2 × nominal.",
                    n.water_gpm
                ),
                id,
                Some("parameters.max_water_gpm"),
            ));
        }
    }
}

// ---------------------------------------------------------------------------
// Version 4 (`docs/PLAN.md` 70.1): optional placement, signed loads, no mode
// ---------------------------------------------------------------------------

/// The version 4 schema version.
pub const SCHEMA_VERSION_V4: i64 = 4;

/// A parsed version 4 document: the version 3 drawing with signed loads and no
/// `mode`, and with an optional `position` and `airside` on a coil. The
/// engine runs it by converting it to a [`Drawing`] ([`Drawing::from_v4`]).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields, remote = "Self")]
pub struct DrawingV4 {
    /// Schema version. Anything other than 4 never reaches this type through
    /// [`crate::calculate_json`].
    #[serde(deserialize_with = "model::de_integral")]
    pub version: i64,
    /// Boilers, chillers and coils.
    pub components: Vec<ComponentV4>,
    /// Water junctions.
    pub nodes: Vec<Junction>,
    /// Water pipes.
    pub pipes: Vec<Pipe>,
    /// Rooms. Required, possibly empty.
    pub rooms: Vec<RoomV4>,
    /// Duct junctions. Required, possibly empty.
    pub duct_nodes: Vec<Junction>,
    /// Ducts. Required, possibly empty.
    pub ducts: Vec<Pipe>,
}

/// A boiler, chiller or coil of a version 4 document.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum ComponentV4 {
    /// Heat source with a fixed supply temperature.
    Boiler(SourceComponent),
    /// Cooling source with a fixed supply temperature.
    Chiller(SourceComponent),
    /// Direct load or Air side coil.
    Coil(CoilComponentV4),
}

/// A coil of a version 4 document. `position` and `airside` are optional:
/// absent means "not placed in that view" (R25.4). `airside` is allowed only
/// on an Air side coil.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields, remote = "Self")]
pub struct CoilComponentV4 {
    /// Unique object id.
    #[serde(deserialize_with = "crate::model::de_id")]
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
    /// Optional water-side connector layout. Parsed and kept.
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "de_connectors"
    )]
    pub connectors: Option<Connectors>,
    /// Water-side position. Absent: not placed in the Water view.
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "de_present"
    )]
    pub position: Option<GridPoint>,
    /// Airside placement. Absent: not placed in the Airside view. Never on a
    /// Direct load coil.
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "de_present"
    )]
    pub airside: Option<Airside>,
    /// `direct_load` or `air_side` parameters, selected by `coil_type`.
    pub parameters: CoilParamsV4,
}

/// The two closed coil parameter shapes of version 4, selected by `coil_type`.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(tag = "coil_type", rename_all = "snake_case")]
pub enum CoilParamsV4 {
    /// A signed load and design dT.
    DirectLoad(DirectLoadParametersV4),
    /// A rated coil with a leaving-air setpoint.
    AirSide(AirSideParametersV4),
}

impl<'de> Deserialize<'de> for CoilParamsV4 {
    fn deserialize<D: Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
        let value = serde_json::Value::deserialize(d)?;
        let serde_json::Value::Object(mut map) = value else {
            return Err(de::Error::custom(
                "`parameters`: invalid type, expected an object",
            ));
        };
        let tag = match map.remove("coil_type") {
            Some(serde_json::Value::String(s)) => s,
            Some(_) => {
                return Err(de::Error::custom(
                    "`parameters.coil_type`: invalid type, expected a string",
                ));
            }
            None => return Err(de::Error::missing_field("coil_type")),
        };
        let rest = serde_json::Value::Object(map);
        let wrap = |e: serde_path_to_error::Error<serde_json::Error>| {
            let inner = e.path().to_string();
            let prefix = if inner == "." {
                "`parameters`".to_string()
            } else {
                format!("`parameters.{inner}`")
            };
            de::Error::custom(format!("{prefix}: {}", e.inner()))
        };
        match tag.as_str() {
            "direct_load" => serde_path_to_error::deserialize::<_, DirectLoadParametersV4>(rest)
                .map(CoilParamsV4::DirectLoad)
                .map_err(wrap),
            "air_side" => serde_path_to_error::deserialize::<_, AirSideParametersV4>(rest)
                .map(CoilParamsV4::AirSide)
                .map_err(wrap),
            other => Err(de::Error::unknown_variant(
                other,
                &["direct_load", "air_side"],
            )),
        }
    }
}

/// Parameters of a version 4 Direct load coil. There is no `mode`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields, remote = "Self")]
pub struct DirectLoadParametersV4 {
    /// Signed load, BTU/hr: positive adds heat to the water, negative removes
    /// it. Not 0.
    pub load_btu_hr: f64,
    /// Design temperature difference across the coil in F (> 0).
    pub dt_f: f64,
}

/// Parameters of a version 4 Air side coil: the v3 fields except `mode`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields, remote = "Self")]
pub struct AirSideParametersV4 {
    /// Leaving-air setpoint, F (−99.67…302).
    pub leaving_air_temp_f: f64,
    /// The rating point.
    pub nominal: Nominal,
    /// Heat exchanger configuration.
    pub configuration: Configuration,
    /// Air-to-water convective coefficient ratio, 0 < r ≤ 1.
    pub r_nominal: f64,
    /// Water-side flow exponent, 0 < n ≤ 1.
    pub n_w: f64,
    /// Air-side flow exponent, 0 < n ≤ 1.
    pub n_a: f64,
    /// Optional maximum water flow in GPM.
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "de_present"
    )]
    pub max_water_gpm: Option<f64>,
}

/// A room of a version 4 document: its load is signed.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields, remote = "Self")]
pub struct RoomV4 {
    /// Unique object id.
    #[serde(deserialize_with = "crate::model::de_id")]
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
    /// Optional connector layout. Parsed and kept.
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "de_connectors"
    )]
    pub connectors: Option<Connectors>,
    /// Centre of the room box. Ignored by the engine.
    pub position: GridPoint,
    /// Signed load, setpoint and airflow.
    pub parameters: RoomParametersV4,
}

/// Parameters of a version 4 room. There is no `mode`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields, remote = "Self")]
pub struct RoomParametersV4 {
    /// Signed load, BTU/hr: positive needs supply air below the setpoint,
    /// negative above. Zero is refused in Calculated airflow mode.
    pub load_btu_hr: f64,
    /// Room temperature setpoint, F (−99.67…302).
    pub setpoint_f: f64,
    /// Airflow mode. Absent means Calculated.
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "de_present"
    )]
    pub airflow_mode: Option<AirflowMode>,
    /// Airflow in CFM at the room's supply-air temperature (> 0).
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "de_present"
    )]
    pub airflow_cfm: Option<f64>,
}

object_only!(
    DrawingV4,
    AirSideParametersV4,
    DirectLoadParametersV4,
    RoomV4,
    RoomParametersV4,
);

impl<'de> Deserialize<'de> for CoilComponentV4 {
    fn deserialize<D: Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
        let coil = CoilComponentV4::deserialize(MapOnly(d))?;
        if coil.airside.is_some() && matches!(coil.parameters, CoilParamsV4::DirectLoad(_)) {
            return Err(de::Error::custom(
                "`airside`: a Direct load coil has no air connectors, so it cannot have \
                 `airside`. Remove it, or set `parameters.coil_type` to `air_side`",
            ));
        }
        Ok(coil)
    }
}

impl Serialize for CoilComponentV4 {
    fn serialize<S: serde::Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        CoilComponentV4::serialize(self, s)
    }
}

/// Parses a version 4 document. Structural failures are one system-level
/// `schema_violation` with the JSON path. The `version` value itself is not
/// checked here.
pub fn parse_drawing_v4(json: &str) -> Result<DrawingV4, Issue> {
    crate::parse_doc(json)
}

/// The grid point given to a coil that is not placed in a view. The engine
/// never reads positions.
const UNPLACED: GridPoint = GridPoint { x: 0, y: 0 };

impl Drawing {
    /// Converts a version 4 document to the working drawing (`docs/PLAN.md`
    /// 70.1.2, in the other direction): a signed load is kept as entered next
    /// to a placeholder mode (never read), an absent `position` or `airside`
    /// gets a placeholder (the engine ignores both), and the version is the
    /// working version (3).
    pub fn from_v4(d: &DrawingV4) -> Drawing {
        let placeholder_mode = |q: f64| {
            if q < 0.0 {
                LegacyMode::Heating
            } else {
                LegacyMode::Cooling
            }
        };
        Drawing {
            version: SCHEMA_VERSION,
            components: d
                .components
                .iter()
                .map(|c| match c {
                    ComponentV4::Boiler(s) => Component::Boiler(s.clone()),
                    ComponentV4::Chiller(s) => Component::Chiller(s.clone()),
                    ComponentV4::Coil(k) => Component::Coil(CoilComponent {
                        id: k.id.clone(),
                        name: k.name.clone(),
                        color: k.color.clone(),
                        connectors: k.connectors.clone(),
                        position: k.position.unwrap_or(UNPLACED),
                        airside: k.airside.clone().unwrap_or(Airside {
                            position: UNPLACED,
                            connectors: None,
                        }),
                        parameters: match &k.parameters {
                            CoilParamsV4::DirectLoad(p) => CoilParams::DirectLoad(CoilParameters {
                                load_btu_hr: p.load_btu_hr.abs(),
                                dt_f: p.dt_f,
                                mode: placeholder_mode(p.load_btu_hr),
                                signed_load: Some(p.load_btu_hr),
                            }),
                            CoilParamsV4::AirSide(a) => CoilParams::AirSide(AirSideParameters {
                                mode: LegacyMode::Cooling,
                                leaving_air_temp_f: a.leaving_air_temp_f,
                                nominal: a.nominal.clone(),
                                configuration: a.configuration,
                                r_nominal: a.r_nominal,
                                n_w: a.n_w,
                                n_a: a.n_a,
                                max_water_gpm: a.max_water_gpm,
                            }),
                        },
                    }),
                })
                .collect(),
            nodes: d.nodes.clone(),
            pipes: d.pipes.clone(),
            rooms: d
                .rooms
                .iter()
                .map(|r| Room {
                    id: r.id.clone(),
                    name: r.name.clone(),
                    color: r.color.clone(),
                    connectors: r.connectors.clone(),
                    position: r.position,
                    parameters: RoomParameters {
                        mode: placeholder_mode(r.parameters.load_btu_hr),
                        load_btu_hr: r.parameters.load_btu_hr.abs(),
                        setpoint_f: r.parameters.setpoint_f,
                        airflow_mode: r.parameters.airflow_mode,
                        airflow_cfm: r.parameters.airflow_cfm,
                        signed_load: Some(r.parameters.load_btu_hr),
                    },
                })
                .collect(),
            duct_nodes: d.duct_nodes.clone(),
            ducts: d.ducts.clone(),
        }
    }
}

/// Calculates a version 4 drawing, with a `version: 4` envelope. The numbers
/// and the texts are those of the converted drawing (L83: a v3 drawing and
/// its v4 conversion give the same bytes apart from `version`).
pub fn calculate_drawing_v4(d: &DrawingV4) -> CalculationResult {
    if d.version != SCHEMA_VERSION_V4 {
        return CalculationResult::invalid(vec![crate::unsupported_version(d.version)], Vec::new())
            .with_version(4);
    }
    let working = Drawing::from_v4(d);
    match working.to_v2() {
        Some(v2) => crate::calculate(&v2).with_version(4),
        None => crate::system::calculate(&working).with_version(4),
    }
}
