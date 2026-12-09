use return_syntax::{
    capture_index_to_monochrome, textmate_scope_to_monochrome, LanguageRegistry, MonochromeStyle,
    TextMateFallbackEngine,
};
use std::path::Path;
use tempfile::tempdir;

#[test]
fn loads_custom_language_from_local_jsonc_without_recompiling() {
    let dir = tempdir().unwrap();
    let cfg = r#"
    // Custom language added locally at runtime
    {
      "id": "zig",
      "display_name": "Zig",
      "extensions": ["zig"],
      "comment_prefix": "//",
      "lsp_command": "zls",
      "formatter_command": "zig",
      "formatter_args": ["fmt", "--stdin"],
    }
    "#;
    std::fs::write(dir.path().join("zig.jsonc"), cfg).unwrap();

    let mut registry = LanguageRegistry::with_builtins();
    let loaded = registry.load_from_local_dir(dir.path()).unwrap();
    assert_eq!(loaded, 1);

    let detected = registry.detect(Some(Path::new("src/main.zig")), None);
    assert_eq!(detected, "zig");
    let def = registry.get("zig").unwrap();
    assert_eq!(def.lsp_command.as_deref(), Some("zls"));
}

#[test]
fn detects_language_by_shebang_and_content_heuristics() {
    let registry = LanguageRegistry::with_builtins();
    assert_eq!(
        registry.detect(None, Some("#!/usr/bin/env python3\nprint('ok')\n")),
        "python"
    );
    assert_eq!(
        registry.detect(None, Some("pub struct Buffer {\n    len: usize,\n}\n")),
        "rust"
    );
    assert_eq!(
        registry.detect(None, Some("{\n  \"theme\": \"dark\"\n}")),
        "jsonc"
    );
}

#[test]
fn textmate_fallback_produces_monochrome_spans() {
    let engine = TextMateFallbackEngine::new();
    let lines = vec![
        "fn main() {".to_string(),
        "    // comment".to_string(),
        "    let s = \"hello\";".to_string(),
        "}".to_string(),
    ];
    let highlighted = engine.highlight_lines("rust", Some("rs"), &lines);
    assert_eq!(highlighted.len(), 4);
    assert!(highlighted[1]
        .iter()
        .any(|span| span.style == MonochromeStyle::Comment));
    assert!(highlighted[2]
        .iter()
        .any(|span| span.style == MonochromeStyle::String));
}

#[test]
fn maps_captures_and_scopes_to_monochrome_roles() {
    assert_eq!(capture_index_to_monochrome(0), MonochromeStyle::Keyword);
    assert_eq!(
        textmate_scope_to_monochrome("source.rust comment.line.double-slash"),
        MonochromeStyle::Comment
    );
    assert_eq!(
        textmate_scope_to_monochrome("source.ts entity.name.type.interface"),
        MonochromeStyle::Type
    );
}
