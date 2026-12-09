use serde::{Deserialize, Serialize};

/// 0-indexed line and UTF-8 char column position within a buffer.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
pub struct Position {
    pub line: usize,
    pub col: usize,
}

impl Position {
    pub const ZERO: Self = Self { line: 0, col: 0 };

    pub fn new(line: usize, col: usize) -> Self {
        Self { line, col }
    }
}

/// A single selection or caret defined by char indices in a `ropey::Rope`.
/// `anchor` is where the selection started; `head` is the moving caret.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct Selection {
    pub anchor: usize,
    pub head: usize,
}

impl Selection {
    pub fn caret(offset: usize) -> Self {
        Self {
            anchor: offset,
            head: offset,
        }
    }

    pub fn range(anchor: usize, head: usize) -> Self {
        Self { anchor, head }
    }

    #[inline]
    pub fn start(&self) -> usize {
        self.anchor.min(self.head)
    }

    #[inline]
    pub fn end(&self) -> usize {
        self.anchor.max(self.head)
    }

    #[inline]
    pub fn is_empty(&self) -> bool {
        self.anchor == self.head
    }

    pub fn overlaps(&self, other: &Self) -> bool {
        if self.is_empty() && other.is_empty() {
            return self.head == other.head;
        }
        self.start() <= other.end() && other.start() <= self.end()
    }

    pub fn merge(&self, other: &Self) -> Self {
        let start = self.start().min(other.start());
        let end = self.end().max(other.end());
        if self.head >= self.anchor {
            Self {
                anchor: start,
                head: end,
            }
        } else {
            Self {
                anchor: end,
                head: start,
            }
        }
    }
}

/// Normalized, sorted, non-overlapping set of selections supporting multi-cursor
/// and rectangular column selection.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SelectionSet {
    selections: Vec<Selection>,
    primary: usize,
}

impl Default for SelectionSet {
    fn default() -> Self {
        Self::single(Selection::caret(0))
    }
}

impl SelectionSet {
    pub fn single(sel: Selection) -> Self {
        Self {
            selections: vec![sel],
            primary: 0,
        }
    }

    pub fn from_vec(mut selections: Vec<Selection>) -> Self {
        if selections.is_empty() {
            return Self::default();
        }
        selections.sort_by_key(|s| (s.start(), s.end()));
        let mut merged: Vec<Selection> = Vec::with_capacity(selections.len());
        for sel in selections {
            if let Some(last) = merged.last_mut() {
                if last.overlaps(&sel) {
                    *last = last.merge(&sel);
                    continue;
                }
            }
            merged.push(sel);
        }
        let primary = merged.len() - 1;
        Self {
            selections: merged,
            primary,
        }
    }

    pub fn as_slice(&self) -> &[Selection] {
        &self.selections
    }

    pub fn primary(&self) -> Selection {
        self.selections[self.primary.min(self.selections.len() - 1)]
    }

    pub fn add(&mut self, sel: Selection) {
        let mut all = self.selections.clone();
        all.push(sel);
        *self = Self::from_vec(all);
    }

    pub fn collapse_to_primary(&mut self) {
        let p = self.primary();
        self.selections = vec![Selection::caret(p.head)];
        self.primary = 0;
    }

    pub fn clamp(&mut self, max_char: usize) {
        for sel in &mut self.selections {
            sel.anchor = sel.anchor.min(max_char);
            sel.head = sel.head.min(max_char);
        }
        *self = Self::from_vec(self.selections.clone());
    }

    /// Creates a rectangular column selection across inclusive line bounds.
    pub fn column_select<F>(
        start_line: usize,
        end_line: usize,
        start_col: usize,
        end_col: usize,
        line_col_to_char: F,
    ) -> Self
    where
        F: Fn(usize, usize) -> usize,
    {
        let (lo_line, hi_line) = if start_line <= end_line {
            (start_line, end_line)
        } else {
            (end_line, start_line)
        };
        let mut sels = Vec::with_capacity(hi_line - lo_line + 1);
        for line in lo_line..=hi_line {
            let anchor = line_col_to_char(line, start_col);
            let head = line_col_to_char(line, end_col);
            sels.push(Selection::range(anchor, head));
        }
        Self::from_vec(sels)
    }
}
