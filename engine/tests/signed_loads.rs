//! V2.1.1-T2: signed loads for rooms and Direct load coils (`docs/PLAN.md`
//! 70.4.1, L83-L85, acceptance criteria 2, 3, 5 and 6).
//!
//! Criterion 1 (byte-identical output) is covered by `golden.rs` and the
//! contract tests; criterion 4 by `a_working_files_do_not_name_coil_mode`.
//!
//! The sign convention (R31.3): a positive load adds heat to its fluid (a
//! room warms its air, a Direct load coil warms its water), a negative load
//! takes heat out of it.

use std::fs;
use std::path::{Path, PathBuf};

use fluid_engine::calculate_json;
use fluid_engine::drawing::parse_drawing;
use fluid_engine::flow::solve_flows;
use fluid_engine::graph::{ComponentData, Duty, Graph};
use fluid_engine::medium::Medium;
use fluid_engine::model::Port;
use fluid_engine::net::{NetEnd, Network};
use fluid_engine::result::{Issue, IssueCode};
use fluid_engine::thermal::solve_thermal;
use fluid_engine::validate::validate_network;
use serde_json::{Value, json};

fn examples(dir: &str) -> Vec<PathBuf> {
    let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../schema/examples");
    let mut files: Vec<PathBuf> = fs::read_dir(root.join(dir))
        .unwrap()
        .map(|e| e.unwrap().path())
        .filter(|p| p.extension().is_some_and(|e| e == "json"))
        .collect();
    files.sort();
    files
}

fn json_of(path: &Path) -> Value {
    serde_json::from_str(&fs::read_to_string(path).unwrap()).unwrap()
}

// ---------------------------------------------------------------------------
// Criterion 2: the sign rule against Q = m cp dT.
// ---------------------------------------------------------------------------

/// `AO.out -> load -> AO.in`: one load on a ring fed by an air outlet at
/// `supply_f`.
fn ring(supply_f: f64, load: ComponentData) -> Network {
    let mut net = Network::new(Medium::Air);
    net.add_component("AO", ComponentData::coil_air_outlet(supply_f))
        .add_component("L1", load)
        .add_link(
            "D0",
            NetEnd::port("AO", Port::Out),
            NetEnd::port("L1", Port::In),
        )
        .add_link(
            "D1",
            NetEnd::port("L1", Port::Out),
            NetEnd::port("AO", Port::In),
        );
    net
}

/// Solves the ring for a mass flow `m` through the load and returns the
/// temperature leaving it.
fn leaving_temp(net: &Network, m: f64) -> f64 {
    let g: Graph = validate_network(net).unwrap();
    let mut flows = vec![0.0; g.components.len()];
    flows[g.component_index("L1").unwrap()] = m;
    let flow = solve_flows(&g, &flows).unwrap();
    let th = solve_thermal(&g, &flow).unwrap();
    th.pipe_temp[g.pipe_index("D1").unwrap()]
}

#[track_caller]
fn near(got: f64, want: f64) {
    assert!(
        (got - want).abs() <= 1e-9 * want.abs().max(1.0),
        "got {got}, want {want}"
    );
}

#[test]
fn a_direct_load_coil_warms_the_stream_with_plus_q_and_cools_it_with_minus_q() {
    let cp = Medium::Air.cp_btu_lb_f(55.0).unwrap();
    let (q, dt) = (24_000.0, 20.0);
    let m = q / (cp * dt);
    // +Q: T_out = T_in + Q / (m cp).
    near(
        leaving_temp(&ring(55.0, ComponentData::coil(q, dt)), m),
        55.0 + q / (m * cp),
    );
    // -Q: T_out = T_in - Q / (m cp).
    near(
        leaving_temp(&ring(75.0, ComponentData::coil(-q, dt)), m),
        75.0 - q / (m * cp),
    );
}

#[test]
fn a_room_warms_its_air_with_plus_q_and_cools_it_with_minus_q() {
    let cp = Medium::Air.cp_btu_lb_f(55.0).unwrap();
    let q = 24_000.0;
    // +Q: the supply (55 F) is below the 75 F setpoint and the air leaves
    // the room warmer, at the room temperature.
    let m = q / (cp * 20.0);
    let warm = leaving_temp(&ring(55.0, ComponentData::room(q, 75.0)), m);
    near(warm, 55.0 + q / (m * cp));
    near(warm, 75.0);
    // -Q: the supply (95 F) is above the setpoint and the air leaves cooler.
    let cool = leaving_temp(&ring(95.0, ComponentData::room(-q, 75.0)), m);
    near(cool, 95.0 - q / (m * cp));
    near(cool, 75.0);
}

// ---------------------------------------------------------------------------
// Criterion 3: legacy mode becomes a sign at parse.
// ---------------------------------------------------------------------------

/// +Q for cooling, -Q for heating.
fn signed(entered: &Value, mode: &str) -> f64 {
    let q = entered.as_f64().unwrap();
    match mode {
        "cooling" => q,
        "heating" => -q,
        other => panic!("{other}"),
    }
}

fn load_of(net: &Network, id: &str) -> f64 {
    let c = net
        .components
        .iter()
        .find(|c| c.id == id)
        .unwrap_or_else(|| panic!("{id} missing"));
    c.data
        .load_btu_hr()
        .unwrap_or_else(|| panic!("{id}: no load"))
}

#[test]
fn v1_and_v2_coils_convert_their_mode_to_a_sign() {
    let mut seen = 0;
    for (dir, v1) in [("valid", true), ("v2/valid", false)] {
        for path in examples(dir) {
            let v = json_of(&path);
            let text = fs::read_to_string(&path).unwrap();
            let net = if v1 {
                let d = fluid_engine::model::v1::parse_system(&text).unwrap();
                Network::water_from_v1(&d)
            } else {
                Network::water_from_v2(&fluid_engine::parse_system(&text).unwrap())
            };
            for c in v["components"].as_array().unwrap() {
                if c["type"] != "coil" {
                    continue;
                }
                let p = &c["parameters"];
                let want = signed(&p["load_btu_hr"], p["mode"].as_str().unwrap());
                assert_eq!(load_of(&net, c["id"].as_str().unwrap()), want, "{path:?}");
                seen += 1;
            }
        }
    }
    assert!(seen > 10, "only {seen} coils found");
}

#[test]
fn v3_rooms_and_direct_load_coils_convert_their_mode_to_a_sign() {
    let (mut rooms, mut coils) = (0, 0);
    for path in examples("v3/valid") {
        let v = json_of(&path);
        let d = parse_drawing(&fs::read_to_string(&path).unwrap()).unwrap();
        let air = Network::air_from_drawing(&d);
        for r in v["rooms"].as_array().into_iter().flatten() {
            let p = &r["parameters"];
            let want = signed(&p["load_btu_hr"], p["mode"].as_str().unwrap());
            assert_eq!(
                load_of(&air.net, r["id"].as_str().unwrap()),
                want,
                "{path:?}"
            );
            rooms += 1;
        }
        let water = Network::water_structure_from_drawing(&d);
        for c in v["components"].as_array().unwrap() {
            if c["type"] != "coil" || c["parameters"]["coil_type"] != "direct_load" {
                continue;
            }
            let p = &c["parameters"];
            let want = signed(&p["load_btu_hr"], p["mode"].as_str().unwrap());
            assert_eq!(load_of(&water, c["id"].as_str().unwrap()), want, "{path:?}");
            coils += 1;
        }
    }
    assert!(rooms > 5 && coils >= 1, "rooms {rooms}, coils {coils}");
}

// ---------------------------------------------------------------------------
// Criterion 4: the working types do not name the mode.
// ---------------------------------------------------------------------------

#[test]
fn a_working_files_do_not_name_coil_mode() {
    let src = Path::new(env!("CARGO_MANIFEST_DIR")).join("src");
    for f in ["graph.rs", "net.rs", "solve.rs", "thermal.rs"] {
        let text = fs::read_to_string(src.join(f)).unwrap();
        assert!(!text.contains("CoilMode"), "{f} names CoilMode");
    }
}

// ---------------------------------------------------------------------------
// Criterion 5: the room wrong-side text.
// ---------------------------------------------------------------------------

fn rc_r1() -> Value {
    json_of(&Path::new(env!("CARGO_MANIFEST_DIR")).join("../schema/examples/v3/valid/rc-r1.json"))
}

fn first_error(v: &Value) -> Issue {
    let r = calculate_json(&v.to_string());
    assert_eq!(r.errors.len(), 1, "{:#?}", r.errors);
    r.errors.into_iter().next().unwrap()
}

#[test]
fn the_room_wrong_side_text_follows_the_sign_and_never_says_mode() {
    // A positive load (cooling room) with a setpoint below the 55 F supply.
    let mut v = rc_r1();
    v["rooms"][0]["parameters"]["setpoint_f"] = json!(50);
    let up = first_error(&v);
    // A negative load (heating room) with a setpoint above the supply.
    let mut v = rc_r1();
    v["rooms"][0]["parameters"]["mode"] = json!("heating");
    let down = first_error(&v);
    for (e, sign) in [(&up, "adds heat"), (&down, "removes heat")] {
        assert_eq!(e.code, IssueCode::SetpointWrongSide, "{e:?}");
        assert_eq!(e.field.as_deref(), Some("parameters.setpoint_f"));
        assert!(e.message.contains(sign), "{}", e.message);
        let lower = e.message.to_lowercase();
        assert!(!lower.contains("mode"), "{}", e.message);
        assert!(!lower.contains("heating mode"), "{}", e.message);
        assert!(!lower.contains("cooling mode"), "{}", e.message);
    }
}

// ---------------------------------------------------------------------------
// Criterion 6: zero load.
// ---------------------------------------------------------------------------

fn only_issue(net: &Network) -> Issue {
    let mut errors = validate_network(net).unwrap_err();
    assert_eq!(errors.len(), 1, "{errors:#?}");
    errors.remove(0)
}

#[test]
fn a_zero_load_on_a_calculated_room_is_one_invalid_parameter() {
    let e = only_issue(&ring(55.0, ComponentData::room(0.0, 75.0)));
    assert_eq!(e.code, IssueCode::InvalidParameter);
    assert_eq!(e.object_id.as_deref(), Some("L1"));
    assert_eq!(e.field.as_deref(), Some("parameters.load_btu_hr"));
}

#[test]
fn a_zero_load_on_a_direct_load_coil_is_one_invalid_parameter() {
    let e = only_issue(&ring(55.0, ComponentData::coil(0.0, 20.0)));
    assert_eq!(e.code, IssueCode::InvalidParameter);
    assert_eq!(e.object_id.as_deref(), Some("L1"));
    assert_eq!(e.field.as_deref(), Some("parameters.load_btu_hr"));
}

#[test]
fn a_zero_load_on_a_user_airflow_or_transfer_room_passes() {
    validate_network(&ring(55.0, ComponentData::room_user(0.0, 75.0, 500.0))).unwrap();
    validate_network(&ring(55.0, ComponentData::room_transfer(0.0, 75.0))).unwrap();
}

#[test]
fn the_duty_of_a_load_follows_its_sign() {
    assert_eq!(Duty::of(5.0), Duty::Cooling);
    assert_eq!(Duty::of(-5.0), Duty::Heating);
    assert_eq!(Duty::of(0.0), Duty::None);
}

/// Every `.json` file under `dir`, recursively, sorted; result files skipped.
fn all_requests(dir: &Path, out: &mut Vec<PathBuf>) {
    let mut entries: Vec<PathBuf> = fs::read_dir(dir)
        .unwrap()
        .map(|e| e.unwrap().path())
        .collect();
    entries.sort();
    for p in entries {
        let name = p.file_name().unwrap().to_string_lossy().into_owned();
        if name.starts_with("._") {
            continue;
        }
        if p.is_dir() {
            if name != "results" {
                all_requests(&p, out);
            }
        } else if name.ends_with(".json") && !name.ends_with(".result.json") {
            out.push(p);
        }
    }
}

/// Room and Direct load coil results report the magnitude of the load,
/// which for every shipped fixture is the request's own `load_btu_hr`
/// (the internal signed value must not leak into the output).
#[test]
fn every_fixture_reports_room_and_direct_load_coil_loads_as_requested() {
    let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../schema/examples");
    let mut files = vec![];
    all_requests(&root.join("v2"), &mut files);
    for sub in ["valid", "engine-invalid"] {
        all_requests(&root.join("v3").join(sub), &mut files);
    }
    let (mut files_checked, mut loads_checked) = (0, 0);
    let mut bad = vec![];
    for f in &files {
        let req = json_of(f);
        let out = serde_json::to_value(calculate_json(&req.to_string())).unwrap();
        let Some(results) = out.get("results").and_then(Value::as_object) else {
            continue;
        };
        files_checked += 1;
        let comps = req["components"].as_array().into_iter().flatten();
        let rooms = req["rooms"].as_array().into_iter().flatten();
        for c in comps.chain(rooms) {
            let is_room = c.get("type").is_none() && c["parameters"].get("setpoint_f").is_some();
            let is_direct = c["type"] == "coil" && c["parameters"]["coil_type"] == "direct_load";
            if !(is_room || is_direct) {
                continue;
            }
            let id = c["id"].as_str().unwrap();
            let want = &c["parameters"]["load_btu_hr"];
            let Some(res) = results.get(id) else {
                continue; // no result for this object
            };
            let got = &res["load_btu_hr"];
            loads_checked += 1;
            if got.as_f64() != want.as_f64() || got.is_null() {
                bad.push(format!("{}: {id} got {got} want {want}", f.display()));
            }
        }
    }
    assert!(bad.is_empty(), "load mismatch: {bad:#?}");
    assert!(
        files_checked > 20,
        "only {files_checked} requests had results"
    );
    assert!(loads_checked > 10, "only {loads_checked} loads checked");
}

#[test]
fn named_fixtures_keep_their_positive_room_loads() {
    let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../schema/examples/v3/valid");
    for (file, want) in [
        ("rc-r2.json", 30000.0),
        ("rc-k-110.json", 96000.0),
        ("rc-k-max-15.json", 96000.0),
    ] {
        let req = json_of(&root.join(file));
        let out = serde_json::to_value(calculate_json(&req.to_string())).unwrap();
        assert_eq!(out["results"]["R1"]["load_btu_hr"], json!(want), "{file}");
    }
}
