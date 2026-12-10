//! Emmet abbreviation expansion, explicit `#region`/`#endregion` fold markers,
//! and import organizer in Rust (`return-syntax`).

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RegionFold {
    pub start_line: usize,
    pub end_line: usize,
    pub label: String,
}

/// Extracts `#region` / `#endregion` and `// region` / `// endregion` folding markers.
pub fn extract_region_markers(content: &str) -> Vec<RegionFold> {
    let mut stack: Vec<(usize, String)> = Vec::new();
    let mut regions = Vec::new();

    for (idx, line) in content.lines().enumerate() {
        let trimmed = line.trim();
        let lower = trimmed.to_ascii_lowercase();
        if lower.starts_with("//#region")
            || lower.starts_with("// #region")
            || lower.starts_with("// region")
            || lower.starts_with("#region")
            || lower.starts_with("<!-- #region")
        {
            stack.push((idx, trimmed.to_string()));
        } else if lower.starts_with("//#endregion")
            || lower.starts_with("// #endregion")
            || lower.starts_with("// endregion")
            || lower.starts_with("#endregion")
            || lower.starts_with("<!-- #endregion")
        {
            if let Some((start_line, label)) = stack.pop() {
                if idx > start_line {
                    regions.push(RegionFold {
                        start_line,
                        end_line: idx,
                        label,
                    });
                }
            }
        }
    }

    regions.sort_by_key(|r| r.start_line);
    regions
}

/// Expands common VS Code Emmet abbreviations (e.g. `div.card>h2+ul>li*3`) into indented HTML.
pub fn expand_emmet_abbreviation(abbr: &str, indent_unit: &str) -> Option<String> {
    let clean = abbr.trim();
    if clean.is_empty() || clean.contains(' ') {
        return None;
    }
    if clean == "!" {
        return Some(format!(
            "<!DOCTYPE html>\n<html lang=\"en\">\n<head>\n{indent_unit}<meta charset=\"UTF-8\" />\n{indent_unit}<title>Document</title>\n</head>\n<body>\n{indent_unit}\n</body>\n</html>"
        ));
    }

    fn render_chain(parts: &[&str], depth: usize, indent_unit: &str) -> Option<String> {
        let head = parts.first()?;
        let siblings: Vec<&str> = head.split('+').collect();
        let pad = indent_unit.repeat(depth);
        let mut out = Vec::new();

        for (sib_idx, sib) in siblings.iter().enumerate() {
            let (raw_tag, count) = match sib.rsplit_once('*') {
                Some((left, n_str)) => (left, n_str.parse::<usize>().ok()?.clamp(1, 20)),
                None => (*sib, 1),
            };
            let mut tag = String::new();
            let mut id = String::new();
            let mut classes = Vec::new();
            let mut mode = 't';
            let mut cur = String::new();

            for ch in raw_tag.chars() {
                if ch == '.' || ch == '#' {
                    match mode {
                        't' => tag = cur.clone(),
                        '#' => id = cur.clone(),
                        '.' => classes.push(cur.clone()),
                        _ => {}
                    }
                    cur.clear();
                    mode = ch;
                } else if ch.is_ascii_alphanumeric() || ch == '-' || ch == '_' {
                    cur.push(ch);
                } else {
                    return None;
                }
            }
            match mode {
                't' => tag = cur,
                '#' => id = cur,
                '.' => classes.push(cur),
                _ => {}
            }
            if tag.is_empty() {
                tag = "div".to_string();
            }

            let mut attrs = String::new();
            if !id.is_empty() {
                attrs.push_str(&format!(" id=\"{id}\""));
            }
            if !classes.is_empty() {
                attrs.push_str(&format!(" class=\"{}\"", classes.join(" ")));
            }

            let is_last_sibling = sib_idx + 1 == siblings.len();
            let child_html = if is_last_sibling && parts.len() > 1 {
                Some(render_chain(&parts[1..], depth + 1, indent_unit)?)
            } else {
                None
            };

            for _ in 0..count {
                if let Some(ref child) = child_html {
                    out.push(format!("{pad}<{tag}{attrs}>\n{child}\n{pad}</{tag}>"));
                } else {
                    out.push(format!("{pad}<{tag}{attrs}></{tag}>"));
                }
            }
        }

        Some(out.join("\n"))
    }

    let chain: Vec<&str> = clean.split('>').collect();
    if chain.len() == 1
        && !clean.contains('.')
        && !clean.contains('#')
        && !clean.contains('*')
        && !clean.contains('+')
    {
        return None;
    }
    render_chain(&chain, 0, indent_unit)
}

/// Organizes & deduplicates top-level `use` / `import` statements (Rust, TS/JS, Python).
pub fn organize_imports(content: &str, language: &str) -> String {
    let lines: Vec<&str> = content.lines().collect();
    let is_import = |l: &str| {
        let t = l.trim();
        match language {
            "rust" => t.starts_with("use ") && t.ends_with(';'),
            "python" => t.starts_with("import ") || t.starts_with("from "),
            "typescript" | "javascript" => t.starts_with("import "),
            _ => false,
        }
    };

    let mut import_lines: Vec<String> = Vec::new();
    let mut rest_lines: Vec<String> = Vec::new();
    let mut seen_non_import = false;

    for line in lines {
        if !seen_non_import && (is_import(line) || (import_lines.len() > 0 && line.trim().is_empty())) {
            if is_import(line) {
                let s = line.to_string();
                if !import_lines.contains(&s) {
                    import_lines.push(s);
                }
            }
        } else {
            seen_non_import = true;
            rest_lines.push(line.to_string());
        }
    }

    if import_lines.is_empty() {
        return content.to_string();
    }
    import_lines.sort();
    let mut out = import_lines.join("\n");
    if !rest_lines.is_empty() {
        out.push_str("\n\n");
        out.push_str(&rest_lines.join("\n"));
    }
    if content.ends_with('\n') {
        out.push('\n');
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn expands_emmet_nested_and_multiplied_tags() {
        let html = expand_emmet_abbreviation("section.hero>h1+ul>li*2", "  ").unwrap();
        assert!(html.contains("<section class=\"hero\">"));
        assert!(html.contains("<h1></h1>"));
        assert_eq!(html.matches("<li></li>").count(), 2);
    }

    #[test]
    fn extracts_region_fold_markers_and_organizes_imports() {
        let src = "// #region core\nlet a = 1;\n// #endregion\n";
        let regions = extract_region_markers(src);
        assert_eq!(regions.len(), 1);
        assert_eq!(regions[0].start_line, 0);
        assert_eq!(regions[0].end_line, 2);

        let rust_src = "use std::path::Path;\nuse std::fs;\nuse std::fs;\n\nfn main() {}\n";
        let organized = organize_imports(rust_src, "rust");
        assert_eq!(
            organized,
            "use std::fs;\nuse std::path::Path;\n\nfn main() {}\n"
        );
    }
}
