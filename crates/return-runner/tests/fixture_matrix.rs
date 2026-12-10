//! Integration test & CI Quality Gate for the Language Support Matrix (`fixtures/`).
//! Run with: `cargo test -p return-runner --test fixture_matrix -- --nocapture`

use return_runner::{render_markdown_matrix, run_fixture_matrix, MatrixStatus};
use std::path::PathBuf;

#[test]
fn run_all_language_and_edge_case_fixtures_and_emit_matrix() {
    let crate_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    let repo_root = crate_dir
        .parent()
        .and_then(|p| p.parent())
        .expect("workspace root");

    let report = run_fixture_matrix(repo_root).expect("fixture matrix execution should succeed");
    let markdown = render_markdown_matrix(&report);

    println!("\n=== Language Support Matrix ({:?}) ===\n{}", report.host_os, markdown);
    println!("=== Path & EOL Edge Cases ===");
    for ec in &report.edge_cases {
        println!("  - {}: {:?} ({})", ec.name, ec.status, ec.detail);
    }

    // Persist CI artifacts under target/
    let target_dir = repo_root.join("target");
    let _ = std::fs::create_dir_all(&target_dir);
    let _ = std::fs::write(target_dir.join("language-support-matrix.md"), &markdown);
    if let Ok(json) = serde_json::to_string_pretty(&report) {
        let _ = std::fs::write(target_dir.join("language-support-matrix.json"), json);
    }

    // Fail the CI quality gate if ANY available toolchain or edge-case fixture failed.
    let failed_langs: Vec<_> = report
        .rows
        .iter()
        .filter(|r| r.status == MatrixStatus::Fail)
        .collect();
    assert!(
        failed_langs.is_empty(),
        "Fixture failures detected: {failed_langs:#?}"
    );

    let failed_edges: Vec<_> = report
        .edge_cases
        .iter()
        .filter(|e| e.status == MatrixStatus::Fail)
        .collect();
    assert!(
        failed_edges.is_empty(),
        "Edge-case fixture failures detected: {failed_edges:#?}"
    );
}
