use crate::error::{CoreError, CoreResult};
use crate::selection::{Position, Selection, SelectionSet};
use crate::undo::{TextDelta, Transaction, UndoTree};
use chrono::Utc;
use encoding_rs::{UTF_16BE, UTF_16LE, UTF_8};
use memmap2::Mmap;
use return_syntax::detect_language;
use ropey::Rope;
use serde::{Deserialize, Serialize};
use std::fs::File;
use std::io::BufReader;
use std::path::{Path, PathBuf};
use uuid::Uuid;

/// Files above 50 MB engage Large File Mode (disables expensive full-file passes
/// and streams only visible viewport slices). Files above 512 MB open via read-only
/// memory-mapped paging for instant startup with minimal RAM overhead.
pub const LARGE_FILE_THRESHOLD_BYTES: u64 = 50 * 1024 * 1024;
pub const MMAP_THRESHOLD_BYTES: u64 = 512 * 1024 * 1024;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum TextEncoding {
    Utf8,
    Utf8Bom,
    Utf16Le,
    Utf16Be,
}

impl TextEncoding {
    pub fn label(&self) -> &'static str {
        match self {
            Self::Utf8 => "UTF-8",
            Self::Utf8Bom => "UTF-8 BOM",
            Self::Utf16Le => "UTF-16 LE",
            Self::Utf16Be => "UTF-16 BE",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum LineEnding {
    Lf,
    CrLf,
}

impl LineEnding {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Lf => "\n",
            Self::CrLf => "\r\n",
        }
    }

    pub fn label(&self) -> &'static str {
        match self {
            Self::Lf => "LF",
            Self::CrLf => "CRLF",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct FoldRegion {
    pub start_line: usize,
    pub end_line: usize,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ViewportLine {
    pub line_number: usize,
    pub text: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ViewportSlice {
    pub start_line: usize,
    pub total_lines: usize,
    pub lines: Vec<ViewportLine>,
    pub large_file_mode: bool,
    pub read_only: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct BufferMetadata {
    pub id: String,
    pub path: Option<PathBuf>,
    pub language_id: String,
    pub encoding: TextEncoding,
    pub eol: LineEnding,
    pub line_count: usize,
    pub byte_len: usize,
    pub dirty: bool,
    pub large_file_mode: bool,
    pub read_only: bool,
}

enum BufferBacking {
    Rope(Rope),
    /// Read-only memory-mapped backing for >512 MB / >1 GB files.
    Mmap {
        mmap: Mmap,
        line_starts: Vec<usize>,
    },
}

pub struct DocumentBuffer {
    pub id: String,
    pub path: Option<PathBuf>,
    backing: BufferBacking,
    pub language_id: String,
    pub encoding: TextEncoding,
    pub eol: LineEnding,
    pub dirty: bool,
    pub large_file_mode: bool,
    pub selections: SelectionSet,
    pub undo_tree: UndoTree,
}

impl DocumentBuffer {
    pub fn from_str(content: &str, path: Option<PathBuf>) -> Self {
        let eol = detect_eol(content);
        let rope = Rope::from_str(content);
        let first_line = if rope.len_lines() > 0 {
            Some(rope.line(0).to_string())
        } else {
            None
        };
        let language_id = detect_language(path.as_deref(), first_line.as_deref());
        let large_file_mode = content.len() as u64 >= LARGE_FILE_THRESHOLD_BYTES;

        Self {
            id: Uuid::new_v4().to_string(),
            path,
            backing: BufferBacking::Rope(rope),
            language_id,
            encoding: TextEncoding::Utf8,
            eol,
            dirty: false,
            large_file_mode,
            selections: SelectionSet::default(),
            undo_tree: UndoTree::new(),
        }
    }

    /// Opens a local file from disk, automatically detecting UTF-8/UTF-16 encoding,
    /// line endings, language, and engaging Large File Mode or read-only mmap paging
    /// for 1 GB+ files.
    pub fn open_file(path: impl AsRef<Path>) -> CoreResult<Self> {
        let path = path.as_ref().to_path_buf();
        let file = File::open(&path)?;
        let file_len = file.metadata()?.len();

        if file_len >= MMAP_THRESHOLD_BYTES {
            // SAFETY: File is opened read-only for local viewport inspection.
            let mmap = unsafe { Mmap::map(&file)? };
            let line_starts = index_line_starts(&mmap);
            let sample = std::str::from_utf8(&mmap[..mmap.len().min(4096)]).unwrap_or("");
            let first_line = sample.lines().next();
            let eol = detect_eol(sample);
            let language_id = detect_language(Some(&path), first_line);

            return Ok(Self {
                id: Uuid::new_v4().to_string(),
                path: Some(path),
                backing: BufferBacking::Mmap { mmap, line_starts },
                language_id,
                encoding: TextEncoding::Utf8,
                eol,
                dirty: false,
                large_file_mode: true,
                selections: SelectionSet::default(),
                undo_tree: UndoTree::new(),
            });
        }

        // Fast streaming UTF-8 path for large UTF-8 files without intermediate Vec<u8> copy.
        let mut head = [0u8; 4];
        let mut reader = BufReader::new(file);
        use std::io::{Read, Seek, SeekFrom};
        let n = reader.read(&mut head)?;
        reader.seek(SeekFrom::Start(0))?;

        let encoding = detect_encoding_bom(&head[..n]);
        let rope = match encoding {
            TextEncoding::Utf8 | TextEncoding::Utf8Bom => {
                if encoding == TextEncoding::Utf8Bom {
                    reader.seek(SeekFrom::Start(3))?;
                }
                Rope::from_reader(reader)?
            }
            TextEncoding::Utf16Le => {
                let mut bytes = Vec::with_capacity(file_len as usize);
                reader.read_to_end(&mut bytes)?;
                let slice = if bytes.starts_with(&[0xFF, 0xFE]) {
                    &bytes[2..]
                } else {
                    &bytes
                };
                let (decoded, _, _) = UTF_16LE.decode(slice);
                Rope::from_str(&decoded)
            }
            TextEncoding::Utf16Be => {
                let mut bytes = Vec::with_capacity(file_len as usize);
                reader.read_to_end(&mut bytes)?;
                let slice = if bytes.starts_with(&[0xFE, 0xFF]) {
                    &bytes[2..]
                } else {
                    &bytes
                };
                let (decoded, _, _) = UTF_16BE.decode(slice);
                Rope::from_str(&decoded)
            }
        };

        let first_line = if rope.len_lines() > 0 {
            Some(rope.line(0).to_string())
        } else {
            None
        };
        let eol = detect_eol(first_line.as_deref().unwrap_or(""));
        let language_id = detect_language(Some(&path), first_line.as_deref());

        Ok(Self {
            id: Uuid::new_v4().to_string(),
            path: Some(path),
            backing: BufferBacking::Rope(rope),
            language_id,
            encoding,
            eol,
            dirty: false,
            large_file_mode: file_len >= LARGE_FILE_THRESHOLD_BYTES,
            selections: SelectionSet::default(),
            undo_tree: UndoTree::new(),
        })
    }

    pub fn is_read_only(&self) -> bool {
        matches!(self.backing, BufferBacking::Mmap { .. })
    }

    pub fn rope(&self) -> CoreResult<&Rope> {
        match &self.backing {
            BufferBacking::Rope(r) => Ok(r),
            BufferBacking::Mmap { .. } => Err(CoreError::ReadOnlyLargeFile),
        }
    }

    pub fn len_lines(&self) -> usize {
        match &self.backing {
            BufferBacking::Rope(r) => r.len_lines(),
            BufferBacking::Mmap { line_starts, .. } => line_starts.len(),
        }
    }

    pub fn len_bytes(&self) -> usize {
        match &self.backing {
            BufferBacking::Rope(r) => r.len_bytes(),
            BufferBacking::Mmap { mmap, .. } => mmap.len(),
        }
    }

    pub fn len_chars(&self) -> CoreResult<usize> {
        Ok(self.rope()?.len_chars())
    }

    pub fn metadata(&self) -> BufferMetadata {
        BufferMetadata {
            id: self.id.clone(),
            path: self.path.clone(),
            language_id: self.language_id.clone(),
            encoding: self.encoding,
            eol: self.eol,
            line_count: self.len_lines(),
            byte_len: self.len_bytes(),
            dirty: self.dirty,
            large_file_mode: self.large_file_mode,
            read_only: self.is_read_only(),
        }
    }

    /// Streams strictly the visible window of lines `[start_line .. start_line + count)`
    /// in O(log N) time, keeping UI DOM allocation constant even for 1 GB+ files.
    pub fn viewport_slice(&self, start_line: usize, count: usize) -> ViewportSlice {
        let total_lines = self.len_lines();
        let clamped_start = start_line.min(total_lines);
        let end_line = (clamped_start + count).min(total_lines);
        let mut lines = Vec::with_capacity(end_line.saturating_sub(clamped_start));

        match &self.backing {
            BufferBacking::Rope(rope) => {
                for line_idx in clamped_start..end_line {
                    let raw = rope.line(line_idx).to_string();
                    let trimmed = raw.trim_end_matches(&['\r', '\n'][..]).to_string();
                    lines.push(ViewportLine {
                        line_number: line_idx,
                        text: trimmed,
                    });
                }
            }
            BufferBacking::Mmap { mmap, line_starts } => {
                for line_idx in clamped_start..end_line {
                    let byte_start = line_starts[line_idx];
                    let byte_end = if line_idx + 1 < line_starts.len() {
                        line_starts[line_idx + 1]
                    } else {
                        mmap.len()
                    };
                    let slice = &mmap[byte_start..byte_end];
                    let text = String::from_utf8_lossy(slice)
                        .trim_end_matches(&['\r', '\n'][..])
                        .to_string();
                    lines.push(ViewportLine {
                        line_number: line_idx,
                        text,
                    });
                }
            }
        }

        ViewportSlice {
            start_line: clamped_start,
            total_lines,
            lines,
            large_file_mode: self.large_file_mode,
            read_only: self.is_read_only(),
        }
    }

    /// UTF-8 char index to UTF-16 code unit offset (required for LSP & JS interop).
    pub fn char_to_utf16_cu(&self, char_idx: usize) -> CoreResult<usize> {
        let rope = self.rope()?;
        if char_idx > rope.len_chars() {
            return Err(CoreError::OutOfBounds {
                offset: char_idx,
                len: rope.len_chars(),
            });
        }
        Ok(rope.char_to_utf16_cu(char_idx))
    }

    /// UTF-16 code unit offset back to UTF-8 char index.
    pub fn utf16_cu_to_char(&self, utf16_cu: usize) -> CoreResult<usize> {
        let rope = self.rope()?;
        let max_cu = rope.len_utf16_cu();
        if utf16_cu > max_cu {
            return Err(CoreError::OutOfBounds {
                offset: utf16_cu,
                len: max_cu,
            });
        }
        Ok(rope.utf16_cu_to_char(utf16_cu))
    }

    pub fn line_col_to_char(&self, pos: Position) -> CoreResult<usize> {
        let rope = self.rope()?;
        let line_idx = pos.line.min(rope.len_lines().saturating_sub(1));
        let line_start = rope.line_to_char(line_idx);
        let line = rope.line(line_idx);
        let max_col = line
            .to_string()
            .trim_end_matches(&['\r', '\n'][..])
            .chars()
            .count();
        Ok(line_start + pos.col.min(max_col))
    }

    pub fn char_to_line_col(&self, char_idx: usize) -> CoreResult<Position> {
        let rope = self.rope()?;
        let clamped = char_idx.min(rope.len_chars());
        let line = rope.char_to_line(clamped);
        let col = clamped - rope.line_to_char(line);
        Ok(Position::new(line, col))
    }

    /// Inserts text across all active selections (multi-cursor aware) as a single
    /// reversible undo-tree transaction.
    pub fn insert_at_selections(&mut self, text: &str) -> CoreResult<()> {
        let selections_before = self.selections.clone();
        let insert_len = text.chars().count();

        let rope = match &mut self.backing {
            BufferBacking::Rope(r) => r,
            BufferBacking::Mmap { .. } => return Err(CoreError::ReadOnlyLargeFile),
        };

        let mut deltas = Vec::with_capacity(selections_before.as_slice().len());
        let mut new_selections = Vec::with_capacity(selections_before.as_slice().len());
        let mut shift: isize = 0;

        for sel in selections_before.as_slice() {
            let adj_start = (sel.start() as isize + shift) as usize;
            let adj_end = (sel.end() as isize + shift) as usize;
            let deleted_text = rope.slice(adj_start..adj_end).to_string();
            let deleted_len = adj_end - adj_start;

            if deleted_len > 0 {
                rope.remove(adj_start..adj_end);
            }
            if !text.is_empty() {
                rope.insert(adj_start, text);
            }

            deltas.push(TextDelta {
                start_char: adj_start,
                deleted_text,
                inserted_text: text.to_string(),
            });

            let new_caret = adj_start + insert_len;
            new_selections.push(Selection::caret(new_caret));
            shift += insert_len as isize - deleted_len as isize;
        }

        let selections_after = SelectionSet::from_vec(new_selections);
        self.selections = selections_after.clone();
        self.dirty = true;
        self.undo_tree.record(Transaction {
            label: format!("Insert {} char(s)", insert_len),
            deltas,
            selections_before,
            selections_after,
            timestamp: Utc::now(),
        });
        Ok(())
    }

    /// Deletes one char backward (or active range) across all selections.
    pub fn backspace(&mut self) -> CoreResult<()> {
        let selections_before = self.selections.clone();
        let rope = match &mut self.backing {
            BufferBacking::Rope(r) => r,
            BufferBacking::Mmap { .. } => return Err(CoreError::ReadOnlyLargeFile),
        };

        let mut deltas = Vec::new();
        let mut new_selections = Vec::new();
        let mut shift: isize = 0;

        for sel in selections_before.as_slice() {
            let (raw_start, raw_end) = if sel.is_empty() {
                if sel.head == 0 {
                    new_selections.push(Selection::caret(0));
                    continue;
                }
                (sel.head - 1, sel.head)
            } else {
                (sel.start(), sel.end())
            };

            let adj_start = (raw_start as isize + shift) as usize;
            let adj_end = (raw_end as isize + shift) as usize;
            let deleted_text = rope.slice(adj_start..adj_end).to_string();
            let deleted_len = adj_end - adj_start;
            rope.remove(adj_start..adj_end);

            deltas.push(TextDelta {
                start_char: adj_start,
                deleted_text,
                inserted_text: String::new(),
            });
            new_selections.push(Selection::caret(adj_start));
            shift -= deleted_len as isize;
        }

        if deltas.is_empty() {
            return Ok(());
        }

        let selections_after = SelectionSet::from_vec(new_selections);
        self.selections = selections_after.clone();
        self.dirty = true;
        self.undo_tree.record(Transaction {
            label: "Backspace".to_string(),
            deltas,
            selections_before,
            selections_after,
            timestamp: Utc::now(),
        });
        Ok(())
    }

    pub fn undo(&mut self) -> CoreResult<bool> {
        let tx = match self.undo_tree.undo().cloned() {
            Some(tx) => tx,
            None => return Ok(false),
        };
        self.apply_transaction_inverted(&tx)?;
        self.selections = tx.selections_before;
        self.dirty = true;
        Ok(true)
    }

    pub fn redo(&mut self, branch: Option<usize>) -> CoreResult<bool> {
        let tx = match self.undo_tree.redo(branch).cloned() {
            Some(tx) => tx,
            None => return Ok(false),
        };
        self.apply_transaction_forward(&tx)?;
        self.selections = tx.selections_after;
        self.dirty = true;
        Ok(true)
    }

    fn apply_transaction_forward(&mut self, tx: &Transaction) -> CoreResult<()> {
        let rope = match &mut self.backing {
            BufferBacking::Rope(r) => r,
            BufferBacking::Mmap { .. } => return Err(CoreError::ReadOnlyLargeFile),
        };
        for delta in &tx.deltas {
            let del_len = delta.deleted_text.chars().count();
            if del_len > 0 {
                rope.remove(delta.start_char..delta.start_char + del_len);
            }
            if !delta.inserted_text.is_empty() {
                rope.insert(delta.start_char, &delta.inserted_text);
            }
        }
        Ok(())
    }

    fn apply_transaction_inverted(&mut self, tx: &Transaction) -> CoreResult<()> {
        let rope = match &mut self.backing {
            BufferBacking::Rope(r) => r,
            BufferBacking::Mmap { .. } => return Err(CoreError::ReadOnlyLargeFile),
        };
        for delta in tx.deltas.iter().rev() {
            let inv = delta.invert();
            let del_len = inv.deleted_text.chars().count();
            if del_len > 0 {
                rope.remove(inv.start_char..inv.start_char + del_len);
            }
            if !inv.inserted_text.is_empty() {
                rope.insert(inv.start_char, &inv.inserted_text);
            }
        }
        Ok(())
    }

    /// Finds the matching bracket partner for a delimiter at `char_idx`.
    pub fn find_matching_bracket(&self, char_idx: usize) -> CoreResult<Option<usize>> {
        let rope = self.rope()?;
        if char_idx >= rope.len_chars() {
            return Ok(None);
        }
        let ch = rope.char(char_idx);
        let (target, forward) = match ch {
            '(' => (')', true),
            '[' => (']', true),
            '{' => ('}', true),
            ')' => ('(', false),
            ']' => ('[', false),
            '}' => ('{', false),
            _ => return Ok(None),
        };

        let mut depth = 0usize;
        if forward {
            for idx in (char_idx + 1)..rope.len_chars() {
                let c = rope.char(idx);
                if c == ch {
                    depth += 1;
                } else if c == target {
                    if depth == 0 {
                        return Ok(Some(idx));
                    }
                    depth -= 1;
                }
            }
        } else {
            for idx in (0..char_idx).rev() {
                let c = rope.char(idx);
                if c == ch {
                    depth += 1;
                } else if c == target {
                    if depth == 0 {
                        return Ok(Some(idx));
                    }
                    depth -= 1;
                }
            }
        }
        Ok(None)
    }

    /// Computes indentation- and brace-based fold regions for the buffer.
    pub fn compute_fold_regions(&self) -> CoreResult<Vec<FoldRegion>> {
        if self.large_file_mode {
            return Ok(Vec::new());
        }
        let rope = self.rope()?;
        let mut stack: Vec<usize> = Vec::new();
        let mut regions: Vec<FoldRegion> = Vec::new();

        for line_idx in 0..rope.len_lines() {
            let line = rope.line(line_idx).to_string();
            let trimmed = line.trim();
            if trimmed.ends_with('{') || trimmed.ends_with('[') {
                stack.push(line_idx);
            } else if (trimmed.starts_with('}') || trimmed.starts_with(']')) && !stack.is_empty() {
                if let Some(start_line) = stack.pop() {
                    if line_idx > start_line {
                        regions.push(FoldRegion {
                            start_line,
                            end_line: line_idx,
                        });
                    }
                }
            }
        }
        regions.sort_by_key(|r| r.start_line);
        Ok(regions)
    }

    /// Encodes the rope buffer into bytes matching its configured encoding and line endings.
    pub fn encode_bytes(&self) -> CoreResult<Vec<u8>> {
        let rope = self.rope()?;
        let raw = rope.to_string();
        let normalized = match self.eol {
            LineEnding::Lf => raw.replace("\r\n", "\n"),
            LineEnding::CrLf => raw.replace("\r\n", "\n").replace('\n', "\r\n"),
        };
        let mut out = Vec::new();
        match self.encoding {
            TextEncoding::Utf8 => out.extend_from_slice(normalized.as_bytes()),
            TextEncoding::Utf8Bom => {
                out.extend_from_slice(&[0xEF, 0xBB, 0xBF]);
                out.extend_from_slice(normalized.as_bytes());
            }
            TextEncoding::Utf16Le => {
                out.extend_from_slice(&[0xFF, 0xFE]);
                for cu in normalized.encode_utf16() {
                    out.extend_from_slice(&cu.to_le_bytes());
                }
            }
            TextEncoding::Utf16Be => {
                out.extend_from_slice(&[0xFE, 0xFF]);
                for cu in normalized.encode_utf16() {
                    out.extend_from_slice(&cu.to_be_bytes());
                }
            }
        }
        Ok(out)
    }

    pub fn to_string_lossy(&self) -> CoreResult<String> {
        Ok(self.rope()?.to_string())
    }
}

pub fn detect_encoding_bom(head: &[u8]) -> TextEncoding {
    if head.starts_with(&[0xEF, 0xBB, 0xBF]) {
        TextEncoding::Utf8Bom
    } else if head.starts_with(&[0xFF, 0xFE]) {
        TextEncoding::Utf16Le
    } else if head.starts_with(&[0xFE, 0xFF]) {
        TextEncoding::Utf16Be
    } else {
        TextEncoding::Utf8
    }
}

pub fn detect_eol(sample: &str) -> LineEnding {
    if sample.contains("\r\n") {
        LineEnding::CrLf
    } else {
        LineEnding::Lf
    }
}

pub fn auto_close_pair(ch: char) -> Option<char> {
    match ch {
        '(' => Some(')'),
        '[' => Some(']'),
        '{' => Some('}'),
        '"' => Some('"'),
        '\'' => Some('\''),
        '`' => Some('`'),
        _ => None,
    }
}

fn index_line_starts(bytes: &[u8]) -> Vec<usize> {
    let mut starts = vec![0usize];
    for (idx, &b) in bytes.iter().enumerate() {
        if b == b'\n' && idx + 1 < bytes.len() {
            starts.push(idx + 1);
        }
    }
    starts
}

/// Ensures UTF-8 validity helper for diagnostics/interop.
pub fn decode_utf8_or_lossy(bytes: &[u8]) -> String {
    let (cow, _, _) = UTF_8.decode(bytes);
    cow.into_owned()
}
