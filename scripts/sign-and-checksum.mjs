#!/usr/bin/env node
/**
 * Cross-platform (Windows x64 & Linux x64) release signing hook + SHA-256 checksum generator.
 *
 * Behavior:
 * - Walks `--dir <bundle_dir>` for built installer artifacts (.exe, .msi, .AppImage, .deb, .zip, .tar.gz).
 * - Signing hooks (OFF when secrets are absent; zero failure when skipped):
 *     - Windows Authenticode: runs `signtool sign` if `WINDOWS_CERT_THUMBPRINT` or `WINDOWS_SIGN_PFX_PATH` is set.
 *     - Linux GPG detach-sign: runs `gpg --batch --yes --armor --detach-sign` if `LINUX_GPG_KEY_ID` is set.
 * - Always writes `SHA256SUMS.txt` and immediately verifies every recorded digest.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const ARTIFACT_EXTS = ['.exe', '.msi', '.appimage', '.deb', '.zip', '.tar.gz'];

function parseArgs(argv) {
  let dir = 'target/release/bundle';
  let outFile = null;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--dir' && argv[i + 1]) dir = argv[++i];
    if (argv[i] === '--out' && argv[i + 1]) outFile = argv[++i];
  }
  return { dir: path.resolve(dir), outFile: outFile ? path.resolve(outFile) : null };
}

function collectArtifacts(rootDir) {
  const results = [];
  if (!fs.existsSync(rootDir)) return results;

  function walk(cur) {
    for (const entry of fs.readdirSync(cur, { withFileTypes: true })) {
      const full = path.join(cur, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.isFile()) {
        const lower = entry.name.toLowerCase();
        if (ARTIFACT_EXTS.some((ext) => lower.endsWith(ext))) {
          results.push(full);
        }
      }
    }
  }
  walk(rootDir);
  return results.sort();
}

function sha256File(filePath) {
  const hash = crypto.createHash('sha256');
  const data = fs.readFileSync(filePath);
  hash.update(data);
  return hash.digest('hex');
}

function maybeSignArtifact(filePath) {
  const lower = filePath.toLowerCase();

  // Windows Authenticode hook (NSIS .exe / MSI)
  if (process.platform === 'win32' && (lower.endsWith('.exe') || lower.endsWith('.msi'))) {
    const thumbprint = process.env.WINDOWS_CERT_THUMBPRINT;
    const pfxPath = process.env.WINDOWS_SIGN_PFX_PATH;
    const timestampUrl = process.env.WINDOWS_TIMESTAMP_URL || 'http://timestamp.digicert.com';

    if (!thumbprint && !pfxPath) {
      console.log(`[sign] Windows Authenticode skipped (no cert configured): ${path.basename(filePath)}`);
      return;
    }

    const args = ['sign', '/fd', 'SHA256', '/tr', timestampUrl, '/td', 'SHA256'];
    if (thumbprint) {
      args.push('/sha1', thumbprint);
    } else if (pfxPath) {
      args.push('/f', pfxPath);
      if (process.env.WINDOWS_SIGN_PFX_PASSWORD) {
        args.push('/p', process.env.WINDOWS_SIGN_PFX_PASSWORD);
      }
    }
    args.push(filePath);

    const res = spawnSync('signtool', args, { stdio: 'inherit' });
    if (res.status !== 0) {
      throw new Error(`signtool failed for ${filePath} (exit ${res.status})`);
    }
    console.log(`[sign] Signed with Authenticode: ${path.basename(filePath)}`);
    return;
  }

  // Linux GPG detached signature hook (.deb / .AppImage)
  if (process.platform === 'linux' && (lower.endsWith('.deb') || lower.endsWith('.appimage'))) {
    const keyId = process.env.LINUX_GPG_KEY_ID;
    if (!keyId) {
      console.log(`[sign] Linux GPG signing skipped (no LINUX_GPG_KEY_ID): ${path.basename(filePath)}`);
      return;
    }
    const res = spawnSync(
      'gpg',
      ['--batch', '--yes', '--armor', '--local-user', keyId, '--detach-sign', filePath],
      { stdio: 'inherit' }
    );
    if (res.status !== 0) {
      throw new Error(`gpg signing failed for ${filePath} (exit ${res.status})`);
    }
    console.log(`[sign] Created GPG detached signature: ${path.basename(filePath)}.asc`);
  }
}

function main() {
  const { dir, outFile } = parseArgs(process.argv.slice(2));
  const artifacts = collectArtifacts(dir);
  const checksumPath = outFile || path.join(dir, 'SHA256SUMS.txt');

  if (artifacts.length === 0) {
    console.log(`[checksum] No installer artifacts found under ${dir}.`);
    process.exit(0);
  }

  const lines = [];
  for (const artifact of artifacts) {
    maybeSignArtifact(artifact);
    const digest = sha256File(artifact);
    const rel = path.relative(dir, artifact).replace(/\\/g, '/');
    lines.push(`${digest}  ${rel}`);
  }

  fs.mkdirSync(path.dirname(checksumPath), { recursive: true });
  fs.writeFileSync(checksumPath, `${lines.join('\n')}\n`, 'utf8');

  // Immediate self-verification pass
  for (const line of lines) {
    const [expected, rel] = line.split('  ');
    const actual = sha256File(path.join(dir, rel));
    if (actual !== expected) {
      throw new Error(`SHA-256 verification mismatch for ${rel}`);
    }
  }

  console.log(`[checksum] Verified ${lines.length} artifact(s) -> ${checksumPath}`);
}

main();
