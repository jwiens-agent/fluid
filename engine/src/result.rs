//! Result and issue types returned by [`crate::calculate`] (section 2.4 and
//! 2.5 of `docs/PLAN.md`). Stub; implemented in T2.

/// A single validation or computation issue attached to an object, or to the
/// system as a whole. Stub placeholder type; the real `code`/`field`/
/// `related_ids` shape lands in T2.
#[derive(Debug, Clone, Default)]
pub struct Issue {
    /// Plain-English message naming the object and the fix.
    pub message: String,
}

/// The full response of a calculation: status, per-object results, errors
/// and warnings. Stub placeholder type; the real shape lands in T2.
#[derive(Debug, Clone, Default)]
pub struct CalculationResult {
    /// `"ok"` iff `errors` is empty, else `"invalid"`.
    pub status: String,
}
