#!/usr/bin/env node
/**
 * Cross-platform Language Support Matrix & Path/EOL Fixture Runner (Windows x64 & Linux x64).
 *
 * Modes:
 *   1. Run host OS fixtures:
 *      node scripts/generate-language-matrix.mjs --out reports/matrix-linux.json --md reports/matrix-linux.md
 *   2. Merge Windows + Linux JSON reports into unified Quality Gate table:
 *      node scripts/generate-language-matrix.mjs --merge reports/matrix-windows.json reports/matrix-linux.json --md reports/LANGUAGE_SUPPORT_MATRIX.md
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const IS_WIN = process.platform === 'win32';
const REPO_ROOT = process.cwd();

function cmdExists(bin, args = ['--version']) {
  const res = spawnSync(bin, args, { encoding: 'utf8', timeout: 5000 });
  return !res.error && res.status === 0;
}

function runCommand(program, args, { stdin = '', cwd = REPO_ROOT, timeout = 15000 } = {}) {
  const res = spawnSync(program, args, {
    cwd,
    input: stdin,
    encoding: 'utf8',
    timeout,
  });
  return {
    ok: !res.error && res.status === 0,
    stdout: (res.stdout || '').trim(),
    stderr: (res.stderr || '').trim(),
    error: res.error ? res.error.message : null,
  };
}

function resolveRunner(lang) {
  const tmpBin = (name) => path.join(os.tmpdir(), `return-fixture-${name}${IS_WIN ? '.exe' : ''}`);

  switch (lang) {
    case 'python': {
      const bin = IS_WIN ? (cmdExists('py', ['-3', '--version']) ? 'py' : 'python') : 'python3';
      const prefix = bin === 'py' ? ['-3'] : [];
      if (!cmdExists(bin, [...prefix, '--version'])) return null;
      return {
        toolchain: IS_WIN ? 'Python 3 (py/python)' : 'python3',
        run: (f, i) => runCommand(bin, [...prefix, f], { stdin: i }),
      };
    }
    case 'javascript':
      if (!cmdExists('node', ['--version'])) return null;
      return { toolchain: 'Node.js', run: (f, i) => runCommand('node', [f], { stdin: i }) };
    case 'typescript': {
      const runner = cmdExists('tsx', ['--version'])
        ? ['tsx']
        : cmdExists('bun', ['--version'])
          ? ['bun', 'run']
          : cmdExists('npx', ['--version']) && fs.existsSync(path.join(REPO_ROOT, 'node_modules/.bin/tsx'))
            ? [path.join(REPO_ROOT, 'node_modules/.bin/tsx')]
            : null;
      if (!runner) return null;
      return {
        toolchain: path.basename(runner[0]),
        run: (f, i) => runCommand(runner[0], [...runner.slice(1), f], { stdin: i }),
      };
    }
    case 'rust':
      if (!cmdExists('rustc', ['--version'])) return null;
      return {
        toolchain: 'rustc (rustup)',
        run: (f, i) => {
          const out = tmpBin(`rs-${path.basename(f, '.rs')}`);
          const c = runCommand('rustc', [f, '-o', out]);
          if (!c.ok) return c;
          return runCommand(out, [], { stdin: i });
        },
      };
    case 'c': {
      const cc = cmdExists('gcc', ['--version']) ? 'gcc' : cmdExists('clang', ['--version']) ? 'clang' : null;
      if (!cc) return null;
      return {
        toolchain: cc,
        run: (f, i) => {
          const out = tmpBin(`c-${path.basename(f, '.c')}`);
          const c = runCommand(cc, [f, '-o', out]);
          if (!c.ok) return c;
          return runCommand(out, [], { stdin: i });
        },
      };
    }
    case 'cpp': {
      const cxx = cmdExists('g++', ['--version']) ? 'g++' : cmdExists('clang++', ['--version']) ? 'clang++' : null;
      if (!cxx) return null;
      return {
        toolchain: cxx,
        run: (f, i) => {
          const out = tmpBin(`cpp-${path.basename(f, '.cpp')}`);
          const c = runCommand(cxx, ['-std=c++20', f, '-o', out]);
          if (!c.ok) return c;
          return runCommand(out, [], { stdin: i });
        },
      };
    }
    case 'go':
      if (!cmdExists('go', ['version'])) return null;
      return { toolchain: 'go', run: (f, i) => runCommand('go', ['run', f], { stdin: i }) };
    case 'java':
      if (!cmdExists('javac', ['-version']) || !cmdExists('java', ['-version'])) return null;
      return {
        toolchain: 'JDK (javac + java)',
        run: (f, i) => {
          const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'return-java-'));
          const c = runCommand('javac', ['-d', outDir, f]);
          if (!c.ok) return c;
          const cls = path.basename(f, '.java');
          return runCommand('java', ['-cp', outDir, cls], { stdin: i });
        },
      };
    case 'shell':
      if (!cmdExists('bash', ['--version'])) return null;
      return {
        toolchain: IS_WIN ? 'Git Bash' : 'bash',
        run: (f, i) => runCommand('bash', [f], { stdin: i }),
      };
    case 'powershell': {
      const ps = cmdExists('pwsh', ['--version'])
        ? 'pwsh'
        : IS_WIN && cmdExists('powershell', ['-NoProfile', '-Command', '$PSVersionTable.PSVersion'])
          ? 'powershell'
          : null;
      if (!ps) return null;
      return {
        toolchain: ps,
        run: (f, i) => runCommand(ps, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', f], { stdin: i }),
      };
    }
    case 'batch':
      if (!IS_WIN) return null;
      return {
        toolchain: 'cmd.exe (Windows)',
        run: (f, i) => runCommand('cmd.exe', ['/c', f], { stdin: i }),
      };
    case 'ruby':
      if (!cmdExists('ruby', ['--version'])) return null;
      return { toolchain: 'ruby', run: (f, i) => runCommand('ruby', [f], { stdin: i }) };
    case 'php':
      if (!cmdExists('php', ['--version'])) return null;
      return { toolchain: 'php', run: (f, i) => runCommand('php', [f], { stdin: i }) };
    case 'perl':
      if (!cmdExists('perl', ['--version'])) return null;
      return { toolchain: 'perl', run: (f, i) => runCommand('perl', [f], { stdin: i }) };
    case 'lua':
      if (!cmdExists('lua', ['-v'])) return null;
      return { toolchain: 'lua', run: (f, i) => runCommand('lua', [f], { stdin: i }) };
    case 'zig':
      if (!cmdExists('zig', ['version'])) return null;
      return { toolchain: 'zig', run: (f, i) => runCommand('zig', ['run', f], { stdin: i }) };
    case 'r':
      if (!cmdExists('Rscript', ['--version'])) return null;
      return { toolchain: 'Rscript', run: (f, i) => runCommand('Rscript', [f], { stdin: i }) };
    case 'dart':
      if (!cmdExists('dart', ['--version'])) return null;
      return { toolchain: 'dart', run: (f, i) => runCommand('dart', ['run', f], { stdin: i }) };
    case 'elixir':
      if (!cmdExists('elixir', ['--version'])) return null;
      return { toolchain: 'elixir', run: (f, i) => runCommand('elixir', [f], { stdin: i }) };
    case 'haskell':
      if (!cmdExists('runghc', ['--version'])) return null;
      return { toolchain: 'GHC (runghc)', run: (f, i) => runCommand('runghc', [f], { stdin: i }) };
    case 'sql':
      if (!cmdExists('sqlite3', ['--version'])) return null;
      return {
        toolchain: 'sqlite3',
        run: (f, i) => {
          const sql = fs.readFileSync(f, 'utf8');
          return runCommand('sqlite3', [':memory:'], { stdin: `${sql}\n${i}` });
        },
      };
    case 'csharp':
      if (!cmdExists('dotnet-script', ['--version'])) return null;
      return { toolchain: 'dotnet-script', run: (f, i) => runCommand('dotnet-script', [f], { stdin: i }) };
    case 'kotlin':
      if (!cmdExists('kotlinc', ['-version'])) return null;
      return {
        toolchain: 'kotlinc + java',
        run: (f, i) => {
          const jar = path.join(os.tmpdir(), `return-kt-${path.basename(f, '.kt')}.jar`);
          const c = runCommand('kotlinc', [f, '-include-runtime', '-d', jar]);
          if (!c.ok) return c;
          return runCommand('java', ['-jar', jar], { stdin: i });
        },
      };
    default:
      return null;
  }
}

function runEdgeCases(manifest) {
  const pyRunner = resolveRunner('python');
  const results = [];

  for (const edge of manifest.edge_cases || []) {
    const full = path.join(REPO_ROOT, edge.path);
    const exists = fs.existsSync(full);
    let pass = exists;
    let detail = exists ? 'ok' : 'missing';

    if (exists) {
      const buf = fs.readFileSync(full);
      const text = buf.toString('utf8');
      if (edge.name === 'crlf-line-endings') {
        pass = text.includes('\r\n');
        detail = pass ? 'CRLF preserved' : 'missing CRLF';
      } else if (edge.name === 'lf-line-endings') {
        pass = !text.includes('\r\n') && text.includes('\n');
        detail = pass ? 'LF preserved' : 'found CRLF';
      } else if (edge.name === 'utf8-bom') {
        pass = buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf;
        detail = pass ? 'UTF-8 BOM preserved' : 'missing BOM';
      }

      if (pass && pyRunner && full.endsWith('.py')) {
        const execRes = pyRunner.run(full, '');
        if (!execRes.ok || !execRes.stdout.includes(edge.expected)) {
          pass = false;
          detail = `python exec mismatch: stdout="${execRes.stdout}" err="${execRes.stderr}"`;
        } else {
          detail = `${detail} + python exec PASS`;
        }
      }
    }

    results.push({ name: edge.name, path: edge.path, status: pass ? 'PASS' : 'FAIL', detail });
  }
  return results;
}

function renderMergedMarkdown(winReport, linuxReport) {
  const winMap = new Map((winReport?.languages || []).map((r) => [r.language, r]));
  const linMap = new Map((linuxReport?.languages || []).map((r) => [r.language, r]));
  const allLangs = Array.from(new Set([...winMap.keys(), ...linMap.keys()]));

  const lines = [
    '# Language Support Matrix (CI Quality Gate)',
    '',
    '| Language | Windows | Linux | Toolchain needed | Status |',
    '|---|---|---|---|---|',
  ];

  for (const lang of allLangs) {
    const w = winMap.get(lang);
    const l = linMap.get(lang);
    const wStatus = w ? w.status : 'SKIPPED';
    const lStatus = l ? l.status : 'SKIPPED';
    const toolchain = w?.toolchain || l?.toolchain || 'System toolchain';
    let overall = 'SKIPPED';
    if (wStatus === 'FAIL' || lStatus === 'FAIL') overall = 'FAIL';
    else if (wStatus === 'PASS' && lStatus === 'PASS') overall = 'PASS';
    else if (wStatus === 'PASS' || lStatus === 'PASS') overall = 'PASS (host OS only)';
    lines.push(`| ${lang} | ${wStatus} | ${lStatus} | ${toolchain} | ${overall} |`);
  }

  lines.push('', '## Path & EOL Edge-Case Tests', '', '| Fixture | Windows | Linux |', '|---|---|---|');
  const wEdges = new Map((winReport?.edgeCases || []).map((e) => [e.name, e.status]));
  const lEdges = new Map((linuxReport?.edgeCases || []).map((e) => [e.name, e.status]));
  for (const name of new Set([...wEdges.keys(), ...lEdges.keys()])) {
    lines.push(`| ${name} | ${wEdges.get(name) || 'SKIPPED'} | ${lEdges.get(name) || 'SKIPPED'} |`);
  }
  return `${lines.join('\n')}\n`;
}

function main() {
  const argv = process.argv.slice(2);
  const mergeIdx = argv.indexOf('--merge');
  const outIdx = argv.indexOf('--out');
  const mdIdx = argv.indexOf('--md');

  if (mergeIdx !== -1) {
    const winJson = JSON.parse(fs.readFileSync(argv[mergeIdx + 1], 'utf8'));
    const linJson = JSON.parse(fs.readFileSync(argv[mergeIdx + 2], 'utf8'));
    const md = renderMergedMarkdown(winJson, linJson);
    if (mdIdx !== -1 && argv[mdIdx + 1]) {
      fs.mkdirSync(path.dirname(argv[mdIdx + 1]), { recursive: true });
      fs.writeFileSync(argv[mdIdx + 1], md, 'utf8');
    }
    process.stdout.write(md);
    return;
  }

  const manifest = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'fixtures/manifest.json'), 'utf8'));
  const languages = [];

  for (const item of manifest.languages) {
    const runner = resolveRunner(item.id);
    if (!runner) {
      languages.push({
        language: item.id,
        tier: item.tier,
        toolchain: item.id,
        status: 'SKIPPED',
        detail: 'Toolchain not installed on runner',
      });
      continue;
    }

    const helloRes = runner.run(path.join(REPO_ROOT, item.hello_path), '');
    const stdinRes = runner.run(path.join(REPO_ROOT, item.stdin_path), item.stdin_payload || 'return-stdin-ok\n');
    const helloOk = helloRes.ok && helloRes.stdout.includes(item.expected_hello);
    const stdinOk = stdinRes.ok && stdinRes.stdout.includes(item.expected_stdin_stdout);
    const passed = helloOk && stdinOk;

    languages.push({
      language: item.id,
      tier: item.tier,
      toolchain: runner.toolchain,
      status: passed ? 'PASS' : 'FAIL',
      detail: passed ? 'hello + stdin_echo passed' : `hello=${helloOk} stdin=${stdinOk}`,
    });
  }

  const edgeCases = runEdgeCases(manifest);
  const report = {
    os: IS_WIN ? 'windows' : 'linux',
    generatedAt: new Date().toISOString(),
    languages,
    edgeCases,
  };

  if (outIdx !== -1 && argv[outIdx + 1]) {
    fs.mkdirSync(path.dirname(argv[outIdx + 1]), { recursive: true });
    fs.writeFileSync(argv[outIdx + 1], JSON.stringify(report, null, 2), 'utf8');
  }

  const md = renderMergedMarkdown(IS_WIN ? report : null, IS_WIN ? null : report);
  if (mdIdx !== -1 && argv[mdIdx + 1]) {
    fs.mkdirSync(path.dirname(argv[mdIdx + 1]), { recursive: true });
    fs.writeFileSync(argv[mdIdx + 1], md, 'utf8');
  }

  console.log(md);

  const failures =
    languages.filter((l) => l.status === 'FAIL').length +
    edgeCases.filter((e) => e.status === 'FAIL').length;
  if (failures > 0) {
    console.error(`[matrix] ${failures} fixture failure(s) detected.`);
    process.exit(1);
  }
}

main();
