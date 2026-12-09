use return_plugins::{
    compute_text_diff, format_dap_request, validate_capabilities, DiffLineKind,
    PluginCapabilities, PluginError, PluginManifest, WasmPluginHost,
};
use serde_json::json;
use std::path::PathBuf;

#[test]
fn wasm_plugins_deny_outbound_network_by_default() {
    let local_caps = PluginCapabilities {
        read_workspace: true,
        write_buffers: false,
        register_commands: true,
        allow_network: false,
    };
    assert!(validate_capabilities(&local_caps).is_ok());

    let net_caps = PluginCapabilities {
        allow_network: true,
        ..local_caps
    };
    let err = validate_capabilities(&net_caps).expect_err("network access must be denied");
    assert!(matches!(err, PluginError::CapabilityDenied(_)));
}

#[test]
fn wasm_host_registers_and_lists_manifests_sorted() {
    let mut host = WasmPluginHost::new();
    host.register_manifest(
        PluginManifest {
            id: "return.z-plugin".into(),
            name: "Z Plugin".into(),
            version: "0.1.0".into(),
            wasm_entry: "z.wasm".into(),
            capabilities: PluginCapabilities::default(),
        },
        PathBuf::from("z.wasm"),
    );
    host.register_manifest(
        PluginManifest {
            id: "return.a-plugin".into(),
            name: "A Plugin".into(),
            version: "0.1.0".into(),
            wasm_entry: "a.wasm".into(),
            capabilities: PluginCapabilities {
                write_buffers: true,
                ..PluginCapabilities::default()
            },
        },
        PathBuf::from("a.wasm"),
    );

    let list = host.list();
    assert_eq!(list.len(), 2);
    assert_eq!(list[0].id, "return.a-plugin");
    assert_eq!(list[1].id, "return.z-plugin");
}

#[test]
fn monochrome_diff_computes_added_removed_and_equal_lines() {
    let old = "fn main() {\n    let a = 1;\n}\n";
    let new = "fn main() {\n    let a = 2;\n    println!(\"{a}\");\n}\n";
    let diff = compute_text_diff(old, new);

    assert!(diff.iter().any(|l| l.kind == DiffLineKind::Equal && l.text == "fn main() {"));
    assert!(diff
        .iter()
        .any(|l| l.kind == DiffLineKind::Removed && l.text.contains("let a = 1;") && l.old_line == Some(2)));
    assert!(diff
        .iter()
        .any(|l| l.kind == DiffLineKind::Added && l.text.contains("let a = 2;") && l.new_line == Some(2)));
    assert!(diff
        .iter()
        .any(|l| l.kind == DiffLineKind::Added && l.text.contains("println!") && l.new_line == Some(3)));
}

#[test]
fn dap_request_formats_standard_protocol_envelope() {
    let req = format_dap_request(
        7,
        "setBreakpoints",
        json!({ "source": { "path": "src/main.rs" }, "breakpoints": [{ "line": 14 }] }),
    );
    assert_eq!(req["seq"], 7);
    assert_eq!(req["type"], "request");
    assert_eq!(req["command"], "setBreakpoints");
    assert_eq!(req["arguments"]["breakpoints"][0]["line"], 14);
}
