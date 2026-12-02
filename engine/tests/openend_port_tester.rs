//! P2-T3 round 2 tester cases: stage-1 open-end suppression joins objects by
//! identity, using the real schema fixture rather than hand-built documents.
use fluid_engine::calculate_json;
use serde_json::{Value, json};

fn fixture() -> Value {
    let p = concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../schema/examples/v2/engine-invalid/open-end.json"
    );
    serde_json::from_str(&std::fs::read_to_string(p).unwrap()).unwrap()
}

fn issues(d: &Value) -> Vec<(String, String, String)> {
    let out: Value = serde_json::to_value(calculate_json(&d.to_string())).unwrap();
    out["errors"]
        .as_array()
        .unwrap()
        .iter()
        .map(|e| {
            let g = |k: &str| e[k].as_str().unwrap_or("").to_owned();
            (g("code"), g("object_id"), g("field"))
        })
        .collect()
}

fn t(c: &str, o: &str, f: &str) -> (String, String, String) {
    (c.into(), o.into(), f.into())
}

#[test]
fn tc_stock_fixture_unchanged() {
    assert_eq!(issues(&fixture()), [t("pipe_open_end", "P2", "b")]);
}

#[test]
fn tc_port_removed_gives_exactly_invalid_port_and_open_end() {
    let mut d = fixture();
    d["pipes"][1]["a"].as_object_mut().unwrap().remove("port");
    assert_eq!(
        issues(&d),
        [t("invalid_port", "P2", "a"), t("pipe_open_end", "P2", "b")]
    );
}

#[test]
fn tc_unknown_id_control_keeps_cascades() {
    let mut d = fixture();
    d["pipes"][1]["a"]["id"] = json!("ZZ");
    let got = issues(&d);
    assert_eq!(
        got,
        [
            t("unknown_reference", "P2", "a"),
            t("pipe_open_end", "P2", "b"),
            t("port_unconnected", "B1", "ports.in"),
            t("port_unconnected", "C1", "ports.out"),
        ]
    );
}

#[test]
fn tc_pipe_id_as_end_is_unknown_reference_and_joins_nothing() {
    let mut d = fixture();
    d["pipes"][1]["a"] = json!({"id": "P1"});
    let got = issues(&d);
    assert!(got.contains(&t("unknown_reference", "P2", "a")), "{got:?}");
    assert!(
        got.contains(&t("port_unconnected", "C1", "ports.out")),
        "{got:?}"
    );
}

#[test]
fn tc_bad_port_on_the_non_open_pipe_end_does_not_hide_open_end() {
    // P1's b end (C1.in) loses its port: invalid_port on P1.b, open end on P2.b,
    // and C1/B1 are still joined, so no port_unconnected.
    let mut d = fixture();
    d["pipes"][0]["b"].as_object_mut().unwrap().remove("port");
    let got = issues(&d);
    assert!(got.contains(&t("invalid_port", "P1", "b")), "{got:?}");
    assert!(got.contains(&t("pipe_open_end", "P2", "b")), "{got:?}");
    assert!(!got.iter().any(|g| g.0 == "port_unconnected"), "{got:?}");
}

#[test]
fn tc_deterministic_over_repeats() {
    let mut d = fixture();
    d["pipes"][1]["a"].as_object_mut().unwrap().remove("port");
    let first = issues(&d);
    for _ in 0..20 {
        assert_eq!(issues(&d), first);
    }
}
