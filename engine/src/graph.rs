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
//! All cross references are indices into the three vectors, in document order.

use std::collections::HashMap;

use crate::model::CoilMode;

/// Index into [`Graph::components`].
pub type ComponentIdx = usize;
/// Index into [`Graph::junctions`].
pub type JunctionIdx = usize;
/// Index into [`Graph::pipes`].
pub type PipeIdx = usize;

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
        /// Load, BTU/hr (> 0).
        load_btu_hr: f64,
        /// Design dT, F (> 0).
        dt_f: f64,
        /// Heating or cooling.
        mode: CoilMode,
    },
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
    /// True for a boiler or chiller.
    pub fn is_source(&self) -> bool {
        matches!(
            self.data,
            ComponentData::Boiler { .. } | ComponentData::Chiller { .. }
        )
    }

    /// True for a coil.
    pub fn is_coil(&self) -> bool {
        matches!(self.data, ComponentData::Coil { .. })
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
    /// Components in document order.
    pub components: Vec<GraphComponent>,
    /// Junctions in document order.
    pub junctions: Vec<GraphJunction>,
    /// Pipes in document order.
    pub pipes: Vec<GraphPipe>,
    index: HashMap<String, ObjectRef>,
}

impl Graph {
    /// Builds a graph from parts that [`crate::validate::validate`] has
    /// already checked. Not public: a `Graph` is proof of validation.
    pub(crate) fn new(
        components: Vec<GraphComponent>,
        junctions: Vec<GraphJunction>,
        pipes: Vec<GraphPipe>,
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
            components,
            junctions,
            pipes,
            index,
        }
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

    /// Indices of all boilers and chillers, ascending.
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
