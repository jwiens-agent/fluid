//! Dense Gaussian elimination with partial pivoting, rank and consistency
//! detection, and row provenance tracking. Shared by the flow and thermal
//! solves (sections 4.2–4.3 of `docs/PLAN.md`).
//!
//! [`eliminate`] reduces `A x = b` (any shape) by Gauss–Jordan elimination
//! with partial (largest-magnitude) pivoting. The right-hand side is
//! augmented with an identity block, so every reduced row knows which
//! original equations it was built from (its *provenance*). That is what lets
//! the flow solver say *which junctions* make a system inconsistent.
//!
//! The pivot threshold is [`PIVOT_THRESHOLD`] (1e-9), applied relative to
//! `max(1, largest absolute entry of A)`. Incidence matrices with entries of
//! 0 and ±1, like the flow solve's, therefore use exactly 1e-9.

/// Pivot threshold (section 4.7 of the plan).
pub const PIVOT_THRESHOLD: f64 = 1e-9;

/// A zero row of the reduced system whose right-hand side is not zero: the
/// equations it came from cannot all hold.
#[derive(Debug, Clone, PartialEq)]
pub struct Inconsistency {
    /// The non-zero right-hand side left on the zero row (how far the
    /// equations are from agreeing).
    pub residual: f64,
    /// Indices (ascending) of the original rows that contributed to this zero
    /// row.
    pub provenance: Vec<usize>,
}

/// The result of [`eliminate`].
#[derive(Debug, Clone, PartialEq)]
pub struct Elimination {
    /// One value per column. Columns listed in `undetermined` are set to 0.0
    /// and must not be used as answers.
    pub x: Vec<f64>,
    /// Number of pivots found.
    pub rank: usize,
    /// Columns that have a pivot, ascending.
    pub pivot_cols: Vec<usize>,
    /// Columns whose value is not fixed by the equations: columns without a
    /// pivot, plus pivot columns that still depend on such a column (the null
    /// space touches them). Ascending.
    pub undetermined: Vec<usize>,
    /// Zero rows with a non-zero right-hand side.
    pub inconsistent: Vec<Inconsistency>,
}

impl Elimination {
    /// True when every column is determined and no row is inconsistent.
    pub fn is_unique(&self) -> bool {
        self.undetermined.is_empty() && self.inconsistent.is_empty()
    }
}

/// `A` is singular (or not square) where a unique solution was required.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct SingularMatrix;

impl std::fmt::Display for SingularMatrix {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("the matrix is singular")
    }
}

impl std::error::Error for SingularMatrix {}

/// Gauss–Jordan elimination of `A x = b`.
///
/// `a` is row-major with `a.len()` rows of `cols` entries each; `b` has one
/// entry per row. `rhs_tol` is the largest right-hand side magnitude still
/// treated as zero on a zero row.
///
/// Panics only if the shapes disagree (a programming error in the caller).
pub fn eliminate(a: &[Vec<f64>], cols: usize, b: &[f64], rhs_tol: f64) -> Elimination {
    let m = a.len();
    assert_eq!(b.len(), m, "right-hand side must have one entry per row");
    assert!(
        a.iter().all(|r| r.len() == cols),
        "every row must have `cols` entries"
    );

    let mut mat: Vec<Vec<f64>> = a.to_vec();
    let mut rhs: Vec<f64> = b.to_vec();
    // prov[i][k]: weight of original row k in current row i.
    let mut prov: Vec<Vec<f64>> = (0..m)
        .map(|i| {
            let mut r = vec![0.0; m];
            r[i] = 1.0;
            r
        })
        .collect();

    let scale = a.iter().flatten().fold(1.0_f64, |acc, v| acc.max(v.abs()));
    let tol = PIVOT_THRESHOLD * scale;

    let mut pivot_cols = Vec::new();
    let mut free_cols = Vec::new();
    let mut row = 0;
    for col in 0..cols {
        let best = (row..m).max_by(|&i, &j| mat[i][col].abs().total_cmp(&mat[j][col].abs()));
        let Some(p) = best.filter(|&p| mat[p][col].abs() > tol) else {
            free_cols.push(col);
            continue;
        };
        mat.swap(row, p);
        rhs.swap(row, p);
        prov.swap(row, p);

        let pivot = mat[row][col];
        for v in &mut mat[row] {
            *v /= pivot;
        }
        rhs[row] /= pivot;
        for v in &mut prov[row] {
            *v /= pivot;
        }
        let pivot_row = mat[row].clone();
        let pivot_prov = prov[row].clone();
        let pivot_rhs = rhs[row];
        for i in 0..m {
            if i == row {
                continue;
            }
            let f = mat[i][col];
            if f == 0.0 {
                continue;
            }
            for (v, p) in mat[i].iter_mut().zip(&pivot_row) {
                *v -= f * p;
            }
            mat[i][col] = 0.0;
            rhs[i] -= f * pivot_rhs;
            for (v, p) in prov[i].iter_mut().zip(&pivot_prov) {
                *v -= f * p;
            }
        }
        pivot_cols.push(col);
        row += 1;
    }
    let rank = row;

    let mut undetermined = free_cols.clone();
    if !free_cols.is_empty() {
        for (r, &pc) in pivot_cols.iter().enumerate() {
            if free_cols.iter().any(|&fc| mat[r][fc].abs() > tol) {
                undetermined.push(pc);
            }
        }
    }
    undetermined.sort_unstable();

    let mut x = vec![0.0; cols];
    for (r, &pc) in pivot_cols.iter().enumerate() {
        if undetermined.binary_search(&pc).is_err() {
            x[pc] = rhs[r];
        }
    }

    let inconsistent = (rank..m)
        .filter(|&i| rhs[i].abs() > rhs_tol)
        .map(|i| {
            let top = prov[i].iter().fold(0.0_f64, |acc, v| acc.max(v.abs()));
            let provenance = prov[i]
                .iter()
                .enumerate()
                .filter(|(_, v)| v.abs() > PIVOT_THRESHOLD * top)
                .map(|(k, _)| k)
                .collect();
            Inconsistency {
                residual: rhs[i],
                provenance,
            }
        })
        .collect();

    Elimination {
        x,
        rank,
        pivot_cols,
        undetermined,
        inconsistent,
    }
}

/// Solves a square system that must have a unique solution.
///
/// Returns [`SingularMatrix`] if `a` is not square or is rank-deficient.
pub fn solve_unique(a: &[Vec<f64>], b: &[f64]) -> Result<Vec<f64>, SingularMatrix> {
    let n = a.len();
    if b.len() != n || a.iter().any(|r| r.len() != n) {
        return Err(SingularMatrix);
    }
    let e = eliminate(a, n, b, f64::INFINITY);
    if e.rank == n && e.is_unique() {
        Ok(e.x)
    } else {
        Err(SingularMatrix)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn m(rows: &[&[f64]]) -> Vec<Vec<f64>> {
        rows.iter().map(|r| r.to_vec()).collect()
    }

    #[test]
    fn full_rank_solve() {
        // x + y + z = 6; 2y + 5z = -4; 2x + 5y - z = 27 -> (5, 3, -2)
        let a = m(&[&[1.0, 1.0, 1.0], &[0.0, 2.0, 5.0], &[2.0, 5.0, -1.0]]);
        let e = eliminate(&a, 3, &[6.0, -4.0, 27.0], 1e-9);
        assert_eq!(e.rank, 3);
        assert!(e.is_unique());
        assert_eq!(e.pivot_cols, vec![0, 1, 2]);
        for (got, want) in e.x.iter().zip([5.0, 3.0, -2.0]) {
            assert!((got - want).abs() < 1e-12, "{got} vs {want}");
        }
    }

    #[test]
    fn partial_pivoting_handles_zero_leading_entry() {
        let a = m(&[&[0.0, 1.0], &[1.0, 0.0]]);
        let e = eliminate(&a, 2, &[2.0, 3.0], 1e-9);
        assert!(e.is_unique());
        assert_eq!(e.x, vec![3.0, 2.0]);
    }

    #[test]
    fn partial_pivoting_is_stable_for_tiny_leading_entry() {
        // Without pivoting the 1e-12 pivot would wreck the answer.
        let a = m(&[&[1e-12, 1.0], &[1.0, 1.0]]);
        let x = solve_unique(&a, &[1.0, 2.0]).unwrap();
        assert!((x[0] - 1.0).abs() < 1e-9);
        assert!((x[1] - 1.0).abs() < 1e-9);
    }

    #[test]
    fn rank_deficiency_marks_undetermined_columns() {
        // x + y = 4 with z in no equation: x and y share a null direction.
        let a = m(&[&[1.0, 1.0, 0.0]]);
        let e = eliminate(&a, 3, &[4.0], 1e-9);
        assert_eq!(e.rank, 1);
        assert_eq!(e.undetermined, vec![0, 1, 2]);
        assert!(e.inconsistent.is_empty());
        assert!(!e.is_unique());
    }

    #[test]
    fn determined_column_survives_next_to_a_free_one() {
        // x = 3 pins column 0; column 1 appears in no equation.
        let a = m(&[&[1.0, 0.0]]);
        let e = eliminate(&a, 2, &[3.0], 1e-9);
        assert_eq!(e.undetermined, vec![1]);
        assert_eq!(e.x[0], 3.0);
    }

    #[test]
    fn redundant_but_consistent_row_is_not_an_error() {
        let a = m(&[&[1.0, -1.0], &[-1.0, 1.0]]);
        let e = eliminate(&a, 2, &[0.0, 0.0], 1e-9);
        assert_eq!(e.rank, 1);
        assert!(e.inconsistent.is_empty());
    }

    #[test]
    fn inconsistent_row_reports_provenance() {
        // Rows 0 and 2 contradict each other; row 1 is unrelated.
        let a = m(&[&[1.0, 0.0], &[0.0, 1.0], &[1.0, 0.0]]);
        let e = eliminate(&a, 2, &[5.0, 7.0, 6.0], 1e-9);
        assert_eq!(e.rank, 2);
        assert_eq!(e.inconsistent.len(), 1);
        let bad = &e.inconsistent[0];
        assert_eq!(bad.provenance, vec![0, 2]);
        assert!((bad.residual.abs() - 1.0).abs() < 1e-12);
        assert!(e.undetermined.is_empty());
    }

    #[test]
    fn inconsistent_with_no_columns() {
        let a = m(&[&[], &[]]);
        let e = eliminate(&a, 0, &[0.0, 2.0], 1e-9);
        assert_eq!(e.rank, 0);
        assert_eq!(e.inconsistent.len(), 1);
        assert_eq!(e.inconsistent[0].provenance, vec![1]);
    }

    #[test]
    fn empty_system() {
        let e = eliminate(&[], 0, &[], 1e-9);
        assert_eq!(e.rank, 0);
        assert!(e.is_unique());
    }

    #[test]
    fn solve_unique_rejects_singular_and_misshapen() {
        let singular = m(&[&[1.0, 2.0], &[2.0, 4.0]]);
        assert_eq!(solve_unique(&singular, &[1.0, 2.0]), Err(SingularMatrix));
        assert_eq!(solve_unique(&singular, &[1.0]), Err(SingularMatrix));
        let wide = m(&[&[1.0, 2.0]]);
        assert_eq!(solve_unique(&wide, &[1.0]), Err(SingularMatrix));
    }

    #[test]
    fn more_rows_than_columns_consistent() {
        let a = m(&[&[1.0], &[2.0], &[3.0]]);
        let e = eliminate(&a, 1, &[1.0, 2.0, 3.0], 1e-9);
        assert!(e.is_unique());
        assert!((e.x[0] - 1.0).abs() < 1e-12);
    }
}
