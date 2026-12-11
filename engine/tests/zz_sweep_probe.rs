//! Spike probe (V2.1-T18a): prints the class table of the 576-drawing sweep.
//! Public API only, so it runs on main and on the spike branch alike.
use std::collections::BTreeMap;
use std::fs;
use std::path::Path;

use fluid_engine::drawing::parse_drawing;
use fluid_engine::result::ObjectResult;
use fluid_engine::system;
use serde_json::Value;

const CP: f64 = 0.240278972;

fn base() -> Value {
    let p = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../schema/examples/v3/valid/rc-v19-transfer-branch-seed-reversed.json");
    serde_json::from_str(&fs::read_to_string(p).unwrap()).unwrap()
}

fn set_room(v: &mut Value, id: &str, load: f64, sp: f64) {
    for r in v["rooms"].as_array_mut().unwrap() {
        if r["id"] == id {
            r["parameters"]["load_btu_hr"] = load.into();
            r["parameters"]["setpoint_f"] = sp.into();
        }
    }
}

#[test]
fn sweep_class_table() {
    let mut table: BTreeMap<String, BTreeMap<String, usize>> = BTreeMap::new();
    let mut bad_numbers = Vec::new();
    let mut rows: Vec<String> = Vec::new();
    for &q1 in &[6000_i64, 12000, 20000] {
        for &t1 in &[60_i64, 65, 70] {
            for &q2 in &[4000_i64, 8000, 16000, 30000] {
                for &t2 in &[65_i64, 70, 75, 80] {
                    for &q3 in &[200_i64, 1000, 2000, 5000] {
                        let mut v = base();
                        set_room(&mut v, "R1", q1 as f64, t1 as f64);
                        set_room(&mut v, "R2", q2 as f64, t2 as f64);
                        set_room(&mut v, "R3", q3 as f64, 62.0);
                        let m1 = q1 as f64 / (CP * (t1 - 55) as f64);
                        let m2 = (q1 + q2 + q3) as f64 / (CP * (t2 - 55) as f64);
                        let m3 = m2 - m1;
                        let supply2 = t2 as f64 - q2 as f64 / (CP * m2);
                        let ret3 = 55.0 + q3 as f64 / (CP * m3);
                        let class = if q1 * (t2 - 55) == q2 * (t1 - 55) {
                            "1 cancel"
                        } else if (q1 + q2 + q3) * (t1 - 55) <= q1 * (t2 - 55) {
                            "2 backwards"
                        } else if m3 <= 1.0 || supply2 > t2 as f64 - 0.2 || ret3 >= 120.0 {
                            "3 S3"
                        } else {
                            "4 valid"
                        };
                        let d = parse_drawing(&v.to_string()).unwrap();
                        let key = match system::solve_air(&d) {
                            Ok(s) => {
                                let f = |id: &str| match &s.results[id] {
                                    ObjectResult::Room(r) => r.mass_flow_lb_hr,
                                    _ => f64::NAN,
                                };
                                let ok = class == "4 valid" || class == "1 cancel";
                                let rel = |a: f64, b: f64| ((a - b) / b).abs();
                                if !ok
                                    || rel(f("R1"), m1) > 1e-6
                                    || rel(f("R2"), m2) > 1e-6
                                    || rel(f("R3"), m3) > 1e-6
                                {
                                    bad_numbers.push(format!(
                                        "{class} q1={q1} t1={t1} q2={q2} t2={t2} q3={q3}: got {:.3} {:.3} {:.3} want {m1:.3} {m2:.3} {m3:.3}",
                                        f("R1"), f("R2"), f("R3")
                                    ));
                                }
                                if s.warnings.is_empty() {
                                    "ok".to_string()
                                } else {
                                    format!("ok+w{}", s.warnings.len())
                                }
                            }
                            Err(e) => {
                                let mut c: Vec<String> =
                                    e.iter().map(|i| format!("{:?}", i.code)).collect();
                                c.dedup();
                                c.join(",")
                            }
                        };
                        rows.push(format!(
                            "{class}|q1={q1} t1={t1} q2={q2} t2={t2} q3={q3}|{key}"
                        ));
                        *table
                            .entry(class.to_string())
                            .or_default()
                            .entry(key)
                            .or_default() += 1;
                    }
                }
            }
        }
    }
    for (c, t) in &table {
        let n: usize = t.values().sum();
        println!("class {c} ({n})");
        for (k, n) in t {
            println!("   {n:4}  {k}");
        }
    }
    println!("numbers off the closed form: {}", bad_numbers.len());
    for b in bad_numbers.iter().take(10) {
        println!("  {b}");
    }
    if let Ok(p) = std::env::var("ZZ_ROWS_OUT") {
        fs::write(p, rows.join("\n")).unwrap();
    }
}
