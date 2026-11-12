import { createHash } from 'node:crypto';
import { closeSync, existsSync, lstatSync, mkdirSync, openSync, readFileSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { validateReceipt } from './agents-authorize.mjs';
import { ensureDirectories, pathsFor, prepareUpdate, readJson, readRegistry, validateProposalPaths } from './memory-store.mjs';

const json = (value) => `${JSON.stringify(value, null, 2)}\n`;
const sha = (value) => createHash('sha256').update(value).digest('hex');

function parseArgs(args) {
  const parsed = { phase: 'authorized' };
  for (let index = 0; index < args.length; index += 1) {
    const flag = args[index];
    if (flag === '--auto-receipt') {
      parsed.auto = true;
      continue;
    }
    const value = args[index + 1];
    if (!['--proposal', '--receipt', '--phase'].includes(flag) || value === undefined) throw new Error('Usage: memory:apply -- --proposal <file> --receipt <file> [--phase authorized|completed]');
    parsed[flag.slice(2)] = value;
    index += 1;
  }
  if (!parsed.proposal || Boolean(parsed.receipt) === Boolean(parsed.auto) || !['authorized', 'completed'].includes(parsed.phase) ||
      (parsed.auto && args.includes('--phase'))) {
    throw new Error('Specify --proposal and either --auto-receipt or --receipt [--phase authorized|completed].');
  }
  return parsed;
}

function relative(root, file) {
  return path.relative(root, file).replaceAll('\\', '/');
}

function updateFiles(root, proposal) {
  const paths = pathsFor(root);
  return [
    paths.registry,
    paths.l0,
    paths.l3,
    paths.index,
    path.join(paths.missions, `${proposal.mission_id}.md`),
    path.join(paths.updates, `${proposal.id}.json`),
    path.join(paths.snapshots, `${proposal.id}.json`),
    paths.telemetry
  ].map((file) => relative(root, file)).sort();
}

function readLocalFile(root, target) {
  let file = root;
  for (const segment of target.split('/')) {
    file = path.join(file, segment);
    const info = lstatSync(file, { throwIfNoEntry: false });
    if (!info) return null;
    if (info.isSymbolicLink()) throw new Error(`Memory path uses a symbolic link: ${target}`);
    if (file === path.join(root, target) && (!info.isFile() || info.nlink !== 1)) {
      throw new Error(`Memory path must be a regular unlinked file: ${target}`);
    }
  }
  return readFileSync(file, 'utf8');
}

function apply(root, args, proposal) {
  const targets = updateFiles(root, proposal);
  const paths = pathsFor(root);
  const updatePath = path.join(paths.updates, `${proposal.id}.json`);
  const expectedRollback = relative(root, path.join(paths.snapshots, `${proposal.id}.json`));
  const before = Object.fromEntries(targets.map((target) => [target, readLocalFile(root, target)]));
  const updateTarget = relative(root, updatePath);
  const receiptTarget = `.codex/execution-receipts/memory-${proposal.id}.json`;
  const graph = JSON.parse(readLocalFile(root, '.codex/skill-graph/skill-graph.json'));
  const operation = graph.atomicOps.find(({ id }) => id === 'apply-memory-delta');
  const receiptPath = path.resolve(root, args.auto ? receiptTarget : args.receipt);
  const prepared = args.phase === 'authorized' && before[updateTarget] === null
    ? prepareUpdate(root, proposal, readRegistry(root)) : null;
  const receipt = args.auto ? {
    version: 1, phase: 'authorized', mission_id: proposal.mission_id, atomic_op_id: operation.id,
    authority_level: 'A1', issued_by: 'og', preconditions: operation.preconditions,
    input_hash: sha(json({ proposal, before })),
    approval_ref: 'Cycle de mission OG, delta mémoire A1',
    backup_ref: expectedRollback, rollback_ref: expectedRollback,
    validator: { id: operation.validator, status: 'pending' },
    tool_receipt: { tool: 'memory:apply', result_hash: null }
  } : readJson(receiptPath);
  if (receipt.atomic_op_id !== 'apply-memory-delta') throw new Error('Memory completion denied: receipt must use apply-memory-delta');
  if (receipt.mission_id !== proposal.mission_id) throw new Error('Memory completion denied: receipt mission differs from the proposal');
  if (receipt.rollback_ref !== expectedRollback) throw new Error(`Memory completion denied: rollback_ref must be ${expectedRollback}`);
  if (!args.auto) validateReceipt(receipt, { phase: args.phase, targets, graph });
  if (args.phase === 'completed') {
    if (before[updateTarget] === null) throw new Error('Memory completion denied: no applied update exists for this proposal');
    console.log(JSON.stringify({ completed: true, proposal: proposal.id, targets }, null, 2));
    return;
  }
  if (!prepared || before[expectedRollback] !== null || (args.auto && readLocalFile(root, receiptTarget) !== null)) {
    throw new Error(`Memory update already exists: ${proposal.id}`);
  }
  const update = {
    version: 1,
    proposal,
    applied_at: new Date().toISOString(),
    receipt: relative(root, receiptPath),
    promotions: prepared.stored.filter((item) => ['L0', 'L3'].includes(item.tier) && item.status === 'active').map((item) => item.id),
    conflicts: prepared.validation.conflicts
  };
  const telemetryTarget = relative(root, paths.telemetry);
  const event = { mission_id: proposal.mission_id, validation: 'pass', date: update.applied_at, memory_context_tokens: proposal.telemetry?.context_tokens ?? 0, memory_retrieved: proposal.telemetry?.retrieved_items ?? 0, memory_promotions: update.promotions.length, memory_conflicts: update.conflicts.length, memory_rejections: 0 };
  const telemetry = before[telemetryTarget] ?? '';
  const writes = new Map([
    [relative(root, paths.registry), json(prepared.nextRegistry)],
    ...[...prepared.views].map(([file, content]) => [relative(root, file), content.endsWith('\n') ? content : `${content}\n`]),
    [updateTarget, json(update)],
    [telemetryTarget, `${telemetry}${telemetry && !telemetry.endsWith('\n') ? '\n' : ''}${JSON.stringify(event)}\n`]
  ]);
  if (args.auto) {
    for (const [target, content] of writes) {
      if (before[target] === content) writes.delete(target);
    }
    before[receiptTarget] = null;
    receipt.planned_touched_paths = [...writes.keys(), expectedRollback, receiptTarget].sort();
    receipt.allowed_write_scope = receipt.planned_touched_paths;
    validateReceipt(receipt, { phase: 'authorized', targets: receipt.planned_touched_paths, graph });
  }
  const backupTargets = args.auto ? receipt.planned_touched_paths : targets;
  const backup = Object.fromEntries(backupTargets.map((target) => [target, before[target]]));
  const snapshot = json({ proposal: proposal.id, created_at: update.applied_at, files: backup });
  ensureDirectories(root);
  const written = [];
  function write(target, content) {
    if (readLocalFile(root, target) !== before[target]) throw new Error(`Memory file changed during update: ${target}`);
    const file = path.join(root, target);
    const descriptor = openSync(file, before[target] === null ? 'wx' : 'w');
    written.push(target);
    try {
      writeFileSync(descriptor, content);
    } finally {
      closeSync(descriptor);
    }
    if (readLocalFile(root, target) !== content) throw new Error(`Memory file could not be verified: ${target}`);
  }
  try {
    write(expectedRollback, snapshot);
    for (const [target, content] of writes) write(target, content);
    if (args.auto) {
      receipt.phase = 'completed';
      receipt.actual_touched_paths = [...written, receiptTarget].sort();
      receipt.validator.status = 'pass';
      receipt.tool_receipt.result_hash = sha(json([[expectedRollback, snapshot], ...writes]));
      validateReceipt(receipt, { phase: 'completed', targets: receipt.actual_touched_paths, graph });
      write(receiptTarget, json(receipt));
    }
  } catch (error) {
    for (const target of written.reverse()) {
      const file = path.join(root, target);
      if (before[target] !== null) writeFileSync(file, before[target]);
      else if (existsSync(file)) unlinkSync(file);
    }
    throw error;
  }
  console.log(json({ applied: true, proposal: proposal.id, targets: backupTargets, rollback_ref: expectedRollback,
    ...(args.auto ? { completed: true, receipt: receiptTarget } :
      { complete_with: 'Set the receipt phase to completed with validator pass, then rerun this command with --phase completed.' }) }).trimEnd());
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const root = process.cwd();
  const proposal = readJson(path.resolve(root, args.proposal));
  validateProposalPaths(proposal);
  if (args.auto) {
    const instance = JSON.parse(readLocalFile(root, '.codex/instance.json') ?? 'null');
    if (instance?.kind !== 'workspace' || instance.layout !== 'gouvernance-v1' || path.basename(root) !== 'gouvernance') {
      throw new Error('Run --auto-receipt from the gouvernance/ directory of an installed OG workspace.');
    }
  }
  const lock = path.join(root, '.og-sync.lock');
  mkdirSync(lock);
  try {
    apply(root, args, proposal);
  } finally {
    rmdirSync(lock);
  }
}

try {
  main();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
