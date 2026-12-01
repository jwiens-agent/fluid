//! Serde model of the `SystemDescription` request document (section 2.1 of
//! `docs/PLAN.md`). Stub; implemented in T2.

/// A parsed, versioned system description. Stub placeholder type; the real
/// fields (components, nodes, pipes) land in T2.
#[derive(Debug, Clone, Default)]
pub struct SystemDescription {
    /// Schema version of the parsed document.
    pub version: u32,
}
