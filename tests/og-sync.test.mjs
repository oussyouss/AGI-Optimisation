import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { applyWorkspace, planWorkspace } from '../scripts/og-sync.mjs';
import { executeClone, inside, planClone } from '../scripts/template-clone.mjs';
import { TEMPLATE_FILES } from '../scripts/template-manifest.mjs';

const source = fileURLToPath(new URL('..', import.meta.url));
const workflow = '.codex/workflows/mission-lifecycle.md';
const instance = '.codex/instance.json';
const put = (root, file, text) => {
  const to = path.join(root, file);
  mkdirSync(path.dirname(to), { recursive: true });
  writeFileSync(to, text);
};
const read = (root, file) => readFileSync(path.join(root, file), 'utf8');
const run = (...args) => spawnSync(process.execPath, [path.join(source, 'scripts/og.mjs'), ...args], { encoding: 'utf8' });

function fixture(t) {
  const temporary = path.resolve(tmpdir());
  const root = mkdtempSync(path.join(temporary, 'og-sync-'));
  t.after(() => {
    assert.notEqual(root, temporary);
    assert.ok(inside(temporary, root));
    rmSync(root, { recursive: true, force: true });
  });
  const target = path.join(root, 'projet avec espaces');
  const instructions = path.join(root, 'brief.md');
  put(root, 'brief.md', '# Mission de test\n\nLivrer une version vérifiable.\n');
  const plan = (mode, options) => planWorkspace({ mode, target, source, ...options });
  return { root, target, instructions, plan };
}

function nextRelease(root) {
  const release = path.join(root, 'release');
  for (const file of TEMPLATE_FILES) {
    const to = path.join(release, file);
    mkdirSync(path.dirname(to), { recursive: true });
    copyFileSync(path.join(source, file), to);
  }
  const pkg = JSON.parse(read(release, 'package.json'));
  pkg.version = '1.0.0';
  put(release, 'package.json', JSON.stringify(pkg));
  return release;
}

test('CLI previews a new project, installs its mission and writes a completed receipt', (t) => {
  const { target, instructions } = fixture(t);
  const args = ['init', '--target', target, '--mission', instructions];
  const preview = run(...args);
  assert.equal(preview.status, 0, preview.stderr);
  assert.ok(JSON.parse(preview.stdout).creates.includes('MISSION.md'));
  assert.equal(existsSync(target), false);

  const result = run(...args, '--apply');
  assert.equal(result.status, 0, result.stderr);
  assert.equal(read(target, 'MISSION.md'), read(path.dirname(instructions), path.basename(instructions)));
  assert.equal(JSON.parse(read(target, instance)).kind, 'workspace');
  const receiptFile = result.stdout.match(/"receipt": "([^"]+)"/)[1];
  const receipt = JSON.parse(read(target, receiptFile));
  assert.equal(receipt.phase, 'completed');
  assert.deepEqual(receipt.actual_touched_paths.sort(), receipt.planned_touched_paths.sort());
  assert.equal(receipt.validator.status, 'pass');
});

test('adopts an existing project and refreshes only the OG block on a later release', (t) => {
  const { root, target, plan } = fixture(t);
  const clientRules = `# Règles du projet\r\n${'Règle locale.\r\n'.repeat(250)}`;
  const state = { 'package.json': '{"name":"app"}', 'README.md': '# App', 'MISSION.md': '# Mission modifiable\n', 'src/app.js': 'export {};\n' };
  for (const [file, content] of Object.entries(state)) put(target, file, content);
  put(target, 'AGENTS.md', clientRules);
  applyWorkspace(plan('adopt'));
  const installed = read(target, 'AGENTS.md');
  assert.ok(installed.startsWith(clientRules));

  const release = nextRelease(root);
  const addedRule = 'Règle de gouvernance publiée.';
  put(release, 'AGENTS.md', `${read(release, 'AGENTS.md').trimEnd()}\n\n${addedRule}\n`);
  put(target, 'AGENTS.md', `${installed}\nNote locale après le bloc.\n`);
  state['MISSION.md'] = '# Mission modifiée après installation\n';
  put(target, 'MISSION.md', state['MISSION.md']);
  const result = applyWorkspace(plan('sync', { source: release }));
  assert.match(read(target, 'AGENTS.md'), /Règle de gouvernance publiée/);
  assert.ok(read(target, 'AGENTS.md').startsWith(clientRules));
  assert.ok(read(target, 'AGENTS.md').endsWith('Note locale après le bloc.\n'));
  assert.equal(read(result.backup, 'AGENTS.md'), `${installed}\nNote locale après le bloc.\n`);
  for (const [file, content] of Object.entries(state)) assert.equal(read(target, file), content);
  assert.deepEqual(applyWorkspace(plan('sync', { source: release })), { status: 'up-to-date' });
});

test('enrols a historical clone and preserves project memory, agents, and progress', (t) => {
  const { target, instructions, plan } = fixture(t);
  executeClone(planClone({ target, instructions, sourceRoot: source }));
  const gate = '.codex/workflows/execution-control.md';
  const oldStep = '2. Avant toute mutation, lancer `npm run agents:authorize -- --receipt <fichier> --phase authorized --target <chemin>` pour chaque chemin prévu.';
  put(target, gate, read(source, gate).replace(/^2\. Avant toute mutation.*$/m, oldStep));
  const state = {
    'MISSION.md': '# Brief révisé\n',
    '.codex/registry/agents.json': read(source, '.codex/registry/agents.json').replace('"routingPolicy":', '"custom": true,\n  "routingPolicy":'),
    '.codex/memory/project-context-compact.md': '# L0 de l’équipe\n',
    '.codex/memory/project-context.md': '# L3 de l’équipe\n',
    '.codex/memory/retrieval-index.md': '# Index L3 de l’équipe\n',
    '.codex/memory/memory-registry.json': '{"version":1,"items":[{"id":"memo-123","summary":"Contexte historique"}]}\n',
    '.codex/memory/missions/en-cours.md': '# Mission L1\n\nÉtape 2 validée.\n',
    '.codex/telemetry/mission-events.jsonl': '{"mission_id":"en-cours"}\n',
    '.codex/execution-receipts/previous.json': '{"phase":"completed"}\n'
  };
  for (const [file, content] of Object.entries(state)) put(target, file, content);
  const update = plan('sync');
  assert.equal(update.fromVersion, 'historique');
  assert.deepEqual(update.conflicts, []);
  assert.ok(update.replaces.includes(gate));
  applyWorkspace(update);
  assert.equal(read(target, gate), read(source, gate));
  for (const [file, content] of Object.entries(state)) assert.equal(read(target, file), content);
});

test('blocks core collisions and concurrent edits before overwriting anything', (t) => {
  const { root, target, instructions, plan } = fixture(t);
  applyWorkspace(plan('init', { instructions }));
  const release = nextRelease(root);
  const changed = '# Mise à jour du workflow\n';
  put(release, workflow, changed);
  const preview = plan('sync', { source: release });
  const local = '# Modification du projet\n';
  const previousInstance = read(target, instance);
  put(target, workflow, local);
  assert.throws(() => applyWorkspace(preview), /depuis la simulation/);
  const conflicting = plan('sync', { source: release });
  assert.deepEqual(conflicting.conflicts.map(({ file }) => file), [workflow]);
  assert.throws(() => applyWorkspace(conflicting), /Résoudre les conflits/);
  assert.equal(read(target, workflow), local);
  assert.equal(read(target, instance), previousInstance);
});

test('rolls back a failed adoption and rejects a replacement mission', (t) => {
  const { root, target, instructions, plan } = fixture(t);
  const rules = '# Règles locales\n';
  put(target, 'AGENTS.md', rules);
  put(target, 'MISSION.md', '# Mission du client\n');
  assert.throws(() => plan('adopt', { instructions }), /MISSION.md existe déjà/);
  const release = nextRelease(root);
  put(release, 'AGENTS.md', '# Socle avec un budget invalide\n' + 'Règle.\n'.repeat(600));
  const adoption = plan('adopt', { source: release });
  assert.throws(() => applyWorkspace(adoption), /Gouvernance invalide/);
  assert.equal(read(target, 'AGENTS.md'), rules);
  assert.equal(read(target, 'MISSION.md'), '# Mission du client\n');
  assert.equal(existsSync(path.join(target, instance)), false);
  assert.equal(existsSync(path.join(target, '.og-sync.lock')), false);
  assert.equal(existsSync(path.join(target, '.agents/og-ceo.md')), false);
});

test('previews an adoption conflict for an existing specialist mandate', (t) => {
  const { target, instructions, plan } = fixture(t);
  put(target, '.agents/extra.md', '# Mandat local\n');
  const adoption = plan('adopt', { instructions });
  assert.deepEqual(adoption.conflicts.map(({ file }) => file), ['.agents/extra.md']);
  assert.throws(() => applyWorkspace(adoption), /Résoudre les conflits/);
  assert.equal(read(target, '.agents/extra.md'), '# Mandat local\n');
  assert.equal(existsSync(path.join(target, instance)), false);
});

test('the release package allowlist matches the clean template', () => {
  const pkg = JSON.parse(read(source, 'package.json'));
  assert.deepEqual([...pkg.files, 'package.json', 'README.md'].sort(), [...TEMPLATE_FILES].sort());
});
