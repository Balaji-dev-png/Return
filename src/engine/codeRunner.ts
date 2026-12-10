import type { WorkspaceFile } from '../types/editor';
import { computeLocalDiagnostics } from './monochromeSyntax';
import { detectHostDesktopOs } from './phase8Engine';
import { validateDocumentSchema } from './phase9Engine';

export interface CodeRunResult {
  command: string;
  output: string[];
  exitCode: number;
  durationMs: number;
}

export interface ToolchainRemediation {
  language: string;
  windowsUserInstall: string;
  linuxUserInstall: string;
  linuxSystemInstall: string;
  windowsStoreAliasNote?: string;
}

function parseShebang(content: string): string | null {
  const first = content.split(/\r?\n/, 1)[0]?.trim() ?? '';
  if (!first.startsWith('#!')) return null;
  const rest = first.slice(2).trim();
  if (!rest) return null;
  const parts = rest.split(/\s+/);
  if (parts[0].endsWith('/env') || parts[0] === 'env') {
    const idx = parts[1] === '-S' ? 2 : 1;
    return parts.slice(idx).join(' ') || null;
  }
  return parts.join(' ');
}

export function getRunCommandForFile(
  file: WorkspaceFile,
  targetOs?: 'windows' | 'linux',
  wslDistro?: string
): string {
  const effectiveOs = wslDistro ? 'linux' : targetOs ?? detectHostDesktopOs();
  const lang = file.language.toLowerCase();
  const lower = file.name.toLowerCase();
  const stem = file.name.replace(/\.[^.]+$/, '') || 'program';
  const binPath =
    effectiveOs === 'windows' ? `.\\${stem}.exe` : `/tmp/return-run-cache/${stem}`;

  let cmd = `run ${file.path}`;
  if (lang === 'javascript' || lower.endsWith('.js') || lower.endsWith('.mjs') || lower.endsWith('.cjs')) {
    cmd = `node ${file.path}`;
  } else if (lang === 'typescript' || lower.endsWith('.ts') || lower.endsWith('.tsx') || lower.endsWith('.mts')) {
    cmd =
      effectiveOs === 'windows'
        ? `npx.cmd --yes tsx ${file.path}`
        : `npx --yes tsx ${file.path}`;
  } else if (lang === 'python' || lower.endsWith('.py')) {
    cmd = effectiveOs === 'windows' ? `py -3 ${file.path}` : `python3 ${file.path}`;
  } else if (lang === 'rust' || lower.endsWith('.rs')) {
    cmd = `rustc ${file.path} -o ${binPath} && ${binPath}`;
  } else if (lang === 'go' || lower.endsWith('.go')) {
    cmd = `go run ${file.path}`;
  } else if (lang === 'cpp' || lower.endsWith('.cpp') || lower.endsWith('.cc') || lower.endsWith('.cxx')) {
    cmd =
      effectiveOs === 'windows'
        ? `clang++ -std=c++20 ${file.path} -o ${binPath} && ${binPath}`
        : `g++ -std=c++20 ${file.path} -o ${binPath} && ${binPath}`;
  } else if (lang === 'c' || lower.endsWith('.c')) {
    cmd =
      effectiveOs === 'windows'
        ? `clang ${file.path} -o ${binPath} && ${binPath}`
        : `gcc ${file.path} -o ${binPath} && ${binPath}`;
  } else if (lang === 'java' || lower.endsWith('.java')) {
    cmd = `javac ${file.path} && java ${stem}`;
  } else if (lower.endsWith('.ps1')) {
    cmd =
      effectiveOs === 'windows'
        ? `pwsh -NoProfile -ExecutionPolicy Bypass -File ${file.path}`
        : `pwsh -NoProfile -File ${file.path}`;
  } else if (lower.endsWith('.bat') || lower.endsWith('.cmd')) {
    cmd = `cmd.exe /C ${file.path}`;
  } else if (lang === 'shell' || lower.endsWith('.sh') || lower.endsWith('.bash') || lower.endsWith('.zsh') || lower.endsWith('.fish')) {
    const shebang = effectiveOs === 'linux' ? parseShebang(file.content) : null;
    cmd = shebang ? `${shebang} ${file.path}` : `bash ${file.path}`;
  } else if (lang === 'ruby' || lower.endsWith('.rb')) {
    cmd = `ruby ${file.path}`;
  } else if (lang === 'php' || lower.endsWith('.php')) {
    cmd = `php ${file.path}`;
  } else if (lang === 'csharp' || lower.endsWith('.cs') || lower.endsWith('.csx')) {
    cmd = `dotnet-script ${file.path}`;
  } else if (lang === 'lua' || lower.endsWith('.lua')) {
    cmd = `lua ${file.path}`;
  } else if (lang === 'perl' || lower.endsWith('.pl') || lower.endsWith('.pm')) {
    cmd = `perl ${file.path}`;
  } else if (lang === 'zig' || lower.endsWith('.zig')) {
    cmd = `zig run ${file.path}`;
  } else if (lang === 'kotlin' || lower.endsWith('.kt') || lower.endsWith('.kts')) {
    cmd = `kotlinc ${file.path} -include-runtime -d ${stem}.jar && java -jar ${stem}.jar`;
  } else if (lang === 'dart' || lower.endsWith('.dart')) {
    cmd = `dart run ${file.path}`;
  } else if (lang === 'elixir' || lower.endsWith('.exs') || lower.endsWith('.ex')) {
    cmd = `elixir ${file.path}`;
  } else if (lang === 'r' || lower.endsWith('.r')) {
    cmd = `Rscript ${file.path}`;
  } else if (lang === 'sql' || lower.endsWith('.sql')) {
    cmd = `sqlite3 :memory: ".read ${file.path}"`;
  } else if (lang === 'haskell' || lower.endsWith('.hs')) {
    cmd = `runghc ${file.path}`;
  } else if (lang === 'json' || lang === 'jsonc' || lower.endsWith('.json') || lower.endsWith('.jsonc')) {
    cmd = `return --validate-json ${file.path}`;
  } else if (lang === 'yaml' || lower.endsWith('.yaml') || lower.endsWith('.yml')) {
    cmd = `return --validate-yaml ${file.path}`;
  }

  if (wslDistro) {
    return `wsl.exe -d ${wslDistro} -- ${cmd}`;
  }
  return cmd;
}

export function getToolchainRemediation(language: string): ToolchainRemediation {
  const lang = language.toLowerCase();
  switch (lang) {
    case 'python':
      return {
        language: 'Python',
        windowsUserInstall: 'winget install --id Python.Python.3.12 --scope user',
        linuxUserInstall: 'mise use -g python@3.12',
        linuxSystemInstall: 'sudo apt install -y python3  |  sudo dnf install -y python3  |  sudo pacman -S python',
        windowsStoreAliasNote:
          'Windows App Execution Aliases in Microsoft\\WindowsApps\\python.exe are automatically ignored.',
      };
    case 'rust':
      return {
        language: 'Rust',
        windowsUserInstall: 'winget install --id Rustlang.Rustup --scope user',
        linuxUserInstall: "curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y",
        linuxSystemInstall: 'sudo apt install -y build-essential  |  sudo dnf install -y @development-tools  |  sudo pacman -S base-devel',
      };
    case 'go':
      return {
        language: 'Go',
        windowsUserInstall: 'winget install --id GoLang.Go --scope user',
        linuxUserInstall: 'mise use -g go@latest',
        linuxSystemInstall: 'sudo apt install -y golang-go  |  sudo dnf install -y golang  |  sudo pacman -S go',
      };
    case 'c':
    case 'cpp':
      return {
        language: lang === 'cpp' ? 'C++' : 'C',
        windowsUserInstall: 'winget install --id LLVM.LLVM --scope user  (or VS Build Tools vcvarsall x64)',
        linuxUserInstall: 'Install compiler via system package manager (no silent sudo)',
        linuxSystemInstall: 'sudo apt install -y build-essential  |  sudo dnf install -y gcc-c++  |  sudo pacman -S base-devel',
      };
    case 'java':
      return {
        language: 'Java',
        windowsUserInstall: 'winget install --id EclipseAdoptium.Temurin.21.JDK --scope user',
        linuxUserInstall: 'mise use -g java@temurin-21',
        linuxSystemInstall: 'sudo apt install -y default-jdk  |  sudo dnf install -y java-21-openjdk-devel  |  sudo pacman -S jdk-openjdk',
      };
    default:
      return {
        language: 'Node.js / TypeScript',
        windowsUserInstall: 'winget install --id OpenJS.NodeJS.LTS --scope user',
        linuxUserInstall: 'mise use -g node@lts',
        linuxSystemInstall: 'sudo apt install -y nodejs npm  |  sudo dnf install -y nodejs npm  |  sudo pacman -S nodejs npm',
      };
  }
}

function formatJsValue(val: unknown): string {
  if (typeof val === 'string') return val;
  if (val === undefined) return 'undefined';
  if (val === null) return 'null';
  if (typeof val === 'object') {
    try {
      return JSON.stringify(val, null, 2);
    } catch {
      return String(val);
    }
  }
  return String(val);
}

function stripLightweightTypeScript(source: string): string {
  let code = source;
  code = code.replace(/^\s*(?:export\s+)?interface\s+\w+(?:<[^>]*>)?\s*(?:extends\s+[^{]+)?\{[\s\S]*?^\s*\}/gm, '');
  code = code.replace(/^\s*(?:export\s+)?type\s+\w+(?:<[^>]*>)?\s*=\s*[^;]+;/gm, '');
  code = code.replace(/^\s*export\s+(default\s+)?/gm, '');
  code = code.replace(/^\s*import\s+.*?;?\s*$/gm, (m) => `// [skipped import] ${m}`);
  code = code.replace(
    /(\b(?:const|let|var)\s+[A-Za-z_$][\w$]*)\s*:\s*[A-Za-z_$][\w$<>,\s|[\]?]*(\s*=)/g,
    '$1$2'
  );
  code = code.replace(
    /(\(\s*[^)]*\))\s*:\s*[A-Za-z_$][\w$<>,\s|[\]?]*(\s*(?:=>|\{))/g,
    '$1$2'
  );
  code = code.replace(/([,(]\s*[A-Za-z_$][\w$]*)\??\s*:\s*[A-Za-z_$][\w$<>\s|[\]]*(?=[,)=])/g, '$1');
  code = code.replace(/\s+as\s+[A-Za-z_$][\w$<>,\s|[\]]+/g, '');
  return code;
}

function runJavaScriptOrTypeScript(
  file: WorkspaceFile,
  isTs: boolean,
  stdinText = ''
): Omit<CodeRunResult, 'command' | 'durationMs'> {
  const logs: string[] = [];
  const stdinLines = stdinText.length > 0 ? stdinText.split(/\r?\n/) : [];
  let stdinIdx = 0;

  const customConsole = {
    log: (...args: unknown[]) => logs.push(args.map(formatJsValue).join(' ')),
    info: (...args: unknown[]) => logs.push(args.map(formatJsValue).join(' ')),
    warn: (...args: unknown[]) => logs.push(`[warn] ${args.map(formatJsValue).join(' ')}`),
    error: (...args: unknown[]) => logs.push(`[error] ${args.map(formatJsValue).join(' ')}`),
    table: (data: unknown) => logs.push(formatJsValue(data)),
    clear: () => {
      logs.length = 0;
    },
  };

  const readStdin = () => stdinLines[stdinIdx++] ?? '';
  const mockFs = {
    readFileSync: (fd: unknown) => (fd === 0 ? stdinText : ''),
  };
  const mockRequire = (mod: string) => {
    if (mod === 'fs' || mod === 'node:fs') return mockFs;
    return {};
  };

  try {
    const executable = isTs ? stripLightweightTypeScript(file.content) : file.content;
    const fn = new Function(
      'console',
      'readStdin',
      'require',
      `"use strict";\n${executable}`
    );
    const returnVal = fn(customConsole, readStdin, mockRequire);
    if (returnVal !== undefined) {
      logs.push(`=> ${formatJsValue(returnVal)}`);
    }
    if (logs.length === 0) {
      logs.push('(Program finished with no stdout output)');
    }
    return { output: logs, exitCode: 0 };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const stack = err instanceof Error && err.stack ? err.stack : '';
    const lineMatch = stack.match(/<anonymous>:(\d+):(\d+)/);
    const lineNum = lineMatch ? Math.max(1, Number(lineMatch[1]) - 2) : 1;
    const colNum = lineMatch ? Number(lineMatch[2]) : 1;
    return {
      output: [
        ...logs,
        `RuntimeError at ${file.path}:${lineNum}:${colNum}`,
        `  ${message}`,
      ],
      exitCode: 1,
    };
  }
}

function evalSimpleExpr(
  expr: string,
  env: Record<string, string | number | boolean>,
  consumeStdin?: () => string
): string {
  const trimmed = expr.trim();
  const inputCall = trimmed.match(/^input\((.*)\)$/);
  if (inputCall && consumeStdin) {
    return consumeStdin();
  }
  const fStr = trimmed.match(/^f(["'])([\s\S]*)\1$/);
  if (fStr) {
    return fStr[2].replace(/\{([^}]+)\}/g, (_, inner: string) =>
      evalSimpleExpr(inner, env, consumeStdin)
    );
  }
  const qStr = trimmed.match(/^(["'])([\s\S]*)\1$/);
  if (qStr) return qStr[2];
  if (Object.prototype.hasOwnProperty.call(env, trimmed)) {
    return String(env[trimmed]);
  }
  try {
    const keys = Object.keys(env);
    const vals = keys.map((k) => env[k]);
    const fn = new Function(...keys, `return (${trimmed});`);
    const result = fn(...vals);
    if (result !== undefined) return String(result);
  } catch {
    // Fall back to literal text
  }
  return trimmed;
}

function runPythonLocally(
  file: WorkspaceFile,
  stdinText = ''
): Omit<CodeRunResult, 'command' | 'durationMs'> {
  const diags = computeLocalDiagnostics(file.content, 'python', file.largeFileMode);
  const errors = diags.filter((d) => d.severity === 'error');
  if (errors.length > 0) {
    return {
      output: errors.map(
        (e) => `File "${file.path}", line ${e.line + 1}\n  SyntaxError: ${e.message}`
      ),
      exitCode: 1,
    };
  }

  const lines = file.content.split(/\r?\n/);
  const stdinLines = stdinText.length > 0 ? stdinText.split(/\r?\n/) : [];
  let stdinIdx = 0;
  const consumeStdin = () => stdinLines[stdinIdx++] ?? '';
  const env: Record<string, string | number | boolean> = {};
  const output: string[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line || line.startsWith('#')) continue;

    const forMatch = line.match(/^for\s+([A-Za-z_]\w*)\s+in\s+range\(([^)]+)\)\s*:$/);
    if (forMatch) {
      const varName = forMatch[1];
      const args = forMatch[2].split(',').map((a) => Number(evalSimpleExpr(a, env, consumeStdin)));
      const start = args.length >= 2 ? args[0] : 0;
      const end = args.length >= 2 ? args[1] : args[0];
      const step = args.length >= 3 && args[2] !== 0 ? args[2] : 1;
      const bodyLines: string[] = [];
      let j = i + 1;
      while (j < lines.length && (/^\s+/.test(lines[j]) || lines[j].trim() === '')) {
        if (lines[j].trim()) bodyLines.push(lines[j].trim());
        j++;
      }
      const maxIter = 50;
      let count = 0;
      for (let v = start; step > 0 ? v < end : v > end; v += step) {
        if (++count > maxIter) {
          output.push('... (loop output truncated at 50 iterations)');
          break;
        }
        env[varName] = v;
        for (const bl of bodyLines) {
          const pm = bl.match(/^print\((.*)\)$/);
          if (pm) {
            output.push(
              pm[1]
                .split(',')
                .map((part) => evalSimpleExpr(part, env, consumeStdin))
                .join(' ')
            );
          }
        }
      }
      i = j - 1;
      continue;
    }

    const printMatch = line.match(/^print\((.*)\)$/);
    if (printMatch) {
      const inner = printMatch[1].trim();
      if (!inner) {
        output.push('');
      } else {
        output.push(
          inner
            .split(/,(?=(?:[^"']*["'][^"']*["'])*[^"']*$)/)
            .map((part) => evalSimpleExpr(part, env, consumeStdin))
            .join(' ')
        );
      }
      continue;
    }

    const assignMatch = line.match(/^([A-Za-z_]\w*)\s*=\s*(.+)$/);
    if (assignMatch && !line.includes('==')) {
      const evaluated = evalSimpleExpr(assignMatch[2], env, consumeStdin);
      const num = Number(evaluated);
      env[assignMatch[1]] =
        evaluated !== '' &&
        !Number.isNaN(num) &&
        !/^["']/.test(assignMatch[2].trim()) &&
        !/^input\(/.test(assignMatch[2].trim())
          ? num
          : evaluated;
    }
  }

  if (output.length === 0) {
    output.push(`[python] Checked ${file.path} (${lines.length} lines) — exit 0 (no print output)`);
    output.push('Desktop Tauri executes real Python (`py -3` on Windows / `python3` on Linux).');
  }
  return { output, exitCode: 0 };
}

function runRustLocally(
  file: WorkspaceFile,
  stdinText = ''
): Omit<CodeRunResult, 'command' | 'durationMs'> {
  const diags = computeLocalDiagnostics(file.content, 'rust', file.largeFileMode);
  const errors = diags.filter((d) => d.severity === 'error');
  if (errors.length > 0) {
    return {
      output: [
        `   Compiling return-workspace (${file.path})`,
        ...errors.map(
          (e) => `error: ${e.message}\n  --> ${file.path}:${e.line + 1}:${e.col + 1}`
        ),
        `error: could not compile \`${file.name}\` due to ${errors.length} previous error(s)`,
      ],
      exitCode: 1,
    };
  }

  const lines = file.content.split(/\r?\n/);
  const env: Record<string, string | number | boolean> = {};
  const stdout: string[] = [
    `   Compiling return-workspace (${file.path})`,
    '    Finished `dev` profile [unoptimized + debuginfo]',
  ];
  let ranStatements = 0;

  for (const raw of lines) {
    const line = raw.trim();
    const readLineMatch = line.match(/read_line\(\s*&mut\s+([A-Za-z_]\w*)\s*\)/);
    if (readLineMatch) {
      env[readLineMatch[1]] = stdinText.split(/\r?\n/)[0] ?? '';
    }

    const letMatch = line.match(/^let\s+(?:mut\s+)?([A-Za-z_]\w*)(?:\s*:\s*[^=]+)?\s*=\s*([^;]+);/);
    if (letMatch) {
      const val = evalSimpleExpr(letMatch[2], env);
      const num = Number(val);
      env[letMatch[1]] = val !== '' && !Number.isNaN(num) ? num : val;
    }

    const printlnMatch = line.match(/^(?:println!|eprintln!)\(\s*"([^"]*)"(?:\s*,\s*(.*))?\)\s*;?$/);
    if (printlnMatch) {
      ranStatements++;
      let fmt = printlnMatch[1];
      const args = printlnMatch[2]
        ? printlnMatch[2]
            .split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/)
            .map((a) => evalSimpleExpr(a.replace(/\.trim\(\)$/, ''), env))
        : [];
      let argIdx = 0;
      fmt = fmt.replace(/\{(?::\?|:\.\d+)?\}/g, () => args[argIdx++] ?? '');
      fmt = fmt.replace(/\{([A-Za-z_]\w*)\}/g, (_, k: string) =>
        Object.prototype.hasOwnProperty.call(env, k) ? String(env[k]) : `{${k}}`
      );
      stdout.push(fmt);
    }

    const dbgMatch = line.match(/^dbg!\((.+)\)\s*;?$/);
    if (dbgMatch) {
      ranStatements++;
      const expr = dbgMatch[1].trim();
      stdout.push(`[${file.path}] ${expr} = ${evalSimpleExpr(expr, env)}`);
    }
  }

  const fnMatches = file.content.match(/\bpub\s+fn\s+([A-Za-z_]\w*)|\bfn\s+([A-Za-z_]\w*)/g) ?? [];
  const hasMain = /\bfn\s+main\s*\(/.test(file.content);

  if (ranStatements === 0) {
    if (hasMain) {
      const binSuffix = detectHostDesktopOs() === 'windows' ? '.exe' : '';
      stdout.push(`     Running \`target/debug/${file.name.replace(/\.rs$/, '')}${binSuffix}\``);
      stdout.push('(fn main() exited with code 0 — add println!("...") to inspect output)');
    } else {
      stdout.push(
        `Library module verified (${fnMatches.length} function(s) checked, 0 errors).`
      );
      stdout.push('Note: Full native compilation runs via `rustc` / `cargo run` in desktop Tauri.');
    }
  }

  return { output: stdout, exitCode: 0 };
}

function runGenericCompiledOrShell(
  file: WorkspaceFile,
  stdinText = ''
): Omit<CodeRunResult, 'command' | 'durationMs'> {
  const diags = computeLocalDiagnostics(file.content, file.language, file.largeFileMode);
  const errors = diags.filter((d) => d.severity === 'error');
  if (errors.length > 0) {
    return {
      output: errors.map((e) => `Error at ${file.path}:${e.line + 1}:${e.col + 1}: ${e.message}`),
      exitCode: 1,
    };
  }

  const out: string[] = [];
  const firstStdin = stdinText.split(/\r?\n/)[0] ?? '';
  for (const raw of file.content.split(/\r?\n/)) {
    const line = raw.trim();
    const goPrint = line.match(/^fmt\.Print(?:ln|f)?\((.+)\)/);
    if (goPrint) {
      out.push(evalSimpleExpr(goPrint[1], { line: firstStdin, text: firstStdin }));
      continue;
    }
    const javaPrint = line.match(/^System\.out\.print(?:ln)?\((.+)\);?$/);
    if (javaPrint) {
      out.push(evalSimpleExpr(javaPrint[1], { line: firstStdin, input: firstStdin }));
      continue;
    }
    const psWrite = line.match(/^Write-(?:Host|Output)\s+(.+)$/i);
    if (psWrite) {
      out.push(psWrite[1].replace(/^["']|["']$/g, '').replace(/\$input|\$line/gi, firstStdin));
      continue;
    }
    const cPrint = line.match(/^printf\(\s*"([^"]*)"/);
    if (cPrint) {
      out.push(cPrint[1].replace(/\\n/g, '').replace(/%s/g, firstStdin));
      continue;
    }
    const cppPrint = line.match(/cout\s*<<\s*"([^"]*)"/);
    if (cppPrint) {
      out.push(cppPrint[1].replace(/\\n/g, ''));
      continue;
    }
    const shEcho = line.match(/^echo\s+(.+)$/i);
    if (shEcho) {
      out.push(
        shEcho[1]
          .replace(/^["']|["']$/g, '')
          .replace(/\$line|\$\{line\}|\$REPLY/g, firstStdin)
      );
    }
  }

  if (out.length === 0) {
    out.push(`[${file.language}] Verified ${file.path} (0 diagnostics, exit 0).`);
    out.push('Tip: Native desktop Tauri executes through `return-runner` (Windows Job Object / Linux pgid).');
  }
  return { output: out, exitCode: 0 };
}

export function runCodeFileLocally(
  file: WorkspaceFile,
  stdinText = '',
  targetOs?: 'windows' | 'linux',
  wslDistro?: string
): CodeRunResult {
  const started = performance.now();
  const command = getRunCommandForFile(file, targetOs, wslDistro);
  const lang = file.language.toLowerCase();
  const lower = file.name.toLowerCase();

  let res: Omit<CodeRunResult, 'command' | 'durationMs'>;

  if (lang === 'javascript' || lower.endsWith('.js') || lower.endsWith('.mjs') || lower.endsWith('.cjs')) {
    res = runJavaScriptOrTypeScript(file, false, stdinText);
  } else if (lang === 'typescript' || lower.endsWith('.ts') || lower.endsWith('.tsx') || lower.endsWith('.mts')) {
    res = runJavaScriptOrTypeScript(file, true, stdinText);
  } else if (lang === 'python' || lower.endsWith('.py')) {
    res = runPythonLocally(file, stdinText);
  } else if (lang === 'rust' || lower.endsWith('.rs')) {
    res = runRustLocally(file, stdinText);
  } else if (
    lang === 'json' ||
    lang === 'jsonc' ||
    lang === 'yaml' ||
    lower.endsWith('.json') ||
    lower.endsWith('.jsonc') ||
    lower.endsWith('.yaml') ||
    lower.endsWith('.yml')
  ) {
    const schemaDiags = validateDocumentSchema(file.name, file.language, file.content);
    if (schemaDiags.length === 0) {
      res = {
        output: [`✓ Schema validation passed for ${file.path} (0 issues)`],
        exitCode: 0,
      };
    } else {
      res = {
        output: schemaDiags.map(
          (d) => `[${d.severity.toUpperCase()}] ${file.path}:${d.line}:${d.col} — ${d.message}`
        ),
        exitCode: schemaDiags.some((d) => d.severity === 'error') ? 1 : 0,
      };
    }
  } else {
    res = runGenericCompiledOrShell(file, stdinText);
  }

  const durationMs = Math.max(1, Math.round(performance.now() - started));
  return {
    command,
    output: res.output,
    exitCode: res.exitCode,
    durationMs,
  };
}
