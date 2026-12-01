//! Regression checks for T1's repository-scaffold contract.
//!
//! These tests cover configuration behavior that cannot be observed through the
//! in-process health handler alone.

#[test]
fn ci_uses_the_repository_pinned_rust_toolchain_file() {
    let workflow = include_str!("../../.github/workflows/ci.yml");

    assert!(
        workflow.contains("uses: dtolnay/rust-toolchain@master"),
        "CI must install Rust through the pinned-toolchain action"
    );
    assert!(
        !workflow.contains("toolchain:"),
        "CI must read the version from rust-toolchain.toml rather than duplicating a toolchain pin"
    );
}
