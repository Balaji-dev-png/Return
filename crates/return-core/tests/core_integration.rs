use return_core::{
    find_in_buffer, fuzzy_rank_paths, parse_settings_jsonc, search_workspace, DocumentBuffer,
    LineEnding, LocalStorage, Position, SearchQuery, Selection, SelectionSet, TextEncoding,
};
use tempfile::tempdir;

#[test]
fn utf8_and_utf16_offset_round_trip() {
    let buf = DocumentBuffer::from_str("fn main() { let s = \"🦀 café\"; }\n", None);
    // Locate the crab emoji (1 char in UTF-8 scalar values, 2 code units in UTF-16)
    let after_emoji = buf.line_col_to_char(Position::new(0, 22)).unwrap();
    let utf16 = buf.char_to_utf16_cu(after_emoji).unwrap();
    assert_eq!(utf16, after_emoji + 1);
    assert_eq!(buf.utf16_cu_to_char(utf16).unwrap(), after_emoji);
}

#[test]
fn multi_cursor_insert_and_branching_undo_tree() {
    let mut buf = DocumentBuffer::from_str("let a = 1;\nlet b = 2;\n", None);
    let c1 = buf.line_col_to_char(Position::new(0, 4)).unwrap();
    let c2 = buf.line_col_to_char(Position::new(1, 4)).unwrap();

    buf.selections = SelectionSet::from_vec(vec![Selection::caret(c1), Selection::caret(c2)]);
    buf.insert_at_selections("mut ").unwrap();
    assert_eq!(buf.to_string_lossy().unwrap(), "let mut a = 1;\nlet mut b = 2;\n");

    // Undo and create a sibling branch without erasing branch 0
    assert!(buf.undo().unwrap());
    assert_eq!(buf.to_string_lossy().unwrap(), "let a = 1;\nlet b = 2;\n");

    buf.selections = SelectionSet::single(Selection::caret(0));
    buf.insert_at_selections("// header\n").unwrap();
    assert!(buf.to_string_lossy().unwrap().starts_with("// header\n"));

    // Undo back to root, then redo branch 0 ("mut ")
    assert!(buf.undo().unwrap());
    assert!(buf.redo(Some(0)).unwrap());
    assert_eq!(buf.to_string_lossy().unwrap(), "let mut a = 1;\nlet mut b = 2;\n");
}

#[test]
fn regex_find_and_local_workspace_search() {
    let dir = tempdir().unwrap();
    let sample_path = dir.path().join("engine.rs");
    std::fs::write(&sample_path, "pub fn alpha() {}\npub fn beta() {}\n").unwrap();

    let buf = DocumentBuffer::open_file(&sample_path).unwrap();
    let matches = find_in_buffer(
        &buf,
        &SearchQuery {
            pattern: r"pub fn (\w+)".into(),
            is_regex: true,
            case_sensitive: true,
            whole_word: false,
        },
    )
    .unwrap();
    assert_eq!(matches.len(), 2);

    let ws_matches = search_workspace(
        dir.path(),
        &SearchQuery {
            pattern: "beta".into(),
            is_regex: false,
            case_sensitive: true,
            whole_word: true,
        },
        50,
    )
    .unwrap();
    assert_eq!(ws_matches.len(), 1);
    assert_eq!(ws_matches[0].line, 1);
}

#[test]
fn utf16_encoding_and_crlf_detection() {
    let dir = tempdir().unwrap();
    let path = dir.path().join("win_utf16.txt");
    let mut bytes = vec![0xFFu8, 0xFEu8];
    for cu in "hello\r\nworld\r\n".encode_utf16() {
        bytes.extend_from_slice(&cu.to_le_bytes());
    }
    std::fs::write(&path, bytes).unwrap();

    let buf = DocumentBuffer::open_file(&path).unwrap();
    assert_eq!(buf.encoding, TextEncoding::Utf16Le);
    assert_eq!(buf.eol, LineEnding::CrLf);
    assert_eq!(buf.viewport_slice(0, 2).lines[0].text, "hello");
}

#[test]
fn jsonc_settings_and_local_history_and_recovery_wal() {
    let dir = tempdir().unwrap();
    let storage = LocalStorage::with_dirs(dir.path().join("cfg"), dir.path().join("data")).unwrap();

    let raw_jsonc = r#"
    // Local settings with comments & trailing comma
    {
      "theme": "light",
      "tab_size": 2,
      "telemetry": true, // must be forced false
    }
    "#;
    let parsed = parse_settings_jsonc(raw_jsonc).unwrap();
    assert_eq!(parsed.tab_size, 2);
    assert!(!parsed.telemetry);

    storage.save_settings_raw(raw_jsonc).unwrap();
    let reloaded = storage.load_settings().unwrap();
    assert_eq!(reloaded.tab_size, 2);

    let file_path = dir.path().join("main.rs");
    let snap = storage
        .save_history_snapshot(&file_path, "fn main() {}", "First save")
        .unwrap();
    let history = storage.list_history(&file_path).unwrap();
    assert_eq!(history.len(), 1);
    assert_eq!(
        storage.read_history_snapshot(&file_path, &snap.id).unwrap(),
        "fn main() {}"
    );

    storage.write_recovery_wal("buf-1", "unsaved edits").unwrap();
    assert_eq!(
        storage.read_recovery_wal("buf-1").unwrap().as_deref(),
        Some("unsaved edits")
    );
    storage.clear_recovery_wal("buf-1").unwrap();
    assert!(storage.read_recovery_wal("buf-1").unwrap().is_none());
}

#[test]
fn fuzzy_rank_prioritizes_matching_paths() {
    let candidates = vec![
        "crates/return-core/src/buffer.rs".to_string(),
        "crates/return-ui/src/main.rs".to_string(),
        "README.md".to_string(),
    ];
    let ranked = fuzzy_rank_paths("buf", &candidates);
    assert_eq!(ranked.first().map(String::as_str), Some("crates/return-core/src/buffer.rs"));
}
