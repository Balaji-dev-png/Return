# Contributing to return

Thank you for contributing to **return**.

## Core Engineering Rules

1. **100% Local Data Sovereignty**: Never introduce remote telemetry, analytics beacons, or cloud persistence. Every setting, snapshot, index, and plugin stays strictly on the user's machine.
2. **Strict Monochrome Discipline**: UI chrome uses pure black, white, and neutral greys only. Muted crimson and amber are reserved strictly for error and warning diagnostics paired with explicit text labels.
3. **Performance Budgets**: Keep startup under 200 ms and interactive typing latency under 16 ms. Benchmark regressions with `cargo bench -p return-core`.
4. **Testing & Formatting**: Before opening a PR, run:
   ```bash
   cargo fmt --all -- --check
   cargo clippy -p return-core --all-targets -- -D warnings
   cargo test -p return-core
   npm run lint && npm run build
   ```

## Licensing

By submitting a contribution, you agree to license your work under the project's dual **MIT OR Apache-2.0** license.
