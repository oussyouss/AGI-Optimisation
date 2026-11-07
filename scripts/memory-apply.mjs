import { existsSync, readFileSync, writeFileSync, appendFileSync } from 'node:fs';
import path from 'node:path';
import { validateReceipt } from './agents-authorize.mjs';
import { ensureDirectories, pathsFor, prepareUpdate, readJson, readRegistry } from './memory-store.mjs';

function parseArgs(args) {
  const parsed = { phase: 'authorized' };
  for (let index = 0; index < args.length; index += 1) {
    const flag = args[index];
    const value = args[index + 1];
    if (!['--proposal', '--receipt', '--phase'].includes(flag) || value === undefined) throw new Error('Usage: memory:apply -- --proposal <file> --receipt <file> [--phase authorized|completed]');
    parsed[flag.slice(2)] = value;
    index += 1;
  }
  if (!parsed.proposal || !parsed.receipt || !['authorized', 'completed'].includes(parsed.phase)) throw new Error('proposal, receipt and a valid phase are required');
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

function snapshot(root, targets) {
  return Object.fromEntries(targets.map((target) => {
    const file = path.join(root, target);
    return [target, existsSync(file) ? readFileSync(file, 'utf8') : null];
  }));
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const root = process.cwd();
  const proposal = readJson(path.resolve(root, args.proposal));
  const targets = updateFiles(root, proposal);
  const receiptPath = path.resolve(root, args.receipt);
  const receipt = readJson(receiptPath);
  if (receipt.atomic_op_id !== 'apply-memory-delta') throw new Error('Memory completion denied: receipt must use apply-memory-delta');
  validateReceipt(receipt, { phase: args.phase, targets });
  const paths = pathsFor(root);
  const updatePath = path.join(paths.updates, `${proposal.id}.json`);
  const expectedRollback = relative(root, path.join(paths.snapshots, `${proposal.id}.json`));
  if (receipt.rollback_ref !== expectedRollback) throw new Error(`Memory completion denied: rollback_ref must be ${expectedRollback}`);
  if (args.phase === 'completed') {
    if (!existsSync(updatePath)) throw new Error('Memory completion denied: no applied update exists for this proposal');
    console.log(JSON.stringify({ completed: true, proposal: proposal.id, targets }, null, 2));
    return;
  }
  const prepared = prepareUpdate(root, proposal, readRegistry(root));
  ensureDirectories(root);
  writeFileSync(path.join(paths.snapshots, `${proposal.id}.json`), `${JSON.stringify({ proposal: proposal.id, created_at: new Date().toISOString(), files: snapshot(root, targets) }, null, 2)}\n`);
  writeFileSync(paths.registry, `${JSON.stringify(prepared.nextRegistry, null, 2)}\n`);
  for (const [file, content] of prepared.views) writeFileSync(file, content.endsWith('\n') ? content : `${content}\n`);
  const update = {
    version: 1,
    proposal,
    applied_at: new Date().toISOString(),
    receipt: relative(root, receiptPath),
    promotions: prepared.stored.filter((item) => ['L0', 'L3'].includes(item.tier) && item.status === 'active').map((item) => item.id),
    conflicts: prepared.validation.conflicts
  };
  writeFileSync(updatePath, `${JSON.stringify(update, null, 2)}\n`);
  appendFileSync(paths.telemetry, `${JSON.stringify({ mission_id: proposal.mission_id, validation: 'pass', date: update.applied_at, memory_context_tokens: proposal.telemetry?.context_tokens ?? 0, memory_retrieved: proposal.telemetry?.retrieved_items ?? 0, memory_promotions: update.promotions.length, memory_conflicts: update.conflicts.length, memory_rejections: 0 })}\n`);
  console.log(JSON.stringify({ applied: true, proposal: proposal.id, targets, rollback_ref: expectedRollback, complete_with: 'Set the receipt phase to completed with validator pass, then rerun this command with --phase completed.' }, null, 2));
}

try {
  main();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
