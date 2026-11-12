import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { TEMPLATE_FILES } from './template-manifest.mjs';

const SOURCE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function inside(parent, candidate) {
  const relative = path.relative(parent, candidate);
  return relative === '' || (relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative));
}

export function assertNoSymlink(candidate) {
  const absolute = path.resolve(candidate);
  const root = path.parse(absolute).root;
  let current = root;
  for (const part of path.relative(root, absolute).split(path.sep).filter(Boolean)) {
    current = path.join(current, part);
    try {
      if (lstatSync(current).isSymbolicLink()) throw new Error(`Lien symbolique refusé : ${current}`);
    } catch (error) {
      if (error.code === 'ENOENT') return;
      throw error;
    }
  }
}

export function sourceIsBlank(root) {
  const instance = JSON.parse(readFileSync(path.join(root, '.codex/instance.json'), 'utf8'));
  const memory = JSON.parse(readFileSync(path.join(root, '.codex/memory/memory-registry.json'), 'utf8'));
  const agents = JSON.parse(readFileSync(path.join(root, '.codex/registry/agents.json'), 'utf8')).agents;
  const missions = readdirSync(path.join(root, '.codex/memory/missions'));
  const blankBlock = (file, tier) => {
    const text = readFileSync(path.join(root, file), 'utf8');
    const content = text.match(new RegExp(`<!-- MEMORY-${tier}:START -->([\\s\\S]*?)<!-- MEMORY-${tier}:END -->`))?.[1]?.trim();
    return Boolean(content && /^<!--[^]*?-->$/.test(content));
  };
  if (instance.kind !== 'template' || instance.missionBrief !== null || existsSync(path.join(root, 'MISSION.md')) || agents?.length !== 1 || agents[0]?.id !== 'og' || memory.items?.length || !blankBlock('.codex/memory/project-context-compact.md', 'L0') || !blankBlock('.codex/memory/project-context.md', 'L3') || readFileSync(path.join(root, '.codex/telemetry/mission-events.jsonl'), 'utf8').trim() || missions.some((name) => name.endsWith('.md') && !['README.md', 'template.md'].includes(name))) {
    throw new Error('Le modèle source contient déjà une mission ou un historique métier.');
  }
}

// Reproduit le format historique pour vérifier sa migration.
export function planClone({ target, instructions, sourceRoot = SOURCE }) {
  if (!target || !instructions) throw new Error('Usage: template:clone -- --target <dossier> --instructions <fichier.md> [--dry-run]');
  const source = path.resolve(sourceRoot);
  const destination = path.resolve(target);
  const briefPath = path.resolve(instructions);
  if (inside(source, destination) || inside(destination, source)) throw new Error('La cible doit être distincte du modèle et hors de son arborescence.');
  assertNoSymlink(destination);
  assertNoSymlink(briefPath);
  const brief = readFileSync(briefPath, 'utf8');
  if (path.extname(briefPath).toLowerCase() !== '.md' || !brief.trim()) throw new Error('Le fichier d’instructions doit être un Markdown non vide.');
  sourceIsBlank(source);
  const files = TEMPLATE_FILES.map((relative) => {
    const from = path.join(source, relative);
    assertNoSymlink(from);
    if (!existsSync(from) || !lstatSync(from).isFile()) throw new Error(`Fichier du socle absent : ${relative}`);
    const to = path.join(destination, relative);
    assertNoSymlink(to);
    if (existsSync(to) && !lstatSync(to).isFile()) throw new Error(`Collision non sauvegardable : ${to}`);
    let content = readFileSync(from);
    if (relative === '.codex/instance.json') content = Buffer.from(`${JSON.stringify({ kind: 'workspace', missionBrief: 'MISSION.md' }, null, 2)}\n`);
    if (relative === '.codex/telemetry/mission-events.jsonl') content = Buffer.alloc(0);
    if (relative === '.codex/memory/memory-registry.json') content = Buffer.from(`${JSON.stringify({ $schema: 'og-memory-registry/v1', version: 1, items: [] }, null, 2)}\n`);
    if (relative === '.codex/metrics/skill-graph-ledger.csv') content = Buffer.from(`${content.toString('utf8').split(/\r?\n/)[0]}\n`);
    return { relative, to, content, action: existsSync(to) ? 'replace' : 'create' };
  });
  const mission = path.join(destination, 'MISSION.md');
  assertNoSymlink(mission);
  if (existsSync(mission) && !lstatSync(mission).isFile()) throw new Error(`Collision non sauvegardable : ${mission}`);
  files.push({ relative: 'MISSION.md', to: mission, content: Buffer.from(`${brief.trimEnd()}\n`), action: existsSync(mission) ? 'replace' : 'create' });
  const backupBase = path.join(destination, '.og-backups');
  assertNoSymlink(backupBase);
  if (existsSync(backupBase) && !lstatSync(backupBase).isDirectory()) throw new Error(`Sauvegarde impossible : ${backupBase}`);
  return { source, destination, files, creates: files.filter((file) => file.action === 'create').map((file) => file.relative), replaces: files.filter((file) => file.action === 'replace').map((file) => file.relative) };
}

export function executeClone(plan, { beforeWrite, backupPath } = {}) {
  const { destination, files, replaces } = plan;
  const backup = replaces.length ? backupPath ?? path.join(destination, '.og-backups', `${new Date().toISOString().replace(/[:.]/g, '-')}-${randomUUID().slice(0, 8)}`) : null;
  const written = [];
  const createdDirectories = new Set();
  try {
    if (backup) {
      for (const file of files.filter((entry) => entry.action === 'replace')) {
        const saved = path.join(backup, file.relative);
        mkdirSync(path.dirname(saved), { recursive: true });
        copyFileSync(file.to, saved);
      }
    }
    for (const file of files) {
      beforeWrite?.(file, written.length);
      let directory = path.dirname(file.to);
      const firstCreated = mkdirSync(directory, { recursive: true });
      if (firstCreated) {
        while (inside(firstCreated, directory) && inside(destination, directory)) {
          createdDirectories.add(directory);
          if (directory === destination) break;
          directory = path.dirname(directory);
        }
      }
      written.push(file);
      writeFileSync(file.to, file.content);
    }
  } catch (error) {
    for (const file of written.reverse()) {
      assertNoSymlink(file.to);
      if (file.action === 'replace') {
        if (existsSync(file.to) && lstatSync(file.to).nlink > 1) throw new Error(`Lien physique refusé pendant la restauration : ${file.relative}`);
        const saved = path.join(backup, file.relative);
        assertNoSymlink(saved);
        copyFileSync(saved, file.to);
      } else if (existsSync(file.to)) unlinkSync(file.to);
    }
    for (const directory of [...createdDirectories].sort((a, b) => b.length - a.length)) {
      assertNoSymlink(directory);
      try {
        rmdirSync(directory);
      } catch (cleanupError) {
        if (!['ENOENT', 'ENOTEMPTY', 'EEXIST'].includes(cleanupError.code)) throw cleanupError;
      }
    }
    throw error;
  }
  return { destination, backup, created: plan.creates.length, replaced: replaces.length };
}

function parseArgs(args) {
  const parsed = {};
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === '--dry-run') { parsed.dryRun = true; continue; }
    if (!['--target', '--instructions'].includes(args[i]) || !args[i + 1]) throw new Error('Usage: template:clone -- --target <dossier> --instructions <fichier.md> [--dry-run]');
    parsed[args[i].slice(2)] = args[++i];
  }
  return parsed;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const args = parseArgs(process.argv.slice(2));
    if (!args.target || !args.instructions) throw new Error('Usage: template:clone -- --target <dossier> --instructions <fichier.md> [--dry-run]');
    const mode = existsSync(path.join(args.target, 'projet')) ? 'adopt' : 'init';
    const result = spawnSync(process.execPath, [
      path.join(SOURCE, 'scripts/og.mjs'), mode, '--target', args.target, '--mission', args.instructions,
      '--no-update-check', args.dryRun ? '--dry-run' : '--apply'
    ], { stdio: 'inherit' });
    if (result.error) throw result.error;
    process.exitCode = result.status ?? 1;
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
