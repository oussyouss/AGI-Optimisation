import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

test('governance foundation passes its standalone check', () => {
  const output = execFileSync(process.execPath, ['scripts/check-governance.mjs'], { cwd: root, encoding: 'utf8' });
  assert.match(output, /standalone OG/);
});

test('governance check rejects inherited context', () => {
  const fixture = mkdtempSync(resolve(tmpdir(), 'og-governance-'));
  try {
    cpSync(root, fixture, { recursive: true });
    const l0 = resolve(fixture, '.codex/memory/project-context-compact.md');
    writeFileSync(l0, `${readFileSync(l0, 'utf8')}\n${'x'.repeat(2500)}\n`);
    assert.throws(
      () => execFileSync(process.execPath, ['scripts/check-governance.mjs'], { cwd: fixture, encoding: 'utf8', stdio: 'pipe' }),
      /contexte L0 dépasse/
    );
  } finally {
    rmSync(fixture, { recursive: true, force: true });
  }
});
