//! Golden results (V2.1-T1, decisions L3 and L4).
//!
//! For every v1 and v2 request fixture under `schema/examples/` (everything
//! except `results/`, `v2/results/` and the `v3/` and `v4/` trees), the test computes
//! `calculate_json(text)`, serializes it with `serde_json::to_string_pretty`
//! and compares the bytes with `engine/tests/golden/<path with / as __>.json`.
//!
//! A missing golden file fails, and so does a golden file whose fixture no
//! longer exists. With `FLUID_UPDATE_GOLDEN=1` the files are written instead
//! (used once, on card V2.1-T1). Every later engine card must leave
//! `engine/tests/golden/**` byte-identical.
//!
//! `.gitattributes` marks the golden files `-text` so a Windows checkout does
//! not turn LF into CRLF.
//!
//! Comparison rule (L3, architect ruling on PR #69): bytes are compared
//! exactly on every platform. On Windows only, a fixture whose bytes differ
//! still passes if `numbers_match` holds: every line is identical except float
//! tokens, which must be within `TOLERANCE_REL`. The Windows C runtime rounds
//! some maths functions differently in the last bits.

use std::collections::BTreeSet;
use std::fs;
use std::path::{Path, PathBuf};

use fluid_engine::calculate_json;

/// Number of v1 and v2 request fixtures (everything except `results/`,
/// `v2/results/` and the `v3/` tree) under `schema/examples/`.
const EXPECTED_FIXTURES: usize = 46;

/// Relative tolerance for float values on Windows only (architect ruling on
/// PR #69, L3). Measured worst case across the 46 fixtures is 1.02e-14, so this
/// has about 98x headroom and is 1000x below the 1e-9 balance checks.
const TOLERANCE_REL: f64 = 1e-12;

/// Splits a line into `(prefix, token, suffix)` where the token is a JSON
/// float (contains `.`, `e` or `E`), the prefix is spaces optionally followed
/// by `"key": `, and the suffix is empty or `,`.
fn split_float_line(line: &str) -> Option<(&str, &str, &str)> {
    let (body, suffix) = match line.strip_suffix(',') {
        Some(b) => (b, ","),
        None => (line, ""),
    };
    let start = body
        .rfind(|c: char| !matches!(c, '0'..='9' | '+' | '-' | '.' | 'e' | 'E'))
        .map_or(0, |i| i + 1);
    let (prefix, token) = body.split_at(start);
    let first = token.chars().next()?;
    if !(first == '-' || first.is_ascii_digit()) || !token.contains(['.', 'e', 'E']) {
        return None;
    }
    let spaces = prefix.trim_start_matches(' ');
    let prefix_ok = spaces.is_empty() || (spaces.starts_with('"') && spaces.ends_with("\": "));
    prefix_ok.then_some((prefix, token, suffix))
}

/// Parses a float token under strict JSON number syntax and requires a finite
/// value. `serde_json` rejects leading zeros (`012.5`) and out-of-range values
/// (`1e999`); the finite check is a second guard.
fn parse_json_float(token: &str) -> Option<f64> {
    serde_json::from_str::<f64>(token)
        .ok()
        .filter(|v| v.is_finite())
}

/// Ok if `golden` and `actual` are identical except for float tokens within
/// `TOLERANCE_REL` (see module docs); otherwise the first failing line.
fn numbers_match(golden: &str, actual: &str) -> Result<(), String> {
    let g: Vec<&str> = golden.split('\n').collect();
    let a: Vec<&str> = actual.split('\n').collect();
    if g.len() != a.len() {
        return Err(format!(
            "line count differs: golden {} actual {}",
            g.len(),
            a.len()
        ));
    }
    for (i, (gl, al)) in g.iter().zip(&a).enumerate() {
        if gl == al {
            continue;
        }
        let ok = match (split_float_line(gl), split_float_line(al)) {
            (Some((gp, gt, gs)), Some((ap, at, asx))) if gp == ap && gs == asx => {
                match (parse_json_float(gt), parse_json_float(at)) {
                    (Some(x), Some(y)) => {
                        (y - x).abs() <= TOLERANCE_REL * x.abs().max(y.abs()).max(1.0)
                    }
                    _ => false,
                }
            }
            _ => false,
        };
        if !ok {
            return Err(format!("line {}: golden `{gl}` actual `{al}`", i + 1));
        }
    }
    Ok(())
}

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
            // `results/` and `v2/results/` hold responses, not requests;
            // the top-level `v3/` and `v4/` trees belong to the v3 and v4 fixtures.
            if name == "results" || rel_path == "v3" || rel_path == "v4" {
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
fn golden_results_match() {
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
            Ok(bytes) if bytes != actual.as_bytes() => {
                let detail = if cfg!(windows) {
                    match numbers_match(&String::from_utf8_lossy(&bytes), &actual) {
                        Ok(()) => {
                            println!("golden fallback (numbers within tolerance): {rel}");
                            continue;
                        }
                        Err(e) => format!("  windows rule: {e}\n"),
                    }
                } else {
                    String::new()
                };
                failures.push(format!(
                    "{rel}: result differs from golden file {name}\n{detail}{}",
                    diagnose(&bytes, &actual)
                ));
            }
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

#[test]
fn collect_skips_results_and_v3_trees() {
    let root = std::env::temp_dir().join(format!("fluid-golden-{}", std::process::id()));
    let _ = fs::remove_dir_all(&root);
    for f in [
        "valid/a.json",
        "results/r.json",
        "v2/valid/b.json",
        "v2/results/c.json",
        "v3/valid/d.json",
        "v3/results/e.json",
    ] {
        let p = root.join(f);
        fs::create_dir_all(p.parent().unwrap()).unwrap();
        fs::write(&p, "{}").unwrap();
    }
    let mut out = Vec::new();
    collect(&root, "", &mut out);
    fs::remove_dir_all(&root).unwrap();
    let got: BTreeSet<String> = out.into_iter().map(|(rel, _)| rel).collect();
    let want: BTreeSet<String> = ["valid/a.json", "v2/valid/b.json"]
        .into_iter()
        .map(String::from)
        .collect();
    assert_eq!(got, want);
}

#[cfg(test)]
mod numbers_match_tests {
    use super::numbers_match;

    fn m(g: &str, a: &str) -> bool {
        numbers_match(g, a).is_ok()
    }
    fn doc(v: &str) -> String {
        format!("{{\n  \"x\": {v},\n  \"y\": 1\n}}")
    }

    #[test]
    fn accepts_identical() {
        assert!(m(&doc("12.5"), &doc("12.5")));
    }

    #[test]
    fn accepts_within_tolerance() {
        assert!(m(&doc("159.99999999999977"), &doc("159.9999999999998")));
        assert!(m(&doc("12.09490477196741"), &doc("12.09490477197741")));
    }

    #[test]
    fn rejects_beyond_tolerance() {
        assert!(!m(&doc("12.09490477196741"), &doc("12.09490477198741")));
    }

    #[test]
    fn rejects_structure_changes() {
        let g = "{\n  \"a\": \"s\",\n  \"b\": 1.5\n}";
        assert!(!m(g, "{\n  \"a\": \"t\",\n  \"b\": 1.5\n}"));
        assert!(!m(g, "{\n  \"c\": \"s\",\n  \"b\": 1.5\n}"));
        assert!(!m(g, "{\n  \"b\": 1.5\n  \"a\": \"s\",\n}"));
        assert!(!m(g, "{\n  \"a\": \"s\"\n}"));
        assert!(!m(g, "{\n  \"a\": \"s\",\n  \"b\": 1.5\n}\n"));
    }

    #[test]
    fn rejects_integer_and_type_changes() {
        assert!(!m("  \"version\": 2,", "  \"version\": 3,"));
        assert!(!m("  \"v\": 2,", "  \"v\": 2.0,"));
        assert!(!m("  \"v\": 12.5,", "  \"v\": \"12.5\","));
    }

    #[test]
    fn rejects_non_finite_and_non_json_numbers() {
        assert!(!m(&doc("1e999"), &doc("12.5")));
        assert!(!m(&doc("12.5"), &doc("1e999")));
        assert!(!m(&doc("-1e999"), &doc("12.5")));
        assert!(!m(&doc("012.5"), &doc("12.5")));
    }

    #[test]
    fn array_elements_and_suffix() {
        assert!(m("    1.5,", "    1.5000000000000002,"));
        assert!(!m("    1.5,", "    1.5"));
    }
}
