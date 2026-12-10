//! Automated Fixture Runner & Language Support Matrix generator.
//!
//! Runs `hello-world` + `stdin-echo` fixtures for every language in `fixtures/manifest.json`
//! through `return-runner` on the host OS (Windows x64 or Linux x64), validates path/EOL
//! edge cases (spaces, Unicode, CRLF, LF, UTF-8 BOM, long paths, UNC), and renders the
//! Language Support Matrix (`Language | Windows | Linux | Toolchain needed | Status`).
//!
//! Policy: NEVER mark a language `PASS` on an OS unless both its `hello` and `stdin_echo`
//! fixtures actually execute and match expected stdout on that OS.

use crate::{
    detect_host_linux_distro, plan_file_run, ManagedProcess, RunnerRegistry,
};
use return_core::{inspect_platform_path, TargetOs};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::Path;
use std::time::Duration;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "UPPERCASE")]
pub enum MatrixStatus {
    Pass,
    Fail,
    Skipped,
}

impl MatrixStatus {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Pass => "PASS",
            Self::Fail => "FAIL",
            Self::Skipped => "SKIPPED",
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FixtureLanguageEntry {
    pub id: String,
    pub tier: u8,
    pub hello_path: String,
    pub stdin_path: String,
    pub expected_hello: String,
    pub stdin_payload: String,
    pub expected_stdin_stdout: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EdgeCaseEntry {
    pub name: String,
    pub path: String,
    pub expected: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FixtureManifest {
    pub languages: Vec<FixtureLanguageEntry>,
    pub edge_cases: Vec<EdgeCaseEntry>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LanguageMatrixRow {
    pub language_id: String,
    pub language: String,
    pub tier: u8,
    pub windows: MatrixStatus,
    pub linux: MatrixStatus,
    pub toolchain_needed: String,
    pub status: MatrixStatus,
    pub detail: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EdgeCaseResult {
    pub name: String,
    pub status: MatrixStatus,
    pub detail: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MatrixReport {
    pub host_os: TargetOs,
    pub rows: Vec<LanguageMatrixRow>,
    pub edge_cases: Vec<EdgeCaseResult>,
}

fn execute_plan_steps(
    steps: &[crate::RunStep],
    cwd: &Path,
    stdin_payload: Option<&str>,
) -> Result<(String, i32), String> {
    if steps.is_empty() {
        return Err("No executable steps for host OS".to_string());
    }
    let last_idx = steps.len() - 1;
    let mut final_stdout = String::new();
    let mut final_code = 0;

    for (idx, step) in steps.iter().enumerate() {
        let stdin = if idx == last_idx { stdin_payload } else { None };
        let proc = ManagedProcess::spawn(&step.program, &step.args, cwd, true)
            .map_err(|e| format!("spawn `{}` failed: {e}", step.program))?;
        let out = proc
            .run_to_completion(stdin, Duration::from_secs(25))
            .map_err(|e| format!("execution `{}` failed: {e}", step.program))?;
        if out.exit_code != 0 {
            return Err(format!(
                "`{}` exited with {} (stderr: {})",
                step.display,
                out.exit_code,
                out.stderr.trim()
            ));
        }
        final_stdout = out.stdout;
        final_code = out.exit_code;
    }
    Ok((final_stdout, final_code))
}

/// Runs all fixtures in `repo_root/fixtures/manifest.json` on the current OS and produces
/// a verified `MatrixReport`.
pub fn run_fixture_matrix(repo_root: &Path) -> Result<MatrixReport, String> {
    let manifest_path = repo_root.join("fixtures").join("manifest.json");
    let raw = fs::read_to_string(&manifest_path)
        .map_err(|e| format!("Failed to read {}: {e}", manifest_path.display()))?;
    let manifest: FixtureManifest =
        serde_json::from_str(&raw).map_err(|e| format!("Invalid manifest.json: {e}"))?;

    let registry = RunnerRegistry::builtin().map_err(|e| e.to_string())?;
    let host_os = TargetOs::current();
    let linux_distro = detect_host_linux_distro();

    // Ensure run cache directory exists before compiling C/C++/Rust/Java/Kotlin fixtures
    if let Ok(dirs) = return_core::PlatformDirs::resolve() {
        let _ = fs::create_dir_all(&dirs.run_cache_dir);
    }

    let mut rows = Vec::new();
    for entry in &manifest.languages {
        let spec = registry.specs().iter().find(|s| s.id == entry.id);
        let lang_name = spec
            .map(|s| s.name.clone())
            .unwrap_or_else(|| entry.id.clone());
        let toolchain_needed = spec
            .map(|s| {
                let cands = match host_os {
                    TargetOs::Windows => &s.windows_candidates,
                    TargetOs::Linux => &s.linux_candidates,
                };
                if cands.is_empty() {
                    "OS-specific".to_string()
                } else {
                    cands.join(" / ")
                }
            })
            .unwrap_or_else(|| "unknown".to_string());

        let hello_abs = repo_root.join(&entry.hello_path);
        let stdin_abs = repo_root.join(&entry.stdin_path);
        let hello_src = fs::read_to_string(&hello_abs).unwrap_or_default();
        let stdin_src = fs::read_to_string(&stdin_abs).unwrap_or_default();

        let hello_plan = plan_file_run(
            &registry,
            &hello_abs.to_string_lossy(),
            Some(&entry.id),
            &hello_src,
            host_os,
            None,
            true,
            linux_distro.as_ref(),
        );

        let (host_status, detail) = match hello_plan {
            Err(e) => (MatrixStatus::Fail, e.to_string()),
            Ok(plan) if !plan.toolchain_ready || plan.steps.is_empty() => (
                MatrixStatus::Skipped,
                plan.missing_hint
                    .map(|h| h.user_space_command)
                    .unwrap_or_else(|| "Not supported on host OS".to_string()),
            ),
            Ok(plan) => {
                let hello_cwd = hello_abs.parent().unwrap_or(repo_root);
                match execute_plan_steps(&plan.steps, hello_cwd, None) {
                    Err(e) => (MatrixStatus::Fail, format!("hello failed: {e}")),
                    Ok((hello_out, _)) => {
                        if !hello_out.contains(&entry.expected_hello) {
                            (
                                MatrixStatus::Fail,
                                format!(
                                    "hello output mismatch: expected `{}`, got `{}`",
                                    entry.expected_hello,
                                    hello_out.trim()
                                ),
                            )
                        } else {
                            let stdin_plan = plan_file_run(
                                &registry,
                                &stdin_abs.to_string_lossy(),
                                Some(&entry.id),
                                &stdin_src,
                                host_os,
                                None,
                                true,
                                linux_distro.as_ref(),
                            );
                            match stdin_plan {
                                Err(e) => (MatrixStatus::Fail, format!("stdin plan error: {e}")),
                                Ok(sp) => {
                                    let stdin_cwd = stdin_abs.parent().unwrap_or(repo_root);
                                    match execute_plan_steps(
                                        &sp.steps,
                                        stdin_cwd,
                                        Some(&entry.stdin_payload),
                                    ) {
                                        Err(e) => (MatrixStatus::Fail, format!("stdin_echo failed: {e}")),
                                        Ok((stdin_out, _)) => {
                                            if stdin_out.contains(&entry.expected_stdin_stdout) {
                                                (MatrixStatus::Pass, "hello + stdin_echo verified".into())
                                            } else {
                                                (
                                                    MatrixStatus::Fail,
                                                    format!(
                                                        "stdin_echo mismatch: expected `{}`, got `{}`",
                                                        entry.expected_stdin_stdout,
                                                        stdin_out.trim()
                                                    ),
                                                )
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        };

        let (windows_status, linux_status) = match host_os {
            TargetOs::Windows => (host_status, MatrixStatus::Skipped),
            TargetOs::Linux => (MatrixStatus::Skipped, host_status),
        };

        rows.push(LanguageMatrixRow {
            language_id: entry.id.clone(),
            language: lang_name,
            tier: entry.tier,
            windows: windows_status,
            linux: linux_status,
            toolchain_needed,
            status: host_status,
            detail,
        });
    }

    // Run path & EOL edge cases (spaces, Unicode, CRLF, LF, UTF-8 BOM + long-path/UNC inspection)
    let mut edge_cases = Vec::new();
    for ec in &manifest.edge_cases {
        let abs = repo_root.join(&ec.path);
        let src = fs::read_to_string(&abs).unwrap_or_default();
        let plan = plan_file_run(
            &registry,
            &abs.to_string_lossy(),
            Some("python"),
            &src,
            host_os,
            None,
            true,
            linux_distro.as_ref(),
        );
        let (status, detail) = match plan {
            Ok(p) if p.toolchain_ready && !p.steps.is_empty() => {
                match execute_plan_steps(&p.steps, abs.parent().unwrap_or(repo_root), None) {
                    Ok((out, _)) if out.contains(&ec.expected) => {
                        (MatrixStatus::Pass, "executed and matched stdout".into())
                    }
                    Ok((out, _)) => (
                        MatrixStatus::Fail,
                        format!("expected `{}`, got `{}`", ec.expected, out.trim()),
                    ),
                    Err(e) => (MatrixStatus::Fail, e),
                }
            }
            _ => (MatrixStatus::Skipped, "python toolchain not installed".into()),
        };
        edge_cases.push(EdgeCaseResult {
            name: ec.name.clone(),
            status,
            detail,
        });
    }

    // Synthetic long-path (>260 chars) & UNC validation via return-core
    let long_win = format!(r"C:\{}\hello.rs", "segment_".repeat(36));
    let long_info = inspect_platform_path(&long_win, TargetOs::Windows);
    edge_cases.push(EdgeCaseResult {
        name: "windows-long-path-prefix".into(),
        status: if long_info.needs_windows_long_path_prefix
            && long_info.windows_long_path.starts_with(r"\\?\")
        {
            MatrixStatus::Pass
        } else {
            MatrixStatus::Fail
        },
        detail: long_info.windows_long_path,
    });

    let unc_info = inspect_platform_path(r"\\fileserver\share\repo\main.rs", TargetOs::Windows);
    edge_cases.push(EdgeCaseResult {
        name: "windows-unc-path".into(),
        status: if unc_info.is_unc {
            MatrixStatus::Pass
        } else {
            MatrixStatus::Fail
        },
        detail: unc_info.normalized,
    });

    Ok(MatrixReport {
        host_os,
        rows,
        edge_cases,
    })
}

/// Renders the official Language Support Matrix in Markdown with the exact required columns:
/// `Language | Windows | Linux | Toolchain needed | Status`
pub fn render_markdown_matrix(report: &MatrixReport) -> String {
    let mut md = String::new();
    md.push_str("| Language | Windows | Linux | Toolchain needed | Status |\n");
    md.push_str("| :--- | :--- | :--- | :--- | :--- |\n");
    for row in &report.rows {
        md.push_str(&format!(
            "| {} (Tier {}) | {} | {} | `{}` | **{}** |\n",
            row.language,
            row.tier,
            row.windows.as_str(),
            row.linux.as_str(),
            row.toolchain_needed,
            row.status.as_str()
        ));
    }
    md
}
