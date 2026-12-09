use criterion::{black_box, criterion_group, criterion_main, Criterion};
use return_core::{DocumentBuffer, Selection, SelectionSet};

fn build_large_buffer(lines: usize) -> DocumentBuffer {
    let mut text = String::with_capacity(lines * 48);
    for i in 0..lines {
        text.push_str(&format!("let value_{i}: usize = {i} * 2; // benchmark line\n"));
    }
    DocumentBuffer::from_str(&text, None)
}

fn bench_viewport_and_editing(c: &mut Criterion) {
    let large_buf = build_large_buffer(250_000);

    c.bench_function("viewport_slice_50_lines_in_250k_buffer", |b| {
        b.iter(|| {
            let slice = large_buf.viewport_slice(black_box(125_000), black_box(50));
            black_box(slice.lines.len())
        });
    });

    c.bench_function("single_keystroke_edit_latency_in_50k_buffer", |b| {
        let mut buf = build_large_buffer(50_000);
        let mid = buf.len_chars().unwrap() / 2;
        buf.selections = SelectionSet::single(Selection::caret(mid));
        b.iter(|| {
            buf.insert_at_selections(black_box("x")).unwrap();
            buf.undo().unwrap();
        });
    });

    c.bench_function("multi_cursor_16_insert_and_undo", |b| {
        let mut buf = build_large_buffer(10_000);
        let sels: Vec<Selection> = (0..16).map(|i| Selection::caret(i * 120)).collect();
        buf.selections = SelectionSet::from_vec(sels);
        b.iter(|| {
            buf.insert_at_selections(black_box("pub ")).unwrap();
            buf.undo().unwrap();
        });
    });
}

criterion_group!(benches, bench_viewport_and_editing);
criterion_main!(benches);
