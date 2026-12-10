//! Phase 5 Editor Core primitives in Rust:
//! - Trim trailing whitespace
//! - Auto-detect indentation (tabs vs spaces + width)
//! - Multi-encoding decode/re-encode (`encoding_rs`)
//! - Hex dump formatter (`hex`)
//! - 3-way merge conflict parser & resolver
//! - Gutter bookmarks store
//! - VS Code snippet variable & placeholder expander

use encoding_rs::{UTF_16BE, UTF_16LE, UTF_8, WINDOWS_1252};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeSet, HashMap};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct IndentationGuess {
    pub insert_spaces: bool,
    pub tab_size: u8,
}

/// Auto-detects indentation style and tab width from buffer lines, matching VS Code heuristics.
pub fn detect_indentation(content: &str) -> IndentationGuess {
    let mut tab_lines = 0usize;
    let mut space_lines = 0usize;
    let mut diff_counts: [usize; 9] = [0; 9];
    let mut prev_spaces = 0usize;

    for line in content.lines().take(1_000) {
        if line.trim().is_empty() {
            continue;
        }
        if line.starts_with('\t') {
            tab_lines += 1;
            continue;
        }
        let leading_spaces = line.bytes().take_while(|&b| b == b' ').count();
        if leading_spaces > 0 {
            space_lines += 1;
            let diff = leading_spaces.abs_diff(prev_spaces);
            if (2..=8).contains(&diff) {
                diff_counts[diff] += 1;
            }
            prev_spaces = leading_spaces;
        } else {
            prev_spaces = 0;
        }
    }

    if tab_lines > space_lines {
        return IndentationGuess {
            insert_spaces: false,
            tab_size: 4,
        };
    }

    let mut best_size = 4u8;
    let mut best_score = 0usize;
    for width in [2usize, 4, 8, 3, 6] {
        if diff_counts[width] > best_score {
            best_score = diff_counts[width];
            best_size = width as u8;
        }
    }

    IndentationGuess {
        insert_spaces: true,
        tab_size: best_size,
    }
}

/// Removes trailing spaces and tabs from every line while preserving line endings.
pub fn trim_trailing_whitespace(content: &str) -> String {
    let has_crlf = content.contains("\r\n");
    let eol = if has_crlf { "\r\n" } else { "\n" };
    let trailing_newline = content.ends_with('\n');
    let mut out = content
        .split('\n')
        .map(|raw| raw.trim_end_matches([' ', '\t', '\r']))
        .collect::<Vec<_>>()
        .join(eol);
    if trailing_newline && !out.ends_with(eol) {
        out.push_str(eol);
    }
    out
}

/// Re-decodes raw bytes using an explicit encoding label ("Reopen with Encoding").
pub fn decode_with_encoding(bytes: &[u8], encoding_label: &str) -> String {
    match encoding_label {
        "UTF-8 BOM" => {
            let stripped = bytes.strip_prefix(&[0xEF, 0xBB, 0xBF]).unwrap_or(bytes);
            UTF_8.decode(stripped).0.into_owned()
        }
        "UTF-16 LE" => UTF_16LE.decode(bytes).0.into_owned(),
        "UTF-16 BE" => UTF_16BE.decode(bytes).0.into_owned(),
        "Windows-1252" | "ISO-8859-1" => WINDOWS_1252.decode(bytes).0.into_owned(),
        _ => UTF_8.decode(bytes).0.into_owned(),
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct HexDumpRow {
    pub offset: String,
    pub hex_bytes: Vec<String>,
    pub ascii: String,
}

/// Formats bytes into 16-byte canonical hex viewer rows.
pub fn format_hex_dump(bytes: &[u8], max_rows: usize) -> Vec<HexDumpRow> {
    bytes
        .chunks(16)
        .take(max_rows)
        .enumerate()
        .map(|(row_idx, chunk)| {
            let offset = format!("{:08x}", row_idx * 16);
            let hex_bytes = chunk.iter().map(|b| hex::encode([*b])).collect();
            let ascii = chunk
                .iter()
                .map(|&b| if (0x20..=0x7e).contains(&b) { b as char } else { '.' })
                .collect();
            HexDumpRow {
                offset,
                hex_bytes,
                ascii,
            }
        })
        .collect()
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct MergeConflict {
    pub start_line: usize,
    pub sep_line: usize,
    pub end_line: usize,
    pub current_label: String,
    pub incoming_label: String,
    pub current_text: String,
    pub incoming_text: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ConflictResolution {
    AcceptCurrent,
    AcceptIncoming,
    AcceptBoth,
}

pub fn parse_merge_conflicts(content: &str) -> Vec<MergeConflict> {
    let lines: Vec<&str> = content.lines().collect();
    let mut conflicts = Vec::new();
    let mut i = 0;

    while i < lines.len() {
        if let Some(rest) = lines[i].strip_prefix("<<<<<<<") {
            let start_line = i;
            let current_label = rest.trim().to_string();
            let mut sep_line = None;
            let mut end_line = None;

            for (j, line) in lines.iter().enumerate().skip(i + 1) {
                if sep_line.is_none() && line.starts_with("=======") {
                    sep_line = Some(j);
                } else if sep_line.is_some() && line.starts_with(">>>>>>>") {
                    end_line = Some(j);
                    break;
                }
            }

            if let (Some(sep), Some(end)) = (sep_line, end_line) {
                let incoming_label = lines[end]
                    .strip_prefix(">>>>>>>")
                    .unwrap_or("")
                    .trim()
                    .to_string();
                conflicts.push(MergeConflict {
                    start_line,
                    sep_line: sep,
                    end_line: end,
                    current_label,
                    incoming_label,
                    current_text: lines[start_line + 1..sep].join("\n"),
                    incoming_text: lines[sep + 1..end].join("\n"),
                });
                i = end + 1;
                continue;
            }
        }
        i += 1;
    }

    conflicts
}

pub fn resolve_merge_conflict(
    content: &str,
    conflict: &MergeConflict,
    choice: ConflictResolution,
) -> String {
    let mut lines: Vec<String> = content.lines().map(ToString::to_string).collect();
    if conflict.end_line >= lines.len() {
        return content.to_string();
    }
    let replacement = match choice {
        ConflictResolution::AcceptCurrent => conflict.current_text.clone(),
        ConflictResolution::AcceptIncoming => conflict.incoming_text.clone(),
        ConflictResolution::AcceptBoth => {
            format!("{}\n{}", conflict.current_text, conflict.incoming_text)
        }
    };
    let rep_lines: Vec<String> = if replacement.is_empty() {
        Vec::new()
    } else {
        replacement.lines().map(ToString::to_string).collect()
    };
    lines.splice(conflict.start_line..=conflict.end_line, rep_lines);
    lines.join("\n")
}

#[derive(Debug, Default, Clone, Serialize, Deserialize)]
pub struct BookmarkStore {
    by_file: HashMap<String, BTreeSet<usize>>,
}

impl BookmarkStore {
    pub fn toggle(&mut self, file_path: &str, line: usize) -> bool {
        let set = self.by_file.entry(file_path.to_string()).or_default();
        if set.contains(&line) {
            set.remove(&line);
            false
        } else {
            set.insert(line);
            true
        }
    }

    pub fn next_line(&self, file_path: &str, current_line: usize) -> Option<usize> {
        let set = self.by_file.get(file_path)?;
        set.range((current_line + 1)..)
            .next()
            .or_else(|| set.iter().next())
            .copied()
    }

    pub fn prev_line(&self, file_path: &str, current_line: usize) -> Option<usize> {
        let set = self.by_file.get(file_path)?;
        set.range(..current_line)
            .next_back()
            .or_else(|| set.iter().next_back())
            .copied()
    }
}

/// Expands VS Code snippet variables ($TM_FILENAME, $TM_FILENAME_BASE, $TM_LINE_NUMBER)
/// and placeholder defaults (${1:name}) into expanded text plus ordered tabstop ranges.
pub fn expand_snippet_template(
    template: &str,
    filename: &str,
    line_one_based: usize,
) -> (String, Vec<(usize, usize)>) {
    let base = filename.rsplit_once('.').map(|(b, _)| b).unwrap_or(filename);
    let pre = template
        .replace("$TM_FILENAME_BASE", base)
        .replace("$TM_FILENAME", filename)
        .replace("$TM_LINE_NUMBER", &line_one_based.to_string());

    let mut out = String::with_capacity(pre.len());
    let mut tabstops = Vec::new();
    let bytes = pre.as_bytes();
    let mut i = 0;

    while i < bytes.len() {
        if bytes[i] == b'$' {
            if i + 1 < bytes.len() && bytes[i + 1] == b'{' {
                if let Some(close_rel) = pre[i + 2..].find('}') {
                    let inner = &pre[i + 2..i + 2 + close_rel];
                    let placeholder = inner.split_once(':').map(|(_, p)| p).unwrap_or("");
                    let start = out.len();
                    out.push_str(placeholder);
                    tabstops.push((start, out.len()));
                    i = i + 2 + close_rel + 1;
                    continue;
                }
            } else if i + 1 < bytes.len() && bytes[i + 1].is_ascii_digit() {
                let start = out.len();
                tabstops.push((start, start));
                i += 2;
                continue;
            }
        }
        let ch = pre[i..].chars().next().unwrap();
        out.push(ch);
        i += ch.len_utf8();
    }

    (out, tabstops)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn detects_two_space_and_tab_indentation() {
        let two_space = "fn main() {\n  let x = 1;\n  if true {\n    println!(\"{x}\");\n  }\n}\n";
        assert_eq!(
            detect_indentation(two_space),
            IndentationGuess {
                insert_spaces: true,
                tab_size: 2
            }
        );

        let tabs = "func main() {\n\tfmt.Println(\"hi\")\n}\n";
        assert!(!detect_indentation(tabs).insert_spaces);
    }

    #[test]
    fn trims_trailing_whitespace_and_parses_merge_conflicts() {
        assert_eq!(trim_trailing_whitespace("abc   \ndef\t\t\n"), "abc\ndef\n");

        let conflicted = "top\n<<<<<<< HEAD\nlet a = 1;\n=======\nlet a = 2;\n>>>>>>> feat\nbottom";
        let conflicts = parse_merge_conflicts(conflicted);
        assert_eq!(conflicts.len(), 1);
        assert_eq!(conflicts[0].current_label, "HEAD");
        assert_eq!(conflicts[0].incoming_label, "feat");

        let resolved = resolve_merge_conflict(conflicted, &conflicts[0], ConflictResolution::AcceptBoth);
        assert_eq!(resolved, "top\nlet a = 1;\nlet a = 2;\nbottom");
    }

    #[test]
    fn expands_snippet_variables_and_formats_hex_dump() {
        let (text, stops) = expand_snippet_template(
            "// $TM_FILENAME:$TM_LINE_NUMBER\nfn ${1:run}() { $0 }",
            "main.rs",
            12,
        );
        assert_eq!(text, "// main.rs:12\nfn run() {  }");
        assert_eq!(stops.len(), 2);

        let dump = format_hex_dump(b"return\x00editor", 10);
        assert_eq!(dump[0].offset, "00000000");
        assert_eq!(dump[0].ascii, "return.editor");
    }

    #[test]
    fn bookmark_store_cycles_forward_and_backward() {
        let mut store = BookmarkStore::default();
        store.toggle("main.rs", 5);
        store.toggle("main.rs", 20);
        assert_eq!(store.next_line("main.rs", 5), Some(20));
        assert_eq!(store.next_line("main.rs", 20), Some(5));
        assert_eq!(store.prev_line("main.rs", 5), Some(20));
    }
}
