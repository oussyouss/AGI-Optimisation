import { createHash, randomUUID } from 'node:crypto';
import { constants, copyFileSync, lstatSync, mkdirSync, readFileSync, readdirSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { validateReceipt } from './agents-authorize.mjs';
import { assertNoSymlink } from './template-clone.mjs';
import { INSTANCE_FILE } from './template-manifest.mjs';

const documents = new Set(['.md', '.markdown', '.txt', '.rst', '.adoc', '.pdf', '.docx', '.odt', '.xlsx', '.ods', '.pptx', '.odp', '.csv']);
const governanceData = new Set(['.json', '.jsonl']);
const ignored = /^(node_modules|cmakelists\.txt|requirements.*\.txt|agents\.override\.md)$/i;
const sha = (data) => createHash('sha256').update(data).digest('hex');

function stat(file) {
  try {
    return lstatSync(file, { throwIfNoEntry: false });
  } catch (error) {
    if (error.code !== 'ENOTDIR') throw error;
  }
}

function ordinaryPath(root, relative) {
  let current = root;
  let info = stat(current);
  for (const segment of relative.split('/')) {
    if (!info?.isDirectory()) return;
    current = path.join(current, segment);
    info = stat(current);
  }
  return info;
}

function ordinaryFile(root, relative) {
  const info = ordinaryPath(root, relative);
  return info?.isFile() && info.nlink === 1 ? readFileSync(path.join(root, relative)) : null;
}

function migratedInstance(before, after) {
  try {
    const { coreVersion, coreFiles, ...legacy } = JSON.parse(before);
    const { layout, ...installed } = JSON.parse(after);
    return legacy.kind === 'workspace' && legacy.missionBrief === 'MISSION.md' &&
      !legacy.layout && layout === 'gouvernance-v1' &&
      Object.entries(legacy).every(([key, value]) => Object.hasOwn(installed, key) && isDeepStrictEqual(value, installed[key]));
  } catch {
    return false;
  }
}

export function previewCleanup({ mode, workspace, destination, files: writes }) {
  const staged = new Map(writes.map(({ relative, content }) => [relative, content]));
  const stagedDirectories = new Set();
  for (const relative of staged.keys()) {
    for (let parent = path.posix.dirname(relative); parent !== '.'; parent = path.posix.dirname(parent)) {
      stagedDirectories.add(parent);
    }
  }
  const project = path.join(workspace, 'projet');
  const files = [];
  const emptyDirectories = [];
  const different = [];

  function visit(relative, roots) {
    const name = path.posix.basename(relative);
    if (/[\\:\x00-\x1f]|[. ]$/.test(name) || ignored.test(name)) return false;
    const ogDirectory = relative === '.agents' || relative === '.codex';
    if (name.startsWith('.') && !ogDirectory) return false;
    if (/^(gouvernance|projet)$/i.test(relative)) return false;
    if (ogDirectory || /^(agents|mission)\.md$/i.test(relative)) roots = roots.filter((root) => root === destination);
    const info = ordinaryPath(workspace, relative);
    const absolute = path.join(workspace, relative);
    if (info?.isDirectory()) {
      roots = roots.filter((root) => ordinaryPath(root, relative)?.isDirectory() ||
        (root === destination && stagedDirectories.has(relative)));
      if (!roots.length || stat(path.join(absolute, '.git'))) return false;
      const entries = readdirSync(absolute).sort();
      const removable = entries.map((entry) => visit(`${relative}/${entry}`, roots));
      if (!removable.length || !removable.every(Boolean)) return false;
      emptyDirectories.push(relative);
      return true;
    }
    if (!info?.isFile() || info.nlink !== 1) return false;
    if (process.platform !== 'win32' && (info.mode & 0o111)) return false;
    const extension = path.extname(name).toLowerCase();
    if (!documents.has(extension) && !(relative.startsWith('.codex/') && governanceData.has(extension))) return false;
    const copies = roots.map((root) => ({
      keptAt: `${path.basename(root)}/${relative}`,
      content: (root === destination && staged.get(relative)) || ordinaryFile(root, relative)
    })).filter(({ content }) => content !== null);
    if (!copies.length) return false;
    const content = readFileSync(absolute);
    for (const { keptAt, content: kept } of copies) {
      const identical = content.equals(kept);
      if (!identical && !(relative === INSTANCE_FILE && migratedInstance(content, kept))) continue;
      files.push({ file: relative, keptAt, reason: identical ? 'identical' : 'migrated-instance', hash: sha(content), keptHash: sha(kept) });
      return true;
    }
    different.push(relative);
    return false;
  }

  if (stat(workspace)?.isDirectory()) {
    for (const entry of readdirSync(workspace).sort()) visit(entry, [destination, project]);
  }
  const approval = files.length ? sha(JSON.stringify({ mode, workspace, files, emptyDirectories })) : null;
  const remainingAtRoot = stat(workspace)?.isDirectory()
    ? readdirSync(workspace).sort().filter((entry) =>
      !['gouvernance', 'projet', '.git'].includes(entry) &&
      !emptyDirectories.includes(entry) && !files.some(({ file }) => file === entry))
    : [];
  return { files, emptyDirectories, different, remainingAtRoot, approval };
}

export function applyCleanup(plan, approval, graph) {
  const { workspace, destination } = plan;
  const cleanup = previewCleanup({ ...plan, files: [] });
  if (cleanup.approval !== approval) throw new Error('Le plan de nettoyage a changé. Relancer --dry-run.');
  const id = `og-cleanup-${randomUUID()}`;
  const backup = `gouvernance/.og-backups/${id}`;
  const receiptFile = `gouvernance/.codex/execution-receipts/${id}.json`;
  const files = cleanup.files.map((entry) => ({ ...entry, saved: `${backup}/${entry.file}` }));
  const targets = [...files.flatMap(({ file, saved }) => [file, saved]), ...cleanup.emptyDirectories, receiptFile];
  const operation = graph.atomicOps.find(({ id }) => id === 'apply-governance-change');
  const receipt = {
    version: 1, phase: 'authorized', mission_id: id, atomic_op_id: operation.id,
    authority_level: 'A2', issued_by: 'og', allowed_write_scope: targets,
    planned_touched_paths: targets, preconditions: operation.preconditions,
    input_hash: approval, approval_ref: `og --approve-cleanup ${approval}`, backup_ref: backup,
    rollback_ref: `Recopier les fichiers de ${backup} à leurs chemins relatifs dans la racine de l’espace.`,
    validator: { id: operation.validator, status: 'pending' },
    tool_receipt: { tool: 'og', result_hash: null }
  };
  validateReceipt(receipt, { phase: 'authorized', targets, graph });

  const verify = (relative, hash) => {
    const content = ordinaryFile(workspace, relative);
    if (!content || sha(content) !== hash) throw new Error(`Fichier modifié depuis la simulation : ${relative}`);
  };
  const absolute = (relative) => {
    const file = path.join(workspace, relative);
    assertNoSymlink(file);
    return file;
  };
  const removed = [];
  const directories = [];
  try {
    for (const entry of files) {
      verify(entry.file, entry.hash);
      const saved = absolute(entry.saved);
      mkdirSync(path.dirname(saved), { recursive: true });
      copyFileSync(absolute(entry.file), saved, constants.COPYFILE_EXCL);
      verify(entry.saved, entry.hash);
    }
    for (const entry of files) {
      verify(entry.file, entry.hash);
      verify(entry.keptAt, entry.keptHash);
      verify(entry.saved, entry.hash);
      unlinkSync(absolute(entry.file));
      removed.push(entry);
    }
    for (const directory of cleanup.emptyDirectories) {
      rmdirSync(absolute(directory));
      directories.push(directory);
    }
    for (const entry of files) verify(entry.keptAt, entry.keptHash);
    receipt.phase = 'completed';
    receipt.actual_touched_paths = targets;
    receipt.validator.status = 'pass';
    receipt.tool_receipt.result_hash = sha(JSON.stringify(files));
    validateReceipt(receipt, { phase: 'completed', targets, graph });
    writeFileSync(absolute(receiptFile), `${JSON.stringify({ ...receipt, files, emptyDirectories: directories }, null, 2)}\n`, { flag: 'wx' });
    return { removed: removed.map(({ file }) => file), emptyDirectories: directories, backup, receipt: receiptFile };
  } catch (error) {
    try {
      for (const directory of directories.reverse()) mkdirSync(absolute(directory), { recursive: true });
      for (const { file, saved, hash } of removed) {
        verify(saved, hash);
        copyFileSync(absolute(saved), absolute(file), constants.COPYFILE_EXCL);
      }
    } catch (rollbackError) {
      throw new Error(`Restauration incomplète : ${rollbackError.message}. Nettoyage interrompu : ${error.message}. Sauvegarde : ${backup}`);
    }
    throw new Error(`Nettoyage interrompu : ${error.message}. Sauvegarde : ${backup}`);
  }
}
