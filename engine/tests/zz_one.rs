//! Spike probe: one drawing of the sweep, printed with issues and stats.
use std::fs;
use std::path::Path;

use fluid_engine::drawing::parse_drawing;
use fluid_engine::system;
use serde_json::Value;

fn set_room(v: &mut Value, id: &str, load: f64, sp: f64) {
    for r in v["rooms"].as_array_mut().unwrap() {
        if r["id"] == id {
            r["parameters"]["load_btu_hr"] = load.into();
            r["parameters"]["setpoint_f"] = sp.into();
        }
    }
}

#[test]
fn one() {
    let Ok(spec) = std::env::var("ZZ_ONE") else {
        return;
    };
    let n: Vec<f64> = spec.split(',').map(|s| s.parse().unwrap()).collect();
    let p = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../schema/examples/v3/valid/rc-v19-transfer-branch-seed-reversed.json");
    let mut v: Value = serde_json::from_str(&fs::read_to_string(p).unwrap()).unwrap();
    set_room(&mut v, "R1", n[0], n[1]);
    set_room(&mut v, "R2", n[2], n[3]);
    set_room(&mut v, "R3", n[4], 62.0);
    let d = parse_drawing(&v.to_string()).unwrap();
    match system::solve_air(&d) {
        Ok(s) => println!("ok warnings={}", s.warnings.len()),
        Err(e) => {
            for i in e {
                println!("{:?}: {}", i.code, i.message);
            }
        }
    }
    println!("{:?}", fluid_engine::stage4::last_stats());
}
