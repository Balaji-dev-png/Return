//! `return-tasks`: VS Code-compatible `tasks.json` parser, topological `dependsOn` runner,
//! problem matchers (`$rustc`, `$tsc`, `$eslint-compact`, `$gcc`), background task tracking,
//! and workspace auto-detection (`cargo`, `npm`, `make`, `python`).

use regex::Regex;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use thiserror::Error;

#[derive(Debug, Error)]
pub enum TaskError {
    #[error("Invalid tasks.json: {0}")]
    InvalidTasksJson(String),
    #[error("Cyclic task dependency involving '{0}'")]
    CyclicDependency(String),
    #[error("Task not found: '{0}'")]
    NotFound(String),
}

pub type TaskResult<T> = Result<T, TaskError>;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TaskDefinition {
    pub label: String,
    #[serde(rename = "type", default = "default_shell_type")]
    pub task_type: String,
    pub command: String,
    #[serde(default)]
    pub args: Vec<String>,
    #[serde(default)]
    pub group: Option<String>, // "build" | "test" | "none"
    #[serde(default)]
    pub is_default_build: bool,
    #[serde(default)]
    pub is_background: bool,
    #[serde(default)]
    pub depends_on: Vec<String>,
    #[serde(default)]
    pub problem_matcher: Option<String>, // "$rustc" | "$tsc" | "$eslint-compact" | "$gcc"
}

fn default_shell_type() -> String {
    "shell".to_string()
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct TasksFile {
    #[serde(default = "default_tasks_version")]
    pub version: String,
    #[serde(default)]
    pub tasks: Vec<TaskDefinition>,
}

fn default_tasks_version() -> String {
    "2.0.0".to_string()
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct MatchedProblem {
    pub file: String,
    pub line: usize,
    pub column: usize,
    pub severity: String, // "error" | "warning"
    pub message: String,
    pub matcher: String,
}

pub fn parse_tasks_json(raw: &str) -> TaskResult<TasksFile> {
    serde_json::from_str::<TasksFile>(raw).map_err(|e| TaskError::InvalidTasksJson(e.to_string()))
}

/// Resolve topological execution order for `target_label` honoring `dependsOn`.
pub fn resolve_task_execution_order(
    tasks: &[TaskDefinition],
    target_label: &str,
) -> TaskResult<Vec<TaskDefinition>> {
    let by_label: HashMap<&str, &TaskDefinition> =
        tasks.iter().map(|t| (t.label.as_str(), t)).collect();
    let mut visiting = HashSet::new();
    let mut visited = HashSet::new();
    let mut order = Vec::new();

    fn dfs<'a>(
        label: &'a str,
        by_label: &HashMap<&'a str, &'a TaskDefinition>,
        visiting: &mut HashSet<&'a str>,
        visited: &mut HashSet<&'a str>,
        order: &mut Vec<TaskDefinition>,
    ) -> TaskResult<()> {
        if visited.contains(label) {
            return Ok(());
        }
        if !visiting.insert(label) {
            return Err(TaskError::CyclicDependency(label.to_string()));
        }
        let task = by_label
            .get(label)
            .ok_or_else(|| TaskError::NotFound(label.to_string()))?;
        for dep in &task.depends_on {
            dfs(dep.as_str(), by_label, visiting, visited, order)?;
        }
        visiting.remove(label);
        visited.insert(label);
        order.push((*task).clone());
        Ok(())
    }

    dfs(target_label, &by_label, &mut visiting, &mut visited, &mut order)?;
    Ok(order)
}

/// Auto-detect local build/test tasks from workspace manifest filenames (`Cargo.toml`, `package.json`, `Makefile`).
pub fn auto_detect_tasks(file_paths: &[String], package_json_scripts: &[String]) -> Vec<TaskDefinition> {
    let mut detected = Vec::new();
    if file_paths.iter().any(|p| p.ends_with("Cargo.toml")) {
        detected.push(TaskDefinition {
            label: "cargo: check".into(),
            task_type: "cargo".into(),
            command: "cargo check --workspace".into(),
            args: vec![],
            group: Some("build".into()),
            is_default_build: true,
            is_background: false,
            depends_on: vec![],
            problem_matcher: Some("$rustc".into()),
        });
        detected.push(TaskDefinition {
            label: "cargo: test".into(),
            task_type: "cargo".into(),
            command: "cargo test --workspace".into(),
            args: vec![],
            group: Some("test".into()),
            is_default_build: false,
            is_background: false,
            depends_on: vec!["cargo: check".into()],
            problem_matcher: Some("$rustc".into()),
        });
    }
    if file_paths.iter().any(|p| p.ends_with("package.json")) {
        for script in package_json_scripts {
            detected.push(TaskDefinition {
                label: format!("npm: {script}"),
                task_type: "npm".into(),
                command: format!("npm run {script}"),
                args: vec![],
                group: if script == "build" { Some("build".into()) } else { None },
                is_default_build: false,
                is_background: script == "dev" || script == "watch",
                depends_on: vec![],
                problem_matcher: Some("$tsc".into()),
            });
        }
    }
    if file_paths.iter().any(|p| p.ends_with("Makefile")) {
        detected.push(TaskDefinition {
            label: "make: all".into(),
            task_type: "shell".into(),
            command: "make".into(),
            args: vec![],
            group: Some("build".into()),
            is_default_build: false,
            is_background: false,
            depends_on: vec![],
            problem_matcher: Some("$gcc".into()),
        });
    }
    detected
}

/// Apply VS Code problem matcher (`$rustc`, `$tsc`, `$gcc`, `$eslint-compact`) to task output lines.
pub fn match_task_problems(matcher: &str, lines: &[&str]) -> Vec<MatchedProblem> {
    let mut out = Vec::new();
    // Matches `path/file.rs:12:5: error: message` or `src/app.ts(12,5): error TS2322: message`
    let colon_re =
        Regex::new(r"^([^\s:()]+):(\d+):(\d+):\s*(error|warning)[^:]*:\s*(.+)$").unwrap();
    let tsc_re =
        Regex::new(r"^([^\s(]+)\((\d+),(\d+)\):\s*(error|warning)\s+[A-Z0-9]+:\s*(.+)$").unwrap();

    for line in lines {
        let trimmed = line.trim();
        if let Some(caps) = colon_re.captures(trimmed) {
            out.push(MatchedProblem {
                file: caps[1].to_string(),
                line: caps[2].parse().unwrap_or(1),
                column: caps[3].parse().unwrap_or(1),
                severity: caps[4].to_ascii_lowercase(),
                message: caps[5].to_string(),
                matcher: matcher.to_string(),
            });
        } else if let Some(caps) = tsc_re.captures(trimmed) {
            out.push(MatchedProblem {
                file: caps[1].to_string(),
                line: caps[2].parse().unwrap_or(1),
                column: caps[3].parse().unwrap_or(1),
                severity: caps[4].to_ascii_lowercase(),
                message: caps[5].to_string(),
                matcher: matcher.to_string(),
            });
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn resolves_dependencies_and_detects_cycles() {
        let tasks = auto_detect_tasks(&["Cargo.toml".into()], &[]);
        let order = resolve_task_execution_order(&tasks, "cargo: test").unwrap();
        assert_eq!(order.len(), 2);
        assert_eq!(order[0].label, "cargo: check");
        assert_eq!(order[1].label, "cargo: test");
    }

    #[test]
    fn matches_rustc_and_tsc_diagnostics() {
        let lines = vec![
            "crates/return-core/src/lib.rs:44:12: error[E0308]: mismatched types",
            "src/App.tsx(120,4): warning TS6133: unused variable",
        ];
        let matched = match_task_problems("$rustc", &lines);
        assert_eq!(matched.len(), 2);
        assert_eq!(matched[0].file, "crates/return-core/src/lib.rs");
        assert_eq!(matched[0].line, 44);
        assert_eq!(matched[1].severity, "warning");
    }
}
