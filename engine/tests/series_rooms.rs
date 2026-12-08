//! V2.1-T15 tests: rooms in series (transfer air) and the room airflow modes
//! (`docs/PLAN.md` section 67; SPEC R19.3, R21.2–R21.6, V2.1-10).
//!
//! - AC1: the reference cases RC-V1 … RC-V15 of 67.6, from the fixtures in
//!   `schema/examples/v3/{valid,engine-invalid}/` and from in-memory edits of
//!   them, against `docs/reference/series_rooms_ref.out.txt` (1e-6 relative)
//!   and with the exact messages.
//! - AC2: the boundaries (0.5 CFM match, 0.5 F warning).
//! - AC3: seeds, lead-ins, Transfer rooms, three rooms in one stream.
//! - AC4: defaults and inputs.
//! - AC5: the contract (result schema, enums).
//! - AC6: one implementation; water untouched.
//! - AC7: order independence.
//!
//! Everything goes through the public engine API (`system::solve_air`,
//! `calculate_json`).

use std::fs;
use std::path::{Path, PathBuf};

use fluid_engine::calculate_json;
use fluid_engine::drawing::{AirflowMode, Drawing, parse_drawing};
use fluid_engine::result::{
    CalculationResult, Issue, IssueCode, ObjectResult, RoomResult, Severity, Status,
};
use fluid_engine::system::{self, AirSolution};
use serde_json::{Value, json};

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

fn examples() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../schema/examples/v3")
}

fn schema_dir() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../schema")
}

fn fixture(dir: &str, name: &str) -> Value {
    let path = examples().join(dir).join(name);
    serde_json::from_str(&fs::read_to_string(&path).unwrap_or_else(|e| panic!("{name}: {e}")))
        .unwrap()
}

fn drawing(v: &Value) -> Drawing {
    parse_drawing(&v.to_string()).unwrap_or_else(|i| panic!("{}", i.message))
}

fn solve_value(v: &Value) -> Result<AirSolution, Vec<Issue>> {
    system::solve_air(&drawing(v))
}

fn solved(v: &Value) -> AirSolution {
    solve_value(v).unwrap_or_else(|e| panic!("{e:#?}"))
}

fn errors_of(v: &Value) -> Vec<Issue> {
    let errors = solve_value(v).expect_err("expected air errors");
    // `calculate_json` reports the same issues, `invalid`, no numbers.
    let r = calculate_json(&v.to_string());
    assert_eq!((r.status, r.version), (Status::Invalid, 3));
    assert!(r.results.is_empty());
    assert_eq!(r.errors, errors);
    errors
}

fn valid(name: &str) -> Value {
    fixture("valid", name)
}

fn engine_invalid(name: &str) -> Value {
    fixture("engine-invalid", name)
}

fn set_param(v: &mut Value, room: &str, key: &str, value: Value) {
    let rooms = v["rooms"].as_array_mut().unwrap();
    let r = rooms.iter_mut().find(|r| r["id"] == room).unwrap();
    r["parameters"][key] = value;
}

fn remove_param(v: &mut Value, room: &str, key: &str) {
    let rooms = v["rooms"].as_array_mut().unwrap();
    let r = rooms.iter_mut().find(|r| r["id"] == room).unwrap();
    r["parameters"].as_object_mut().unwrap().remove(key);
}

#[track_caller]
fn near(got: f64, want: f64, rel: f64) {
    assert!(
        (got - want).abs() <= rel * want.abs().max(1e-300),
        "got {got}, want {want} (relative tolerance {rel})"
    );
}

#[track_caller]
fn near_abs(got: f64, want: f64, abs: f64) {
    assert!((got - want).abs() <= abs, "got {got}, want {want} (±{abs})");
}

fn room(s: &AirSolution, id: &str) -> RoomResult {
    match &s.results[id] {
        ObjectResult::Room(r) => r.clone(),
        other => panic!("{id}: {other:?}"),
    }
}

fn duct(s: &AirSolution, id: &str) -> (f64, f64, f64) {
    match &s.results[id] {
        ObjectResult::Duct(d) => (d.mass_flow_lb_hr, d.cfm, d.temp_f),
        other => panic!("{id}: {other:?}"),
    }
}

#[track_caller]
fn assert_issue(
    i: &Issue,
    code: IssueCode,
    object: &str,
    field: Option<&str>,
    related: &[&str],
    message: &str,
) {
    assert_eq!(i.code, code, "{i:?}");
    assert_eq!(i.object_id.as_deref(), Some(object), "{i:?}");
    assert_eq!(i.field.as_deref(), field, "{i:?}");
    assert_eq!(i.related_ids, related, "{i:?}");
    assert_eq!(i.message, message, "{i:?}");
}

/// The expectation of the Calculated governor R1 against its follower R2.
const R1_CALCULATED_VS_R2: &str = "Room R1: it sets the air of its duct stream to 5875.5 lb/hr, \
    but Room R2 in series with it needs a different flow (transfer air). Flows in series must \
    match: set that room to Transfer, or to User airflow with the flow this room sets, or give \
    the difference another path, such as a bypass duct.";

const TRANSFER_UNDETERMINED: &str = "it is in Transfer mode, so it takes the air of its duct \
    stream, but no room in Calculated or User airflow mode sets the flow of that stream. Set \
    this room, or another room in series with it, to Calculated or User airflow.";

const CP: f64 = 0.240278972;

// ---------------------------------------------------------------------------
// AC1: the valid reference cases
// ---------------------------------------------------------------------------

#[test]
fn rc_v1_a_matching_series_pair_calculates_with_no_warning() {
    let s = solved(&valid("rc-v1-series-pair.json"));
    assert!(s.warnings.is_empty(), "{:?}", s.warnings);
    let m = 5875.523331;
    let (r1, r2) = (room(&s, "R1"), room(&s, "R2"));
    near(r1.mass_flow_lb_hr, m, 1e-6);
    near(r2.mass_flow_lb_hr, m, 1e-6);
    near(r1.cfm, 1270.62467, 1e-6);
    near(r2.cfm, 1312.594514, 1e-6);
    near(r1.supply_temp_f, 55.0, 1e-9);
    near(r2.supply_temp_f, 72.0, 1e-9);
    near(r1.return_temp_f, 72.0, 1e-9);
    // R2 is a User airflow room: its return air is the resulting room
    // temperature, 72 + 4000 / (m cp).
    near(r2.return_temp_f, 74.83333333, 1e-6);
    near(r2.return_temp_f, 72.0 + 4000.0 / (m * CP), 1e-6);
    assert_eq!(r1.airflow_mode, AirflowMode::Calculated);
    assert_eq!(r2.airflow_mode, AirflowMode::User);
    let c = &s.coils["C1"];
    near(c.entering_air_temp_f, 74.83333333, 1e-6);
    near(c.load_btu_hr, 28000.0, 1e-6);
    near(c.air_mass_flow_lb_hr, m, 1e-6);
    for id in ["D1", "D2", "D3"] {
        near(duct(&s, id).0, m, 1e-6);
    }
    near(duct(&s, "D1").1, 1270.62467, 1e-6);
    near(duct(&s, "D2").1, 1312.594514, 1e-6);
    near(duct(&s, "D3").1, 1319.589488, 1e-6);
}

#[test]
fn rc_v2_two_calculated_rooms_with_different_flows_name_the_conflict() {
    let errors = errors_of(&engine_invalid("rc-v2-series-calculated-mismatch.json"));
    assert_eq!(errors.len(), 2, "{errors:#?}");
    assert_issue(
        &errors[0],
        IssueCode::FlowConflict,
        "R1",
        Some("parameters.airflow_mode"),
        &["R2"],
        R1_CALCULATED_VS_R2,
    );
    assert_issue(
        &errors[1],
        IssueCode::FlowConflict,
        "R2",
        Some("parameters.airflow_mode"),
        &["R1"],
        "Room R2: it is in series with Room R1 (transfer air), so both carry the same air. \
         Room R1 sets 5875.5 lb/hr, which is 1312.6 CFM at this room's 72.0 F supply air, but \
         this room needs 5549.1 lb/hr to hold its 75.0 F setpoint. Flows in series must match: \
         set this room to Transfer, or to User airflow at 1312.6 CFM, or give the difference \
         another path, such as a bypass duct.",
    );
}

const R2_USER_1250: &str = "Room R2: it is in series with Room R1 (transfer air), so both carry \
    the same air. Room R1 sets 5875.5 lb/hr, which is 1312.6 CFM at this room's 72.0 F supply \
    air, but this room's airflow of 1250.0 CFM is 5595.3 lb/hr. Flows in series must match: \
    set this room's airflow to 1312.6 CFM, set it to Transfer, or give the difference another \
    path, such as a bypass duct.";

#[test]
fn rc_v3_a_user_airflow_mismatch_names_the_matching_airflow() {
    let errors = errors_of(&engine_invalid("rc-v3-series-user-mismatch.json"));
    assert_eq!(errors.len(), 2, "{errors:#?}");
    assert_issue(
        &errors[0],
        IssueCode::FlowConflict,
        "R1",
        Some("parameters.airflow_mode"),
        &["R2"],
        R1_CALCULATED_VS_R2,
    );
    assert_issue(
        &errors[1],
        IssueCode::FlowConflict,
        "R2",
        Some("parameters.airflow_cfm"),
        &["R1"],
        R2_USER_1250,
    );
}

#[test]
fn rc_v3_the_half_cfm_boundary_either_side_of_the_stream_flow() {
    // V_s = 1312.594514 CFM at R2's 72 F supply.
    for (cfm, matches) in [
        (1312.10, true),
        (1313.08, true),
        (1312.08, false),
        (1313.10, false),
    ] {
        let mut v = engine_invalid("rc-v3-series-user-mismatch.json");
        set_param(&mut v, "R2", "airflow_cfm", json!(cfm));
        let result = solve_value(&v);
        if matches {
            let s = result.unwrap_or_else(|e| panic!("{cfm}: {e:#?}"));
            // The stream carries the governor's flow, whatever was typed.
            near(room(&s, "R2").cfm, 1312.594514, 1e-6);
        } else {
            let errors = result.expect_err(&format!("{cfm}"));
            assert_eq!(errors.len(), 2, "{cfm}: {errors:#?}");
            assert!(errors.iter().all(|e| e.code == IssueCode::FlowConflict));
        }
    }
}

#[test]
fn rc_v4_a_user_airflow_room_that_misses_its_setpoint_gets_the_warning() {
    let s = solved(&valid("rc-v4-setpoint-miss.json"));
    let r2 = room(&s, "R2");
    near(r2.return_temp_f, 76.32083333, 1e-6);
    near(r2.return_temp_f, 72.0 + 6100.0 * 17.0 / 24000.0, 1e-6);
    near(s.coils["C1"].load_btu_hr, 30100.0, 1e-6);
    assert_eq!(s.warnings.len(), 1, "{:?}", s.warnings);
    assert_issue(
        &s.warnings[0],
        IssueCode::RoomSetpointMissed,
        "R2",
        Some("parameters.airflow_cfm"),
        &[],
        "Room R2: with its airflow of 1313.0 CFM it reaches 76.3 F, not its 75.0 F setpoint. \
         To reach the setpoint, raise its airflow or lower the supply air temperature.",
    );
    assert_eq!(s.warnings[0].code.severity(), Severity::Warning);
}

#[test]
fn rc_v4_the_half_degree_threshold() {
    for (load, warned, ret) in [(4927.0, false, 75.48995833), (4955.0, true, 75.50979167)] {
        let mut v = valid("rc-v4-setpoint-miss.json");
        set_param(&mut v, "R2", "load_btu_hr", json!(load));
        let s = solved(&v);
        near(room(&s, "R2").return_temp_f, ret, 1e-6);
        assert_eq!(s.warnings.len(), usize::from(warned), "{load}");
    }
}

#[test]
fn rc_v5_a_user_airflow_room_in_a_parallel_branch_sets_its_own_flow() {
    let s = solved(&valid("rc-v5-parallel-user.json"));
    assert!(s.warnings.is_empty(), "{:?}", s.warnings);
    let (r1, r2) = (room(&s, "R1"), room(&s, "R2"));
    near(r1.mass_flow_lb_hr, 4994.194831, 1e-6);
    near(r2.mass_flow_lb_hr, 3005.679218, 1e-6);
    // A User airflow governor: its result cfm is its airflow, at 1e-9.
    near(r2.cfm, 650.0, 1e-9);
    near(r2.return_temp_f, 71.61586107, 1e-6);
    assert_eq!(r2.airflow_mode, AirflowMode::User);
    let c = &s.coils["C1"];
    near(c.air_mass_flow_lb_hr, 7999.874049, 1e-6);
    near(c.entering_air_temp_f, 73.72852548, 1e-6);
    near(c.load_btu_hr, 36000.0, 1e-6);
    near(c.air_cfm, 1792.985735, 1e-6);
}

#[test]
fn rc_v5_at_600_cfm_the_room_misses_by_a_degree_and_warns() {
    let mut v = valid("rc-v5-parallel-user.json");
    set_param(&mut v, "R2", "airflow_cfm", json!(600));
    let s = solved(&v);
    near(room(&s, "R2").return_temp_f, 73.00051616, 1e-6);
    assert_eq!(s.warnings.len(), 1, "{:?}", s.warnings);
    assert_issue(
        &s.warnings[0],
        IssueCode::RoomSetpointMissed,
        "R2",
        Some("parameters.airflow_cfm"),
        &[],
        "Room R2: with its airflow of 600.0 CFM it reaches 73.0 F, not its 72.0 F setpoint. \
         To reach the setpoint, raise its airflow or lower the supply air temperature.",
    );
}

#[test]
fn rc_v6_a_user_airflow_governor_with_a_calculated_follower() {
    let mut v = engine_invalid("rc-v2-series-calculated-mismatch.json");
    set_param(&mut v, "R1", "airflow_mode", json!("user"));
    set_param(&mut v, "R1", "airflow_cfm", json!(1300));
    let errors = errors_of(&v);
    assert_eq!(errors.len(), 2, "{errors:#?}");
    assert_issue(
        &errors[0],
        IssueCode::FlowConflict,
        "R1",
        Some("parameters.airflow_cfm"),
        &["R2"],
        "Room R1: it sets the air of its duct stream to 6011.4 lb/hr, but Room R2 in series \
         with it needs a different flow (transfer air). Flows in series must match: change \
         this room's airflow, set that room to Transfer, or give the difference another path, \
         such as a bypass duct.",
    );
    assert_issue(
        &errors[1],
        IssueCode::FlowConflict,
        "R2",
        Some("parameters.airflow_mode"),
        &["R1"],
        "Room R2: it is in series with Room R1 (transfer air), so both carry the same air. \
         Room R1 sets 6011.4 lb/hr, which is 1342.0 CFM at this room's 71.6 F supply air, but \
         this room needs 4919.2 lb/hr to hold its 75.0 F setpoint. Flows in series must match: \
         set this room to Transfer, or to User airflow at 1342.0 CFM, change the airflow of \
         Room R1, or give the difference another path, such as a bypass duct.",
    );
}

#[test]
fn rc_v7_a_calculated_follower_on_the_wrong_side_gets_the_series_wording() {
    let mut v = engine_invalid("rc-v2-series-calculated-mismatch.json");
    set_param(&mut v, "R1", "setpoint_f", json!(75));
    set_param(&mut v, "R2", "load_btu_hr", json!(12000));
    set_param(&mut v, "R2", "setpoint_f", json!(72));
    let errors = errors_of(&v);
    assert_eq!(errors.len(), 1, "{errors:#?}");
    assert_issue(
        &errors[0],
        IssueCode::SetpointWrongSide,
        "R2",
        Some("parameters.setpoint_f"),
        &[],
        "Room R2: it is set to cooling at 72.0 F, but the supply air reaching it is 75.0 F, \
         which is warmer than the room. Its supply air is the return air of Room R1 (rooms in \
         series), so set this room to Transfer or User airflow, or change the setpoints.",
    );
}

#[test]
fn rc_v7_the_too_close_form_names_the_room_before_it() {
    // R2's setpoint is 0.05 F from R1's 72 F return air.
    let mut v = engine_invalid("rc-v2-series-calculated-mismatch.json");
    set_param(&mut v, "R2", "setpoint_f", json!(72.05));
    let errors = errors_of(&v);
    assert_eq!(errors.len(), 1, "{errors:#?}");
    assert_issue(
        &errors[0],
        IssueCode::RoomDtTooSmall,
        "R2",
        Some("parameters.setpoint_f"),
        &[],
        "Room R2: its setpoint of 72.05 F is within 0.1 F of the supply air reaching it \
         (72.00 F), so it would need an enormous air flow. Its supply air is the return air of \
         Room R1 (rooms in series), so set this room to Transfer or User airflow, or move the \
         two room setpoints at least 0.1 F apart.",
    );
}

#[test]
fn rc_v8_two_calculated_rooms_that_match_at_their_real_inlets_calculate() {
    let s = solved(&valid("rc-v8-series-calculated-match.json"));
    assert!(s.warnings.is_empty());
    let (r1, r2) = (room(&s, "R1"), room(&s, "R2"));
    near(r1.mass_flow_lb_hr, 4161.829026, 1e-6);
    near(r2.mass_flow_lb_hr, 4161.829026, 1e-6);
    near_abs(r1.return_temp_f, 72.0, 1e-9);
    near_abs(r2.return_temp_f, 75.0, 1e-9);
    near(s.coils["C1"].load_btu_hr, 20000.0, 1e-6);
}

#[test]
fn rc_v9_a_transfer_room_after_the_governor_takes_its_flow() {
    let s = solved(&valid("rc-v9-series-transfer.json"));
    assert!(s.warnings.is_empty(), "{:?}", s.warnings);
    let (r1, r2) = (room(&s, "R1"), room(&s, "R2"));
    near(r1.mass_flow_lb_hr, 5875.523331, 1e-6);
    near(r2.mass_flow_lb_hr, 5875.523331, 1e-6);
    // The result cfm of a Transfer room is its stream's flow at its supply
    // temperature.
    near(r2.cfm, 1312.594514, 1e-6);
    near(r2.return_temp_f, 74.83333333, 1e-6);
    assert_eq!(r2.airflow_mode, AirflowMode::Transfer);
    near(s.coils["C1"].load_btu_hr, 28000.0, 1e-6);
}

#[test]
fn rc_v9_the_warning_controls() {
    let mut v = valid("rc-v9-series-transfer.json");
    set_param(&mut v, "R2", "load_btu_hr", json!(6100));
    let s = solved(&v);
    near(room(&s, "R2").return_temp_f, 76.32083333, 1e-6);
    assert_eq!(s.warnings.len(), 1, "{:?}", s.warnings);
    assert_issue(
        &s.warnings[0],
        IssueCode::RoomSetpointMissed,
        "R2",
        Some("parameters.airflow_mode"),
        &[],
        "Room R2: in Transfer mode it takes 1312.6 CFM from its duct stream and reaches \
         76.3 F, not its 75.0 F setpoint. To reach the setpoint, raise the airflow of its \
         duct stream or lower the supply air temperature.",
    );
    for (load, warned) in [(4927.0, false), (4955.0, true)] {
        set_param(&mut v, "R2", "load_btu_hr", json!(load));
        assert_eq!(
            solved(&v).warnings.len(),
            usize::from(warned),
            "load {load}"
        );
    }
}

#[test]
fn the_warning_text_for_the_other_directions() {
    // Cooling, supply already at or above the setpoint: the supply air fix.
    let mut v = valid("rc-v9-series-transfer.json");
    set_param(&mut v, "R2", "setpoint_f", json!(70));
    let s = solved(&v);
    assert_eq!(s.warnings.len(), 1);
    assert_eq!(
        s.warnings[0].message,
        "Room R2: in Transfer mode it takes 1312.6 CFM from its duct stream and reaches \
         74.8 F, not its 70.0 F setpoint. The supply air reaching it is already 72.0 F, so \
         lower the supply air temperature below the setpoint."
    );
    // Cooling, resulting temperature below the setpoint.
    let mut v = valid("rc-v1-series-pair.json");
    set_param(&mut v, "R2", "load_btu_hr", json!(1000));
    let s = solved(&v);
    assert_eq!(s.warnings.len(), 1);
    assert_eq!(
        s.warnings[0].message,
        "Room R2: with its airflow of 1313.0 CFM it reaches 72.7 F, not its 75.0 F setpoint. \
         To reach the setpoint, lower its airflow or raise the supply air temperature."
    );
}

#[test]
fn rc_v10_a_transfer_room_before_a_calculated_governor_is_solved_in_closed_form() {
    let v = valid("rc-v10-transfer-lead-in.json");
    // The lead-in has a factor of 6, so plain substitution would diverge; the
    // closed form is converged on the first pass, so two iterations suffice.
    let s = system::solve_air_with_max_iter(&drawing(&v), 2).unwrap_or_else(|e| panic!("{e:#?}"));
    assert!(s.warnings.is_empty(), "{:?}", s.warnings);
    let m = 5826.560636;
    let (r1, r2) = (room(&s, "R1"), room(&s, "R2"));
    near(r1.mass_flow_lb_hr, m, 1e-6);
    near(r2.mass_flow_lb_hr, m, 1e-6);
    near(m, 28000.0 / (CP * 20.0), 1e-6);
    near(r1.cfm, 1260.036131, 1e-6);
    near(r1.return_temp_f, 72.14285714, 1e-6);
    near(r2.supply_temp_f, 72.14285714, 1e-6);
    near(r2.cfm, 1302.005975, 1e-6);
    near_abs(r2.return_temp_f, 75.0, 1e-9);
    assert_eq!(r1.airflow_mode, AirflowMode::Transfer);
    near(s.coils["C1"].load_btu_hr, 28000.0, 1e-6);
    near(duct(&s, "D3").1, 1309.000949, 1e-6);
    for id in ["D1", "D2", "D3"] {
        near(duct(&s, id).0, m, 1e-6);
    }
}

#[test]
fn rc_v11_a_lead_in_that_cannot_reach_the_setpoint() {
    let errors = errors_of(&engine_invalid("rc-v11-transfer-lead-in-wrong-side.json"));
    assert_eq!(errors.len(), 1, "{errors:#?}");
    assert_issue(
        &errors[0],
        IssueCode::SetpointWrongSide,
        "R2",
        Some("parameters.setpoint_f"),
        &["R1"],
        "Room R2: it is set to cooling at 75.0 F, but no airflow can bring it there. The air \
         is 55.0 F before Room R1 (Transfer, upstream of it), and together with this room they \
         cool the air by a net 6000 BTU/hr. Set this room to User airflow, or change the \
         loads or setpoints.",
    );
}

#[test]
fn rc_v12_every_room_of_a_stream_in_transfer_mode_is_an_error_on_each_room() {
    let errors = errors_of(&engine_invalid("rc-v12-all-transfer-ring.json"));
    // Exactly two errors, and no duct and no coil issue.
    assert_eq!(errors.len(), 2, "{errors:#?}");
    for (e, id) in errors.iter().zip(["R1", "R2"]) {
        assert_issue(
            e,
            IssueCode::FlowUndetermined,
            id,
            Some("parameters.airflow_mode"),
            &["D1", "D2", "D3"],
            &format!("Room {id}: {TRANSFER_UNDETERMINED}"),
        );
    }
}

#[test]
fn rc_v13_a_transfer_room_on_the_common_return_takes_the_balance_flow() {
    let s = solved(&valid("rc-v13-transfer-return-main.json"));
    assert!(s.warnings.is_empty(), "{:?}", s.warnings);
    near(room(&s, "R1").mass_flow_lb_hr, 4994.194831, 1e-6);
    near(room(&s, "R2").mass_flow_lb_hr, 2937.761665, 1e-6);
    let r3 = room(&s, "R3");
    near(r3.mass_flow_lb_hr, 7931.956496, 1e-6);
    near(r3.supply_temp_f, 73.88888889, 1e-6);
    near(r3.cfm, 1778.29807, 1e-6);
    near(r3.return_temp_f, 77.03703704, 1e-6);
    assert_eq!(r3.airflow_mode, AirflowMode::Transfer);
    let c = &s.coils["C1"];
    near(c.entering_air_temp_f, 77.03703704, 1e-6);
    near(c.load_btu_hr, 42000.0, 1e-6);
    near(c.air_cfm, 1788.790531, 1e-6);
}

#[test]
fn rc_v14_a_transfer_room_alone_in_a_branch_is_one_error_and_no_cascade() {
    let errors = errors_of(&engine_invalid("rc-v14-transfer-branch.json"));
    assert_eq!(errors.len(), 1, "{errors:#?}");
    assert_issue(
        &errors[0],
        IssueCode::FlowUndetermined,
        "R2",
        Some("parameters.airflow_mode"),
        &["D3", "D5"],
        &format!("Room R2: {TRANSFER_UNDETERMINED}"),
    );
    // Nothing on the coil stream (D1, D6) or the coil.
    assert!(
        errors
            .iter()
            .all(|e| !matches!(e.object_id.as_deref(), Some("D1" | "D6" | "C1")))
    );
}

#[test]
fn rc_v15_a_transfer_room_before_a_user_airflow_governor_converges() {
    let mut v = valid("rc-v10-transfer-lead-in.json");
    set_param(&mut v, "R2", "airflow_mode", json!("user"));
    set_param(&mut v, "R2", "airflow_cfm", json!(1300));
    // The default iteration limit.
    let s = solved(&v);
    assert!(s.warnings.is_empty(), "{:?}", s.warnings);
    let (r1, r2) = (room(&s, "R1"), room(&s, "R2"));
    near(r1.mass_flow_lb_hr, 5817.284765, 1e-6);
    near(r2.mass_flow_lb_hr, 5817.284765, 1e-6);
    near(r2.supply_temp_f, 72.17019205, 1e-6);
    near(r2.cfm, 1300.0, 1e-9);
    near(r2.return_temp_f, 75.03189072, 1e-6);
    near(r1.return_temp_f, 72.17019205, 1e-6);
    near(s.coils["C1"].load_btu_hr, 28000.0, 1e-6);
}

// ---------------------------------------------------------------------------
// AC3: seeds, lead-ins, three rooms in one stream
// ---------------------------------------------------------------------------

#[test]
fn rc_v8_calculates_although_the_seeded_demand_is_far_from_the_stream_flow() {
    // At the 55 F coil setpoint R2 would need 624.27 lb/hr against 4161.83; the
    // follower is never judged at the seed (L37).
    let mut v = valid("rc-v8-series-calculated-match.json");
    let s = solved(&v);
    near(room(&s, "R2").mass_flow_lb_hr, 4161.829026, 1e-6);
    near(3000.0 / (CP * (75.0 - 55.0)), 624.2743539, 1e-6);
    // A match within round-off needs no tolerance: a tiny load change that
    // moves R2's demand by under 0.5 CFM still matches.
    set_param(&mut v, "R2", "load_btu_hr", json!(3001));
    assert!(solve_value(&v).is_ok());
}

/// The ring of RC-V1 with a third room R3 after R2 (D3 R2 → R3, D4 R3 → C1).
fn three_rooms(r2: (&str, Option<f64>), r3: (&str, Option<f64>)) -> Value {
    let mut v = valid("rc-v1-series-pair.json");
    let mut rooms = v["rooms"].as_array().unwrap().clone();
    let mut r3_room = rooms[1].clone();
    r3_room["id"] = json!("R3");
    r3_room["position"] = json!({"x": 68, "y": 4});
    r3_room["parameters"] = json!({"mode": "cooling", "load_btu_hr": 2000, "setpoint_f": 76});
    rooms.push(r3_room);
    v["rooms"] = json!(rooms);
    let mut ducts = v["ducts"].as_array().unwrap().clone();
    for d in &mut ducts {
        if d["id"] == "D3" {
            d["b"] = json!({"id": "R3", "port": "in"});
            d["route"] = json!([{"x": 60, "y": 4}, {"x": 66, "y": 4}]);
        }
    }
    ducts.push(json!({"id": "D4", "a": {"id": "R3", "port": "out"},
        "b": {"id": "C1", "port": "in"},
        "route": [{"x": 70, "y": 4}, {"x": 22, "y": 4}]}));
    v["ducts"] = json!(ducts);
    for (id, (mode, cfm)) in [("R2", r2), ("R3", r3)] {
        set_param(&mut v, id, "airflow_mode", json!(mode));
        match cfm {
            Some(c) => set_param(&mut v, id, "airflow_cfm", json!(c)),
            None => remove_param(&mut v, id, "airflow_cfm"),
        }
    }
    v
}

#[test]
fn three_rooms_in_one_stream_name_only_the_rooms_that_do_not_match() {
    // R2 matches (1313 CFM at 72 F is 0.4 CFM away); R3's 1000 CFM does not.
    let v = three_rooms(("user", Some(1313.0)), ("user", Some(1000.0)));
    let errors = errors_of(&v);
    assert_eq!(errors.len(), 2, "{errors:#?}");
    assert_eq!(errors[0].object_id.as_deref(), Some("R1"));
    assert_eq!(errors[0].related_ids, ["R3"]);
    assert_eq!(
        errors[0].message,
        "Room R1: it sets the air of its duct stream to 5875.5 lb/hr, but Room R3 in series \
         with it needs a different flow (transfer air). Flows in series must match: set that \
         room to Transfer, or to User airflow with the flow this room sets, or give the \
         difference another path, such as a bypass duct."
    );
    assert_eq!(errors[1].object_id.as_deref(), Some("R3"));
    assert_eq!(errors[1].related_ids, ["R1"]);
    assert_eq!(errors[1].code, IssueCode::FlowConflict);
    assert_eq!(errors[1].field.as_deref(), Some("parameters.airflow_cfm"));
    assert!(
        errors.iter().all(|e| e.object_id.as_deref() != Some("R2")),
        "{errors:#?}"
    );

    // R3 set to Transfer: the same drawing calculates.
    let v = three_rooms(("user", Some(1313.0)), ("transfer", None));
    let s = solved(&v);
    near(room(&s, "R3").mass_flow_lb_hr, 5875.523331, 1e-6);
    assert_eq!(room(&s, "R3").airflow_mode, AirflowMode::Transfer);

    // R2 set to Transfer: errors stay on R1 and R3 only.
    let v = three_rooms(("transfer", None), ("user", Some(1000.0)));
    let errors = errors_of(&v);
    assert_eq!(errors.len(), 2, "{errors:#?}");
    assert_eq!(errors[0].object_id.as_deref(), Some("R1"));
    assert_eq!(errors[0].related_ids, ["R3"]);
    assert_eq!(errors[1].object_id.as_deref(), Some("R3"));
}

#[test]
fn two_followers_that_do_not_match_are_named_in_flow_order() {
    let v = three_rooms(("user", Some(1000.0)), ("user", Some(1000.0)));
    let errors = errors_of(&v);
    assert_eq!(errors.len(), 3, "{errors:#?}");
    assert_eq!(errors[0].object_id.as_deref(), Some("R1"));
    assert_eq!(errors[0].related_ids, ["R2", "R3"]);
    assert!(
        errors[0]
            .message
            .contains("but Rooms R2 and R3 in series with it need a different flow"),
        "{}",
        errors[0].message
    );
    assert!(
        errors[0].message.contains("set those rooms to Transfer"),
        "{}",
        errors[0].message
    );
    assert_eq!(errors[1].object_id.as_deref(), Some("R2"));
    assert_eq!(errors[2].object_id.as_deref(), Some("R3"));
}

#[test]
fn a_lead_in_whose_net_load_is_zero_is_a_setpoint_wrong_side() {
    let mut v = valid("rc-v10-transfer-lead-in.json");
    set_param(&mut v, "R1", "mode", json!("heating"));
    set_param(&mut v, "R1", "load_btu_hr", json!(4000));
    set_param(&mut v, "R1", "setpoint_f", json!(70));
    let errors = errors_of(&v);
    assert_eq!(errors.len(), 1, "{errors:#?}");
    assert_issue(
        &errors[0],
        IssueCode::SetpointWrongSide,
        "R2",
        Some("parameters.setpoint_f"),
        &["R1"],
        "Room R2: it is set to cooling at 75.0 F, but no airflow can bring it there. The air \
         is 55.0 F before Room R1 (Transfer, upstream of it), and together with this room they \
         neither warm nor cool the air. Set this room to User airflow, or change the loads or \
         setpoints.",
    );
}

#[test]
fn a_lead_in_setpoint_within_a_tenth_of_a_degree_is_room_dt_too_small() {
    let mut v = valid("rc-v10-transfer-lead-in.json");
    set_param(&mut v, "R2", "setpoint_f", json!(55.05));
    let errors = errors_of(&v);
    assert_eq!(errors.len(), 1, "{errors:#?}");
    assert_issue(
        &errors[0],
        IssueCode::RoomDtTooSmall,
        "R2",
        Some("parameters.setpoint_f"),
        &["R1"],
        "Room R2: its setpoint of 55.05 F is within 0.1 F of the 55.00 F air before Room R1 \
         (Transfer, upstream of it), so it would need an enormous air flow. Move the room \
         setpoint or that air temperature at least 0.1 F apart, or set this room to User \
         airflow.",
    );
}

#[test]
fn a_lead_in_with_two_transfer_rooms_names_both() {
    let mut v = three_rooms(("transfer", None), ("transfer", None));
    // R1 Transfer, R2 Transfer, R3 Calculated governor with a two-room lead-in.
    set_param(&mut v, "R1", "airflow_mode", json!("transfer"));
    set_param(&mut v, "R3", "airflow_mode", json!("calculated"));
    set_param(&mut v, "R3", "setpoint_f", json!(75));
    remove_param(&mut v, "R2", "airflow_cfm");
    let s = solved(&v);
    // q_net = 24000 + 4000 + 2000 = 30000 over (75 − 55) F.
    near(room(&s, "R3").mass_flow_lb_hr, 30000.0 / (CP * 20.0), 1e-6);
    near_abs(room(&s, "R3").return_temp_f, 75.0, 1e-9);
    // Make the lead-in cancel to exactly zero and read the wording.
    set_param(&mut v, "R1", "mode", json!("heating"));
    set_param(&mut v, "R1", "load_btu_hr", json!(6000));
    set_param(&mut v, "R1", "setpoint_f", json!(60));
    let errors = errors_of(&v);
    assert_eq!(errors.len(), 1, "{errors:#?}");
    assert_eq!(errors[0].related_ids, ["R1", "R2"]);
    assert!(
        errors[0]
            .message
            .contains("before Rooms R1 and R2 (Transfer, upstream of it)"),
        "{}",
        errors[0].message
    );
}

// ---------------------------------------------------------------------------
// AC4: defaults and inputs
// ---------------------------------------------------------------------------

#[test]
fn an_explicit_calculated_mode_or_an_ignored_airflow_changes_no_result() {
    for name in ["rc-r1.json", "rc-r2.json", "rc-n.json", "rc-s.json"] {
        let base = valid(name);
        let want = solved(&base);
        // `airflow_mode: "calculated"` on every room.
        let mut v = base.clone();
        for r in v["rooms"].as_array_mut().unwrap() {
            r["parameters"]["airflow_mode"] = json!("calculated");
        }
        let got = solved(&v);
        assert_eq!(got, want, "{name}: explicit calculated");
        // An `airflow_cfm` on a Calculated room is ignored.
        let mut v = base.clone();
        for r in v["rooms"].as_array_mut().unwrap() {
            r["parameters"]["airflow_cfm"] = json!(500);
        }
        let got = solved(&v);
        assert_eq!(got, want, "{name}: ignored airflow_cfm");
    }
}

#[test]
fn an_airflow_on_a_transfer_room_is_ignored() {
    let base = valid("rc-v9-series-transfer.json");
    let want = solved(&base);
    let mut v = base;
    set_param(&mut v, "R2", "airflow_cfm", json!(500));
    assert_eq!(solved(&v), want);
}

#[test]
fn user_mode_without_an_airflow_is_an_invalid_parameter() {
    let errors = errors_of(&engine_invalid("room-user-airflow-missing.json"));
    assert_eq!(errors.len(), 1, "{errors:#?}");
    assert_issue(
        &errors[0],
        IssueCode::InvalidParameter,
        "R2",
        Some("parameters.airflow_cfm"),
        &[],
        "Room R2: it is set to User airflow but has no airflow. Enter its airflow, or set it \
         to Calculated or Transfer.",
    );
}

#[test]
fn a_zero_or_negative_airflow_is_an_invalid_parameter_in_any_mode() {
    for mode in ["user", "calculated", "transfer"] {
        for (cfm, shown) in [(json!(0), "0"), (json!(-5), "-5")] {
            let mut v = valid("rc-v9-series-transfer.json");
            set_param(&mut v, "R2", "airflow_mode", json!(mode));
            set_param(&mut v, "R2", "airflow_cfm", cfm.clone());
            // The engine parses the value (the schema refuses it) and reports it.
            let r = calculate_json(&v.to_string());
            assert_eq!(r.status, Status::Invalid, "{mode} {cfm}");
            assert_eq!(r.errors.len(), 1, "{mode} {cfm}: {:#?}", r.errors);
            assert_issue(
                &r.errors[0],
                IssueCode::InvalidParameter,
                "R2",
                Some("parameters.airflow_cfm"),
                &[],
                &format!(
                    "Room R2: airflow must be a number greater than 0 CFM (got {shown}). \
                     Enter a positive airflow."
                ),
            );
        }
    }
}

#[test]
fn the_new_fixtures_validate_as_the_contract_says() {
    let request = jsonschema::draft202012::new(&read(
        &schema_dir().join("system-description.v3.schema.json"),
    ))
    .unwrap();
    for dir in ["valid", "engine-invalid"] {
        for entry in fs::read_dir(examples().join(dir)).unwrap() {
            let path = entry.unwrap().path();
            let name = path.file_name().unwrap().to_str().unwrap().to_owned();
            if name.starts_with("rc-v") || name.starts_with("room-user-airflow") {
                let v = read(&path);
                assert!(request.is_valid(&v), "{dir}/{name}");
                // A serde round trip loses nothing and invents nothing: an
                // absent airflow field stays absent.
                let d = drawing(&v);
                let back = serde_json::to_value(&d).unwrap();
                assert_eq!(drawing(&back), d, "{dir}/{name}");
                for r in back["rooms"].as_array().unwrap() {
                    for key in ["airflow_mode", "airflow_cfm"] {
                        let was = v["rooms"]
                            .as_array()
                            .unwrap()
                            .iter()
                            .find(|x| x["id"] == r["id"])
                            .unwrap()["parameters"]
                            .get(key)
                            .is_some();
                        assert_eq!(r["parameters"].get(key).is_some(), was, "{name} {key}");
                    }
                }
            }
        }
    }
    for name in [
        "room-airflow-cfm-zero.json",
        "room-airflow-cfm-null.json",
        "room-airflow-mode-null.json",
        "room-airflow-mode-unknown.json",
    ] {
        let v = fixture("invalid", name);
        assert!(!request.is_valid(&v), "{name} must fail the schema");
    }
    // `transfer` is accepted by both the schema and the model.
    let v = valid("rc-v9-series-transfer.json");
    assert!(request.is_valid(&v));
    assert_eq!(
        drawing(&v).rooms[1].parameters.airflow_mode,
        Some(AirflowMode::Transfer)
    );
}

fn read(path: &Path) -> Value {
    serde_json::from_str(&fs::read_to_string(path).unwrap()).unwrap()
}

// ---------------------------------------------------------------------------
// AC5: the contract
// ---------------------------------------------------------------------------

#[test]
fn the_airflow_mode_enums_are_the_same_in_the_schemas_and_the_model() {
    let want: Vec<String> = [
        AirflowMode::Calculated,
        AirflowMode::User,
        AirflowMode::Transfer,
    ]
    .iter()
    .map(|m| {
        serde_json::to_value(m)
            .unwrap()
            .as_str()
            .unwrap()
            .to_owned()
    })
    .collect();
    assert_eq!(want, ["calculated", "user", "transfer"]);
    let as_strings = |v: &Value| -> Vec<String> {
        v.as_array()
            .unwrap()
            .iter()
            .map(|x| x.as_str().unwrap().to_owned())
            .collect()
    };
    let request = read(&schema_dir().join("system-description.v3.schema.json"));
    let result = read(&schema_dir().join("calculation-result.v3.schema.json"));
    assert_eq!(
        as_strings(
            &request["$defs"]["room"]["properties"]["parameters"]["properties"]["airflow_mode"]["enum"]
        ),
        want
    );
    assert_eq!(
        as_strings(&result["$defs"]["roomResult"]["properties"]["airflow_mode"]["enum"]),
        want
    );
    assert!(
        result["$defs"]["roomResult"]["required"]
            .as_array()
            .unwrap()
            .contains(&json!("airflow_mode"))
    );
}

fn built_result(s: &AirSolution) -> Value {
    let r = CalculationResult::ok(s.results.clone(), s.warnings.clone()).with_version(3);
    serde_json::to_value(r).unwrap()
}

#[test]
fn a_v3_result_built_from_rc_v4_and_rc_v9_validates_against_the_result_schema() {
    let schema = jsonschema::draft202012::new(&read(
        &schema_dir().join("calculation-result.v3.schema.json"),
    ))
    .unwrap();
    for (name, warns) in [
        ("rc-v4-setpoint-miss.json", 1),
        ("rc-v9-series-transfer.json", 0),
    ] {
        let mut v = valid(name);
        if warns == 0 {
            set_param(&mut v, "R2", "load_btu_hr", json!(6100));
        }
        let s = solved(&v);
        assert_eq!(s.warnings.len(), 1, "{name}");
        let value = built_result(&s);
        if let Err(e) = schema.validate(&value) {
            panic!("{name}: {e}\n{value}");
        }
        for (id, r) in value["results"].as_object().unwrap() {
            if r["kind"] == "room" {
                assert!(
                    ["calculated", "user", "transfer"]
                        .contains(&r["airflow_mode"].as_str().unwrap()),
                    "{id}"
                );
            }
        }
        // The warning sits in `warnings`, which the schema lists it for.
        assert_eq!(value["warnings"][0]["code"], "room_setpoint_missed");
    }
    // A room result without airflow_mode is refused.
    let mut value = built_result(&solved(&valid("rc-v1-series-pair.json")));
    value["results"]["R1"]
        .as_object_mut()
        .unwrap()
        .remove("airflow_mode");
    assert!(!schema.is_valid(&value));
}

#[test]
fn schema_md_documents_the_new_codes_modes_and_messages() {
    let text = fs::read_to_string(Path::new(env!("CARGO_MANIFEST_DIR")).join("../docs/SCHEMA.md"))
        .unwrap();
    for needle in [
        "room_setpoint_missed",
        "airflow_mode",
        "airflow_cfm",
        "Rooms in series (transfer air) and airflow mode",
        "0.5 CFM",
        "transfer",
        "rc-v1-series-pair.json",
        "rc-v14-transfer-branch.json",
        "room-airflow-mode-unknown.json",
        "These fields were added to version 3 before v2 Phase 1 shipped",
    ] {
        assert!(text.contains(needle), "SCHEMA.md lacks `{needle}`");
    }
}

// ---------------------------------------------------------------------------
// AC6: one implementation, water untouched
// ---------------------------------------------------------------------------

#[test]
fn the_series_logic_lives_once_and_is_chosen_by_role_not_by_medium() {
    let src = |name: &str| {
        fs::read_to_string(Path::new(env!("CARGO_MANIFEST_DIR")).join("src").join(name)).unwrap()
    };
    // The role comes from the component, in graph.rs.
    let graph = src("graph.rs");
    assert!(graph.contains("pub fn series_rule(&self)"));
    assert!(graph.contains("pub fn is_pass_through(&self)"));
    assert!(graph.contains("pub fn sets_outlet_state(&self)"));
    // Orientation, lead-in and the iteration decide by role, never by the
    // Transfer kind or an airflow mode (67.10 L52, SPEC R19.4).
    let orient = src("orient.rs");
    let flow = src("flow.rs");
    // CRLF checkouts (Windows) must slice the same as LF ones.
    let solve = src("solve.rs").replace("\r\n", "\n");
    let iterate_text = {
        let start = solve.find("struct SeriesPlan {").unwrap();
        let end = solve.find("\nfn upstream_room(").unwrap();
        &solve[start..end]
    };
    assert!(
        !iterate_text.contains("ComponentData::Room"),
        "the series plan and iteration name the Room kind"
    );
    let lead_fn = {
        let start = solve.find("fn lead_in_room_flow(").unwrap();
        let end = start + solve[start..].find("\n}\n").unwrap();
        &solve[start..end]
    };
    assert!(
        !lead_fn.contains("ComponentData::Room") && !lead_fn.contains("AirflowMode"),
        "the lead-in balance names the Room kind or an airflow mode"
    );
    for (name, text) in [
        ("orient.rs", orient.as_str()),
        ("flow.rs", flow.as_str()),
        ("solve.rs `iterate`", iterate_text),
    ] {
        assert!(
            !text.contains("is_transfer()"),
            "{name} calls is_transfer()"
        );
    }
    // (`orient.rs` keeps its per-kind proxy constants: 67.10.5 A6, a known
    // limitation that decides no direction.)
    for (name, text) in [
        ("flow.rs", flow.as_str()),
        ("solve.rs `iterate`", iterate_text),
    ] {
        assert!(!text.contains("AirflowMode::Calculated"), "{name}");
    }
    assert!(flow.contains("is_pass_through()"));
    assert!(iterate_text.contains("sets_outlet_state()"));
    assert!(src("system.rs").contains("is_pass_through()"));
    // The stage-4 loops hold no reverse-flow decision of their own.
    for name in ["lib.rs", "system.rs"] {
        let text = src(name);
        assert!(!text.contains("is_free_pipe"), "{name}");
        assert!(!text.contains("source_stream_sources"), "{name}");
        assert!(!text.contains("fn name_sources"), "{name}");
        assert!(text.contains("orient(&coil_flow, "), "{name}");
    }
    // The governor, follower and lead-in code is in flow.rs and solve.rs only.
    for needle in [
        "fn series_governors(",
        "fn lead_in(",
        "fn check_followers(",
        "fn lead_in_room_flow(",
    ] {
        let homes: Vec<&str> = [
            "flow.rs",
            "solve.rs",
            "system.rs",
            "orient.rs",
            "thermal.rs",
        ]
        .into_iter()
        .filter(|f| src(f).contains(needle))
        .collect();
        assert_eq!(homes.len(), 1, "{needle}: {homes:?}");
    }
    // The flow solve picks the rule by the load's role.
    assert!(src("flow.rs").contains("series_rule() == SeriesRule::MustMatch"));
    assert!(!src("flow.rs").contains("Medium::Air =>\n                        \"Give them"));
}

#[test]
fn a_water_series_pair_keeps_the_v1_flow_conflict_text() {
    // Two coils in series that need different flows: the v1 rule and text.
    let mut v1: Value = serde_json::from_str(
        &fs::read_to_string(
            Path::new(env!("CARGO_MANIFEST_DIR"))
                .join("../schema/examples/valid/series-coils.json"),
        )
        .unwrap(),
    )
    .unwrap();
    // C2 now needs twice the flow of C1.
    v1["components"][2]["parameters"]["dt_f"] = json!(5);
    let r = calculate_json(&v1.to_string());
    assert_eq!(r.status, Status::Invalid, "{:#?}", r.errors);
    let e = r
        .errors
        .iter()
        .find(|e| e.code == IssueCode::FlowConflict)
        .unwrap_or_else(|| panic!("{:#?}", r.errors));
    assert!(
        e.message
            .starts_with("Coil C2 is in series with Coil C1, but needs "),
        "{}",
        e.message
    );
    assert!(
        e.message.ends_with(
            "(more than 0.5% apart). Give them matching loads and dTs, or put them in parallel \
             branches."
        ),
        "{}",
        e.message
    );
    assert_eq!(e.related_ids, ["C1"]);
}

// ---------------------------------------------------------------------------
// AC7: order independence
// ---------------------------------------------------------------------------

fn shuffled(v: &Value, how: usize) -> Value {
    let mut v = v.clone();
    for array in ["rooms", "duct_nodes", "ducts"] {
        let a = v[array].as_array_mut().unwrap();
        if how == 0 {
            a.reverse();
        } else if !a.is_empty() {
            let k = how % a.len();
            a.rotate_left(k);
        }
    }
    v
}

#[test]
fn the_order_of_the_records_changes_neither_the_numbers_nor_the_issues() {
    for name in [
        "rc-v1-series-pair.json",
        "rc-v10-transfer-lead-in.json",
        "rc-v13-transfer-return-main.json",
        "rc-v16-transfer-branch-forward.json",
    ] {
        let base = valid(name);
        let want = solved(&base);
        for how in 0..3 {
            same_solution(name, &want, &solved(&shuffled(&base, how)));
        }
    }
    // RC-V18: the warning on a Calculated follower.
    let base = rc_v18(220.0);
    let want = solved(&base);
    assert_eq!(want.warnings.len(), 1);
    for how in 0..3 {
        same_solution("rc-v18", &want, &solved(&shuffled(&base, how)));
    }
    for name in [
        "rc-v2-series-calculated-mismatch.json",
        "rc-v3-series-user-mismatch.json",
        "rc-v12-all-transfer-ring.json",
        "rc-v14-transfer-branch.json",
        "rc-v11-transfer-lead-in-wrong-side.json",
        "rc-v17-room-pulls-air-backwards.json",
    ] {
        let base = engine_invalid(name);
        let want = errors_of(&base);
        for how in 0..3 {
            assert_eq!(errors_of(&shuffled(&base, how)), want, "{name} {how}");
        }
    }
}

/// The two solutions agree on every room, duct, duct junction and coil air
/// field (1e-12 relative) and on the warnings (exactly).
#[track_caller]
fn same_solution(name: &str, want: &AirSolution, got: &AirSolution) {
    assert_eq!(got.warnings, want.warnings, "{name}");
    assert_eq!(
        got.results.keys().collect::<Vec<_>>(),
        want.results.keys().collect::<Vec<_>>(),
        "{name}"
    );
    for (id, a) in &want.results {
        match (a, &got.results[id]) {
            (ObjectResult::Room(x), ObjectResult::Room(y)) => {
                near(x.mass_flow_lb_hr, y.mass_flow_lb_hr, 1e-12);
                near(x.cfm, y.cfm, 1e-12);
                near(x.supply_temp_f, y.supply_temp_f, 1e-12);
                near(x.return_temp_f, y.return_temp_f, 1e-12);
                near(x.load_btu_hr, y.load_btu_hr, 1e-12);
                assert_eq!(x.airflow_mode, y.airflow_mode);
            }
            (ObjectResult::Duct(x), ObjectResult::Duct(y)) => {
                assert_eq!(x.direction, y.direction, "{name} {id}");
                near(x.mass_flow_lb_hr, y.mass_flow_lb_hr, 1e-12);
                near(x.cfm, y.cfm, 1e-12);
                near(x.temp_f, y.temp_f, 1e-12);
            }
            (ObjectResult::DuctJunction(x), ObjectResult::DuctJunction(y)) => {
                near(x.mass_flow_lb_hr, y.mass_flow_lb_hr, 1e-12);
                near(x.temp_f, y.temp_f, 1e-12);
            }
            other => panic!("{name} {id}: {other:?}"),
        }
    }
    assert_eq!(
        got.coils.keys().collect::<Vec<_>>(),
        want.coils.keys().collect::<Vec<_>>(),
        "{name}"
    );
    for (id, a) in &want.coils {
        let b = &got.coils[id];
        near(a.air_mass_flow_lb_hr, b.air_mass_flow_lb_hr, 1e-12);
        near(a.air_cfm, b.air_cfm, 1e-12);
        near(a.entering_air_temp_f, b.entering_air_temp_f, 1e-12);
        near(a.leaving_air_temp_f, b.leaving_air_temp_f, 1e-12);
        near(a.load_btu_hr, b.load_btu_hr, 1e-12);
    }
}

#[test]
fn serializing_a_room_result_writes_the_mode_last() {
    let s = solved(&valid("rc-v9-series-transfer.json"));
    let v = serde_json::to_string(&s.results["R2"]).unwrap();
    assert!(v.ends_with("\"airflow_mode\":\"transfer\"}"), "{v}");
}

// ---------------------------------------------------------------------------
// T15 round 1 (docs/PLAN.md 67.10): general flow logic and reverse flow
// ---------------------------------------------------------------------------

/// RC-V18: the ring of RC-V8 with R1 Calculated cooling 180 @ 72 and R2
/// Calculated cooling `r2_load` @ 92.
fn rc_v18(r2_load: f64) -> Value {
    let mut v = valid("rc-v8-series-calculated-match.json");
    set_param(&mut v, "R1", "load_btu_hr", json!(180));
    set_param(&mut v, "R1", "setpoint_f", json!(72));
    set_param(&mut v, "R2", "load_btu_hr", json!(r2_load));
    set_param(&mut v, "R2", "setpoint_f", json!(92));
    v
}

const REVERSE_FLOW_D6: &str = "Duct D6: the real flows need 1248.549 lb/hr to run backwards \
    through Room R3 (out port to in port). At duct junction DJ2, where this duct's stream \
    starts, the other ducts take 6242.744 lb/hr out but bring only 4994.195 lb/hr in, and the \
    difference can only come back through this stream. Reverse flow through a component is not \
    allowed: lower the flow taken out at DJ2, or give DJ2 another supply.";

#[test]
fn rc_v16_a_transfer_branch_the_junction_balance_sets_is_forward_and_ok() {
    // The proxies (Q/20 F) give R3 -200 and are not judged; the real flows
    // are forward (67.10.2). The PR #83 reviewer's case.
    let s = solved(&valid("rc-v16-transfer-branch-forward.json"));
    assert!(s.warnings.is_empty(), "{:?}", s.warnings);
    let (r1, r2, r3) = (room(&s, "R1"), room(&s, "R2"), room(&s, "R3"));
    near(r1.mass_flow_lb_hr, 4994.194831, 1e-6);
    near(r2.mass_flow_lb_hr, 3329.463221, 1e-6);
    near(r2.supply_temp_f, 65.0, 1e-6);
    near(r3.mass_flow_lb_hr, 1664.73161, 1e-6);
    near(r3.supply_temp_f, 65.0, 1e-6);
    near(r3.cfm, 367.0052971, 1e-6);
    // 0.5 F under the setpoint, which is not over the 0.5 + 1e-9 threshold.
    near(r3.return_temp_f, 67.5, 1e-6);
    assert_eq!(r3.airflow_mode, AirflowMode::Transfer);
    let c = &s.coils["C1"];
    near(c.entering_air_temp_f, 79.16666667, 1e-6);
    near(c.load_btu_hr, 29000.0, 1e-6);
    near(c.air_cfm, 1130.744531, 1e-6);
    match &s.results["DJ1"] {
        ObjectResult::DuctJunction(j) => near(j.temp_f, 79.16666667, 1e-6),
        other => panic!("{other:?}"),
    }
    // R3's two ducts carry its flow forward (DJ2 to R3 to DJ1).
    for d in ["D6", "D7"] {
        near(duct(&s, d).0, 1664.73161, 1e-6);
    }
}

#[test]
fn rc_v17_a_room_that_asks_for_more_air_than_reaches_it_is_one_reverse_flow_text() {
    let errors = errors_of(&engine_invalid("rc-v17-room-pulls-air-backwards.json"));
    assert_eq!(errors.len(), 2, "{errors:#?}");
    assert_issue(
        &errors[0],
        IssueCode::ReverseFlow,
        "D6",
        None,
        &["R3"],
        REVERSE_FLOW_D6,
    );
    assert_issue(
        &errors[1],
        IssueCode::ReverseFlow,
        "D7",
        None,
        &["R3"],
        &REVERSE_FLOW_D6.replace("Duct D6", "Duct D7"),
    );
}

#[test]
fn a_reverse_flow_is_reported_on_the_real_flows_in_every_record_order() {
    // The same two errors whatever the order of the records and whichever way
    // each duct is drawn (criterion 7).
    let base = engine_invalid("rc-v17-room-pulls-air-backwards.json");
    let want = errors_of(&base);
    for how in 0..4 {
        assert_eq!(errors_of(&shuffled(&base, how)), want, "order {how}");
    }
    let mut flipped = base.clone();
    for d in flipped["ducts"].as_array_mut().unwrap() {
        if d["id"] == "D6" || d["id"] == "D7" {
            let (a, b) = (d["a"].clone(), d["b"].clone());
            d["a"] = b;
            d["b"] = a;
        }
    }
    assert_eq!(errors_of(&flipped), want, "ends swapped");
}

#[test]
fn rc_v18_a_follower_that_matches_but_misses_its_setpoint_gets_the_warning() {
    let s = solved(&rc_v18(220.0));
    near(room(&s, "R1").mass_flow_lb_hr, 44.06642498, 1e-6);
    let r2 = room(&s, "R2");
    near(r2.cfm, 9.844458852, 1e-6);
    near(r2.return_temp_f, 92.77777778, 1e-6);
    near(s.coils["C1"].load_btu_hr, 400.0, 1e-6);
    assert_eq!(s.warnings.len(), 1, "{:?}", s.warnings);
    assert_issue(
        &s.warnings[0],
        IssueCode::RoomSetpointMissed,
        "R2",
        Some("parameters.airflow_mode"),
        &["R1"],
        "Room R2: it carries 9.8 CFM, the flow Room R1 sets, and reaches 92.8 F, not its \
         92.0 F setpoint. To reach the setpoint, raise the airflow of its duct stream or \
         lower the supply air temperature.",
    );
}

#[test]
fn rc_v18_at_215_the_follower_misses_by_less_than_half_a_degree() {
    let s = solved(&rc_v18(215.0));
    assert!(s.warnings.is_empty(), "{:?}", s.warnings);
    near(room(&s, "R2").return_temp_f, 92.30555556, 1e-6);
}

#[test]
fn the_setpoint_warning_is_silent_on_every_other_reference_room() {
    let mut cases: Vec<(&str, Value)> = ["rc-v1-series-pair.json"]
        .into_iter()
        .chain([
            "rc-v8-series-calculated-match.json",
            "rc-v10-transfer-lead-in.json",
            "rc-v13-transfer-return-main.json",
            "rc-v16-transfer-branch-forward.json",
        ])
        .map(|n| (n, valid(n)))
        .collect();
    // RC-V15: a Transfer room before a User airflow governor.
    let mut v15 = valid("rc-v10-transfer-lead-in.json");
    set_param(&mut v15, "R2", "airflow_mode", json!("user"));
    set_param(&mut v15, "R2", "airflow_cfm", json!(1300));
    cases.push(("rc-v15", v15));
    for (name, v) in cases {
        let s = solved(&v);
        assert!(s.warnings.is_empty(), "{name}: {:?}", s.warnings);
    }
}

/// The ring of RC-V9 as a heating system: coil leaving air 100 F, R1 Calculated
/// heating 24000 @ 72, R2 a Transfer room (heating) with this load and
/// setpoint. R1's return, the supply of R2, is 72 F.
fn heating_transfer(r2_load: f64, r2_setpoint: f64) -> Value {
    let mut v = valid("rc-v9-series-transfer.json");
    let coil = v["components"]
        .as_array_mut()
        .unwrap()
        .iter_mut()
        .find(|c| c["id"] == "C1")
        .unwrap();
    coil["parameters"]["mode"] = json!("heating");
    coil["parameters"]["leaving_air_temp_f"] = json!(100);
    coil["parameters"]["nominal"]["entering_water_temp_f"] = json!(180);
    coil["parameters"]["nominal"]["entering_air_temp_f"] = json!(60);
    for id in ["R1", "R2"] {
        set_param(&mut v, id, "mode", json!("heating"));
    }
    set_param(&mut v, "R1", "setpoint_f", json!(72));
    set_param(&mut v, "R2", "load_btu_hr", json!(r2_load));
    set_param(&mut v, "R2", "setpoint_f", json!(r2_setpoint));
    v
}

/// The warning of R2 in a heating ring, and the room's result.
fn heating_warning(r2_load: f64, r2_setpoint: f64) -> (Issue, RoomResult) {
    let s = solved(&heating_transfer(r2_load, r2_setpoint));
    assert_eq!(s.warnings.len(), 1, "{:?}", s.warnings);
    assert_eq!(s.warnings[0].code, IssueCode::RoomSetpointMissed);
    assert_eq!(s.warnings[0].object_id.as_deref(), Some("R2"));
    (s.warnings[0].clone(), room(&s, "R2"))
}

#[test]
fn the_heating_advice_below_the_setpoint_with_a_warmer_supply_raises_the_airflow() {
    // Heating, T_ret below T_set, T_in (72.0) above T_set (70.0).
    let (w, r2) = heating_warning(3000.0, 70.0);
    near(r2.supply_temp_f, 72.0, 1e-6);
    assert!(r2.return_temp_f < 69.5, "{}", r2.return_temp_f);
    assert_eq!(
        w.message,
        format!(
            "Room R2: in Transfer mode it takes {:.1} CFM from its duct stream and reaches \
             {:.1} F, not its 70.0 F setpoint. To reach the setpoint, raise the airflow of its \
             duct stream or raise the supply air temperature.",
            r2.cfm, r2.return_temp_f
        )
    );
}

#[test]
fn the_heating_advice_below_the_setpoint_with_a_cooler_supply_raises_the_supply_air() {
    // Heating, T_ret below T_set, T_in (72.0) not above T_set (74.0).
    let (w, r2) = heating_warning(3000.0, 74.0);
    assert!(r2.return_temp_f < 73.5, "{}", r2.return_temp_f);
    assert_eq!(
        w.message,
        format!(
            "Room R2: in Transfer mode it takes {:.1} CFM from its duct stream and reaches \
             {:.1} F, not its 74.0 F setpoint. The supply air reaching it is already 72.0 F, \
             so raise the supply air temperature above the setpoint.",
            r2.cfm, r2.return_temp_f
        )
    );
}

#[test]
fn the_heating_advice_above_the_setpoint_lowers_the_airflow() {
    // Heating, T_ret above T_set.
    let (w, r2) = heating_warning(500.0, 70.0);
    assert!(r2.return_temp_f > 70.5, "{}", r2.return_temp_f);
    assert_eq!(
        w.message,
        format!(
            "Room R2: in Transfer mode it takes {:.1} CFM from its duct stream and reaches \
             {:.1} F, not its 70.0 F setpoint. To reach the setpoint, lower the airflow of its \
             duct stream or lower the supply air temperature.",
            r2.cfm, r2.return_temp_f
        )
    );
}

// --- water: the same orientation rule and the same text ---------------------

fn water_boiler(id: &str, t: f64) -> Value {
    json!({"id": id, "type": "boiler", "position": {"x": 0, "y": 0},
           "parameters": {"supply_temp_f": t}})
}

fn water_coil(id: &str, load: f64, dt: f64) -> Value {
    json!({"id": id, "type": "coil", "position": {"x": 0, "y": 0},
           "parameters": {"load_btu_hr": load, "dt_f": dt, "mode": "heating"}})
}

fn water_node(id: &str) -> Value {
    json!({"id": id, "position": {"x": 0, "y": 0}})
}

fn water_pipe(id: &str, a: &str, b: &str) -> Value {
    let end = |spec: &str| match spec.split_once('.') {
        Some((id, port)) => json!({"id": id, "port": port}),
        None => json!({"id": spec}),
    };
    json!({"id": id, "a": end(a), "b": end(b),
           "route": [{"x": 0, "y": 0}, {"x": 1, "y": 0}]})
}

fn water_doc(components: Vec<Value>, nodes: Vec<Value>, pipes: Vec<Value>) -> Value {
    json!({"version": 2, "components": components, "nodes": nodes, "pipes": pipes})
}

fn water_h(t: f64) -> f64 {
    fluid_engine::water::enthalpy_btu_lb(t).unwrap()
}

#[test]
fn a_water_source_stream_with_a_negative_proxy_and_a_positive_real_flow_solves() {
    // `direction.rs`'s near-balanced cross-connection with X replaced by a
    // second boiler B2 drawn Ja -> B2 -> Jb, whose supply (160 F) is the water
    // at Jb. The proxies (Q / 20 F) say C3 takes less than C2, so the balance at
    // Jb would send water Jb -> Ja through B2's `in` port (a negative proxy
    // flow). The real flows say C3 takes slightly more (the water at Jb is
    // colder, so each BTU needs more of it), so B2's flow is positive.
    let (r180, r160) = (
        water_h(180.0) - water_h(160.0),
        water_h(160.0) - water_h(140.0),
    );
    let q2 = 40_000.0;
    let q3 = q2 * (1.0 + r160 / r180) / 2.0;
    assert!(q3 / 20.0 < q2 / 20.0, "the proxy sign is negative");
    assert!(q3 / r160 > q2 / r180, "the real flow is positive");
    let d = water_doc(
        vec![
            water_boiler("B1", 180.0),
            water_boiler("B2", 160.0),
            water_coil("C1", 60_000.0, 20.0),
            water_coil("C2", q2, 20.0),
            water_coil("C3", q3, 20.0),
        ],
        vec![
            water_node("J1"),
            water_node("J2"),
            water_node("Ja"),
            water_node("Jb"),
        ],
        vec![
            water_pipe("P1", "B1.out", "J1"),
            water_pipe("P2", "J1", "C1.in"),
            water_pipe("P3", "C1.out", "Ja"),
            water_pipe("P4", "J1", "C2.in"),
            water_pipe("P5", "C2.out", "Jb"),
            water_pipe("P6", "Ja", "J2"),
            water_pipe("P7", "Jb", "C3.in"),
            water_pipe("P8", "C3.out", "J2"),
            water_pipe("P9", "J2", "B1.in"),
            water_pipe("XA", "Ja", "B2.in"),
            water_pipe("XB", "B2.out", "Jb"),
        ],
    );
    let r = calculate_json(&d.to_string());
    assert_eq!(r.status, Status::Ok, "{:#?}", r.errors);
    for p in ["XA", "XB"] {
        match &r.results[p] {
            ObjectResult::Pipe(pipe) => {
                assert_eq!(pipe.direction, fluid_engine::result::Direction::AToB, "{p}");
                assert!(pipe.mass_flow_lb_hr > 0.0, "{p}: {}", pipe.mass_flow_lb_hr);
            }
            other => panic!("{p}: {other:?}"),
        }
    }
}

/// The numbers in a message, in order of appearance.
fn numbers_in(text: &str) -> Vec<f64> {
    text.split(|c: char| !(c.is_ascii_digit() || c == '.'))
        .filter(|w| w.contains('.') && w.chars().any(|c| c.is_ascii_digit()))
        .filter_map(|w| w.trim_end_matches('.').parse().ok())
        .collect()
}

#[test]
fn a_reversed_water_source_stream_gets_the_one_reverse_flow_text() {
    // C1 takes about 1000 lb/hr and C2 recirculates about 3000, so the boiler
    // would have to carry about -2000 (the drawing of `orient.rs`'s
    // `reverse_flow_names_the_source_stream_and_its_sources`).
    let d = water_doc(
        vec![
            water_boiler("B1", 180.0),
            water_coil("C1", 20_000.0, 20.0),
            water_coil("C2", 30_000.0, 10.0),
        ],
        vec![water_node("J1"), water_node("J2")],
        vec![
            water_pipe("P1", "B1.out", "J1"),
            water_pipe("P2", "J1", "C1.in"),
            water_pipe("P3", "C1.out", "J2"),
            water_pipe("P4", "J2", "B1.in"),
            water_pipe("P5", "J2", "C2.in"),
            water_pipe("P6", "C2.out", "J1"),
        ],
    );
    let r = calculate_json(&d.to_string());
    assert_eq!(r.status, Status::Invalid, "{r:#?}");
    assert!(r.results.is_empty());
    assert_eq!(r.errors.len(), 2, "{:#?}", r.errors);
    for (e, pipe) in r.errors.iter().zip(["P1", "P4"]) {
        assert_eq!(e.code, IssueCode::ReverseFlow);
        assert_eq!(e.object_id.as_deref(), Some(pipe));
        assert_eq!(e.field, None);
        assert_eq!(e.related_ids, ["B1"]);
        let m = &e.message;
        assert!(
            m.starts_with(&format!("Pipe {pipe}: the real flows need ")),
            "{m}"
        );
        assert!(
            m.contains(" lb/hr to run backwards through Boiler B1 (out port to in port). At junction J2, where this pipe's stream starts, the other pipes take "),
            "{m}"
        );
        assert!(
            m.ends_with(
                "Reverse flow through a component is not allowed: lower the flow taken out at \
                 J2, or give J2 another supply."
            ),
            "{m}"
        );
        // need, out, in: out - in equals the quoted backwards flow.
        let n = numbers_in(m);
        assert_eq!(n.len(), 3, "{m}: {n:?}");
        near_abs(n[1] - n[2], n[0], 0.002);
        assert!(n[0] > 1000.0 && n[0] < 3000.0, "{}", n[0]);
    }
}
