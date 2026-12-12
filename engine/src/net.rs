//! The medium-neutral network (sections 55.1 and 55.4 of `docs/PLAN.md`).
//!
//! A [`Network`] is what orient, validate, flow, thermal and solve consume,
//! whatever the working fluid is: components (each with a role and a kind
//! used in messages), junctions, and links (pipes or ducts) with `a` and `b`
//! ends. It is *unchecked* input: a link end may be open, an id may repeat,
//! a parameter may be out of range. [`crate::validate::validate_network`]
//! turns it into a checked [`crate::graph::Graph`].
//!
//! Builders:
//!
//! - [`Network::water_from_v1`] and [`Network::water_from_v2`] build the
//!   water network of a version 1 or 2 system description;
//! - [`Network::water_from_drawing`] builds the water part of a version 3
//!   [`Drawing`];
//! - [`Network::water_structure_from_drawing`] builds the whole water network
//!   of a version 3 [`Drawing`], with each Air side coil as a
//!   [`ComponentData::RatedCoil`] (structure checks only, V2.1-T6);
//! - [`Network::air_from_drawing`] builds the air network of a version 3
//!   [`Drawing`] (V2.1-T6);
//! - [`Network::new`] with [`Network::add_component`],
//!   [`Network::add_junction`] and [`Network::add_link`] builds any other
//!   network by hand.
//!
//! The checks that are the same for every caller of the core (unique ids,
//! parameter ranges, labels for messages) live here too, so [`crate::orient`]
//! and [`crate::validate`] share one copy.

use std::collections::{HashMap, HashSet};

use crate::drawing::{self, AirflowMode, CoilParams, Drawing};
use crate::graph::{ComponentData, ObjectRef, RatedLoad};
use crate::medium::Medium;
use crate::model::{self, Port, v1};
use crate::result::{Issue, IssueCode};

/// What a component is called in messages.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ComponentKind {
    /// A boiler.
    Boiler,
    /// A chiller.
    Chiller,
    /// A coil (either side of it).
    Coil,
    /// A room.
    Room,
}

impl ComponentKind {
    /// The word used in messages: `Boiler`, `Chiller`, `Coil`, `Room`.
    pub fn name(self) -> &'static str {
        match self {
            ComponentKind::Boiler => "Boiler",
            ComponentKind::Chiller => "Chiller",
            ComponentKind::Coil => "Coil",
            ComponentKind::Room => "Room",
        }
    }
}

/// One end of a link: the id of the object it touches and, for a component,
/// the port.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NetEnd {
    /// Id of the component or junction.
    pub id: String,
    /// Port on a component (`None` for a junction or when left out).
    pub port: Option<Port>,
}

impl NetEnd {
    /// An end on a component port.
    pub fn port(id: &str, port: Port) -> Self {
        NetEnd {
            id: id.to_owned(),
            port: Some(port),
        }
    }

    /// An end on a junction.
    pub fn junction(id: &str) -> Self {
        NetEnd {
            id: id.to_owned(),
            port: None,
        }
    }
}

/// A component with its parameters (not yet checked).
#[derive(Debug, Clone, PartialEq)]
pub struct NetComponent {
    /// Object id.
    pub id: String,
    /// Kind and parameters.
    pub data: ComponentData,
}

/// A junction.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NetJunction {
    /// Object id.
    pub id: String,
}

/// A pipe (water) or duct (air) with two ends. A network read from a
/// version 2 document may have an open end (`None`).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NetLink {
    /// Object id.
    pub id: String,
    /// The `a` end.
    pub a: Option<NetEnd>,
    /// The `b` end.
    pub b: Option<NetEnd>,
}

/// The air network of a drawing and the Air side coils left out of it
/// (see [`Network::air_from_drawing`]).
#[derive(Debug, Clone, PartialEq)]
pub struct AirNetwork {
    /// Coil air outlets, rooms, duct junctions and ducts.
    pub net: Network,
    /// Ids of the Air side coils that no duct touches.
    pub unfed_coils: Vec<String>,
}

/// A medium-neutral network.
#[derive(Debug, Clone, PartialEq)]
pub struct Network {
    /// The working fluid.
    pub medium: Medium,
    /// Components in document order.
    pub components: Vec<NetComponent>,
    /// Junctions in document order.
    pub junctions: Vec<NetJunction>,
    /// Pipes or ducts in document order.
    pub links: Vec<NetLink>,
    /// The rated loads that [`ComponentData::RatedCoil`] components index
    /// (V2.1-T7). Empty unless the water network is coupled to an air solve.
    pub rated: Vec<RatedLoad>,
}

impl Network {
    /// An empty network of one medium.
    pub fn new(medium: Medium) -> Self {
        Network {
            medium,
            components: Vec::new(),
            junctions: Vec::new(),
            links: Vec::new(),
            rated: Vec::new(),
        }
    }

    /// Adds a component.
    pub fn add_component(&mut self, id: &str, data: ComponentData) -> &mut Self {
        self.components.push(NetComponent {
            id: id.to_owned(),
            data,
        });
        self
    }

    /// Adds a junction.
    pub fn add_junction(&mut self, id: &str) -> &mut Self {
        self.junctions.push(NetJunction { id: id.to_owned() });
        self
    }

    /// Adds a link with two ends. For a validated network the flow runs from
    /// `a` (an `out` port or a junction) to `b` (an `in` port or a junction).
    pub fn add_link(&mut self, id: &str, a: NetEnd, b: NetEnd) -> &mut Self {
        self.links.push(NetLink {
            id: id.to_owned(),
            a: Some(a),
            b: Some(b),
        });
        self
    }

    /// The water network of a version 1 description. Pipes run from `from`
    /// (`a`) to `to` (`b`).
    pub fn water_from_v1(desc: &v1::SystemDescription) -> Self {
        let end = |e: &v1::Endpoint| NetEnd {
            id: e.id.clone(),
            port: e.port,
        };
        Network {
            medium: Medium::Water,
            components: desc
                .components
                .iter()
                .map(|c| match c {
                    v1::Component::Boiler(s) => NetComponent {
                        id: s.id.clone(),
                        data: ComponentData::Boiler {
                            supply_temp_f: s.parameters.supply_temp_f,
                        },
                    },
                    v1::Component::Chiller(s) => NetComponent {
                        id: s.id.clone(),
                        data: ComponentData::Chiller {
                            supply_temp_f: s.parameters.supply_temp_f,
                        },
                    },
                    v1::Component::Coil(s) => NetComponent {
                        id: s.id.clone(),
                        data: coil_data(&s.parameters),
                    },
                })
                .collect(),
            junctions: desc
                .nodes
                .iter()
                .map(|n| NetJunction { id: n.id.clone() })
                .collect(),
            links: desc
                .pipes
                .iter()
                .map(|p| NetLink {
                    id: p.id.clone(),
                    a: Some(end(&p.from)),
                    b: Some(end(&p.to)),
                })
                .collect(),
            rated: Vec::new(),
        }
    }

    /// The water network of a version 2 description. A pipe's ends may be
    /// open and have no direction yet (see [`crate::orient`]).
    pub fn water_from_v2(desc: &model::SystemDescription) -> Self {
        let end = |e: &Option<model::PipeEnd>| {
            e.as_ref().map(|e| NetEnd {
                id: e.id.clone(),
                port: e.port,
            })
        };
        Network {
            medium: Medium::Water,
            components: desc
                .components
                .iter()
                .map(|c| match c {
                    model::Component::Boiler(s) => NetComponent {
                        id: s.id.clone(),
                        data: ComponentData::Boiler {
                            supply_temp_f: s.parameters.supply_temp_f,
                        },
                    },
                    model::Component::Chiller(s) => NetComponent {
                        id: s.id.clone(),
                        data: ComponentData::Chiller {
                            supply_temp_f: s.parameters.supply_temp_f,
                        },
                    },
                    model::Component::Coil(s) => NetComponent {
                        id: s.id.clone(),
                        data: coil_data(&s.parameters),
                    },
                })
                .collect(),
            junctions: desc
                .nodes
                .iter()
                .map(|n| NetJunction { id: n.id.clone() })
                .collect(),
            links: desc
                .pipes
                .iter()
                .map(|p| NetLink {
                    id: p.id.clone(),
                    a: end(&p.a),
                    b: end(&p.b),
                })
                .collect(),
            rated: Vec::new(),
        }
    }

    /// The water part of a version 3 drawing. Rooms, duct junctions and ducts
    /// are ignored (they are the air part). Returns `None` only when a coil
    /// has Air side parameters: the air system builder makes those, not this.
    pub fn water_from_drawing(d: &Drawing) -> Option<Self> {
        let mut water = d.clone();
        water.rooms.clear();
        water.duct_nodes.clear();
        water.ducts.clear();
        water.to_v2().map(|v2| Self::water_from_v2(&v2))
    }

    /// The whole water network of a version 3 drawing: boilers, chillers and
    /// every coil, with rooms, duct junctions and ducts left out. A Direct
    /// load coil is a [`ComponentData::Coil`]; an Air side coil is a
    /// [`ComponentData::RatedCoil`] (its index counts Air side coils in
    /// document order). V2.1-T6 uses this network for the structure checks
    /// only; the coupled solve (V2.1-T7) fills `rated` after the air solve.
    pub fn water_structure_from_drawing(d: &Drawing) -> Self {
        let mut rated = 0;
        let components = d
            .components
            .iter()
            .map(|c| match c {
                drawing::Component::Boiler(s) => NetComponent {
                    id: s.id.clone(),
                    data: ComponentData::Boiler {
                        supply_temp_f: s.parameters.supply_temp_f,
                    },
                },
                drawing::Component::Chiller(s) => NetComponent {
                    id: s.id.clone(),
                    data: ComponentData::Chiller {
                        supply_temp_f: s.parameters.supply_temp_f,
                    },
                },
                drawing::Component::Coil(k) => NetComponent {
                    id: k.id.clone(),
                    data: match &k.parameters {
                        CoilParams::DirectLoad(p) => coil_data(p),
                        CoilParams::AirSide(a) => {
                            rated += 1;
                            ComponentData::rated_coil(rated - 1, a.mode.duty())
                        }
                    },
                },
            })
            .collect();
        Network {
            medium: Medium::Water,
            components,
            junctions: d
                .nodes
                .iter()
                .map(|n| NetJunction { id: n.id.clone() })
                .collect(),
            links: d.pipes.iter().map(link_of).collect(),
            rated: Vec::new(),
        }
    }

    /// The air network of a version 3 drawing: one
    /// [`ComponentData::CoilAirOutlet`] per Air side coil, one
    /// [`ComponentData::Room`] per room, the duct junctions and the ducts, all
    /// in document order (coils first).
    ///
    /// An Air side coil that no duct touches is not part of the network; its
    /// id is returned in [`AirNetwork::unfed_coils`] so the caller can report
    /// it once as `coil_no_air_flow`.
    pub fn air_from_drawing(d: &Drawing) -> AirNetwork {
        let touched: HashSet<&str> = d
            .ducts
            .iter()
            .flat_map(|p| [&p.a, &p.b])
            .flatten()
            .map(|e| e.id.as_str())
            .collect();
        let mut net = Network::new(Medium::Air);
        let mut unfed_coils = Vec::new();
        for c in &d.components {
            if let drawing::Component::Coil(k) = c
                && let CoilParams::AirSide(a) = &k.parameters
            {
                if touched.contains(k.id.as_str()) {
                    net.add_component(&k.id, ComponentData::coil_air_outlet(a.leaving_air_temp_f));
                } else {
                    unfed_coils.push(k.id.clone());
                }
            }
        }
        for r in &d.rooms {
            let p = &r.parameters;
            let (load_btu_hr, legacy_invalid) = p.mode.signed_load(p.load_btu_hr);
            net.add_component(
                &r.id,
                ComponentData::Room {
                    load_btu_hr,
                    setpoint_f: p.setpoint_f,
                    legacy_invalid,
                    airflow_mode: p.airflow_mode(),
                    airflow_cfm: p.airflow_cfm,
                },
            );
        }
        for j in &d.duct_nodes {
            net.add_junction(&j.id);
        }
        net.links = d.ducts.iter().map(link_of).collect();
        AirNetwork { net, unfed_coils }
    }

    /// The word for a link in messages: `Pipe` (water) or `Duct` (air).
    pub fn link_word(&self) -> &'static str {
        link_word(self.medium)
    }

    /// The word for a junction in messages: `Junction` or `Duct junction`.
    pub fn junction_word(&self) -> &'static str {
        junction_word(self.medium)
    }

    /// `Boiler B1`, `Coil C1`, `Room R1` ...
    pub fn component_label(&self, c: usize) -> String {
        let comp = &self.components[c];
        format!("{} {}", comp.data.kind().name(), comp.id)
    }

    /// The label of any object, for messages.
    pub fn object_label(&self, r: ObjectRef) -> String {
        match r {
            ObjectRef::Component(i) => self.component_label(i),
            ObjectRef::Junction(i) => format!("{} {}", self.junction_word(), self.junctions[i].id),
            ObjectRef::Pipe(i) => format!("{} {}", self.link_word(), self.links[i].id),
        }
    }

    /// Ids must be unique across components, junctions and links together.
    /// Returns the id lookup (first occurrence wins). Each later object that
    /// reuses an id gets one `duplicate_id`.
    pub(crate) fn check_ids(&self, issues: &mut Vec<Issue>) -> HashMap<&str, ObjectRef> {
        let mut index: HashMap<&str, ObjectRef> = HashMap::new();
        let all = self
            .components
            .iter()
            .enumerate()
            .map(|(i, c)| (c.id.as_str(), ObjectRef::Component(i)))
            .chain(
                self.junctions
                    .iter()
                    .enumerate()
                    .map(|(i, n)| (n.id.as_str(), ObjectRef::Junction(i))),
            )
            .chain(
                self.links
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
                         Give every component, junction and {} its own id.",
                        self.object_label(r),
                        self.object_label(first),
                        self.link_word().to_lowercase()
                    ),
                    id,
                    Some("id"),
                )),
            }
        }
        index
    }

    /// Parameter ranges of every component, in document order.
    pub(crate) fn check_parameters(&self, issues: &mut Vec<Issue>) {
        let (lo, hi) = (self.medium.t_min_f(), self.medium.t_max_f());
        let in_range = |t: f64| t.is_finite() && (lo..=hi).contains(&t);
        for (i, c) in self.components.iter().enumerate() {
            let label = self.component_label(i);
            let id = c.id.as_str();
            let mut bad = |field: &str, text: String| {
                issues.push(Issue::on_object(
                    IssueCode::InvalidParameter,
                    format!("{label}: {text}"),
                    id,
                    Some(field),
                ));
            };
            match c.data {
                ComponentData::Boiler { supply_temp_f: t }
                | ComponentData::Chiller { supply_temp_f: t } => {
                    if !in_range(t) {
                        bad(
                            "parameters.supply_temp_f",
                            format!(
                                "supply temperature must be a number from {lo} to {hi} F \
                                 (got {t}). Set a temperature in that range."
                            ),
                        );
                    }
                }
                ComponentData::Coil {
                    load_btu_hr,
                    dt_f,
                    legacy_invalid,
                } => {
                    if let Some(text) = load_problem(load_btu_hr, legacy_invalid, true) {
                        bad("parameters.load_btu_hr", text);
                    }
                    if !(dt_f.is_finite() && dt_f > 0.0) {
                        bad(
                            "parameters.dt_f",
                            format!(
                                "design dT must be a number greater than 0 F (got {dt_f}). \
                                 Enter a positive dT."
                            ),
                        );
                    }
                }
                ComponentData::CoilAirOutlet { setpoint_f } => {
                    if !in_range(setpoint_f) {
                        bad(
                            "parameters.setpoint_f",
                            format!(
                                "setpoint must be a number from {lo} to {hi} F (got \
                                 {setpoint_f}). Set a temperature in that range."
                            ),
                        );
                    }
                }
                ComponentData::Room {
                    load_btu_hr,
                    setpoint_f,
                    legacy_invalid,
                    airflow_mode,
                    airflow_cfm,
                    ..
                } => {
                    if let Some(cfm) = airflow_cfm
                        && !(cfm.is_finite() && cfm > 0.0)
                    {
                        bad(
                            "parameters.airflow_cfm",
                            format!(
                                "airflow must be a number greater than 0 CFM (got {cfm}). \
                                 Enter a positive airflow."
                            ),
                        );
                    }
                    if airflow_mode == AirflowMode::User && airflow_cfm.is_none() {
                        bad(
                            "parameters.airflow_cfm",
                            "it is set to User airflow but has no airflow. Enter its airflow, \
                             or set it to Calculated or Transfer."
                                .to_owned(),
                        );
                    }
                    if let Some(text) = load_problem(
                        load_btu_hr,
                        legacy_invalid,
                        airflow_mode == AirflowMode::Calculated,
                    ) {
                        bad("parameters.load_btu_hr", text);
                    }
                    if !in_range(setpoint_f) {
                        bad(
                            "parameters.setpoint_f",
                            format!(
                                "setpoint must be a number from {lo} to {hi} F (got \
                                 {setpoint_f}). Set a temperature in that range."
                            ),
                        );
                    }
                }
                // Checked where the rated coil is read (its own parameters).
                ComponentData::RatedCoil { .. } => {}
            }
        }
    }
}

/// What is wrong with a signed load, if anything. A legacy entry that was not
/// a positive number keeps its old text (L83); otherwise a load must be a
/// finite number, and when `nonzero` (a Direct load coil, a room in
/// Calculated airflow mode) it must not be zero (L85).
fn load_problem(load_btu_hr: f64, legacy_invalid: bool, nonzero: bool) -> Option<String> {
    if legacy_invalid {
        return Some(format!(
            "load must be a number greater than 0 BTU/hr (got {load_btu_hr}). \
             Enter a positive load."
        ));
    }
    if !load_btu_hr.is_finite() {
        return Some(format!(
            "load must be a number of BTU/hr (got {load_btu_hr}). Enter a load."
        ));
    }
    if nonzero && load_btu_hr == 0.0 {
        return Some(
            "load must not be zero. Enter a positive load to add heat or a negative load \
             to remove it."
                .to_owned(),
        );
    }
    None
}

fn coil_data(p: &model::CoilParameters) -> ComponentData {
    let (load_btu_hr, legacy_invalid) = p.mode.signed_load(p.load_btu_hr);
    ComponentData::Coil {
        load_btu_hr,
        dt_f: p.dt_f,
        legacy_invalid,
    }
}

/// The word for a link in messages: `Pipe` (water) or `Duct` (air).
pub fn link_word(medium: Medium) -> &'static str {
    match medium {
        Medium::Water => "Pipe",
        Medium::Air => "Duct",
    }
}

/// The word for a junction in messages: `Junction` or `Duct junction`.
pub fn junction_word(medium: Medium) -> &'static str {
    match medium {
        Medium::Water => "Junction",
        Medium::Air => "Duct junction",
    }
}

/// The fluid in messages: `water` or `air`.
pub fn fluid_word(medium: Medium) -> &'static str {
    match medium {
        Medium::Water => "water",
        Medium::Air => "air",
    }
}

/// One undirected pipe or duct of a version 2 or 3 document.
fn link_of(p: &model::Pipe) -> NetLink {
    let end = |e: &Option<model::PipeEnd>| {
        e.as_ref().map(|e| NetEnd {
            id: e.id.clone(),
            port: e.port,
        })
    };
    NetLink {
        id: p.id.clone(),
        a: end(&p.a),
        b: end(&p.b),
    }
}

/// The kind of source in messages: `boiler or chiller` (water) or
/// `Air side coil` (air).
pub fn source_word(medium: Medium) -> &'static str {
    match medium {
        Medium::Water => "boiler or chiller",
        Medium::Air => "Air side coil",
    }
}

/// The kind of load in messages, lower case: `coil` (water) or `room` (air).
pub fn load_word(medium: Medium) -> &'static str {
    match medium {
        Medium::Water => "coil",
        Medium::Air => "room",
    }
}

/// The port word used in messages.
pub(crate) fn port_name(p: Port) -> &'static str {
    match p {
        Port::In => "in",
        Port::Out => "out",
    }
}
