//! The validated graph: indexed access to components, junctions and pipes,
//! each component's in/out pipe, and each junction's inlet/outlet pipes
//! (section 4.1 of `docs/PLAN.md`).
//!
//! A [`Graph`] only exists for a document that passed [`crate::validate::validate`],
//! so every invariant below holds without further checks:
//!
//! - ids are unique across components, junctions and pipes;
//! - every pipe has two resolved ends, and no pipe starts and ends at the same
//!   object;
//! - every component has exactly one inlet pipe and one outlet pipe;
//! - every junction has at least one inlet pipe and one outlet pipe;
//! - every object is reachable downstream of a source.
//!
//! A graph carries the [`Medium`] of its network and may be built from any
//! [`crate::net::Network`].
//!
//! All cross references are indices into the three vectors, in document order.

use std::collections::HashMap;

use crate::drawing::AirflowMode;
use crate::drycoil::RatedCoil;
use crate::medium::Medium;
use crate::net::ComponentKind;

/// What a load does to its fluid (`docs/PLAN.md` 70.4.1), from the sign of
/// its load (R31.3).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Duty {
    /// Heat leaves the load's fluid side towards the load (negative load): a
    /// heating coil or a room that loses heat.
    Heating,
    /// A positive load: a cooling coil, or a room that gains heat.
    Cooling,
    /// A zero load.
    None,
}

impl Duty {
    /// The duty of a signed load: positive is `Cooling`, negative is
    /// `Heating`, zero (or not a number) is `None`.
    pub fn of(load_btu_hr: f64) -> Duty {
        if load_btu_hr > 0.0 {
            Duty::Cooling
        } else if load_btu_hr < 0.0 {
            Duty::Heating
        } else {
            Duty::None
        }
    }
}

/// Two temperatures this close are equal: the coil is off (L80).
pub const ZERO_DUTY_TOL_F: f64 = 1e-9;

impl Duty {
    /// The duty of an Air side coil (L79): a leaving-air setpoint below the
    /// entering air cools, above it heats, and equal (within
    /// [`ZERO_DUTY_TOL_F`]) is off. Judged on the current entering air.
    pub fn of_temps(t_entering_f: f64, t_setpoint_f: f64) -> Duty {
        let d = t_setpoint_f - t_entering_f;
        if d.abs() <= ZERO_DUTY_TOL_F || d.is_nan() {
            Duty::None
        } else if d < 0.0 {
            Duty::Cooling
        } else {
            Duty::Heating
        }
    }
}

/// Index into [`Graph::components`].
pub type ComponentIdx = usize;
/// Index into [`Graph::junctions`].
pub type JunctionIdx = usize;
/// Index into [`Graph::pipes`].
pub type PipeIdx = usize;
/// Index of a rated coil's parameters (V2.1-T6/T7).
pub type CoilIdx = usize;

/// One end of a pipe, resolved to an index.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum Vertex {
    /// A component (the pipe's port on it is implied by the pipe's direction:
    /// a `from` end is the `out` port, a `to` end is the `in` port).
    Component(ComponentIdx),
    /// A junction.
    Junction(JunctionIdx),
}

/// Any object that has an id.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum ObjectRef {
    /// A boiler, chiller or coil.
    Component(ComponentIdx),
    /// A junction.
    Junction(JunctionIdx),
    /// A pipe.
    Pipe(PipeIdx),
}

/// What a component is, with its validated parameters.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum ComponentData {
    /// Heat source.
    Boiler {
        /// Supply temperature, F (within 32..=250).
        supply_temp_f: f64,
    },
    /// Cooling source.
    Chiller {
        /// Supply temperature, F (within 32..=250).
        supply_temp_f: f64,
    },
    /// Coil.
    Coil {
        /// Signed load, BTU/hr (R31.3): positive adds heat to the water,
        /// negative takes it out. Zero is refused by the input check.
        load_btu_hr: f64,
        /// Design dT, F (> 0).
        dt_f: f64,
        /// The legacy formats entered a load that was not a positive number
        /// (kept as entered in `load_btu_hr`): the input check words it the
        /// old way (L83).
        legacy_invalid: bool,
    },
    /// Water side of an Air side coil: a load whose flow comes from the
    /// dry-coil model (V2.1-T7). Its model and its air side live in
    /// [`Graph::rated`] (and [`crate::net::Network::rated`]), at index `coil`.
    RatedCoil {
        /// Index of the coil's [`RatedLoad`] in the table of its network.
        coil: CoilIdx,
    },
    /// Air side of an Air side coil: a source whose outlet is the leaving-air
    /// setpoint (V2.1-T6). Built by `Network::air_from_drawing`.
    CoilAirOutlet {
        /// Leaving-air setpoint, F.
        setpoint_f: f64,
    },
    /// A room: an air load in Calculated or User airflow mode, or a pass-through
    /// in Transfer mode (V2.1-T6, V2.1-T15).
    Room {
        /// Signed load, BTU/hr (R31.3): positive is heat into the room
        /// (its air must cool), negative is heat out of it.
        load_btu_hr: f64,
        /// Room temperature setpoint, F.
        setpoint_f: f64,
        /// See [`ComponentData::Coil`].
        legacy_invalid: bool,
        /// How the room gets its flow. Carried as entered.
        airflow_mode: AirflowMode,
        /// The entered airflow, CFM at the supply temperature, as entered in
        /// any mode (the input check sees a bad value whatever the mode).
        airflow_cfm: Option<f64>,
    },
}

/// How loads in one stream must agree on their flow (`docs/PLAN.md` L36).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SeriesRule {
    /// Later loads in a stream must agree with the governor within a relative
    /// tolerance on every pass (water coils, the v1 rule).
    WithinTolerance,
    /// Later loads carry the governor's flow, and their own demand is checked
    /// once at convergence (rooms in series, transfer air).
    MustMatch,
    /// Two loads with this rule cannot share one stream (Air side coils in
    /// series are not supported, `docs/PLAN.md` 58.4). Stage 2 refuses it;
    /// everywhere else it behaves as [`SeriesRule::WithinTolerance`].
    Exclusive,
}

/// What a rated coil's flow rule and its result need besides the coil's own
/// place in the graph: the dry-coil model, and the air side as the air solve
/// left it (`docs/PLAN.md` 58.3, 58.5). The table of these lives next to the
/// components, so a [`ComponentData`] stays `Copy`.
#[derive(Debug, Clone)]
pub struct RatedLoad {
    /// The coil's rating, derived once.
    pub model: RatedCoil,
    /// Air mass flow through the coil, lb/hr.
    pub m_a_lb_hr: f64,
    /// Air volume flow at the entering air temperature, CFM.
    pub air_cfm: f64,
    /// Entering air temperature, F.
    pub t_a_in_f: f64,
    /// Leaving-air setpoint, F.
    pub t_set_f: f64,
    /// The heat the air needs, BTU/hr (positive): `m_a * (h(T_in) - h(T_set))`.
    pub q_btu_hr: f64,
    /// The maximum water flow as the designer entered it or as the default
    /// gives it, GPM on the nominal basis, for the message.
    pub limit_gpm: f64,
    /// Whether `limit_gpm` was set on the coil (`true`) or is the default
    /// 2 x nominal (`false`).
    pub limit_set_on_coil: bool,
}

impl RatedLoad {
    /// The coil's duty from its setpoint and entering air (L79, L80).
    pub fn duty(&self) -> Duty {
        Duty::of_temps(self.t_a_in_f, self.t_set_f)
    }
}

impl PartialEq for RatedLoad {
    /// The model is derived from the coil's inputs, so two loads are equal
    /// when the numbers around the model and its flow limits are.
    fn eq(&self, o: &Self) -> bool {
        self.m_a_lb_hr == o.m_a_lb_hr
            && self.air_cfm == o.air_cfm
            && self.t_a_in_f == o.t_a_in_f
            && self.t_set_f == o.t_set_f
            && self.q_btu_hr == o.q_btu_hr
            && self.limit_gpm == o.limit_gpm
            && self.limit_set_on_coil == o.limit_set_on_coil
            && self.model.nominal_water_lb_hr() == o.model.nominal_water_lb_hr()
            && self.model.max_water_lb_hr() == o.model.max_water_lb_hr()
            && self.model.ua_nominal_btu_hr_f() == o.model.ua_nominal_btu_hr_f()
    }
}

impl ComponentData {
    /// A rated (Air side) coil's water side.
    pub fn rated_coil(coil: CoilIdx) -> Self {
        ComponentData::RatedCoil { coil }
    }

    /// A Direct load coil with a signed load (positive warms the water).
    pub fn coil(load_btu_hr: f64, dt_f: f64) -> Self {
        ComponentData::Coil {
            load_btu_hr,
            dt_f,
            legacy_invalid: false,
        }
    }

    /// A coil's air side, a source at the leaving-air setpoint.
    pub fn coil_air_outlet(setpoint_f: f64) -> Self {
        ComponentData::CoilAirOutlet { setpoint_f }
    }

    /// A room in Calculated airflow mode.
    pub fn room(load_btu_hr: f64, setpoint_f: f64) -> Self {
        ComponentData::Room {
            load_btu_hr,
            setpoint_f,
            legacy_invalid: false,
            airflow_mode: AirflowMode::Calculated,
            airflow_cfm: None,
        }
    }

    /// A room in User airflow mode with an airflow in CFM at its supply
    /// temperature.
    pub fn room_user(load_btu_hr: f64, setpoint_f: f64, cfm: f64) -> Self {
        ComponentData::Room {
            load_btu_hr,
            setpoint_f,
            legacy_invalid: false,
            airflow_mode: AirflowMode::User,
            airflow_cfm: Some(cfm),
        }
    }

    /// A room in Transfer mode: it fixes no flow.
    pub fn room_transfer(load_btu_hr: f64, setpoint_f: f64) -> Self {
        ComponentData::Room {
            load_btu_hr,
            setpoint_f,
            legacy_invalid: false,
            airflow_mode: AirflowMode::Transfer,
            airflow_cfm: None,
        }
    }

    /// The word used in messages for this component.
    pub fn kind(&self) -> ComponentKind {
        match self {
            ComponentData::Boiler { .. } => ComponentKind::Boiler,
            ComponentData::Chiller { .. } => ComponentKind::Chiller,
            ComponentData::Coil { .. }
            | ComponentData::RatedCoil { .. }
            | ComponentData::CoilAirOutlet { .. } => ComponentKind::Coil,
            ComponentData::Room { .. } => ComponentKind::Room,
        }
    }

    /// Role: fixes its outlet temperature (boiler, chiller, coil air outlet).
    pub fn is_source(&self) -> bool {
        matches!(
            self,
            ComponentData::Boiler { .. }
                | ComponentData::Chiller { .. }
                | ComponentData::CoilAirOutlet { .. }
        )
    }

    /// Role: fixes the flow of its stream by its own rule (coil, rated coil,
    /// and a room in Calculated or User airflow mode). A room in Transfer mode
    /// is not a load: it takes the flow of its stream (L44).
    pub fn is_load(&self) -> bool {
        match self {
            ComponentData::Coil { .. } | ComponentData::RatedCoil { .. } => true,
            ComponentData::Room { airflow_mode, .. } => *airflow_mode != AirflowMode::Transfer,
            _ => false,
        }
    }

    /// Role: takes whatever flows through it and adds its own heat to the air;
    /// it fixes neither the flow nor the temperature (a room in Transfer mode).
    /// The lead-in rule (`docs/PLAN.md` 67.2.8, L52) and the all-pass-through
    /// rule (67.2.9) are written on this role, never on the kind.
    pub fn is_pass_through(&self) -> bool {
        matches!(
            self,
            ComponentData::Room {
                airflow_mode: AirflowMode::Transfer,
                ..
            }
        )
    }

    /// Role: a load whose flow rule brings its outlet to a fixed state (a room
    /// in Calculated mode: the air leaves at the setpoint). With pass-through
    /// elements just upstream it gets its flow from one energy balance over
    /// them and itself (67.2.8, L45, L52).
    pub fn sets_outlet_state(&self) -> bool {
        matches!(
            self,
            ComponentData::Room {
                airflow_mode: AirflowMode::Calculated,
                ..
            }
        )
    }

    /// The outlet temperature a load with [`Self::sets_outlet_state`] brings
    /// its air to, F: `Some` exactly where that role is true (a Calculated
    /// room's setpoint).
    pub fn outlet_setpoint_f(&self) -> Option<f64> {
        match *self {
            ComponentData::Room {
                airflow_mode: AirflowMode::Calculated,
                setpoint_f,
                ..
            } => Some(setpoint_f),
            _ => None,
        }
    }

    /// Wording and result fields only: a room in Transfer mode. Flow,
    /// orientation and lead-in decisions use [`Self::is_pass_through`].
    pub fn is_transfer(&self) -> bool {
        matches!(
            self,
            ComponentData::Room {
                airflow_mode: AirflowMode::Transfer,
                ..
            }
        )
    }

    /// How a load's stream mates must agree with it (L36). Water loads keep
    /// the v1 tolerance rule; flow-setting rooms must match.
    pub fn series_rule(&self) -> SeriesRule {
        if matches!(self, ComponentData::Room { .. }) && self.is_load() {
            SeriesRule::MustMatch
        } else if matches!(self, ComponentData::RatedCoil { .. }) {
            SeriesRule::Exclusive
        } else {
            SeriesRule::WithinTolerance
        }
    }

    /// The load of a load whose size is an input (`None` for a rated coil,
    /// whose load comes from its model, and for every source).
    pub fn load_btu_hr(&self) -> Option<f64> {
        match *self {
            ComponentData::Coil { load_btu_hr, .. } | ComponentData::Room { load_btu_hr, .. } => {
                Some(load_btu_hr)
            }
            _ => None,
        }
    }

    /// The index of this load's [`RatedLoad`], for a load whose flow comes
    /// from a rated model.
    pub fn rated_index(&self) -> Option<CoilIdx> {
        match *self {
            ComponentData::RatedCoil { coil, .. } => Some(coil),
            _ => None,
        }
    }

    /// The outlet temperature a source fixes, F.
    pub fn source_temp_f(&self) -> Option<f64> {
        match *self {
            ComponentData::Boiler { supply_temp_f } | ComponentData::Chiller { supply_temp_f } => {
                Some(supply_temp_f)
            }
            ComponentData::CoilAirOutlet { setpoint_f } => Some(setpoint_f),
            _ => None,
        }
    }

    /// The duty of a load with a signed load. A rated coil has none here: its
    /// duty comes from its temperatures ([`Graph::duty`], L79).
    pub fn duty(&self) -> Option<Duty> {
        match *self {
            ComponentData::Coil { load_btu_hr, .. } | ComponentData::Room { load_btu_hr, .. } => {
                Some(Duty::of(load_btu_hr))
            }
            _ => None,
        }
    }
}

/// A validated component with its two connections.
#[derive(Debug, Clone, PartialEq)]
pub struct GraphComponent {
    /// Object id.
    pub id: String,
    /// Kind and parameters.
    pub data: ComponentData,
    /// The one pipe ending at this component's `in` port.
    pub in_pipe: PipeIdx,
    /// The one pipe starting at this component's `out` port.
    pub out_pipe: PipeIdx,
    /// For a coil: the sources upstream of it (indices into
    /// [`Graph::components`], ascending). Empty for boilers and chillers.
    ///
    /// Found by walking pipes backwards from the coil's inlet. The walk stops
    /// at a source's `out` port, records that source, and then continues
    /// through the source's `in` port (so a chiller fed by a boiler lists
    /// both) but never through a coil on that continuation, which keeps the
    /// return loop from pulling in unrelated sources.
    pub upstream_sources: Vec<ComponentIdx>,
}

impl GraphComponent {
    /// True for a source (boiler, chiller, coil air outlet).
    pub fn is_source(&self) -> bool {
        self.data.is_source()
    }

    /// True for a load (coil, rated coil, room).
    pub fn is_load(&self) -> bool {
        self.data.is_load()
    }

    /// True for a coil (a load that is not a room).
    pub fn is_coil(&self) -> bool {
        matches!(
            self.data,
            ComponentData::Coil { .. } | ComponentData::RatedCoil { .. }
        )
    }
}

/// A validated junction with its connections, in document pipe order.
#[derive(Debug, Clone, PartialEq)]
pub struct GraphJunction {
    /// Object id.
    pub id: String,
    /// Pipes ending at this junction (at least one).
    pub inlets: Vec<PipeIdx>,
    /// Pipes starting at this junction (at least one).
    pub outlets: Vec<PipeIdx>,
}

/// A validated pipe. Flow runs from `from` to `to`.
#[derive(Debug, Clone, PartialEq)]
pub struct GraphPipe {
    /// Object id.
    pub id: String,
    /// Upstream end (a component `out` port or a junction).
    pub from: Vertex,
    /// Downstream end (a component `in` port or a junction).
    pub to: Vertex,
}

/// The validated system as a directed graph. Vertices are components and
/// junctions; edges are pipes.
#[derive(Debug, Clone, PartialEq)]
pub struct Graph {
    /// The working fluid of every component, junction and pipe.
    pub medium: Medium,
    /// Components in document order.
    pub components: Vec<GraphComponent>,
    /// Junctions in document order.
    pub junctions: Vec<GraphJunction>,
    /// Pipes in document order.
    pub pipes: Vec<GraphPipe>,
    /// The rated loads that [`ComponentData::RatedCoil`] components index.
    /// Empty for every graph without rated coils.
    pub rated: Vec<RatedLoad>,
    index: HashMap<String, ObjectRef>,
}

impl Graph {
    /// Builds a graph from parts that [`crate::validate::validate`] has
    /// already checked. Not public: a `Graph` is proof of validation.
    pub(crate) fn new(
        medium: Medium,
        components: Vec<GraphComponent>,
        junctions: Vec<GraphJunction>,
        pipes: Vec<GraphPipe>,
        rated: Vec<RatedLoad>,
    ) -> Self {
        let mut index = HashMap::new();
        for (i, c) in components.iter().enumerate() {
            index.insert(c.id.clone(), ObjectRef::Component(i));
        }
        for (i, j) in junctions.iter().enumerate() {
            index.insert(j.id.clone(), ObjectRef::Junction(i));
        }
        for (i, p) in pipes.iter().enumerate() {
            index.insert(p.id.clone(), ObjectRef::Pipe(i));
        }
        Graph {
            medium,
            components,
            junctions,
            pipes,
            rated,
            index,
        }
    }

    /// The heat a load puts into its stream, BTU/hr, signed (positive adds heat):
    /// its input load, or for a rated coil the load its air side needs with the
    /// sign of its duty.
    pub fn heat_load_btu_hr(&self, c: ComponentIdx) -> Option<f64> {
        let data = &self.components[c].data;
        data.load_btu_hr().or_else(|| {
            data.rated_index()
                .and_then(|i| self.rated.get(i))
                .map(|r| match r.duty() {
                    Duty::Heating => -r.q_btu_hr,
                    Duty::Cooling => r.q_btu_hr,
                    // An off coil moves no heat (L80).
                    Duty::None => 0.0,
                })
        })
    }

    /// The duty of a load: from the sign of a signed load, or for a rated
    /// (Air side) coil from its setpoint against its entering air (L79).
    pub fn duty(&self, c: ComponentIdx) -> Option<Duty> {
        let data = &self.components[c].data;
        data.duty().or_else(|| {
            data.rated_index()
                .and_then(|i| self.rated.get(i))
                .map(RatedLoad::duty)
        })
    }

    /// Looks up any object by id.
    pub fn object(&self, id: &str) -> Option<ObjectRef> {
        self.index.get(id).copied()
    }

    /// Looks up a component by id.
    pub fn component_index(&self, id: &str) -> Option<ComponentIdx> {
        match self.object(id) {
            Some(ObjectRef::Component(i)) => Some(i),
            _ => None,
        }
    }

    /// Looks up a junction by id.
    pub fn junction_index(&self, id: &str) -> Option<JunctionIdx> {
        match self.object(id) {
            Some(ObjectRef::Junction(i)) => Some(i),
            _ => None,
        }
    }

    /// Looks up a pipe by id.
    pub fn pipe_index(&self, id: &str) -> Option<PipeIdx> {
        match self.object(id) {
            Some(ObjectRef::Pipe(i)) => Some(i),
            _ => None,
        }
    }

    /// The id of a vertex.
    pub fn vertex_id(&self, v: Vertex) -> &str {
        match v {
            Vertex::Component(i) => &self.components[i].id,
            Vertex::Junction(i) => &self.junctions[i].id,
        }
    }

    /// Indices of all sources (boilers, chillers, coil air outlets), ascending.
    pub fn sources(&self) -> impl Iterator<Item = ComponentIdx> + '_ {
        self.components
            .iter()
            .enumerate()
            .filter(|(_, c)| c.is_source())
            .map(|(i, _)| i)
    }

    /// Indices of all coils, ascending.
    pub fn coils(&self) -> impl Iterator<Item = ComponentIdx> + '_ {
        self.components
            .iter()
            .enumerate()
            .filter(|(_, c)| c.is_coil())
            .map(|(i, _)| i)
    }

    /// Indices of all loads (coils and rooms), ascending.
    pub fn loads(&self) -> impl Iterator<Item = ComponentIdx> + '_ {
        self.components
            .iter()
            .enumerate()
            .filter(|(_, c)| c.is_load())
            .map(|(i, _)| i)
    }

    /// Ids of the sources upstream of a coil (see
    /// [`GraphComponent::upstream_sources`]).
    pub fn upstream_source_ids(&self, coil: ComponentIdx) -> Vec<&str> {
        self.components[coil]
            .upstream_sources
            .iter()
            .map(|&s| self.components[s].id.as_str())
            .collect()
    }
}
