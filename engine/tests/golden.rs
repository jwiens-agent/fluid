//! Golden results (V2.1-T1, decisions L3 and L4).
//!
//! For every request fixture under `schema/examples/` (every subfolder except
//! `results/` and `v2/results/`, which hold responses), the test computes
//! `calculate_json(text)`, serializes it with `serde_json::to_string_pretty`
//! and compares the bytes with `engine/tests/golden/<path with / as __>.json`.
//!
//! A missing golden file fails, and so does a golden file whose fixture no
//! longer exists. With `FLUID_UPDATE_GOLDEN=1` the files are written instead
//! (used once, on card V2.1-T1). Every later engine card must leave
//! `engine/tests/golden/**` byte-identical.
//!
//! `.gitattributes` marks the golden files `-text` so a Windows checkout does
//! not turn LF into CRLF; the comparison is exact bytes.

use std::collections::BTreeSet;
use std::fs;
use std::path::{Path, PathBuf};

use fluid_engine::calculate_json;

/// Number of request fixtures (v1 and v2) under `schema/examples/`.
const EXPECTED_FIXTURES: usize = 46;

fn examples_dir() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../schema/examples")
}

fn golden_dir() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/golden")
}

/// Collects `(relative path with '/', absolute path)` for every request fixture.
fn collect(dir: &Path, rel: &str, out: &mut Vec<(String, PathBuf)>) {
    let mut entries: Vec<_> = fs::read_dir(dir)
        .unwrap_or_else(|e| panic!("{}: {e}", dir.display()))
        .map(|e| e.expect("dir entry").path())
        .collect();
    entries.sort();
    for path in entries {
        let name = path.file_name().unwrap().to_string_lossy().into_owned();
        let rel_path = if rel.is_empty() {
            name.clone()
        } else {
            format!("{rel}/{name}")
        };
        if path.is_dir() {
            // `results/` and `v2/results/` hold responses, not requests.
            if name == "results" {
                continue;
            }
            collect(&path, &rel_path, out);
        } else if name.ends_with(".json") {
            out.push((rel_path, path));
        }
    }
}

fn golden_name(rel: &str) -> String {
    rel.replace('/', "__")
}

/// Diagnostic only: describes how two JSON texts differ (first differing
/// path with both values, count of differing numbers, max abs/rel numeric
/// difference, and whether anything other than numbers differs).
fn diagnose(golden: &[u8], actual: &str) -> String {
    use serde_json::Value;
    #[derive(Default)]
    struct Stats {
        first: Option<String>,
        numeric: usize,
        other: usize,
        max_abs: f64,
        max_rel: f64,
    }
    fn walk(path: &str, g: &Value, a: &Value, st: &mut Stats) {
        match (g, a) {
            (Value::Number(x), Value::Number(y)) => {
                if x != y {
                    let xf = x.as_f64().unwrap_or(f64::NAN);
                    let yf = y.as_f64().unwrap_or(f64::NAN);
                    let abs = (xf - yf).abs();
                    let rel = abs / xf.abs().max(yf.abs()).max(f64::MIN_POSITIVE);
                    st.numeric += 1;
                    st.max_abs = st.max_abs.max(abs);
                    st.max_rel = st.max_rel.max(rel);
                    if st.first.is_none() {
                        st.first = Some(format!("{path}: golden {x} actual {y}"));
                    }
                }
            }
            (Value::Array(x), Value::Array(y)) if x.len() == y.len() => {
                for (i, (p, q)) in x.iter().zip(y).enumerate() {
                    walk(&format!("{path}/{i}"), p, q, st);
                }
            }
            (Value::Object(x), Value::Object(y)) if x.keys().eq(y.keys()) => {
                for (k, p) in x {
                    walk(&format!("{path}/{k}"), p, &y[k], st);
                }
            }
            _ => {
                if g != a {
                    st.other += 1;
                    if st.first.is_none() {
                        st.first = Some(format!("{path}: golden {g} actual {a}"));
                    }
                }
            }
        }
    }
    let (Ok(g), Ok(a)) = (
        serde_json::from_slice::<Value>(golden),
        serde_json::from_str::<Value>(actual),
    ) else {
        return "  (not parseable as JSON)".to_string();
    };
    let mut st = Stats::default();
    walk("", &g, &a, &mut st);
    format!(
        "  first differing path: {}\n  differing numbers: {}, non-numeric or structural differences: {}, max abs diff: {:e}, max rel diff: {:e}",
        st.first
            .unwrap_or_else(|| "none (bytes differ only in formatting)".into()),
        st.numeric,
        st.other,
        st.max_abs,
        st.max_rel
    )
}

#[test]
fn golden_results_match_byte_for_byte() {
    let mut fixtures = Vec::new();
    collect(&examples_dir(), "", &mut fixtures);
    assert_eq!(
        fixtures.len(),
        EXPECTED_FIXTURES,
        "fixture count changed; update EXPECTED_FIXTURES and record new goldens"
    );

    let update = std::env::var("FLUID_UPDATE_GOLDEN").is_ok_and(|v| v == "1");
    let dir = golden_dir();
    let mut failures: Vec<String> = Vec::new();
    let mut expected_names = BTreeSet::new();

    if update {
        fs::create_dir_all(&dir).expect("create golden dir");
    }

    for (rel, path) in &fixtures {
        let name = golden_name(rel);
        expected_names.insert(name.clone());
        let text = fs::read_to_string(path).unwrap_or_else(|e| panic!("{rel}: {e}"));
        let actual = serde_json::to_string_pretty(&calculate_json(&text))
            .unwrap_or_else(|e| panic!("{rel}: serialize: {e}"));
        let golden_path = dir.join(&name);
        if update {
            fs::write(&golden_path, actual.as_bytes())
                .unwrap_or_else(|e| panic!("{}: {e}", golden_path.display()));
            continue;
        }
        match fs::read(&golden_path) {
            Err(_) => failures.push(format!("{rel}: golden file {name} is missing")),
            Ok(bytes) if bytes != actual.as_bytes() => failures.push(format!(
                "{rel}: result differs from golden file {name}\n{}",
                diagnose(&bytes, &actual)
            )),
            Ok(_) => {}
        }
    }

    // Stale golden files: a golden whose fixture no longer exists.
    if dir.exists() {
        for entry in fs::read_dir(&dir).expect("read golden dir") {
            let name = entry.unwrap().file_name().to_string_lossy().into_owned();
            if !expected_names.contains(&name) {
                if update {
                    fs::remove_file(dir.join(&name)).expect("remove stale golden");
                } else {
                    failures.push(format!("golden file {name} has no fixture"));
                }
            }
        }
    }

    assert!(
        failures.is_empty(),
        "golden mismatches:\n{}",
        failures.join("\n")
    );
}
