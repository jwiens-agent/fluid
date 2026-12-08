//! V2.1-T5 tests: the medium-neutral network core (`net.rs`, section 55 of
//! `docs/PLAN.md`).
//!
//! 1. The same water network built through `net` and through the old entry
//!    points gives identical graphs and identical results.
//! 2. A hand-built air network (one `CoilAirOutlet` source and two
//!    Direct-load-style loads) is solved with `Medium::Air` through the same
//!    `flow::solve_flows` and `thermal::solve_thermal`, and its mass and
//!    energy balance is recomputed by hand.
//! 3. Role helpers, messages built from kind names and `range_text`, and the
//!    grep checks of acceptance criterion 2.

use std::fs;
use std::path::{Path, PathBuf};

use fluid_engine::flow::solve_flows;
use fluid_engine::graph::{ComponentData, ComponentIdx, Graph};
use fluid_engine::medium::Medium;
use fluid_engine::model::v1::{SystemDescription, parse_system};
use fluid_engine::model::{CoilMode, Port};
use fluid_engine::net::{ComponentKind, NetEnd, Network};
use fluid_engine::result::IssueCode;
use fluid_engine::solve::{self, MAX_ITERATIONS};
use fluid_engine::thermal::solve_thermal;
use fluid_engine::validate::{validate, validate_network};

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

fn load(path: &Path) -> SystemDescription {
    parse_system(&fs::read_to_string(path).unwrap()).unwrap()
}

// ---------------------------------------------------------------------------
// 1. Water through net equals water through the old entry points.
// ---------------------------------------------------------------------------

#[test]
fn every_valid_v1_fixture_gives_the_same_graph_and_result_through_net() {
    let files = examples("valid");
    assert_eq!(files.len(), 6);
    for path in files {
        let desc = load(&path);
        let old = validate(&desc).unwrap();
        let net = Network::water_from_v1(&desc);
        assert_eq!(net.medium, Medium::Water);
        let new = validate_network(&net).unwrap();
        assert_eq!(old, new, "{}", path.display());
        assert_eq!(new.medium, Medium::Water);

        let via_old = solve::calculate_with_max_iter(&desc, MAX_ITERATIONS);
        let via_net = solve::solve(&new, MAX_ITERATIONS);
        assert_eq!(
            serde_json::to_string(&via_old).unwrap(),
            serde_json::to_string(&via_net).unwrap(),
            "{}",
            path.display()
        );
    }
}

#[test]
fn invalid_water_documents_give_the_same_issues_through_net() {
    let doc = serde_json::json!({
        "version": 1,
        "components": [
            {"id": "B1", "type": "boiler", "position": {"x": 0, "y": 0},
             "parameters": {"supply_temp_f": 300}},
            {"id": "C1", "type": "coil", "position": {"x": 0, "y": 0},
             "parameters": {"load_btu_hr": -5, "dt_f": 20, "mode": "heating"}},
            {"id": "C1", "type": "coil", "position": {"x": 0, "y": 0},
             "parameters": {"load_btu_hr": 100, "dt_f": 0, "mode": "cooling"}}
        ],
        "nodes": [],
        "pipes": [
            {"id": "P1", "from": {"id": "B1", "port": "out"}, "to": {"id": "nope"}}
        ]
    });
    let desc = parse_system(&doc.to_string()).unwrap();
    let old = validate(&desc).unwrap_err();
    let new = validate_network(&Network::water_from_v1(&desc)).unwrap_err();
    assert_eq!(old, new);
    let codes: Vec<IssueCode> = new.iter().map(|i| i.code).collect();
    assert!(codes.contains(&IssueCode::DuplicateId));
    assert!(codes.contains(&IssueCode::InvalidParameter));
    assert!(codes.contains(&IssueCode::UnknownReference));
    // Water wording is unchanged.
    assert!(new.iter().any(|i| {
        i.message
            .contains("must be a number from 32 to 250 F (got 300)")
    }));
}

#[test]
fn v2_fixtures_build_a_water_network_with_every_object() {
    for path in examples("v2/valid") {
        let desc = fluid_engine::parse_system(&fs::read_to_string(&path).unwrap()).unwrap();
        let net = Network::water_from_v2(&desc);
        assert_eq!(net.medium, Medium::Water);
        assert_eq!(net.components.len(), desc.components.len());
        assert_eq!(net.junctions.len(), desc.nodes.len());
        assert_eq!(net.links.len(), desc.pipes.len());
    }
}

// ---------------------------------------------------------------------------
// 2. A hand-built air network through the generic core.
// ---------------------------------------------------------------------------

const SUPPLY_F: f64 = 55.0;
// Direct-load-style loads (Q, dT), both cooling (the air gains heat).
const Q1: f64 = 24_000.0;
const DT1: f64 = 20.0;
const Q2: f64 = 12_000.0;
const DT2: f64 = 17.0;

/// `AO.out → J1 → (L1, L2) → J2 → AO.in`: one coil air outlet feeds two loads
/// in parallel and takes the mixed air back.
fn air_network() -> Network {
    let mut net = Network::new(Medium::Air);
    net.add_component("AO", ComponentData::coil_air_outlet(SUPPLY_F))
        .add_component(
            "L1",
            ComponentData::Coil {
                load_btu_hr: Q1,
                dt_f: DT1,
                mode: CoilMode::Cooling,
            },
        )
        .add_component(
            "L2",
            ComponentData::Coil {
                load_btu_hr: Q2,
                dt_f: DT2,
                mode: CoilMode::Cooling,
            },
        )
        .add_junction("J1")
        .add_junction("J2")
        .add_link("D0", NetEnd::port("AO", Port::Out), NetEnd::junction("J1"))
        .add_link("D1", NetEnd::junction("J1"), NetEnd::port("L1", Port::In))
        .add_link("D2", NetEnd::junction("J1"), NetEnd::port("L2", Port::In))
        .add_link("D3", NetEnd::port("L1", Port::Out), NetEnd::junction("J2"))
        .add_link("D4", NetEnd::port("L2", Port::Out), NetEnd::junction("J2"))
        .add_link("D5", NetEnd::junction("J2"), NetEnd::port("AO", Port::In));
    net
}

fn flows(graph: &Graph, m: &[(&str, f64)]) -> Vec<f64> {
    let mut v = vec![0.0; graph.components.len()];
    for (id, f) in m {
        v[graph.component_index(id).unwrap()] = *f;
    }
    v
}

#[test]
fn air_network_validates_and_carries_the_air_medium() {
    let g = validate_network(&air_network()).unwrap();
    assert_eq!(g.medium, Medium::Air);
    let ao = g.component_index("AO").unwrap();
    assert!(g.components[ao].is_source());
    assert_eq!(g.sources().collect::<Vec<ComponentIdx>>(), vec![ao]);
    assert_eq!(g.loads().count(), 2);
    // Both loads see the air outlet upstream.
    for l in g.loads() {
        assert_eq!(g.upstream_source_ids(l), ["AO"]);
    }
}

#[test]
fn air_network_mass_and_energy_balance_match_the_hand_calculation() {
    let g = validate_network(&air_network()).unwrap();
    let cp = Medium::Air.cp_btu_lb_f(SUPPLY_F).unwrap();

    // Hand calculation (cp is constant for the dry-air model):
    //   m = Q / (cp * dT);   T_out = T_in + dT  (cooling: the air gains heat).
    let m1 = Q1 / (cp * DT1);
    let m2 = Q2 / (cp * DT2);
    let m_total = m1 + m2;
    let t_mixed = (m1 * (SUPPLY_F + DT1) + m2 * (SUPPLY_F + DT2)) / m_total;

    // RC-N literals (PLAN line 4237), 1e-6 relative.
    let near = |a: f64, b: f64| (a - b).abs() <= 1e-6 * b.abs();
    assert!(near(m1, 4994.194831), "{m1}");
    assert!(near(m2, 2937.761665), "{m2}");
    assert!(near(m_total, 7931.956496), "{m_total}");
    assert!(near(t_mixed, 73.88888889), "{t_mixed}");

    let flow = solve_flows(&g, &flows(&g, &[("L1", m1), ("L2", m2)])).unwrap();
    let pipe = |id: &str| g.pipe_index(id).unwrap();
    for id in ["D0", "D5"] {
        assert!(near(flow.pipe_flow[pipe(id)], 7931.956496), "{id}");
    }

    // Mass balance: the source carries the sum, each junction conserves it.
    assert!((flow.pipe_flow[pipe("D0")] - m_total).abs() < 1e-9 * m_total);
    assert!((flow.pipe_flow[pipe("D5")] - m_total).abs() < 1e-9 * m_total);
    assert!((flow.pipe_flow[pipe("D1")] - m1).abs() < 1e-9 * m1);
    assert!((flow.pipe_flow[pipe("D2")] - m2).abs() < 1e-9 * m2);
    assert!((flow.junction_flow[g.junction_index("J2").unwrap()] - m_total).abs() < 1e-9 * m_total);

    let th = solve_thermal(&g, &flow).unwrap();
    assert!((th.pipe_temp[pipe("D0")] - SUPPLY_F).abs() < 1e-9);
    assert!((th.pipe_temp[pipe("D3")] - (SUPPLY_F + DT1)).abs() < 1e-9);
    assert!((th.pipe_temp[pipe("D4")] - (SUPPLY_F + DT2)).abs() < 1e-9);
    assert!((th.pipe_temp[pipe("D5")] - t_mixed).abs() < 1e-9);

    // Energy balance: what the air gains in the loads, the coil air outlet
    // removes: m_total * cp * (T_return - T_supply) = Q1 + Q2.
    let removed = flow.pipe_flow[pipe("D5")] * cp * (th.pipe_temp[pipe("D5")] - SUPPLY_F);
    assert!(
        (removed - (Q1 + Q2)).abs() < 1e-6,
        "{removed} vs {}",
        Q1 + Q2
    );
    // And by enthalpy, through the medium.
    let h = |t: f64| Medium::Air.enthalpy_btu_lb(t).unwrap();
    let by_h = m_total * (h(th.pipe_temp[pipe("D5")]) - h(SUPPLY_F));
    assert!((by_h - (Q1 + Q2)).abs() < 1e-6);
}

#[test]
fn air_thermal_range_error_uses_the_air_range_and_words() {
    // A heating load that would take the air below -99.67 F.
    let mut net = Network::new(Medium::Air);
    net.add_component("AO", ComponentData::coil_air_outlet(-90.0))
        .add_component(
            "L1",
            ComponentData::Coil {
                load_btu_hr: 100_000.0,
                dt_f: 20.0,
                mode: CoilMode::Heating,
            },
        )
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
    let g = validate_network(&net).unwrap();
    // A mass flow far too small for the load drives the outlet far out of range.
    let flow = solve_flows(&g, &flows(&g, &[("L1", 100.0)])).unwrap();
    let err = solve_thermal(&g, &flow).unwrap_err();
    assert_eq!(err[0].code, IssueCode::TemperatureOutOfRange);
    assert!(err[0].message.starts_with("Coil L1: the air leaving it"));
    assert!(err[0].message.contains("-99.67 to 302 F range (duct D1)"));
}

// ---------------------------------------------------------------------------
// 3. Roles, messages, and the grep checks.
// ---------------------------------------------------------------------------

#[test]
fn role_helpers_cover_every_component_kind() {
    let boiler = ComponentData::Boiler {
        supply_temp_f: 180.0,
    };
    let chiller = ComponentData::Chiller {
        supply_temp_f: 44.0,
    };
    let coil = ComponentData::Coil {
        load_btu_hr: 1000.0,
        dt_f: 10.0,
        mode: CoilMode::Heating,
    };
    let rated = ComponentData::rated_coil(0, CoilMode::Cooling);
    let outlet = ComponentData::coil_air_outlet(55.0);
    let room = ComponentData::room(5000.0, 75.0, CoilMode::Heating);

    for (d, source, load, kind) in [
        (boiler, true, false, ComponentKind::Boiler),
        (chiller, true, false, ComponentKind::Chiller),
        (coil, false, true, ComponentKind::Coil),
        (rated, false, true, ComponentKind::Coil),
        (outlet, true, false, ComponentKind::Coil),
        (room, false, true, ComponentKind::Room),
    ] {
        assert_eq!(d.is_source(), source, "{d:?}");
        assert_eq!(d.is_load(), load, "{d:?}");
        assert_eq!(d.kind(), kind, "{d:?}");
        assert_ne!(source, load);
    }
    assert_eq!(coil.load_btu_hr(), Some(1000.0));
    assert_eq!(room.load_btu_hr(), Some(5000.0));
    assert_eq!(rated.load_btu_hr(), None);
    assert_eq!(boiler.load_btu_hr(), None);
    assert_eq!(boiler.source_temp_f(), Some(180.0));
    assert_eq!(outlet.source_temp_f(), Some(55.0));
    assert_eq!(room.source_temp_f(), None);
    assert_eq!(room.mode(), Some(CoilMode::Heating));
    assert_eq!(ComponentKind::Room.name(), "Room");
}

#[test]
fn new_variants_are_checked_with_the_air_range_text() {
    let mut net = Network::new(Medium::Air);
    net.add_component("AO", ComponentData::coil_air_outlet(400.0))
        .add_component("R1", ComponentData::room(-1.0, -200.0, CoilMode::Cooling));
    let issues = validate_network(&net).unwrap_err();
    let msgs: Vec<&str> = issues
        .iter()
        .filter(|i| i.code == IssueCode::InvalidParameter)
        .map(|i| i.message.as_str())
        .collect();
    assert_eq!(msgs.len(), 3, "{msgs:#?}");
    assert!(msgs[0].starts_with("Coil AO: setpoint must be a number from -99.67 to 302 F"));
    assert!(msgs[1].starts_with("Room R1: load must be a number greater than 0 BTU/hr"));
    assert!(msgs[2].starts_with("Room R1: setpoint must be a number from -99.67 to 302 F"));
}

#[test]
fn duplicate_ids_use_the_kind_and_link_words_of_the_medium() {
    let mut net = Network::new(Medium::Air);
    net.add_component("X", ComponentData::room(100.0, 70.0, CoilMode::Cooling))
        .add_junction("Y")
        .add_link("X", NetEnd::junction("Y"), NetEnd::junction("Y"));
    let issues = validate_network(&net).unwrap_err();
    let dup = issues
        .iter()
        .find(|i| i.code == IssueCode::DuplicateId)
        .unwrap();
    assert!(
        dup.message
            .starts_with("Duct X uses the id `X`, which already belongs to Room X.")
    );
}

#[test]
fn water_is_called_only_from_medium_rs() {
    // Acceptance criterion 2: outside `water.rs` itself, `water::` appears
    // only in `medium.rs` (and `air.rs` re-exports the error type).
    let src = Path::new(env!("CARGO_MANIFEST_DIR")).join("src");
    for entry in fs::read_dir(&src).unwrap() {
        let path = entry.unwrap().path();
        let name = path.file_name().unwrap().to_str().unwrap().to_owned();
        if matches!(name.as_str(), "water.rs" | "medium.rs" | "air.rs") {
            continue;
        }
        let text = fs::read_to_string(&path).unwrap();
        for (n, line) in text.lines().enumerate() {
            let code = line.trim_start();
            if code.starts_with("//") {
                continue;
            }
            assert!(
                !code.contains("water::") && !code.contains("air::"),
                "{name}:{}: property code outside medium/water/air: {line}",
                n + 1
            );
        }
    }
}

// ---------------------------------------------------------------------------
// 3. Review round 1: the load role in flow.rs, and the water part of a drawing.
// ---------------------------------------------------------------------------

/// `AO.out → R1.in`, `R1.out → AO.in`: a directed air ring with one room.
fn room_ring() -> Network {
    let mut net = Network::new(Medium::Air);
    net.add_component("AO", ComponentData::coil_air_outlet(SUPPLY_F))
        .add_component("R1", ComponentData::room(24_000.0, 75.0, CoilMode::Cooling))
        .add_link(
            "D0",
            NetEnd::port("AO", Port::Out),
            NetEnd::port("R1", Port::In),
        )
        .add_link(
            "D1",
            NetEnd::port("R1", Port::Out),
            NetEnd::port("AO", Port::In),
        );
    net
}

#[test]
fn a_room_is_a_load_for_the_flow_solver() {
    let g = validate_network(&room_ring()).unwrap();
    assert_eq!(g.loads().count(), 1);
    let m = 4994.194831;
    let flow = solve_flows(&g, &flows(&g, &[("R1", m)])).unwrap();
    for id in ["D0", "D1"] {
        let f = flow.pipe_flow[g.pipe_index(id).unwrap()];
        assert!((f - m).abs() <= 1e-12 * m, "{id}: {f}");
    }
}

#[test]
fn a_room_with_zero_flow_is_an_internal_error_naming_the_room() {
    let g = validate_network(&room_ring()).unwrap();
    let issues = solve_flows(&g, &flows(&g, &[("R1", 0.0)])).unwrap_err();
    assert!(issues.iter().all(|i| i.code == IssueCode::InternalError));
    assert!(
        issues.iter().any(|i| i.message.contains("Room R1")),
        "{issues:?}"
    );
}

fn water_only_text() -> String {
    fs::read_to_string(
        Path::new(env!("CARGO_MANIFEST_DIR")).join("../schema/examples/v3/valid/water-only.json"),
    )
    .unwrap()
}

#[test]
fn water_from_drawing_projects_the_water_part_of_a_mixed_drawing() {
    let text = water_only_text();
    let plain = fluid_engine::drawing::parse_drawing(&text).unwrap();
    let base = Network::water_from_drawing(&plain).expect("water-only drawing");
    assert_eq!(base.medium, Medium::Water);

    let mixed_text = text
        .replace(
            "\"rooms\": []",
            r#""rooms": [{"id":"R1","position":{"x":48,"y":0},"parameters":{"mode":"cooling","load_btu_hr":24000,"setpoint_f":75}}]"#,
        )
        .replace(
            "\"duct_nodes\": []",
            r#""duct_nodes": [{"id":"DJ1","position":{"x":36,"y":4}}]"#,
        )
        .replace(
            "\"ducts\": []",
            r#""ducts": [{"id":"D1","a":{"id":"C1","port":"out"},"b":{"id":"DJ1"},"route":[{"x":26,"y":4},{"x":36,"y":4}]}]"#,
        );
    let mixed = fluid_engine::drawing::parse_drawing(&mixed_text).unwrap();
    assert!(!mixed.rooms.is_empty() && !mixed.duct_nodes.is_empty() && !mixed.ducts.is_empty());
    assert_eq!(Network::water_from_drawing(&mixed), Some(base));
}

#[test]
fn water_from_drawing_is_none_for_an_air_side_coil() {
    let text = fs::read_to_string(
        Path::new(env!("CARGO_MANIFEST_DIR")).join("../schema/examples/v3/valid/rc-s.json"),
    )
    .unwrap();
    let d = fluid_engine::drawing::parse_drawing(&text).unwrap();
    assert!(Network::water_from_drawing(&d).is_none());
}
