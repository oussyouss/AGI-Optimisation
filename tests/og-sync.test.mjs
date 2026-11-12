import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { applyRootCleanup, applyWorkspace, planRootCleanup, planWorkspace } from '../scripts/og-sync.mjs';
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

function runWithUpdateFeed(root, { version, skill, status = 200 }, ...args) {
  const home = path.join(root, 'user-home');
  const mock = 'mock-github.mjs';
  put(root, mock, `
    globalThis.fetch = async (input, options) => {
      const url = new URL(input);
      const base = '/repos/oussyouss/AGI-Optimisation/contents/';
      if (url.origin !== 'https://api.github.com' || !url.pathname.startsWith(base) ||
          url.search !== '?ref=main' || options.headers.Authorization !== 'Bearer test-token' ||
          options.redirect !== 'error' || !(options.signal instanceof AbortSignal)) {
        throw new Error('Requête de mise à jour inattendue');
      }
      if (${status} !== 200) return new Response('fixture', { status: ${status} });
      if (url.pathname === base + 'package.json') return new Response(${JSON.stringify(JSON.stringify({ version }))});
      if (url.pathname === base + 'skills/og/SKILL.md') return new Response(${JSON.stringify(skill)});
      throw new Error('Fichier distant inattendu');
    };
  `);
  return spawnSync(process.execPath, [
    '--import', pathToFileURL(path.join(root, mock)).href, path.join(source, 'scripts/og.mjs'), ...args
  ], { encoding: 'utf8', env: { ...process.env, HOME: home, USERPROFILE: home, GH_TOKEN: 'test-token' } });
}

function fixture(t) {
  const temporary = path.resolve(tmpdir());
  const root = mkdtempSync(path.join(temporary, 'og-sync-'));
  t.after(() => {
    assert.notEqual(root, temporary);
    assert.ok(inside(temporary, root));
    rmSync(root, { recursive: true, force: true });
  });
  const target = path.join(root, 'projet avec espaces');
  const governance = path.join(target, 'gouvernance');
  const instructions = path.join(root, 'brief.md');
  put(root, 'brief.md', '# Mission de test\n\nLivrer une version vérifiable.\n');
  const plan = (mode, options) => planWorkspace({ mode, target, source, ...options });
  return { root, target, governance, instructions, plan };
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
  const { target, governance, instructions } = fixture(t);
  const args = ['init', '--target', target, '--mission', instructions, '--no-update-check'];
  const preview = run(...args);
  assert.equal(preview.status, 0, preview.stderr);
  assert.ok(JSON.parse(preview.stdout).creates.includes('MISSION.md'));
  assert.equal(JSON.parse(preview.stdout).governance, governance);
  assert.equal(existsSync(target), false);

  const result = run(...args, '--apply');
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(readdirSync(target), ['gouvernance']);
  assert.equal(read(governance, 'MISSION.md'), read(path.dirname(instructions), path.basename(instructions)));
  assert.equal(JSON.parse(read(governance, instance)).layout, 'gouvernance-v1');
  const receiptFile = result.stdout.match(/"receipt": "([^"]+)"/)[1];
  const receipt = JSON.parse(read(governance, receiptFile));
  assert.equal(receipt.phase, 'completed');
  assert.deepEqual(receipt.actual_touched_paths.sort(), receipt.planned_touched_paths.sort());
  assert.equal(receipt.validator.status, 'pass');
});

test('init can clean an existing copy of its mission with separate approval', (t) => {
  const { target, governance, instructions } = fixture(t);
  const brief = read(path.dirname(instructions), path.basename(instructions));
  put(target, 'MISSION.md', brief);
  const args = ['init', '--target', target, '--mission', instructions, '--no-update-check'];
  const preview = run(...args, '--dry-run');
  assert.equal(preview.status, 0, preview.stderr);
  assert.deepEqual(JSON.parse(preview.stdout).remainingAtRoot, ['MISSION.md']);
  assert.equal(existsSync(governance), false);
  assert.equal(run(...args, '--apply').status, 0);
  assert.equal(read(target, 'MISSION.md'), brief);
  const cleanupArgs = ['cleanup', '--target', target];
  const { cleanup } = JSON.parse(run(...cleanupArgs, '--dry-run').stdout);
  assert.deepEqual(cleanup.files.map(({ file, keptAt }) => [file, keptAt]), [['MISSION.md', 'gouvernance/MISSION.md']]);
  assert.equal(run(...cleanupArgs, '--approve-cleanup', cleanup.approval).status, 1);
  const result = run(...cleanupArgs, '--apply', '--approve-cleanup', cleanup.approval);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(existsSync(path.join(target, 'MISSION.md')), false);
  assert.equal(read(governance, 'MISSION.md'), brief);
});

test('adopts from an OG source maintained inside projet without changing that source', (t) => {
  const { target, governance, instructions, plan } = fixture(t);
  const source = nextRelease(path.join(target, 'projet'));
  const before = read(source, 'package.json');
  applyWorkspace(plan('adopt', { source, instructions }));
  assert.deepEqual(readdirSync(target), ['gouvernance', 'projet']);
  assert.equal(read(source, 'package.json'), before);
  assert.equal(JSON.parse(read(governance, instance)).coreVersion, '1.0.0');
  assert.equal(applyWorkspace(plan('sync', { source })).status, 'up-to-date');
});

test('adopt and sync preserve root files and cleanup requires a current approval', (t) => {
  const { target, instructions } = fixture(t);
  for (const [file, text] of Object.entries({
    'docs/archive/guide.md': 'Document identique',
    'docs/main.js': 'export {};',
    'unique.md': 'Seule copie',
    'notes/spec.md': 'Version locale',
    'notes/README.md': 'Autre document identique'
  })) {
    put(target, file, text);
    if (file !== 'unique.md') put(target, `projet/${file}`, file === 'notes/spec.md' ? 'Version métier' : text);
  }
  const args = ['--target', target, '--no-update-check'];
  const adoption = run('adopt', ...args, '--mission', instructions, '--dry-run');
  assert.equal(adoption.status, 0, adoption.stderr);
  assert.deepEqual(JSON.parse(adoption.stdout).remainingAtRoot, ['docs', 'notes', 'unique.md']);
  const apply = run('adopt', ...args, '--mission', instructions, '--apply');
  assert.equal(apply.status, 0, apply.stderr);
  assert.equal(read(target, 'docs/archive/guide.md'), 'Document identique');
  const cleanupArgs = ['cleanup', ...args];
  const { cleanup } = JSON.parse(run(...cleanupArgs, '--dry-run').stdout);
  assert.deepEqual(cleanup.files.map(({ file }) => file), ['docs/archive/guide.md', 'notes/README.md']);
  assert.deepEqual(cleanup.emptyDirectories, ['docs/archive']);
  assert.deepEqual(cleanup.different, ['notes/spec.md']);
  assert.deepEqual(cleanup.remainingAtRoot, ['docs', 'notes', 'unique.md']);
  assert.equal(run('sync', ...args, '--apply', '--approve-cleanup', cleanup.approval).status, 1);
  assert.equal(run('sync', ...args, '--apply').status, 0);
  assert.equal(read(target, 'docs/archive/guide.md'), 'Document identique');
  const approval = () => JSON.parse(run(...cleanupArgs, '--dry-run').stdout).cleanup.approval;
  const stale = approval();
  put(target, 'projet/notes/README.md', 'Copie modifiée');
  const rejected = run(...cleanupArgs, '--apply', '--approve-cleanup', stale);
  assert.equal(rejected.status, 1);
  assert.match(rejected.stderr, /plan de nettoyage a changé/);
  assert.equal(read(target, 'docs/archive/guide.md'), 'Document identique');
  assert.equal(read(target, 'notes/README.md'), 'Autre document identique');

  const approved = approval();
  const applied = run(...cleanupArgs, '--apply', '--approve-cleanup', approved);
  assert.equal(applied.status, 0, applied.stderr);
  const receiptFile = applied.stdout.match(/"receipt": "([^"]+)"/)[1];
  const receipt = JSON.parse(read(target, receiptFile));
  assert.equal(receipt.phase, 'completed');
  assert.equal(receipt.approval_ref, `og --approve-cleanup ${approved}`);
  assert.equal(read(target, `${receipt.backup_ref}/docs/archive/guide.md`), 'Document identique');
  assert.equal(existsSync(path.join(target, 'docs/archive')), false);
  assert.equal(read(target, 'projet/docs/archive/guide.md'), 'Document identique');
  assert.equal(read(target, 'docs/main.js'), 'export {};');
  assert.equal(read(target, 'projet/docs/main.js'), 'export {};');
  assert.equal(read(target, 'notes/spec.md'), 'Version locale');
  assert.equal(read(target, 'unique.md'), 'Seule copie');
  assert.equal(approval(), null);
});

test('historical OG documents can be cleaned after a governance-only migration', (t) => {
  const { target, governance, instructions, plan } = fixture(t);
  executeClone(planClone({ target, instructions, sourceRoot: source }));
  put(target, 'projet/src/app.js', '// code métier');
  const migration = plan('sync');
  assert.equal(migration.migrating, true);
  applyWorkspace(migration);
  assert.ok(existsSync(path.join(target, instance)));
  const cleanupPlan = planRootCleanup(target);
  assert.ok(cleanupPlan.cleanup.files.some(({ file, reason }) => file === instance && reason === 'migrated-instance'));
  assert.ok(cleanupPlan.cleanup.files.some(({ file }) => file === 'MISSION.md'));
  const result = applyRootCleanup(cleanupPlan, cleanupPlan.cleanup.approval);
  assert.equal(existsSync(path.join(target, instance)), false);
  assert.equal(existsSync(path.join(target, 'MISSION.md')), false);
  assert.equal(JSON.parse(read(governance, instance)).layout, 'gouvernance-v1');
  assert.equal(read(target, `${result.backup}/MISSION.md`), read(governance, 'MISSION.md'));
  assert.equal(read(target, 'projet/src/app.js'), '// code métier');
  assert.equal(read(target, 'scripts/memory-store.mjs'), read(governance, 'scripts/memory-store.mjs'));
  assert.equal(planRootCleanup(target).cleanup.approval, null);
});

test('cleanup restores documents when removing an empty directory fails', (t) => {
  const { root, target, governance, instructions, plan } = fixture(t);
  applyWorkspace(plan('init', { instructions }));
  put(target, 'docs/guide.md', 'Document identique');
  put(target, 'projet/docs/guide.md', 'Document identique');
  const { cleanup } = planRootCleanup(target);
  const mock = 'mock-cleanup-failure.mjs';
  put(root, mock, `
    import fs from 'node:fs';
    import { syncBuiltinESMExports } from 'node:module';
    const rmdir = fs.rmdirSync;
    fs.rmdirSync = (file) => {
      if (file === ${JSON.stringify(path.join(target, 'docs'))}) throw new Error('fixture: dossier occupé');
      rmdir(file);
    };
    syncBuiltinESMExports();
  `);
  const receipts = path.join(governance, '.codex/execution-receipts');
  const before = readdirSync(receipts);
  const result = spawnSync(process.execPath, [
    '--import', pathToFileURL(path.join(root, mock)).href, path.join(source, 'scripts/og.mjs'),
    'cleanup', '--target', target, '--apply', '--approve-cleanup', cleanup.approval
  ], { encoding: 'utf8' });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /fixture: dossier occupé/);
  assert.equal(read(target, 'docs/guide.md'), 'Document identique');
  assert.equal(read(target, 'projet/docs/guide.md'), 'Document identique');
  assert.deepEqual(readdirSync(receipts), before);
  assert.equal(planRootCleanup(target).cleanup.approval, cleanup.approval);
});

test('reports CLI and skill updates on init, adopt and sync with a clean JSON preview', (t) => {
  const { root, target, instructions, plan } = fixture(t);
  const installed = 'user-home/.agents/skills/og/SKILL.md';
  const previous = '# Skill utilisateur actuel\n';
  put(root, installed, previous);
  const upstream = { version: '10.2.0', skill: '# Skill GitHub plus récent\n' };
  const runMode = (mode, ...args) => {
    const result = runWithUpdateFeed(root, upstream, mode, '--target', target, ...args);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(JSON.parse(result.stdout).mode, mode);
    assert.match(result.stderr, /Version 10\.2\.0 disponible sur GitHub/);
    assert.match(result.stderr, /skill installé diffère de la copie sur GitHub/);
    assert.doesNotMatch(result.stderr, /test-token/);
  };
  runMode('init', '--mission', instructions);
  assert.equal(existsSync(target), false);
  put(target, 'projet/main.txt', 'Code métier');
  runMode('adopt', '--mission', instructions);
  applyWorkspace(plan('adopt', { instructions }));
  runMode('sync');
  assert.equal(read(root, installed), previous);
  assert.equal(read(target, 'projet/main.txt'), 'Code métier');
});

test('checks the skill at the same version and supports opting out', (t) => {
  const { root, target, instructions } = fixture(t);
  put(root, 'user-home/.agents/skills/og/SKILL.md', '# Skill local\n');
  const version = JSON.parse(read(source, 'package.json')).version;
  const upstream = { version, skill: '# Skill publié avec la même version\n' };
  const args = ['init', '--target', target, '--mission', instructions];
  const result = runWithUpdateFeed(root, upstream, ...args);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stderr, /skill installé diffère de la copie sur GitHub/);
  assert.doesNotMatch(result.stderr, /disponible sur GitHub/);
  const offline = runWithUpdateFeed(root, upstream, ...args, '--no-update-check');
  assert.equal(offline.status, 0, offline.stderr);
  assert.equal(offline.stderr, '');
  assert.equal(existsSync(target), false);
});

test('continues applying an installation when GitHub access is denied', (t) => {
  const { root, target, governance, instructions } = fixture(t);
  const installed = 'user-home/.agents/skills/og/SKILL.md';
  put(root, installed, '# Skill local à conserver\n');
  const result = runWithUpdateFeed(root, { status: 404 }, 'init', '--target', target, '--mission', instructions, '--apply');
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stderr, /Contrôle GitHub indisponible/);
  assert.match(result.stderr, /skill installé diffère de la copie livrée avec le CLI/);
  assert.doesNotMatch(result.stderr, /test-token/);
  assert.equal(JSON.parse(read(governance, instance)).layout, 'gouvernance-v1');
  assert.equal(read(root, installed), '# Skill local à conserver\n');
});

test('adopts an existing project and refreshes only the OG block on a later release', (t) => {
  const { root, target, governance, plan } = fixture(t);
  const clientRules = `# Règles du projet\r\n${'Règle locale.\r\n'.repeat(250)}`;
  const state = {
    'AGENTS.md': '# Règles du dépôt',
    'projet/AGENTS.md': '# Règles du code',
    'projet/package.json': '{"name":"app"}',
    'projet/README.md': '# App',
    'projet/src/app.js': 'export {};\n',
    'projet/scripts/memory-store.mjs': '// Code métier portant le même nom\n'
  };
  for (const [file, content] of Object.entries(state)) put(target, file, content);
  put(governance, 'AGENTS.md', clientRules);
  put(governance, 'MISSION.md', '# Mission modifiable\n');
  applyWorkspace(plan('adopt'));
  const installed = read(governance, 'AGENTS.md');
  assert.ok(installed.startsWith(clientRules));

  const release = nextRelease(root);
  const addedRule = 'Règle de gouvernance publiée.';
  put(release, 'AGENTS.md', `${read(release, 'AGENTS.md').trimEnd()}\n\n${addedRule}\n`);
  put(governance, 'AGENTS.md', `${installed}\nNote locale après le bloc.\n`);
  put(governance, 'MISSION.md', '# Mission modifiée après installation\n');
  const result = applyWorkspace(plan('sync', { source: release }));
  assert.match(read(governance, 'AGENTS.md'), /Règle de gouvernance publiée/);
  assert.ok(read(governance, 'AGENTS.md').startsWith(clientRules));
  assert.ok(read(governance, 'AGENTS.md').endsWith('Note locale après le bloc.\n'));
  assert.equal(read(governance, 'MISSION.md'), '# Mission modifiée après installation\n');
  assert.ok(inside(governance, result.backup));
  assert.equal(read(result.backup, 'AGENTS.md'), `${installed}\nNote locale après le bloc.\n`);
  for (const [file, content] of Object.entries(state)) assert.equal(read(target, file), content);
  assert.deepEqual(applyWorkspace(plan('sync', { source: release })), { status: 'up-to-date' });
});

test('enrols a historical clone and preserves project memory, agents, and progress', (t) => {
  const { target, governance, instructions, plan } = fixture(t);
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
    '.codex/memory/snapshots/mission/backup.json': '{"protected":true}\n',
    '.codex/telemetry/mission-events.jsonl': '{"mission_id":"en-cours"}\n',
    '.codex/execution-receipts/previous.json': '{"phase":"completed"}\n'
  };
  for (const [file, content] of Object.entries(state)) put(target, file, content);
  put(target, 'projet/src/app.js', '// Code existant');
  const update = plan('sync');
  assert.equal(update.fromVersion, 'historique');
  assert.equal(update.migrating, true);
  assert.deepEqual(update.conflicts, []);
  assert.ok(update.creates.includes(gate));
  assert.deepEqual(update.replaces, []);
  const result = applyWorkspace(update);
  assert.equal(JSON.parse(read(governance, result.receipt)).authority_level, 'A2');
  assert.equal(read(governance, gate), read(source, gate));
  assert.match(read(target, gate), /npm run agents:authorize/);
  for (const [file, content] of Object.entries(state)) {
    assert.equal(read(governance, file), content);
    assert.equal(read(target, file), content);
  }
  assert.equal(read(target, 'projet/src/app.js'), '// Code existant');
  assert.deepEqual(applyWorkspace(plan('sync')), { status: 'up-to-date' });
});

test('blocks core collisions and concurrent edits before overwriting anything', (t) => {
  const { root, governance, instructions, plan } = fixture(t);
  applyWorkspace(plan('init', { instructions }));
  const release = nextRelease(root);
  const changed = '# Mise à jour du workflow\n';
  put(release, workflow, changed);
  const preview = plan('sync', { source: release });
  const local = '# Modification du projet\n';
  const previousInstance = read(governance, instance);
  put(governance, workflow, local);
  assert.throws(() => applyWorkspace(preview), /depuis la simulation/);
  const conflicting = plan('sync', { source: release });
  assert.deepEqual(conflicting.conflicts.map(({ file }) => file), [workflow]);
  assert.throws(() => applyWorkspace(conflicting), /Résoudre les conflits/);
  assert.equal(read(governance, workflow), local);
  assert.equal(read(governance, instance), previousInstance);
});

test('rolls back a failed adoption and rejects a replacement mission', (t) => {
  const { root, target, governance, instructions, plan } = fixture(t);
  const rules = '# Règles locales\n';
  put(target, 'projet/code.txt', 'conserver');
  put(governance, 'AGENTS.md', rules);
  put(governance, 'MISSION.md', '# Mission du client\n');
  assert.throws(() => plan('adopt', { instructions }), /MISSION.md existe déjà/);
  const release = nextRelease(root);
  put(release, 'AGENTS.md', '# Socle avec un budget invalide\n' + 'Règle.\n'.repeat(600));
  const adoption = plan('adopt', { source: release });
  assert.throws(() => applyWorkspace(adoption), /Gouvernance invalide/);
  assert.equal(read(governance, 'AGENTS.md'), rules);
  assert.equal(read(governance, 'MISSION.md'), '# Mission du client\n');
  assert.equal(read(target, 'projet/code.txt'), 'conserver');
  assert.equal(existsSync(path.join(governance, instance)), false);
  assert.equal(existsSync(path.join(governance, '.og-sync.lock')), false);
  assert.equal(existsSync(path.join(governance, '.agents/og-ceo.md')), false);
});

test('previews an adoption conflict for an existing specialist mandate', (t) => {
  const { target, governance, instructions, plan } = fixture(t);
  put(target, 'projet/.agents/other.md', '# Mandat du code\n');
  put(governance, '.agents/extra.md', '# Mandat local\n');
  const adoption = plan('adopt', { instructions });
  assert.deepEqual(adoption.conflicts.map(({ file }) => file), ['.agents/extra.md']);
  assert.throws(() => applyWorkspace(adoption), /Résoudre les conflits/);
  assert.equal(read(governance, '.agents/extra.md'), '# Mandat local\n');
  assert.equal(existsSync(path.join(governance, instance)), false);
});

test('rejects targets in projet/ and a gouvernance/ symlink to projet/', (t) => {
  const { target, governance, instructions, plan } = fixture(t);
  const project = path.join(target, 'projet');
  put(project, 'MISSION.md', '# Fichier métier\n');
  for (const dir of [project, path.join(project, 'src'), governance]) {
    assert.throws(() => plan('init', { target: dir, instructions }), /racine de l’espace/);
  }
  try {
    symlinkSync(project, governance, process.platform === 'win32' ? 'junction' : 'dir');
  } catch (error) {
    if (!['EACCES', 'EPERM', 'ENOSYS', 'ENOTSUP'].includes(error.code)) throw error;
    t.skip('Création de liens symboliques interdite dans cet environnement.');
    return;
  }
  assert.throws(() => plan('adopt', { instructions }), /Lien symbolique/);
  assert.equal(read(project, 'MISSION.md'), '# Fichier métier\n');
});

test('rejects a hard link from gouvernance/ to a file in projet/', (t) => {
  const { target, governance, instructions, plan } = fixture(t);
  put(target, 'projet/AGENTS.md', '# Code\n');
  mkdirSync(governance);
  try {
    linkSync(path.join(target, 'projet/AGENTS.md'), path.join(governance, 'AGENTS.md'));
  } catch (error) {
    if (!['EACCES', 'EPERM', 'ENOSYS', 'ENOTSUP'].includes(error.code)) throw error;
    t.skip('Création de liens physiques interdite dans cet environnement.');
    return;
  }
  assert.throws(() => applyWorkspace(plan('adopt', { instructions })), /Lien physique/);
  assert.equal(read(target, 'projet/AGENTS.md'), '# Code\n');
});

test('refuses adoption of a flat code tree and a tampered write plan', (t) => {
  const { target, instructions, plan } = fixture(t);
  put(target, 'src/app.js', '// code à ranger');
  assert.throws(() => plan('adopt', { instructions }), /Placer le code existant dans projet/);
  put(target, 'projet/src/app.js', '// code métier');
  const adoption = plan('adopt', { instructions });
  adoption.files[0].to = path.join(target, 'projet/src/app.js');
  assert.throws(() => applyWorkspace(adoption), /hors du dossier gouvernance/);
  assert.equal(read(target, 'projet/src/app.js'), '// code métier');
});

test('the release package allowlist matches the clean template', () => {
  const pkg = JSON.parse(read(source, 'package.json'));
  assert.deepEqual([...pkg.files, 'package.json', 'README.md'].sort(), [...TEMPLATE_FILES].sort());
});
