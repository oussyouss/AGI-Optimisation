import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { lstatSync, mkdirSync, readFileSync, readdirSync, rmdirSync } from 'node:fs';
import path from 'node:path';
import { validateReceipt } from './agents-authorize.mjs';
import { assertNoSymlink, executeClone, inside, sourceIsBlank } from './template-clone.mjs';
import { CORE_FILES, INSTANCE_FILE, OG_END, OG_START, WORKSPACE_SEEDS, ogInstructions } from './template-manifest.mjs';

const MISSION = 'MISSION.md';
const sha = (data) => createHash('sha256').update(data).digest('hex');
const json = (data) => Buffer.from(`${JSON.stringify(data, null, 2)}\n`);
const textHash = (data) => sha(data.toString('utf8').replaceAll('\r\n', '\n'));
const versionPattern = /^\d+\.\d+\.\d+$/;

function fileAt(file) {
  assertNoSymlink(file);
  try {
    if (!lstatSync(file).isFile()) throw new Error(`Un fichier ordinaire est requis : ${file}`);
    return readFileSync(file);
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

function requiredFile(file) {
  const content = fileAt(file);
  if (content === null) throw new Error(`Fichier absent : ${file}`);
  return content;
}

function directoryAt(directory) {
  assertNoSymlink(directory);
  try {
    return readdirSync(directory);
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

function missionContent(destination, instructions) {
  const current = fileAt(path.join(destination, MISSION));
  let supplied = null;
  if (instructions) {
    if (path.extname(instructions).toLowerCase() !== '.md') throw new Error('--mission exige un fichier Markdown.');
    supplied = requiredFile(path.resolve(instructions));
  }
  if (current && supplied && !current.equals(supplied)) {
    throw new Error('MISSION.md existe déjà. Éditer ce fichier directement ou retirer --mission.');
  }
  const content = current ?? supplied;
  if (!content?.toString('utf8').trim()) throw new Error('Préparer un MISSION.md non vide ou indiquer son chemin avec --mission.');
  return { current, content };
}

function managedInstructions(text, incoming) {
  const body = incoming.toString('utf8').trim();
  const block = `${OG_START}\n${body}\n${OG_END}`;
  const start = text.indexOf(OG_START);
  if (start !== -1) return Buffer.from(text.slice(0, start) + block + text.slice(text.indexOf(OG_END) + OG_END.length));
  return Buffer.from(`${text}${text ? '\n\n' : ''}${block}\n`);
}

function compareCore({ relative, before, incoming, baseline, updating }) {
  const isInstructions = relative === 'AGENTS.md';
  const oldText = before?.toString('utf8') ?? '';
  if (isInstructions && before && !Buffer.from(oldText).equals(before)) throw new Error('AGENTS.md doit être encodé en UTF-8.');
  const section = isInstructions ? ogInstructions(oldText) : oldText;
  const marked = isInstructions && section !== oldText;
  const baselineHash = baseline[relative];
  const incomingHash = textHash(incoming);
  const beforeHash = before && textHash(Buffer.from(marked ? `${section}\n` : section));
  const managedHash = isInstructions ? textHash(Buffer.from(`${incoming.toString('utf8').trim()}\n`)) : incomingHash;

  if (isInstructions && !updating && !marked) {
    return { content: managedInstructions(oldText, incoming), hash: managedHash };
  }
  const releaseHash = marked ? managedHash : incomingHash;
  if (beforeHash === releaseHash) return { content: before, hash: releaseHash };
  if (!before || (baselineHash && beforeHash === baselineHash)) {
    const content = marked ? managedInstructions(oldText, incoming) : incoming;
    return { content, hash: releaseHash };
  }
  if (baselineHash === releaseHash) return { content: before, hash: baselineHash, local: true };
  return { conflict: 'Le socle et la copie locale divergent. Fusionner ce fichier avant de réessayer.' };
}

export function planWorkspace({ mode, target, instructions, source }) {
  if (!['init', 'adopt', 'sync'].includes(mode) || !target) throw new Error('Choisir init, adopt ou sync et indiquer --target.');
  if (mode === 'sync' && instructions) throw new Error('Éditer directement MISSION.md dans un espace OG existant.');
  const destination = path.resolve(target);
  source = path.resolve(source);
  if (inside(source, destination) || inside(destination, source)) throw new Error('Choisir une cible hors de l’arborescence du socle.');
  assertNoSymlink(source);
  assertNoSymlink(destination);
  sourceIsBlank(source);

  const children = directoryAt(destination);
  if (mode === 'adopt' && children === null) throw new Error('Le projet est absent. Utiliser og init.');
  if (mode === 'init' && children?.some((child) => ![MISSION, '.git'].includes(child))) {
    throw new Error('Ce dossier contient déjà un projet. Utiliser og adopt ou og sync.');
  }
  if (fileAt(path.join(destination, 'AGENTS.override.md'))?.toString('utf8').trim()) {
    throw new Error('AGENTS.override.md masque AGENTS.md. Intégrer ses règles au fichier de démarrage avant la migration.');
  }
  const instanceBefore = fileAt(path.join(destination, INSTANCE_FILE));
  const instance = instanceBefore ? JSON.parse(instanceBefore) : null;
  const updating = mode === 'sync';
  if (updating && (instance?.kind !== 'workspace' || instance.missionBrief !== MISSION)) {
    throw new Error('Espace OG introuvable ou format inconnu. Vérifier la cible.');
  }
  if (!updating && instanceBefore) throw new Error('Ce projet contient déjà une instance. Vérifier la cible et utiliser og sync si elle appartient à OG.');
  const { version } = JSON.parse(requiredFile(path.join(source, 'package.json')));
  if (typeof version !== 'string' || !versionPattern.test(version)) throw new Error('Version du socle invalide.');
  const installed = instance?.coreVersion;
  if (installed !== undefined && (typeof installed !== 'string' || !versionPattern.test(installed) || installed.localeCompare(version, 'en', { numeric: true }) > 0)) {
    throw new Error('Version installée inconnue ou plus récente que le socle source.');
  }
  const baseline = installed
    ? instance.coreFiles
    : updating ? JSON.parse(requiredFile(path.join(source, 'scripts/og-legacy-v0.1.json'))) : {};
  if (!baseline || typeof baseline !== 'object' || Array.isArray(baseline) ||
      Object.values(baseline).some((hash) => !/^[a-f0-9]{64}$/.test(hash))) {
    throw new Error('Empreintes de la version installée invalides.');
  }
  const files = [];
  const conflicts = [];
  const kept = [];
  const coreFiles = { ...instance?.coreFiles };
  if (!updating) {
    const localAgents = directoryAt(path.join(destination, '.agents')) ?? [];
    for (const agent of localAgents.filter((name) => name.endsWith('.md') && !['agent-charter-template.md', 'og-ceo.md'].includes(name))) {
      conflicts.push({ file: `.agents/${agent}`, reason: 'Mandat local à traiter avant l’adoption. L’activation d’un spécialiste OG exige une approbation explicite.' });
    }
  }
  const stage = (relative, before, content) => {
    if (before?.equals(content)) return;
    files.push({ relative, to: path.join(destination, relative), before, content, action: before ? 'replace' : 'create' });
  };
  const mission = missionContent(destination, instructions);
  stage(MISSION, mission.current, mission.content);

  for (const relative of WORKSPACE_SEEDS) {
    const before = fileAt(path.join(destination, relative));
    const incoming = requiredFile(path.join(source, relative));
    if (updating) {
      if (!before) conflicts.push({ file: relative, reason: 'Donnée OG attendue. Restaurer la copie locale.' });
      continue;
    }
    if (before && !before.equals(incoming)) {
      conflicts.push({ file: relative, reason: 'Donnée locale déjà présente. Vérifier son origine avant l’adoption.' });
    } else {
      stage(relative, before, incoming);
    }
  }
  const memory = fileAt(path.join(destination, '.codex/memory/memory-registry.json'));
  if (updating && memory && JSON.parse(memory).version !== 1) {
    conflicts.push({ file: '.codex/memory/memory-registry.json', reason: 'Format mémoire différent. Une migration de données est requise.' });
  }

  for (const relative of CORE_FILES) {
    const before = fileAt(path.join(destination, relative));
    const incoming = requiredFile(path.join(source, relative));
    const result = compareCore({ relative, before, incoming, baseline, updating });
    if (result.conflict) {
      conflicts.push({ file: relative, reason: result.conflict });
      continue;
    }
    if (result.local) kept.push(relative);
    coreFiles[relative] = result.hash;
    stage(relative, before, result.content);
  }
  stage(INSTANCE_FILE, instanceBefore, json({ ...instance, kind: 'workspace', missionBrief: MISSION, coreVersion: version, coreFiles }));
  return {
    mode, destination, source, files, conflicts, kept, version,
    fromVersion: installed ?? (updating ? 'historique' : null),
    creates: files.filter((file) => file.action === 'create').map((file) => file.relative),
    replaces: files.filter((file) => file.action === 'replace').map((file) => file.relative)
  };
}

function verifyBefore(file) {
  const current = fileAt(file.to);
  if (current === null ? file.before !== null : !file.before?.equals(current)) {
    throw new Error(`Fichier modifié depuis la simulation : ${file.relative}`);
  }
  if (current && lstatSync(file.to).nlink > 1) throw new Error(`Lien physique refusé : ${file.relative}`);
}

export function applyWorkspace(plan) {
  if (plan.conflicts.length) throw new Error('Résoudre les conflits avant de lancer --apply.');
  if (!plan.files.length) return { status: 'up-to-date' };
  const { destination, source } = plan;
  const id = `og-${plan.mode}-${randomUUID()}`;
  const backup = `.og-backups/${id}`;
  const receiptFile = `.codex/execution-receipts/${id}.json`;
  const file = { relative: receiptFile, to: path.join(destination, receiptFile), before: null, action: 'create' };
  const targets = [...plan.creates, ...plan.replaces, receiptFile];
  const graph = JSON.parse(requiredFile(path.join(source, '.codex/skill-graph/skill-graph.json')));
  const operation = graph.atomicOps.find(({ id }) => id === 'apply-governance-change');
  const fingerprint = (key) => sha(json(plan.files.map((entry) => [entry.relative, entry[key] && sha(entry[key])])));
  const receipt = {
    version: 1, phase: 'authorized', mission_id: id, atomic_op_id: operation.id,
    authority_level: 'A1', issued_by: 'og', allowed_write_scope: targets,
    planned_touched_paths: targets, preconditions: operation.preconditions,
    input_hash: fingerprint('before'), approval_ref: 'og --apply',
    backup_ref: plan.replaces.length ? backup : null,
    rollback_ref: `Restaurer les fichiers remplacés depuis ${backup} si présent et retirer les créations du reçu ${receiptFile}.`,
    validator: { id: operation.validator, status: 'pending' },
    tool_receipt: { tool: 'og', result_hash: null }
  };
  validateReceipt(receipt, { phase: 'authorized', targets, graph });
  assertNoSymlink(destination);
  const lock = path.join(destination, '.og-sync.lock');
  const backupPath = path.join(destination, backup);
  assertNoSymlink(backupPath);
  mkdirSync(destination, { recursive: true });
  mkdirSync(lock);
  try {
    for (const entry of [...plan.files, file]) verifyBefore(entry);
    return {
      ...executeClone({ ...plan, files: [...plan.files, file] }, {
        backupPath,
        beforeWrite(entry) {
          verifyBefore(entry);
          if (entry !== file) return;
          try {
            execFileSync(process.execPath, [path.join(source, 'scripts/check-governance.mjs')], { cwd: destination, stdio: 'pipe' });
          } catch (error) {
            throw new Error(`Gouvernance invalide, installation annulée. ${error.stderr?.toString().trim() || error.message}`);
          }
          receipt.phase = 'completed';
          receipt.actual_touched_paths = targets;
          receipt.validator.status = 'pass';
          receipt.tool_receipt.result_hash = fingerprint('content');
          validateReceipt(receipt, { phase: 'completed', targets, graph });
          file.content = json({ ...receipt, changes: { created: plan.creates, replaced: plan.replaces } });
        }
      }),
      status: 'applied', receipt: receiptFile
    };
  } finally {
    rmdirSync(lock);
  }
}
