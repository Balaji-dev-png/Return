//! Phase 6 Search & Navigation engine: Preserve Case replacement, Replace-in-Files
//! preview hunks, and Call / Type Hierarchy analyzers.

use serde::{Deserialize, Serialize};
use std::collections::BTreeSet;

/// Transform `replacement` to mirror the casing pattern of `matched` (VS Code Preserve Case).
pub fn preserve_case_replace(matched: &str, replacement: &str) -> String {
    if matched.is_empty() || replacement.is_empty() {
        return replacement.to_string();
    }
    let alpha: Vec<char> = matched.chars().filter(|c| c.is_alphabetic()).collect();
    if alpha.is_empty() {
        return replacement.to_string();
    }
    if alpha.iter().all(|c| c.is_uppercase()) {
        return replacement.to_uppercase();
    }
    if alpha.iter().all(|c| c.is_lowercase()) {
        return replacement.to_lowercase();
    }
    let first_upper = alpha[0].is_uppercase();
    let rest_lower = alpha.iter().skip(1).all(|c| c.is_lowercase());
    if first_upper && rest_lower {
        let mut chars = replacement.chars();
        if let Some(first) = chars.next() {
            return format!("{}{}", first.to_uppercase(), chars.as_str().to_lowercase());
        }
    }
    replacement.to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct ReplacePreviewHunk {
    pub file_path: String,
    pub line_index: usize,
    pub original_line: String,
    pub replaced_line: String,
    pub match_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct HierarchyNode {
    pub symbol: String,
    pub kind: String,
    pub file_path: String,
    pub line_index: usize,
    pub detail: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct CallHierarchyResult {
    pub target: String,
    pub incoming: Vec<HierarchyNode>,
    pub outgoing: Vec<HierarchyNode>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct TypeHierarchyResult {
    pub target: String,
    pub supertypes: Vec<HierarchyNode>,
    pub subtypes: Vec<HierarchyNode>,
}

/// Analyze incoming & outgoing call sites for `target_fn` across workspace buffers.
pub fn build_call_hierarchy(
    files: &[(String, String)],
    target_fn: &str,
) -> CallHierarchyResult {
    let mut incoming = Vec::new();
    let mut outgoing_names = BTreeSet::new();
    let mut outgoing = Vec::new();

    for (path, content) in files {
        let lines: Vec<&str> = content.lines().collect();
        let mut current_fn: Option<(String, usize)> = None;
        let mut brace_depth: i32 = 0;

        for (idx, line) in lines.iter().enumerate() {
            let trimmed = line.trim();
            if let Some(name) = extract_fn_decl_name(trimmed) {
                current_fn = Some((name, idx));
                brace_depth = 0;
            }

            if let Some((ref enclosing, decl_line)) = current_fn {
                // Incoming: another function calls target_fn(...)
                if enclosing != target_fn && contains_call(trimmed, target_fn) {
                    incoming.push(HierarchyNode {
                        symbol: enclosing.clone(),
                        kind: "fn".to_string(),
                        file_path: path.clone(),
                        line_index: idx,
                        detail: format!("calls {target_fn}() inside {enclosing} (L{})", decl_line + 1),
                    });
                }

                // Outgoing: inside target_fn, collect callees
                if enclosing == target_fn && idx > decl_line {
                    for callee in extract_callees(trimmed) {
                        if callee != target_fn && outgoing_names.insert(callee.clone()) {
                            outgoing.push(HierarchyNode {
                                symbol: callee,
                                kind: "call".to_string(),
                                file_path: path.clone(),
                                line_index: idx,
                                detail: trimmed.to_string(),
                            });
                        }
                    }
                }
            }

            brace_depth += line.matches('{').count() as i32;
            brace_depth -= line.matches('}').count() as i32;
            if brace_depth <= 0 && trimmed.contains('}') {
                current_fn = None;
            }
        }
    }

    CallHierarchyResult {
        target: target_fn.to_string(),
        incoming,
        outgoing,
    }
}

/// Analyze supertypes (extends / implements / impl Trait for Type) and subtypes.
pub fn build_type_hierarchy(
    files: &[(String, String)],
    target_type: &str,
) -> TypeHierarchyResult {
    let mut supertypes = Vec::new();
    let mut subtypes = Vec::new();

    for (path, content) in files {
        for (idx, line) in content.lines().enumerate() {
            let trimmed = line.trim();

            // Rust: `impl Trait for Type`
            if trimmed.starts_with("impl ") && trimmed.contains(" for ") {
                if let Some((lhs, rhs)) = trimmed.trim_start_matches("impl ").split_once(" for ") {
                    let trait_name = lhs.split(['<', '{', ' ']).next().unwrap_or("").trim();
                    let struct_name = rhs.split(['<', '{', ' ']).next().unwrap_or("").trim();
                    if struct_name == target_type && !trait_name.is_empty() {
                        supertypes.push(HierarchyNode {
                            symbol: trait_name.to_string(),
                            kind: "trait".to_string(),
                            file_path: path.clone(),
                            line_index: idx,
                            detail: trimmed.to_string(),
                        });
                    } else if trait_name == target_type && !struct_name.is_empty() {
                        subtypes.push(HierarchyNode {
                            symbol: struct_name.to_string(),
                            kind: "impl".to_string(),
                            file_path: path.clone(),
                            line_index: idx,
                            detail: trimmed.to_string(),
                        });
                    }
                }
            }

            // TypeScript/Java/Python class/interface extends / implements
            if (trimmed.contains("class ") || trimmed.contains("interface "))
                && (trimmed.contains(" extends ") || trimmed.contains(" implements "))
            {
                let tokens: Vec<&str> = trimmed
                    .split(|c: char| !c.is_alphanumeric() && c != '_')
                    .filter(|t| !t.is_empty())
                    .collect();
                if let Some(pos) = tokens.iter().position(|&t| t == "class" || t == "interface") {
                    if let Some(&decl_name) = tokens.get(pos + 1) {
                        for kw in ["extends", "implements"] {
                            if let Some(kp) = tokens.iter().position(|&t| t == kw) {
                                if let Some(&parent) = tokens.get(kp + 1) {
                                    if decl_name == target_type {
                                        supertypes.push(HierarchyNode {
                                            symbol: parent.to_string(),
                                            kind: kw.to_string(),
                                            file_path: path.clone(),
                                            line_index: idx,
                                            detail: trimmed.to_string(),
                                        });
                                    } else if parent == target_type {
                                        subtypes.push(HierarchyNode {
                                            symbol: decl_name.to_string(),
                                            kind: "subtype".to_string(),
                                            file_path: path.clone(),
                                            line_index: idx,
                                            detail: trimmed.to_string(),
                                        });
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    TypeHierarchyResult {
        target: target_type.to_string(),
        supertypes,
        subtypes,
    }
}

fn extract_fn_decl_name(trimmed: &str) -> Option<String> {
    for marker in ["fn ", "function ", "def "] {
        if let Some(pos) = trimmed.find(marker) {
            let after = &trimmed[pos + marker.len()..];
            let name: String = after
                .chars()
                .take_while(|c| c.is_alphanumeric() || *c == '_')
                .collect();
            if !name.is_empty() {
                return Some(name);
            }
        }
    }
    None
}

fn contains_call(line: &str, target: &str) -> bool {
    let needle = format!("{target}(");
    if let Some(idx) = line.find(&needle) {
        if idx == 0 {
            return true;
        }
        let prev = line[..idx].chars().next_back().unwrap_or(' ');
        return !prev.is_alphanumeric() && prev != '_';
    }
    false
}

fn extract_callees(line: &str) -> Vec<String> {
    let skip = ["if", "for", "while", "match", "switch", "return", "catch", "fn", "function"];
    let mut out = Vec::new();
    let bytes = line.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'(' && i > 0 {
            let mut j = i;
            while j > 0 && (bytes[j - 1].is_ascii_alphanumeric() || bytes[j - 1] == b'_') {
                j -= 1;
            }
            if j < i {
                let name = &line[j..i];
                if !skip.contains(&name) && name.chars().next().is_some_and(|c| c.is_alphabetic() || c == '_') {
                    out.push(name.to_string());
                }
            }
        }
        i += 1;
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn preserve_case_handles_upper_title_lower() {
        assert_eq!(preserve_case_replace("BUFFER", "rope"), "ROPE");
        assert_eq!(preserve_case_replace("Buffer", "rope"), "Rope");
        assert_eq!(preserve_case_replace("buffer", "Rope"), "rope");
    }

    #[test]
    fn builds_call_and_type_hierarchies() {
        let files = vec![(
            "src/lib.rs".to_string(),
            "trait Editor {}\nstruct Monolith {}\nimpl Editor for Monolith {}\nfn render() { draw(); }\nfn main() { render(); }\n".to_string(),
        )];
        let calls = build_call_hierarchy(&files, "render");
        assert_eq!(calls.incoming.len(), 1);
        assert_eq!(calls.incoming[0].symbol, "main");
        assert_eq!(calls.outgoing.len(), 1);
        assert_eq!(calls.outgoing[0].symbol, "draw");

        let types = build_type_hierarchy(&files, "Monolith");
        assert_eq!(types.supertypes.len(), 1);
        assert_eq!(types.supertypes[0].symbol, "Editor");
    }
}
