//! `return-runner`: OS-aware language runner registry (`runners.toml`), toolchain discovery,
//! Windows/Linux/Deep-WSL command planning, process-tree execution, and clickable error parsing.

pub mod matrix;
pub mod process;
pub mod sandbox;
pub mod toolchain;

use camino::Utf8Path;
use regex::Regex;
use return_core::{PlatformDirs, TargetOs};
use return_remote::windows_path_to_wsl;
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use thiserror::Error;

pub use matrix::{
    render_markdown_matrix, run_fixture_matrix, EdgeCaseResult, FixtureManifest, LanguageMatrixRow,
    MatrixReport, MatrixStatus,
};
pub use process::{ManagedProcess, ProcessError, ProcessRunOutput};
pub use sandbox::{
    probe_sandbox_capabilities, wrap_command_with_sandbox, SandboxCapabilities, SandboxMode,
    SandboxPolicy, SandboxedInvocation,
};
pub use toolchain::{
    detect_host_linux_distro, discover_msvc_vcvarsall, format_linux_system_install_command,
    is_windows_app_execution_alias, parse_os_release, parse_shebang_command,
    resolve_toolchain_binary, version_manager_search_dirs, DetectedToolchain, LinuxDistroFamily,
    LinuxDistroInfo,
};

pub const DEFAULT_RUNNERS_TOML: &str = include_str!("../runners.toml");

#[derive(Debug, Error)]
pub enum RunnerError {
    #[error("Failed to parse runners.toml: {0}")]
    InvalidRegistry(String),
    #[error("Workspace is in Restricted Mode. Trust this workspace to run code.")]
    UntrustedWorkspace,
    #[error("No runner configured for file `{0}`")]
    UnsupportedFile(String),
    #[error("Process error: {0}")]
    Process(#[from] ProcessError),
}

pub type RunnerResult<T> = Result<T, RunnerError>;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LanguageRunnerSpec {
    pub id: String,
    pub name: String,
    pub tier: u8,
    pub extensions: Vec<String>,
    #[serde(default)]
    pub shebang_tokens: Vec<String>,
    #[serde(default)]
    pub windows_candidates: Vec<String>,
    #[serde(default)]
    pub linux_candidates: Vec<String>,
    #[serde(default)]
    pub windows_cmd: Vec<String>,
    #[serde(default)]
    pub windows_fallback_cmd: Vec<String>,
    #[serde(default)]
    pub windows_msvc_cmd: Vec<String>,
    #[serde(default)]
    pub windows_run_after_compile: Vec<String>,
    #[serde(default)]
    pub linux_cmd: Vec<String>,
    #[serde(default)]
    pub linux_run_after_compile: Vec<String>,
    #[serde(default)]
    pub cargo_project_cmd: Vec<String>,
    #[serde(default)]
    pub windows_install_user: String,
    #[serde(default)]
    pub linux_install_user: String,
    #[serde(default)]
    pub linux_apt_pkg: String,
    #[serde(default)]
    pub linux_dnf_pkg: String,
    #[serde(default)]
    pub linux_pacman_pkg: String,
}

#[derive(Debug, Clone, Deserialize)]
struct RunnersTomlRoot {
    runners: Vec<LanguageRunnerSpec>,
}

#[derive(Debug, Clone)]
pub struct RunnerRegistry {
    specs: Vec<LanguageRunnerSpec>,
}

impl RunnerRegistry {
    pub fn builtin() -> RunnerResult<Self> {
        Self::from_toml(DEFAULT_RUNNERS_TOML)
    }

    pub fn from_toml(raw: &str) -> RunnerResult<Self> {
        let root: RunnersTomlRoot =
            toml::from_str(raw).map_err(|e| RunnerError::InvalidRegistry(e.to_string()))?;
        Ok(Self {
            specs: root.runners,
        })
    }

    pub fn specs(&self) -> &[LanguageRunnerSpec] {
        &self.specs
    }

    pub fn find_for_file(
        &self,
        file_path: &str,
        language_id: Option<&str>,
        content: &str,
    ) -> Option<&LanguageRunnerSpec> {
        let utf8 = Utf8Path::new(file_path);
        let ext = utf8
            .extension()
            .map(|e| e.to_ascii_lowercase())
            .unwrap_or_default();

        if !ext.is_empty() {
            if let Some(spec) = self
                .specs
                .iter()
                .find(|s| s.extensions.iter().any(|e| e.eq_ignore_ascii_case(&ext)))
            {
                return Some(spec);
            }
        }

        if let Some(lang) = language_id {
            let lower = lang.to_ascii_lowercase();
            if let Some(spec) = self.specs.iter().find(|s| s.id == lower) {
                return Some(spec);
            }
        }

        if let Some(shebang) = parse_shebang_command(content) {
            if let Some(first) = shebang.first() {
                let bin = Path::new(first)
                    .file_name()
                    .and_then(|s| s.to_str())
                    .unwrap_or(first)
                    .to_ascii_lowercase();
                if let Some(spec) = self
                    .specs
                    .iter()
                    .find(|s| s.shebang_tokens.iter().any(|t| bin.starts_with(t)))
                {
                    return Some(spec);
                }
            }
        }

        None
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RunStep {
    pub program: String,
    pub args: Vec<String>,
    pub display: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct MissingToolchainHint {
    pub language_id: String,
    pub language_name: String,
    pub missing_binaries: Vec<String>,
    pub user_space_command: String,
    pub system_package_command: Option<String>,
    pub windows_store_alias_warning: Option<String>,
    pub note: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ResolvedRunPlan {
    pub language_id: String,
    pub language_name: String,
    pub target_os: TargetOs,
    pub wsl_distro: Option<String>,
    pub steps: Vec<RunStep>,
    pub cache_binary: Option<String>,
    pub uses_shebang: bool,
    pub msvc_vcvarsall: Option<String>,
    pub toolchain_ready: bool,
    pub missing_hint: Option<MissingToolchainHint>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ClickableErrorLink {
    pub file_path: String,
    pub line: usize,
    pub col: Option<usize>,
    pub raw: String,
}

fn expand_template(
    template: &[String],
    file_path: &str,
    dir: &str,
    stem: &str,
    cache_bin: &str,
    cache_dir: &str,
) -> Option<RunStep> {
    if template.is_empty() {
        return None;
    }
    let expanded: Vec<String> = template
        .iter()
        .map(|tok| {
            tok.replace("{file}", file_path)
                .replace("{dir}", dir)
                .replace("{stem}", stem)
                .replace("{cache_bin}", cache_bin)
                .replace("{cache_dir}", cache_dir)
        })
        .collect();
    let program = expanded[0].clone();
    let args = expanded[1..].to_vec();
    let display = expanded.join(" ");
    Some(RunStep {
        program,
        args,
        display,
    })
}

/// Builds an OS-aware run plan for `file_path` on Windows x64, Linux x64, or Deep WSL.
pub fn plan_file_run(
    registry: &RunnerRegistry,
    file_path: &str,
    language_id: Option<&str>,
    content: &str,
    target_os: TargetOs,
    wsl_distro: Option<&str>,
    workspace_trusted: bool,
    linux_distro: Option<&LinuxDistroInfo>,
) -> RunnerResult<ResolvedRunPlan> {
    if !workspace_trusted {
        return Err(RunnerError::UntrustedWorkspace);
    }

    let spec = registry
        .find_for_file(file_path, language_id, content)
        .ok_or_else(|| RunnerError::UnsupportedFile(file_path.to_string()))?;

    // If running inside Deep WSL on Windows, plan using Linux conventions wrapped in `wsl.exe`.
    let effective_os = if wsl_distro.is_some() {
        TargetOs::Linux
    } else {
        target_os
    };

    let effective_file = if wsl_distro.is_some() {
        windows_path_to_wsl(file_path).unwrap_or_else(|_| file_path.replace('\\', "/"))
    } else {
        file_path.to_string()
    };

    let path_obj = Path::new(&effective_file);
    let stem = path_obj
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("program")
        .to_string();
    let dir = path_obj
        .parent()
        .and_then(|p| p.to_str())
        .filter(|s| !s.is_empty())
        .unwrap_or(".")
        .to_string();

    let cache_dir_buf = PlatformDirs::resolve()
        .map(|d| PathBuf::from(d.run_cache_dir))
        .unwrap_or_else(|_| std::env::temp_dir().join("return-run-cache"));
    let cache_dir_str = if wsl_distro.is_some() {
        "/tmp/return-run-cache".to_string()
    } else {
        cache_dir_buf.to_string_lossy().to_string()
    };

    let bin_suffix = if effective_os == TargetOs::Windows {
        ".exe"
    } else {
        ""
    };
    let cache_bin_str = if wsl_distro.is_some() {
        format!("/tmp/return-run-cache/{stem}")
    } else {
        cache_dir_buf
            .join(format!("{stem}{bin_suffix}"))
            .to_string_lossy()
            .to_string()
    };

    // Probe candidate binaries on host OS (skipped when delegating to WSL toolchain).
    let candidates = match effective_os {
        TargetOs::Windows => &spec.windows_candidates,
        TargetOs::Linux => &spec.linux_candidates,
    };

    let mut resolved_tool: Option<DetectedToolchain> = None;
    let mut saw_windows_store_alias = false;
    if wsl_distro.is_none() {
        for cand in candidates {
            let probe = resolve_toolchain_binary(cand, effective_os);
            if probe.rejected_windows_store_alias {
                saw_windows_store_alias = true;
            }
            if probe.available {
                resolved_tool = Some(probe);
                break;
            }
        }
    }

    let mut steps = Vec::new();
    let mut uses_shebang = false;
    let mut msvc_vcvarsall = None;

    // Respect Linux shebangs on script files (`#!/usr/bin/env ...`)
    if effective_os == TargetOs::Linux && spec.id == "shell" {
        if let Some(mut shebang_argv) = parse_shebang_command(content) {
            shebang_argv.push(effective_file.clone());
            let program = shebang_argv[0].clone();
            let args = shebang_argv[1..].to_vec();
            let display = shebang_argv.join(" ");
            steps.push(RunStep {
                program,
                args,
                display,
            });
            uses_shebang = true;
        }
    }

    if steps.is_empty() {
        match effective_os {
            TargetOs::Windows => {
                // If MSVC `cl` was chosen and clang/gcc were absent, wrap with `vcvarsall.bat x64 && cl.exe ...`
                let using_msvc = resolved_tool
                    .as_ref()
                    .and_then(|t| t.msvc_vcvarsall.clone());

                if let Some(vcvars) = using_msvc {
                    msvc_vcvarsall = Some(vcvars.clone());
                    if let Some(compile_step) = expand_template(
                        &spec.windows_msvc_cmd,
                        &effective_file,
                        &dir,
                        &stem,
                        &cache_bin_str,
                        &cache_dir_str,
                    ) {
                        let wrapped = format!(
                            "call \"{vcvars}\" x64 >nul && {}",
                            compile_step.display
                        );
                        steps.push(RunStep {
                            program: "cmd.exe".to_string(),
                            args: vec!["/C".to_string(), wrapped.clone()],
                            display: wrapped,
                        });
                    }
                } else {
                    let chosen_template = if resolved_tool
                        .as_ref()
                        .map(|t| t.binary_name == "python" || t.binary_name == "powershell")
                        .unwrap_or(false)
                        && !spec.windows_fallback_cmd.is_empty()
                    {
                        &spec.windows_fallback_cmd
                    } else {
                        &spec.windows_cmd
                    };

                    if let Some(step) = expand_template(
                        chosen_template,
                        &effective_file,
                        &dir,
                        &stem,
                        &cache_bin_str,
                        &cache_dir_str,
                    ) {
                        steps.push(step);
                    }
                }

                if let Some(run_step) = expand_template(
                    &spec.windows_run_after_compile,
                    &effective_file,
                    &dir,
                    &stem,
                    &cache_bin_str,
                    &cache_dir_str,
                ) {
                    steps.push(run_step);
                }
            }
            TargetOs::Linux => {
                if let Some(step) = expand_template(
                    &spec.linux_cmd,
                    &effective_file,
                    &dir,
                    &stem,
                    &cache_bin_str,
                    &cache_dir_str,
                ) {
                    steps.push(step);
                }
                if let Some(run_step) = expand_template(
                    &spec.linux_run_after_compile,
                    &effective_file,
                    &dir,
                    &stem,
                    &cache_bin_str,
                    &cache_dir_str,
                ) {
                    steps.push(run_step);
                }
            }
        }
    }

    // Wrap each step in `wsl.exe -d <distro> --` when targeting Deep WSL from Windows.
    if let Some(distro) = wsl_distro {
        steps = steps
            .into_iter()
            .map(|step| {
                let mut wsl_args = vec![
                    "-d".to_string(),
                    distro.to_string(),
                    "--".to_string(),
                    step.program,
                ];
                wsl_args.extend(step.args);
                let display = format!("wsl.exe {}", wsl_args.join(" "));
                RunStep {
                    program: "wsl.exe".to_string(),
                    args: wsl_args,
                    display,
                }
            })
            .collect();
    }

    let toolchain_ready = wsl_distro.is_some() || resolved_tool.is_some() || candidates.is_empty();
    let missing_hint = if toolchain_ready {
        None
    } else {
        let user_space_command = match effective_os {
            TargetOs::Windows => spec.windows_install_user.clone(),
            TargetOs::Linux => spec.linux_install_user.clone(),
        };
        let system_package_command = if effective_os == TargetOs::Linux {
            let family = linux_distro
                .map(|d| d.family)
                .unwrap_or(LinuxDistroFamily::UbuntuDebian);
            format_linux_system_install_command(
                family,
                &spec.linux_apt_pkg,
                &spec.linux_dnf_pkg,
                &spec.linux_pacman_pkg,
            )
        } else {
            None
        };
        let windows_store_alias_warning = if saw_windows_store_alias {
            Some(
                "Skipped Windows App Execution Alias in Microsoft\\WindowsApps (Store stub). Install a real Python runtime or disable the Store alias in Settings > Apps > Advanced app settings > App execution aliases."
                    .to_string(),
            )
        } else {
            None
        };
        Some(MissingToolchainHint {
            language_id: spec.id.clone(),
            language_name: spec.name.clone(),
            missing_binaries: candidates.clone(),
            user_space_command,
            system_package_command,
            windows_store_alias_warning,
            note: "User-space installation is preferred; system package commands are never executed silently with sudo or UAC."
                .to_string(),
        })
    };

    let has_cache_bin = !spec.windows_run_after_compile.is_empty()
        || !spec.linux_run_after_compile.is_empty();

    Ok(ResolvedRunPlan {
        language_id: spec.id.clone(),
        language_name: spec.name.clone(),
        target_os,
        wsl_distro: wsl_distro.map(|s| s.to_string()),
        steps,
        cache_binary: has_cache_bin.then_some(cache_bin_str),
        uses_shebang,
        msvc_vcvarsall,
        toolchain_ready,
        missing_hint,
    })
}

/// Extracts clickable compiler/runtime error locations across Tier 1 languages:
/// - Rust / GCC / Clang / Go / TypeScript / Java: `src/main.rs:42:9`
/// - Python traceback: `File "app.py", line 18`
/// - Windows MSVC `cl.exe`: `main.cpp(24): error C2065`
pub fn parse_clickable_error_links(lines: &[String]) -> Vec<ClickableErrorLink> {
    let colon_re = Regex::new(r"([A-Za-z0-9_./\\-]+\.[A-Za-z0-9]+):(\d+)(?::(\d+))?").unwrap();
    let py_re = Regex::new(r#"File\s+"([^"]+)",\s+line\s+(\d+)"#).unwrap();
    let msvc_re = Regex::new(r"([A-Za-z0-9_./\\-]+\.[A-Za-z0-9]+)\((\d+)(?:,(\d+))?\)\s*:").unwrap();

    let mut out = Vec::new();
    for line in lines {
        for cap in py_re.captures_iter(line) {
            if let Ok(ln) = cap[2].parse::<usize>() {
                out.push(ClickableErrorLink {
                    file_path: cap[1].to_string(),
                    line: ln,
                    col: None,
                    raw: cap[0].to_string(),
                });
            }
        }
        for cap in msvc_re.captures_iter(line) {
            if let Ok(ln) = cap[2].parse::<usize>() {
                out.push(ClickableErrorLink {
                    file_path: cap[1].to_string(),
                    line: ln,
                    col: cap.get(3).and_then(|m| m.as_str().parse::<usize>().ok()),
                    raw: cap[0].to_string(),
                });
            }
        }
        for cap in colon_re.captures_iter(line) {
            if let Ok(ln) = cap[2].parse::<usize>() {
                out.push(ClickableErrorLink {
                    file_path: cap[1].to_string(),
                    line: ln,
                    col: cap.get(3).and_then(|m| m.as_str().parse::<usize>().ok()),
                    raw: cap[0].to_string(),
                });
            }
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn loads_embedded_runners_toml_tier1_languages() {
        let reg = RunnerRegistry::builtin().expect("embedded runners.toml must parse");
        assert!(reg.specs().len() >= 10);
        assert!(reg.find_for_file("main.py", None, "").is_some());
        assert!(reg.find_for_file("app.ts", None, "").is_some());
        assert!(reg.find_for_file("main.rs", None, "").is_some());
        assert!(reg.find_for_file("deploy.ps1", None, "").is_some());
    }

    #[test]
    fn rejects_windows_app_execution_alias_python_stub() {
        let fake = Path::new(r"C:\Users\dev\AppData\Local\Microsoft\WindowsApps\python.exe");
        assert!(is_windows_app_execution_alias(fake));

        let real = Path::new(r"C:\Users\dev\AppData\Local\Programs\Python\Python312\python.exe");
        assert!(!is_windows_app_execution_alias(real));
    }

    #[test]
    fn parses_linux_os_release_and_builds_distro_commands() {
        let fedora = parse_os_release("ID=fedora\nVERSION_ID=40\nPRETTY_NAME=\"Fedora Linux 40\"\n");
        assert_eq!(fedora.family, LinuxDistroFamily::FedoraRhel);
        assert_eq!(
            format_linux_system_install_command(fedora.family, "build-essential", "gcc-c++", "base-devel")
                .as_deref(),
            Some("sudo dnf install -y gcc-c++")
        );

        let ubuntu = parse_os_release("ID=ubuntu\nID_LIKE=debian\nVERSION_ID=\"24.04\"\n");
        assert_eq!(ubuntu.family, LinuxDistroFamily::UbuntuDebian);
        assert!(
            format_linux_system_install_command(ubuntu.family, "build-essential", "gcc", "base-devel")
                .unwrap()
                .contains("apt install -y build-essential")
        );

        let arch = parse_os_release("ID=arch\nPRETTY_NAME=\"Arch Linux\"\n");
        assert_eq!(arch.family, LinuxDistroFamily::Arch);
        assert_eq!(
            format_linux_system_install_command(arch.family, "build-essential", "gcc", "base-devel")
                .as_deref(),
            Some("sudo pacman -S --needed base-devel")
        );
    }

    #[test]
    fn plans_windows_exe_suffix_and_linux_shebang_and_deep_wsl() {
        let reg = RunnerRegistry::builtin().unwrap();

        let win_rs = plan_file_run(
            &reg,
            r"C:\work\hello.rs",
            Some("rust"),
            "fn main() {}",
            TargetOs::Windows,
            None,
            true,
            None,
        )
        .unwrap();
        assert!(win_rs.cache_binary.as_deref().unwrap().ends_with("hello.exe"));

        let lin_sh = plan_file_run(
            &reg,
            "/home/dev/tool.sh",
            Some("shell"),
            "#!/usr/bin/env zsh\necho hi\n",
            TargetOs::Linux,
            None,
            true,
            None,
        )
        .unwrap();
        assert!(lin_sh.uses_shebang);
        assert_eq!(lin_sh.steps[0].program, "zsh");

        let wsl_py = plan_file_run(
            &reg,
            r"C:\work\script.py",
            Some("python"),
            "print('ok')",
            TargetOs::Windows,
            Some("Ubuntu-24.04"),
            true,
            None,
        )
        .unwrap();
        assert_eq!(wsl_py.steps[0].program, "wsl.exe");
        assert!(wsl_py.steps[0].display.contains("/mnt/c/work/script.py"));
    }

    #[test]
    fn workspace_trust_gates_runner_planning() {
        let reg = RunnerRegistry::builtin().unwrap();
        let err = plan_file_run(
            &reg,
            "main.py",
            Some("python"),
            "print(1)",
            TargetOs::Linux,
            None,
            false,
            None,
        )
        .unwrap_err();
        assert!(matches!(err, RunnerError::UntrustedWorkspace));
    }

    #[test]
    fn parses_clickable_errors_across_python_msvc_and_gcc() {
        let lines = vec![
            r#"  File "src/app.py", line 14, in <module>"#.to_string(),
            r"src\main.cpp(27): error C2065: 'foo': undeclared identifier".to_string(),
            r"src/lib.rs:88:12: expected `;`".to_string(),
        ];
        let links = parse_clickable_error_links(&lines);
        assert!(links.iter().any(|l| l.file_path == "src/app.py" && l.line == 14));
        assert!(links.iter().any(|l| l.file_path == r"src\main.cpp" && l.line == 27));
        assert!(links.iter().any(|l| l.file_path == "src/lib.rs" && l.line == 88 && l.col == Some(12)));
    }
}
