use return_lsp::{
    parse_publish_diagnostics, read_frame, write_frame, DiagnosticSeverity,
};
use serde_json::json;
use tokio::io::{BufReader, DuplexStream};

#[tokio::test]
async fn jsonrpc_content_length_frame_round_trip() {
    let (mut client_end, server_end): (DuplexStream, DuplexStream) = tokio::io::duplex(4096);
    let payload = br#"{"jsonrpc":"2.0","id":1,"method":"initialize","params":{}}"#;

    write_frame(&mut client_end, payload).await.unwrap();
    drop(client_end);

    let mut reader = BufReader::new(server_end);
    let received = read_frame(&mut reader).await.unwrap().unwrap();
    assert_eq!(received, payload);
}

#[test]
fn parses_lsp_publish_diagnostics_for_monochrome_display() {
    let params = json!({
        "uri": "file:///workspace/src/main.rs",
        "diagnostics": [
            {
                "range": {
                    "start": { "line": 4, "character": 8 },
                    "end": { "line": 4, "character": 14 }
                },
                "severity": 1,
                "source": "rustc",
                "message": "cannot find value `missing` in this scope"
            },
            {
                "range": {
                    "start": { "line": 9, "character": 4 },
                    "end": { "line": 9, "character": 10 }
                },
                "severity": 2,
                "source": "clippy",
                "message": "unused variable: `count`"
            }
        ]
    });

    let parsed = parse_publish_diagnostics(&params).unwrap();
    assert_eq!(parsed.uri, "file:///workspace/src/main.rs");
    assert_eq!(parsed.diagnostics.len(), 2);
    assert_eq!(parsed.diagnostics[0].severity, DiagnosticSeverity::Error);
    assert_eq!(parsed.diagnostics[0].line, 4);
    assert_eq!(parsed.diagnostics[1].severity, DiagnosticSeverity::Warning);
    assert_eq!(parsed.diagnostics[1].source, "clippy");
}
