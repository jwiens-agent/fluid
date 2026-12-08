//! Tester cases for V2.1-T17 round 1: a ring's proxy roles do not depend on
//! duct names or on record order (SPEC R19.4). Independent of the developer's
//! rename tests: more names, reversed and rotated record order.

use std::{fs, path::Path};

use fluid_engine::drawing::parse_drawing;
use fluid_engine::result::ObjectResult;
use fluid_engine::system::{self, AirSolution};
use serde_json::{Value, json};

fn example(name: &str) -> Value {
    let p = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../schema/examples/v3/valid")
        .join(name);
    serde_json::from_str(&fs::read_to_string(p).unwrap()).unwrap()
}

fn heating_r2(mut v: Value, load: f64, sp: f64) -> Value {
    let r = v["rooms"]
        .as_array_mut()
        .unwrap()
        .iter_mut()
        .find(|r| r["id"] == "R2")
        .unwrap();
    r["parameters"]["mode"] = json!("heating");
    r["parameters"]["load_btu_hr"] = json!(load);
    r["parameters"]["setpoint_f"] = json!(sp);
    v
}

fn rename_duct(v: &mut Value, from: &str, to: &str) {
    // The id appears in `ducts` and in every connection that names it.
    let s = v
        .to_string()
        .replace(&format!("\"{from}\""), &format!("\"{to}\""));
    *v = serde_json::from_str(&s).unwrap();
}

fn reorder(v: &mut Value, how: usize) {
    for key in ["ducts", "rooms", "components", "pipes"] {
        if let Some(a) = v[key].as_array_mut() {
            match how {
                1 => a.reverse(),
                2 => {
                    let k = 1.min(a.len());
                    a.rotate_left(k);
                }
                _ => {}
            }
        }
    }
}

fn solve(v: &Value) -> AirSolution {
    let d = parse_drawing(&v.to_string()).unwrap_or_else(|e| panic!("{e:?}"));
    system::solve_air(&d).unwrap_or_else(|e| panic!("{e:#?}"))
}

fn r2(s: &AirSolution) -> (f64, f64) {
    match &s.results["R2"] {
        ObjectResult::Room(r) => (r.mass_flow_lb_hr, r.supply_temp_f),
        o => panic!("{o:?}"),
    }
}

fn sweep(name: &str, load: f64, sp: f64, check_supply: Option<f64>) {
    for new in ["D2", "D0", "A1", "Z9", "D10", "D1x"] {
        for how in 0..3 {
            let mut v = heating_r2(example(name), load, sp);
            if new != "D2" {
                rename_duct(&mut v, "D2", new);
            }
            reorder(&mut v, how);
            let (flow, sup) = r2(&solve(&v));
            assert!(
                (flow - 4161.829026).abs() <= 1e-6 * 4161.829026,
                "{name} duct {new} order {how}: R2 flow {flow}"
            );
            if let Some(t) = check_supply {
                assert!((sup - t).abs() < 1e-6, "{name} {new} {how}: supply {sup}");
            }
        }
    }
}

#[test]
fn rc_v10_heating_r2_is_the_same_for_any_duct_name_and_record_order() {
    sweep("rc-v10-transfer-lead-in.json", 4000.0, 75.0, Some(79.0));
}

#[test]
fn rc_v8_heating_r2_is_the_same_for_any_duct_name_and_record_order() {
    sweep("rc-v8-series-calculated-match.json", 2000.0, 70.0, None);
}

#[test]
fn unchanged_rings_stay_ok_for_any_duct_name() {
    for name in [
        "rc-v10-transfer-lead-in.json",
        "rc-v8-series-calculated-match.json",
    ] {
        for new in ["D0", "Z9"] {
            let mut v = example(name);
            rename_duct(&mut v, "D2", new);
            let _ = solve(&v);
        }
    }
}
