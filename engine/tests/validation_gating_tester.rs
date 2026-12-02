//! Tester-written T4 round-1 checks for the stage-2 gating, through the public
//! JSON entry point (`parse_system` + `validate`).

use fluid_engine::model::v1::parse_system;
use fluid_engine::result::{Issue, IssueCode};
use fluid_engine::validate::validate;

const P: &str = r#""position":{"x":0,"y":0}"#;

/// Single loop B1/C1 plus an isolated C9 -> J9 -> C9 loop (P8/P9).
fn doc(version: u32, supply: u32, dt: u32, with_p2: bool) -> String {
    let p2 = if with_p2 {
        r#",{"id":"P2","from":{"id":"C1","port":"out"},"to":{"id":"B1","port":"in"}}"#
    } else {
        ""
    };
    format!(
        r#"{{"version":{version},"components":[
        {{"id":"B1","type":"boiler",{P},"parameters":{{"supply_temp_f":{supply}}}}},
        {{"id":"C1","type":"coil",{P},"parameters":{{"load_btu_hr":60000,"dt_f":{dt},"mode":"heating"}}}},
        {{"id":"C9","type":"coil",{P},"parameters":{{"load_btu_hr":60000,"dt_f":20,"mode":"heating"}}}}
        ],"nodes":[{{"id":"J9",{P}}}],"pipes":[
        {{"id":"P1","from":{{"id":"B1","port":"out"}},"to":{{"id":"C1","port":"in"}}}}
        {p2},
        {{"id":"P8","from":{{"id":"C9","port":"out"}},"to":{{"id":"J9"}}}},
        {{"id":"P9","from":{{"id":"J9"}},"to":{{"id":"C9","port":"in"}}}}]}}"#
    )
}

fn issues(json: &str) -> Vec<Issue> {
    match validate(&parse_system(json).expect("parses")) {
        Ok(_) => panic!("expected issues"),
        Err(i) => i,
    }
}

fn ids(i: &[Issue], code: IssueCode) -> Vec<String> {
    let mut v: Vec<_> = i
        .iter()
        .filter(|x| x.code == code)
        .map(|x| x.object_id.clone().unwrap_or_default())
        .collect();
    v.sort();
    v
}

#[test]
fn g_repro_exact_issue_set() {
    let i = issues(&doc(1, 300, 0, true));
    assert_eq!(i.len(), 6, "{i:#?}");
    assert_eq!(ids(&i, IssueCode::InvalidParameter), ["B1", "C1"]);
    assert_eq!(ids(&i, IssueCode::NoSource), ["C9", "J9", "P8", "P9"]);
}

#[test]
fn g_parameter_errors_come_before_no_source() {
    // Ordering contract: stage-1 issues first, then no_source.
    let i = issues(&doc(1, 300, 0, true));
    assert_eq!(ids(&i, IssueCode::InvalidParameter).len(), 2);
    let first_ns = i
        .iter()
        .position(|x| x.code == IssueCode::NoSource)
        .unwrap();
    assert!(
        i.iter()
            .take(first_ns)
            .all(|x| x.code == IssueCode::InvalidParameter)
    );
}

#[test]
fn g_missing_pipe_still_suppresses_no_source() {
    let i = issues(&doc(1, 180, 20, false));
    assert!(ids(&i, IssueCode::NoSource).is_empty(), "{i:#?}");
    assert!(!ids(&i, IssueCode::PortUnconnected).is_empty());
}

#[test]
fn g_topology_error_plus_parameter_error_suppresses_no_source() {
    let i = issues(&doc(1, 300, 0, false));
    assert!(ids(&i, IssueCode::NoSource).is_empty(), "{i:#?}");
    assert_eq!(ids(&i, IssueCode::InvalidParameter), ["B1", "C1"]);
    assert!(!ids(&i, IssueCode::PortUnconnected).is_empty());
}

#[test]
fn g_version_and_parameter_errors_do_not_hide_no_source() {
    let i = issues(&doc(2, 300, 0, true));
    assert_eq!(ids(&i, IssueCode::UnsupportedVersion).len(), 1);
    assert_eq!(ids(&i, IssueCode::InvalidParameter), ["B1", "C1"]);
    assert_eq!(ids(&i, IssueCode::NoSource), ["C9", "J9", "P8", "P9"]);
    assert_eq!(i.len(), 7);
}

#[test]
fn g_version_error_with_topology_error_suppresses_no_source() {
    let i = issues(&doc(2, 180, 20, false));
    assert_eq!(ids(&i, IssueCode::UnsupportedVersion).len(), 1);
    assert!(ids(&i, IssueCode::NoSource).is_empty(), "{i:#?}");
}

#[test]
fn g_clean_with_no_issues_still_ok_only_when_fed() {
    // Valid doc except the orphan loop: Err with only no_source.
    let i = issues(&doc(1, 180, 20, true));
    assert_eq!(i.len(), 4);
    assert!(i.iter().all(|x| x.code == IssueCode::NoSource));
}
