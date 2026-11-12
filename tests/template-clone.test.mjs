import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { executeClone, planClone } from '../scripts/template-clone.mjs';
import { TEMPLATE_FILES } from '../scripts/template-manifest.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function fixture(run) {
  const parent = mkdtempSync(path.join(tmpdir(), 'og-clone-'));
  const source = path.join(parent, 'source');
  for (const relative of TEMPLATE_FILES) {
    const to = path.join(source, relative);
    mkdirSync(path.dirname(to), { recursive: true });
    copyFileSync(path.join(root, relative), to);
  }
  writeFileSync(path.join(source, '.codex/instance.json'), JSON.stringify({ kind: 'template', missionBrief: null }));
  writeFileSync(path.join(source, '.codex/memory/memory-registry.json'), JSON.stringify({ version: 1, items: [] }));
  writeFileSync(path.join(source, '.codex/telemetry/mission-events.jsonl'), '');
  const instructions = path.join(parent, 'instructions.md');
  writeFileSync(instructions, '# Mission cible\n\nRésoudre le problème indiqué ici.\n');
  try { run({ parent, source, instructions }); } finally { rmSync(parent, { recursive: true, force: true }); }
}

test('clones into a new directory with a blank memory and valid governance', () => fixture(({ parent, source, instructions }) => {
  const target = path.join(parent, 'target');
  const plan = planClone({ target, instructions, sourceRoot: source });
  assert.equal(existsSync(target), false);
  assert.equal(plan.replaces.length, 0);
  executeClone(plan);
  assert.match(readFileSync(path.join(target, 'MISSION.md'), 'utf8'), /Mission cible/);
  assert.equal(JSON.parse(readFileSync(path.join(target, '.codex/instance.json'), 'utf8')).kind, 'workspace');
  assert.deepEqual(JSON.parse(readFileSync(path.join(target, '.codex/memory/memory-registry.json'), 'utf8')).items, []);
  assert.equal(readFileSync(path.join(target, '.codex/telemetry/mission-events.jsonl'), 'utf8'), '');
  assert.equal(existsSync(path.join(target, '.codex/execution-receipts/og-template-foundation.json')), false);
  execFileSync(process.execPath, ['scripts/check-governance.mjs'], { cwd: target });
}));

test('the legacy clone command uses the gouvernance layout', () => fixture(({ parent, source, instructions }) => {
  const target = path.join(parent, 'target');
  const command = ['scripts/template-clone.mjs', '--target', target, '--instructions', instructions];
  execFileSync(process.execPath, [...command, '--dry-run'], { cwd: source });
  assert.equal(existsSync(target), false);
  execFileSync(process.execPath, command, { cwd: source });
  assert.equal(existsSync(path.join(target, 'MISSION.md')), false);
  assert.match(readFileSync(path.join(target, 'gouvernance/MISSION.md'), 'utf8'), /Mission cible/);
}));

test('preserves unrelated files in an existing directory', () => fixture(({ parent, source, instructions }) => {
  const target = path.join(parent, 'target');
  mkdirSync(target);
  writeFileSync(path.join(target, 'user-data.txt'), 'keep');
  const result = executeClone(planClone({ target, instructions, sourceRoot: source }));
  assert.equal(result.replaced, 0);
  assert.equal(readFileSync(path.join(target, 'user-data.txt'), 'utf8'), 'keep');
}));

test('a workspace can add an approved specialist but rejects one without approval', () => fixture(({ parent, source, instructions }) => {
  const target = path.join(parent, 'target');
  executeClone(planClone({ target, instructions, sourceRoot: source }));
  const registryPath = path.join(target, '.codex/registry/agents.json');
  const registry = JSON.parse(readFileSync(registryPath, 'utf8'));
  registry.agents.push({ id: 'expert', kind: 'specialist', prompt: '.agents/expert.md', status: 'active', approvalRef: 'user approval', skills: ['targeted-analysis'], maxAutonomy: 'A0' });
  writeFileSync(path.join(target, '.agents/expert.md'), '# Mandat approuvé');
  writeFileSync(registryPath, JSON.stringify(registry));
  execFileSync(process.execPath, ['scripts/check-governance.mjs'], { cwd: target });
  delete registry.agents[1].approvalRef;
  writeFileSync(registryPath, JSON.stringify(registry));
  assert.throws(() => execFileSync(process.execPath, ['scripts/check-governance.mjs'], { cwd: target, stdio: 'pipe' }), /Spécialiste non approuvé/);
}));

test('backs up and replaces colliding files', () => fixture(({ parent, source, instructions }) => {
  const target = path.join(parent, 'target');
  mkdirSync(target);
  writeFileSync(path.join(target, 'README.md'), 'old readme');
  writeFileSync(path.join(target, 'MISSION.md'), 'old mission');
  const result = executeClone(planClone({ target, instructions, sourceRoot: source }));
  assert.equal(result.replaced, 2);
  assert.equal(readFileSync(path.join(result.backup, 'README.md'), 'utf8'), 'old readme');
  assert.equal(readFileSync(path.join(result.backup, 'MISSION.md'), 'utf8'), 'old mission');
  assert.match(readFileSync(path.join(target, 'MISSION.md'), 'utf8'), /Mission cible/);
}));

test('rejects bad input before writing and restores files after an interrupted copy', () => fixture(({ parent, source, instructions }) => {
  const target = path.join(parent, 'target');
  mkdirSync(target);
  writeFileSync(path.join(target, 'AGENTS.md'), 'old rules');
  writeFileSync(instructions, ' ');
  assert.throws(() => planClone({ target, instructions, sourceRoot: source }), /non vide/);
  assert.equal(readFileSync(path.join(target, 'AGENTS.md'), 'utf8'), 'old rules');
  writeFileSync(instructions, '# Valid mission');
  const plan = planClone({ target, instructions, sourceRoot: source });
  assert.throws(() => executeClone(plan, { beforeWrite: (_file, count) => { if (count === 3) throw new Error('injected failure'); } }), /injected failure/);
  assert.equal(readFileSync(path.join(target, 'AGENTS.md'), 'utf8'), 'old rules');
  assert.equal(existsSync(path.join(target, 'README.md')), false);
}));

test('refuses an unsaveable collision and a target inside the source', () => fixture(({ parent, source, instructions }) => {
  const target = path.join(parent, 'target');
  mkdirSync(path.join(target, 'AGENTS.md'), { recursive: true });
  assert.throws(() => planClone({ target, instructions, sourceRoot: source }), /Collision non sauvegardable/);
  assert.equal(existsSync(path.join(target, 'README.md')), false);
  assert.throws(() => planClone({ target: path.join(source, 'child'), instructions, sourceRoot: source }), /hors de son arborescence/);
}));
