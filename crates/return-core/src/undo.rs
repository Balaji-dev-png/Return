use crate::selection::SelectionSet;
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};

/// A single atomic replacement operation in char coordinates.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct TextDelta {
    pub start_char: usize,
    pub deleted_text: String,
    pub inserted_text: String,
}

impl TextDelta {
    pub fn invert(&self) -> Self {
        Self {
            start_char: self.start_char,
            deleted_text: self.inserted_text.clone(),
            inserted_text: self.deleted_text.clone(),
        }
    }
}

/// An atomic transaction grouping one or more deltas (e.g. multi-cursor edits).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Transaction {
    pub label: String,
    pub deltas: Vec<TextDelta>,
    pub selections_before: SelectionSet,
    pub selections_after: SelectionSet,
    pub timestamp: DateTime<Utc>,
}

/// Node in a branching, non-destructive undo/redo tree.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct UndoNode {
    pub id: usize,
    pub parent: Option<usize>,
    pub children: Vec<usize>,
    pub active_child: usize,
    pub transaction: Option<Transaction>,
}

/// Non-linear undo/redo tree: undoing and making a new edit creates a sibling
/// branch rather than discarding prior redo history.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UndoTree {
    nodes: Vec<UndoNode>,
    current: usize,
}

impl Default for UndoTree {
    fn default() -> Self {
        Self::new()
    }
}

impl UndoTree {
    pub fn new() -> Self {
        Self {
            nodes: vec![UndoNode {
                id: 0,
                parent: None,
                children: Vec::new(),
                active_child: 0,
                transaction: None,
            }],
            current: 0,
        }
    }

    pub fn current_id(&self) -> usize {
        self.current
    }

    pub fn nodes(&self) -> &[UndoNode] {
        &self.nodes
    }

    pub fn can_undo(&self) -> bool {
        self.nodes[self.current].parent.is_some()
    }

    pub fn can_redo(&self) -> bool {
        !self.nodes[self.current].children.is_empty()
    }

    pub fn record(&mut self, tx: Transaction) -> usize {
        let new_id = self.nodes.len();
        let parent_id = self.current;
        self.nodes.push(UndoNode {
            id: new_id,
            parent: Some(parent_id),
            children: Vec::new(),
            active_child: 0,
            transaction: Some(tx),
        });
        let parent = &mut self.nodes[parent_id];
        parent.children.push(new_id);
        parent.active_child = parent.children.len() - 1;
        self.current = new_id;
        new_id
    }

    /// Moves one step up the tree and returns the transaction to invert.
    pub fn undo(&mut self) -> Option<&Transaction> {
        let parent_id = self.nodes[self.current].parent?;
        let tx_node_id = self.current;
        self.current = parent_id;
        self.nodes[tx_node_id].transaction.as_ref()
    }

    /// Moves one step down the active (or specified) branch and returns the transaction to re-apply.
    pub fn redo(&mut self, branch: Option<usize>) -> Option<&Transaction> {
        let node = &mut self.nodes[self.current];
        if node.children.is_empty() {
            return None;
        }
        let idx = branch
            .unwrap_or(node.active_child)
            .min(node.children.len() - 1);
        node.active_child = idx;
        let next_id = node.children[idx];
        self.current = next_id;
        self.nodes[next_id].transaction.as_ref()
    }

    /// Computes the path of (is_undo, transaction) steps needed to jump from
    /// `current` to an arbitrary `target_id` in the undo tree.
    pub fn path_to(&self, target_id: usize) -> Option<(Vec<usize>, Vec<usize>)> {
        if target_id >= self.nodes.len() {
            return None;
        }
        let mut ancestors_cur = Vec::new();
        let mut c = Some(self.current);
        while let Some(id) = c {
            ancestors_cur.push(id);
            c = self.nodes[id].parent;
        }
        let mut ancestors_tgt = Vec::new();
        let mut t = Some(target_id);
        while let Some(id) = t {
            ancestors_tgt.push(id);
            t = self.nodes[id].parent;
        }

        // Find lowest common ancestor
        let mut lca = 0;
        let mut i = ancestors_cur.len();
        let mut j = ancestors_tgt.len();
        while i > 0 && j > 0 && ancestors_cur[i - 1] == ancestors_tgt[j - 1] {
            lca = ancestors_cur[i - 1];
            i -= 1;
            j -= 1;
        }

        let undo_nodes: Vec<usize> = ancestors_cur.into_iter().take_while(|&id| id != lca).collect();
        let mut redo_nodes: Vec<usize> = ancestors_tgt.into_iter().take_while(|&id| id != lca).collect();
        redo_nodes.reverse();
        Some((undo_nodes, redo_nodes))
    }

    pub fn set_current(&mut self, id: usize) {
        if id < self.nodes.len() {
            self.current = id;
        }
    }
}
