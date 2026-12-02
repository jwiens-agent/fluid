//! Tester-written T4 checks, independent of `validation.rs`. They go through the
//! public JSON entry point (`parse_system` + `validate`) with hand-written documents.

use fluid_engine::model::v1::parse_system;
use fluid_engine::result::{Issue, IssueCode};
use fluid_engine::validate::validate;

fn issues(json: &str) -> Vec<Issue> {
    let d = parse_system(json).expect("parses");
    match validate(&d) {
        Ok(_) => panic!("expected issues"),
        Err(i) => i,
    }
}

const P: &str = r#""position":{"x":0,"y":0}"#;

fn single_loop(extra_comp: &str, extra_pipe: &str) -> String {
    format!(
        r#"{{"version":1,"components":[
        {{"id":"B1","type":"boiler",{P},"parameters":{{"supply_temp_f":180}}}},
        {{"id":"C1","type":"coil",{P},"parameters":{{"load_btu_hr":60000,"dt_f":20,"mode":"heating"}}}}
        {extra_comp}],"nodes":[],"pipes":[
        {{"id":"P1","from":{{"id":"B1","port":"out"}},"to":{{"id":"C1","port":"in"}}}},
        {{"id":"P2","from":{{"id":"C1","port":"out"}},"to":{{"id":"B1","port":"in"}}}}
        {extra_pipe}]}}"#
    )
}

#[test]
fn t_baseline_loop_is_valid_and_lists_its_boiler() {
    let d = parse_system(&single_loop("", "")).unwrap();
    let g = validate(&d).expect("valid");
    let c = g.component_index("C1").unwrap();
    assert_eq!(g.upstream_source_ids(c), vec!["B1"]);
}

#[test]
fn t_version_two_reported_with_system_level_fields() {
    let s = single_loop("", "").replace("\"version\":1", "\"version\":2");
    let i = issues(&s);
    let v: Vec<_> = i
        .iter()
        .filter(|x| x.code == IssueCode::UnsupportedVersion)
        .collect();
    assert_eq!(v.len(), 1);
    assert!(v[0].object_id.is_none() && v[0].field.is_none());
}

#[test]
fn t_three_unrelated_errors_all_returned() {
    let s = single_loop("", "")
        .replace("\"supply_temp_f\":180", "\"supply_temp_f\":999")
        .replace("\"dt_f\":20", "\"dt_f\":0")
        .replace(
            "\"id\":\"C1\",\"port\":\"in\"",
            "\"id\":\"ZZ\",\"port\":\"in\"",
        );
    let i = issues(&s);
    assert!(i.iter().any(|x| x.code == IssueCode::InvalidParameter
        && x.object_id.as_deref() == Some("B1")
        && x.field.as_deref() == Some("parameters.supply_temp_f")));
    assert!(i.iter().any(|x| x.code == IssueCode::InvalidParameter
        && x.object_id.as_deref() == Some("C1")
        && x.field.as_deref() == Some("parameters.dt_f")));
    assert!(
        i.iter()
            .any(|x| x.code == IssueCode::UnknownReference && x.object_id.as_deref() == Some("P1"))
    );
}

#[test]
fn t_duplicate_id_flags_the_later_object() {
    let extra =
        format!(r#",{{"id":"B1","type":"chiller",{P},"parameters":{{"supply_temp_f":44}}}}"#);
    let i = issues(&single_loop(&extra, ""));
    let d: Vec<_> = i
        .iter()
        .filter(|x| x.code == IssueCode::DuplicateId)
        .collect();
    assert_eq!(d.len(), 1);
    assert_eq!(d[0].object_id.as_deref(), Some("B1"));
}

#[test]
fn t_self_pipe_is_invalid_pipe() {
    let extra = r#",{"id":"P3","from":{"id":"C1","port":"out"},"to":{"id":"C1","port":"in"}}"#;
    let i = issues(&single_loop("", extra));
    assert!(
        i.iter()
            .any(|x| x.code == IssueCode::InvalidPipe && x.object_id.as_deref() == Some("P3"))
    );
}

#[test]
fn t_second_pipe_on_a_port_is_port_multiple_pipes() {
    let extra = r#",{"id":"P3","from":{"id":"B1","port":"out"},"to":{"id":"C1","port":"in"}}"#;
    let i = issues(&single_loop("", extra));
    assert!(i.iter().any(|x| x.code == IssueCode::PortMultiplePipes));
}

#[test]
fn t_missing_return_pipe_is_port_unconnected() {
    let s = single_loop("", "").replace(
        r#",
        {"id":"P2","from":{"id":"C1","port":"out"},"to":{"id":"B1","port":"in"}}"#,
        "",
    );
    let i = issues(&s);
    assert!(i.iter().any(|x| x.code == IssueCode::PortUnconnected));
}

#[test]
fn t_dangling_junction_reports_no_inlet_and_no_outlet() {
    let s =
        single_loop("", "").replace(r#""nodes":[]"#, &format!(r#""nodes":[{{"id":"J9",{P}}}]"#));
    let i = issues(&s);
    for code in [IssueCode::NodeNoInlet, IssueCode::NodeNoOutlet] {
        assert!(
            i.iter()
                .any(|x| x.code == code && x.object_id.as_deref() == Some("J9")),
            "{code:?}"
        );
    }
}

#[test]
fn t_loop_of_coils_only_is_no_source() {
    let s = format!(
        r#"{{"version":1,"components":[
        {{"id":"C1","type":"coil",{P},"parameters":{{"load_btu_hr":1000,"dt_f":20,"mode":"heating"}}}},
        {{"id":"C2","type":"coil",{P},"parameters":{{"load_btu_hr":1000,"dt_f":20,"mode":"heating"}}}}],
        "nodes":[],"pipes":[
        {{"id":"P1","from":{{"id":"C1","port":"out"}},"to":{{"id":"C2","port":"in"}}}},
        {{"id":"P2","from":{{"id":"C2","port":"out"}},"to":{{"id":"C1","port":"in"}}}}]}}"#
    );
    let i = issues(&s);
    assert!(i.iter().any(|x| x.code == IssueCode::NoSource));
}

#[test]
fn t_every_message_is_a_sentence_naming_its_object() {
    let s = single_loop("", "")
        .replace("\"supply_temp_f\":180", "\"supply_temp_f\":999")
        .replace("\"dt_f\":20", "\"dt_f\":0");
    for x in issues(&s) {
        assert!(x.message.ends_with('.'), "{}", x.message);
        if let Some(o) = &x.object_id {
            assert!(x.message.contains(o.as_str()), "{}", x.message);
        }
    }
}

#[test]
fn t_all_valid_fixtures_validate() {
    let dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../schema/examples/valid");
    let mut n = 0;
    for e in std::fs::read_dir(dir).unwrap() {
        let p = e.unwrap().path();
        let d = parse_system(&std::fs::read_to_string(&p).unwrap()).unwrap();
        assert!(validate(&d).is_ok(), "{p:?}");
        n += 1;
    }
    assert_eq!(n, 6);
}

#[test]
fn t_chiller_series_fixture_lists_both_sources_and_chiller_only_lists_one() {
    let dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../schema/examples/valid");
    let d = parse_system(&std::fs::read_to_string(dir.join("boiler-chiller-series.json")).unwrap())
        .unwrap();
    let g = validate(&d).unwrap();
    let c = g.component_index("C1").unwrap();
    let mut ids = g.upstream_source_ids(c);
    ids.sort();
    assert_eq!(ids, vec!["B1", "CH1"]);

    let d =
        parse_system(&std::fs::read_to_string(dir.join("chiller-parallel.json")).unwrap()).unwrap();
    let g = validate(&d).unwrap();
    for c in g.coils() {
        let ids = g.upstream_source_ids(c);
        assert_eq!(ids.len(), 1, "{ids:?}");
    }
}
