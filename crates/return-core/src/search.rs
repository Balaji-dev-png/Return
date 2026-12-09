use crate::buffer::DocumentBuffer;
use crate::error::CoreResult;
use grep_regex::RegexMatcherBuilder;
use grep_searcher::sinks::UTF8;
use grep_searcher::SearcherBuilder;
use ignore::WalkBuilder;
use nucleo_matcher::pattern::{CaseMatching, Normalization, Pattern};
use nucleo_matcher::{Config as NucleoConfig, Matcher};
use regex::{Regex, RegexBuilder};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SearchQuery {
    pub pattern: String,
    #[serde(default)]
    pub is_regex: bool,
    #[serde(default)]
    pub case_sensitive: bool,
    #[serde(default)]
    pub whole_word: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct BufferMatch {
    pub line: usize,
    pub col: usize,
    pub start_char: usize,
    pub end_char: usize,
    pub matched_text: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct WorkspaceMatch {
    pub path: PathBuf,
    pub line: usize,
    pub col: usize,
    pub line_preview: String,
}

pub fn build_regex(query: &SearchQuery) -> CoreResult<Regex> {
    let mut raw = if query.is_regex {
        query.pattern.clone()
    } else {
        regex::escape(&query.pattern)
    };
    if query.whole_word {
        raw = format!(r"\b(?:{})\b", raw);
    }
    let re = RegexBuilder::new(&raw)
        .case_insensitive(!query.case_sensitive)
        .multi_line(true)
        .build()?;
    Ok(re)
}

pub fn find_in_buffer(buffer: &DocumentBuffer, query: &SearchQuery) -> CoreResult<Vec<BufferMatch>> {
    if query.pattern.is_empty() {
        return Ok(Vec::new());
    }
    let re = build_regex(query)?;
    let rope = buffer.rope()?;
    let full = rope.to_string();
    let mut results = Vec::new();

    for m in re.find_iter(&full) {
        let start_char = rope.byte_to_char(m.start());
        let end_char = rope.byte_to_char(m.end());
        let line = rope.char_to_line(start_char);
        let col = start_char - rope.line_to_char(line);
        results.push(BufferMatch {
            line,
            col,
            start_char,
            end_char,
            matched_text: m.as_str().to_string(),
        });
    }
    Ok(results)
}

/// Performs ripgrep-grade `.gitignore`-aware regex search strictly across local workspace files.
pub fn search_workspace(
    root: impl AsRef<Path>,
    query: &SearchQuery,
    max_results: usize,
) -> CoreResult<Vec<WorkspaceMatch>> {
    if query.pattern.is_empty() {
        return Ok(Vec::new());
    }
    let mut pattern = if query.is_regex {
        query.pattern.clone()
    } else {
        regex::escape(&query.pattern)
    };
    if query.whole_word {
        pattern = format!(r"\b(?:{})\b", pattern);
    }

    let matcher = RegexMatcherBuilder::new()
        .case_insensitive(!query.case_sensitive)
        .build(&pattern)
        .map_err(|e| crate::error::CoreError::Jsonc(e.to_string()))?;

    let mut searcher = SearcherBuilder::new().line_number(true).build();
    let mut matches = Vec::new();

    for entry in WalkBuilder::new(root).hidden(false).build().flatten() {
        if matches.len() >= max_results {
            break;
        }
        if !entry.file_type().map(|t| t.is_file()).unwrap_or(false) {
            continue;
        }
        let path = entry.path().to_path_buf();
        let _ = searcher.search_path(
            &matcher,
            &path,
            UTF8(|line_num, line_text| {
                if matches.len() >= max_results {
                    return Ok(false);
                }
                matches.push(WorkspaceMatch {
                    path: path.clone(),
                    line: line_num.saturating_sub(1) as usize,
                    col: 0,
                    line_preview: line_text.trim_end_matches(&['\r', '\n'][..]).to_string(),
                });
                Ok(true)
            }),
        );
    }

    Ok(matches)
}

/// High-speed fuzzy file ranking for Quick Open (`Ctrl+P`) using Helix's `nucleo-matcher`.
pub fn fuzzy_rank_paths(query: &str, candidates: &[String]) -> Vec<String> {
    if query.trim().is_empty() {
        return candidates.to_vec();
    }
    let mut matcher = Matcher::new(NucleoConfig::DEFAULT.match_paths());
    let pattern = Pattern::parse(query, CaseMatching::Ignore, Normalization::Smart);
    let mut scored: Vec<(u32, &String)> = candidates
        .iter()
        .filter_map(|item| {
            let mut buf = Vec::new();
            let haystack = nucleo_matcher::Utf32Str::new(item, &mut buf);
            pattern.score(haystack, &mut matcher).map(|s| (s, item))
        })
        .collect();
    scored.sort_by(|a, b| b.0.cmp(&a.0));
    scored.into_iter().map(|(_, s)| s.clone()).collect()
}
