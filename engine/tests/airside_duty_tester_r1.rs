//! Tester (independent) round-1 checks for V2.1.1-T3: the entering-air sweep
//! (AC6 / ruling R2) with loads different from the architect's table, the
//! off-coil rule through `calculate_json`, and the direction-by-temperature
//! symmetry. Black box, through `calculate_json` and `calculate_with_max_iter`.

use std::fs;
use std::path::{Path, PathBuf};

use fluid_engine::result::{CalculationResult, IssueCode, ObjectResult, Status};
use fluid_engine::{calculate_json, drawing, solve, system};
use serde_json::{Value, json};

fn valid(name: &str) -> Value {
    let p: PathBuf = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../schema/examples/v3/valid")
        .join(name);
    serde_json::from_str(&fs::read_to_string(p).unwrap()).unwrap()
}

fn set(v: &mut Value, key: &str, id: &str, path: &[&str], value: Value) {
    let c = v[key]
        .as_array_mut()
        .unwrap()
        .iter_mut()
        .find(|c| c["id"] == id)
        .unwrap();
    let mut at = &mut c["parameters"];
    for k in &path[..path.len() - 1] {
        at = &mut at[*k];
    }
    at[path[path.len() - 1]] = value;
}

fn input(supply: f64, mode: &str, load: f64) -> Value {
    let mut v = valid("rc-r1.json");
    set(
        &mut v,
        "components",
        "CH1",
        &["supply_temp_f"],
        json!(supply),
    );
    set(&mut v, "rooms", "R1", &["mode"], json!(mode));
    set(&mut v, "rooms", "R1", &["load_btu_hr"], json!(load));
    set(&mut v, "rooms", "R1", &["airflow_mode"], json!("user"));
    set(&mut v, "rooms", "R1", &["airflow_cfm"], json!(1000));
    v
}

fn codes(r: &CalculationResult) -> Vec<(IssueCode, Option<String>)> {
    r.errors
        .iter()
        .map(|e| (e.code, e.object_id.clone()))
        .collect()
}

fn entering(r: &CalculationResult) -> f64 {
    match &r.results["C1"] {
        ObjectResult::AirSideCoil(c) => c.air_side.entering_air_temp_f,
        o => panic!("{o:?}"),
    }
}

fn settled_or_not_converged(v: &Value, label: &str) {
    let d = drawing::parse_drawing(&v.to_string()).unwrap();
    let default = system::calculate_with_max_iter(&d, solve::MAX_ITERATIONS);
    assert_ne!(
        default
            .errors
            .iter()
            .filter(|e| e.code == IssueCode::NotConverged)
            .count(),
        1,
        "{label}: default hit not_converged"
    );
    for m in [1, 2] {
        let r = system::calculate_with_max_iter(&d, m);
        let same = codes(&r) == codes(&default) && r.status == default.status;
        let nc = r.errors.len() == 1 && r.errors[0].code == IssueCode::NotConverged;
        assert!(same || nc, "{label} max_iter {m}: {:#?}", r.errors);
    }
}

/// Loads strictly between the architect's table points: the answer is still
/// exact (ok with flow, or the one coil_water_temp_unusable), never "any invalid".
#[test]
fn intermediate_loads_are_settled_exactly() {
    for load in [0.5, 10.0, 300.0] {
        // 44 F water, cooling: ok, coil cools, entering air above 55.
        let r = calculate_json(&input(44.0, "cooling", load).to_string());
        assert_eq!(r.status, Status::Ok, "44 cool {load}: {:#?}", r.errors);
        assert!(entering(&r) > 55.0);
        // 180 F water, heating: ok, entering air below 55.
        let r = calculate_json(&input(180.0, "heating", load).to_string());
        assert_eq!(r.status, Status::Ok, "180 heat {load}: {:#?}", r.errors);
        assert!(entering(&r) < 55.0);
        // Wrong water for the direction: exactly one unusable on C1.
        for (s, m) in [(44.0, "heating"), (180.0, "cooling")] {
            let r = calculate_json(&input(s, m, load).to_string());
            assert_eq!(
                codes(&r),
                [(IssueCode::CoilWaterTempUnusable, Some("C1".into()))],
                "{s} {m} {load}"
            );
            assert!(r.warnings.is_empty());
        }
        for (s, m) in [
            (44.0, "cooling"),
            (180.0, "heating"),
            (44.0, "heating"),
            (180.0, "cooling"),
        ] {
            settled_or_not_converged(&input(s, m, load), &format!("{s} {m} {load}"));
        }
    }
}

/// Off band: a load of 1e-9 or smaller, either direction, either water
/// temperature, ends on exactly zero_flow P1/P2 with no warning and no coil
/// issue, at every iteration limit (or one not_converged).
#[test]
fn off_band_ends_on_zero_flow_both_pipes() {
    for load in [1e-12, 1e-9 / 100.0, 1e-7] {
        for s in [44.0, 180.0] {
            for m in ["cooling", "heating"] {
                let v = input(s, m, load);
                let r = calculate_json(&v.to_string());
                assert_eq!(
                    codes(&r),
                    [
                        (IssueCode::ZeroFlow, Some("P1".into())),
                        (IssueCode::ZeroFlow, Some("P2".into()))
                    ],
                    "{s} {m} {load}"
                );
                assert!(r.warnings.is_empty());
                settled_or_not_converged(&v, &format!("{s} {m} {load}"));
            }
        }
    }
}

/// Fixed-value result is deterministic: two runs give byte-identical JSON.
#[test]
fn sweep_points_are_deterministic() {
    for (s, m, l) in [
        (44.0, "cooling", 1.0),
        (180.0, "heating", 1.0),
        (44.0, "heating", 1e-6),
    ] {
        let t = input(s, m, l).to_string();
        let a = serde_json::to_string(&calculate_json(&t)).unwrap();
        let b = serde_json::to_string(&calculate_json(&t)).unwrap();
        assert_eq!(a, b);
    }
}
