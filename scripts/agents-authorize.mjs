import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = process.cwd();
const hashPattern = /^[a-f0-9]{64}$/;

function fail(message) {
  throw new Error(`Authorization denied: ${message}`);
}

function normalizeRelativePath(value) {
  if (typeof value !== 'string' || !value.trim()) fail('a path must be a non-empty string');
  const unix = value.replaceAll('\\', '/');
  if (path.posix.isAbsolute(unix) || /^[A-Za-z]:\//.test(unix)) fail(`absolute path is not allowed: ${value}`);
  const normalized = path.posix.normalize(unix);
  if (normalized === '..' || normalized.startsWith('../')) fail(`path escapes the project: ${value}`);
  return normalized.replace(/^\.\//, '');
}

function normalizedUniquePaths(paths, label) {
  if (!Array.isArray(paths) || paths.length === 0) fail(`${label} must contain at least one path`);
  const normalized = paths.map(normalizeRelativePath);
  if (new Set(normalized).size !== normalized.length) fail(`${label} contains duplicate paths`);
  return normalized.sort();
}

function samePaths(left, right) {
  return left.length === right.length && left.every((value, index) => value === right[index]);
}

function scopeAllows(scope, target) {
  const normalizedScope = normalizeRelativePath(scope);
  if (normalizedScope.endsWith('/**')) {
    const prefix = normalizedScope.slice(0, -3);
    return target === prefix || target.startsWith(`${prefix}/`);
  }
  return normalizedScope === target;
}

function requiredString(receipt, field) {
  if (typeof receipt[field] !== 'string' || !receipt[field].trim()) fail(`${field} is required`);
}

function readGraph(graphPath = path.join(root, '.codex/skill-graph/skill-graph.json')) {
  return JSON.parse(readFileSync(graphPath, 'utf8'));
}

export function validateReceipt(receipt, { phase, targets, graph = readGraph() }) {
  if (!receipt || typeof receipt !== 'object' || Array.isArray(receipt)) fail('receipt must be a JSON object');
  if (!['authorized', 'completed'].includes(phase)) fail('phase must be authorized or completed');
  if (receipt.version !== 1) fail('version must be 1');
  if (receipt.phase !== phase) fail('CLI phase and receipt phase differ');
  if (receipt.issued_by !== 'og') fail('issued_by must be og');
  if (!['A1', 'A2', 'A3'].includes(receipt.authority_level)) fail('authority_level must be A1, A2 or A3');
  requiredString(receipt, 'mission_id');
  requiredString(receipt, 'atomic_op_id');
  requiredString(receipt, 'rollback_ref');
  if (typeof receipt.input_hash !== 'string' || !hashPattern.test(receipt.input_hash)) fail('input_hash must be a lowercase SHA-256 hash');
  if (!receipt.tool_receipt || typeof receipt.tool_receipt.tool !== 'string' || !receipt.tool_receipt.tool.trim()) fail('tool_receipt.tool is required');

  const atomicOp = graph.atomicOps?.find((item) => item.id === receipt.atomic_op_id);
  if (!atomicOp) fail(`unknown atomic operation: ${receipt.atomic_op_id}`);
  if (!Array.isArray(receipt.preconditions) || atomicOp.preconditions.some((condition) => !receipt.preconditions.includes(condition))) {
    fail('receipt does not satisfy the atomic operation preconditions');
  }

  const requestedTargets = normalizedUniquePaths(targets, 'targets');
  const receiptPaths = normalizedUniquePaths(phase === 'authorized' ? receipt.planned_touched_paths : receipt.actual_touched_paths, `${phase}_touched_paths`);
  if (!samePaths(requestedTargets, receiptPaths)) fail('requested targets must exactly match receipt paths');

  const allowedScope = normalizedUniquePaths(receipt.allowed_write_scope, 'allowed_write_scope');
  for (const target of receiptPaths) {
    if (!allowedScope.some((scope) => scopeAllows(scope, target))) fail(`target is outside allowed_write_scope: ${target}`);
  }

  if (receipt.authority_level === 'A2' && (typeof receipt.backup_ref !== 'string' || !receipt.backup_ref.trim())) {
    fail('A2 requires backup_ref');
  }
  if (receipt.authority_level === 'A3' && (typeof receipt.approval_ref !== 'string' || !receipt.approval_ref.trim())) {
    fail('A3 requires approval_ref');
  }

  if (!receipt.validator || receipt.validator.id !== atomicOp.validator) fail('validator must match the atomic operation');
  if (phase === 'authorized' && receipt.validator.status !== 'pending') fail('authorized receipts require a pending validator');
  if (phase === 'completed' && receipt.validator.status !== 'pass') fail('completed receipts require a passing validator');
  if (phase === 'completed' && receipt.tool_receipt.result_hash !== null && !hashPattern.test(receipt.tool_receipt.result_hash)) {
    fail('tool_receipt.result_hash must be a lowercase SHA-256 hash or null');
  }

  return { missionId: receipt.mission_id, atomicOpId: atomicOp.id, phase, targets: receiptPaths };
}

export function parseArgs(args) {
  const parsed = { targets: [] };
  for (let index = 0; index < args.length; index += 1) {
    const flag = args[index];
    const value = args[index + 1];
    if (flag === '--target') {
      if (!value) fail('--target requires a value');
      parsed.targets.push(value);
      index += 1;
    } else if (flag === '--receipt' || flag === '--phase') {
      if (!value) fail(`${flag} requires a value`);
      parsed[flag.slice(2)] = value;
      index += 1;
    } else {
      fail(`unknown argument: ${flag}`);
    }
  }
  if (!parsed.receipt || !parsed.phase || parsed.targets.length === 0) fail('--receipt, --phase and at least one --target are required');
  return parsed;
}

function main() {
  try {
    const args = parseArgs(process.argv.slice(2));
    const receipt = JSON.parse(readFileSync(path.resolve(root, args.receipt), 'utf8'));
    const result = validateReceipt(receipt, { phase: args.phase, targets: args.targets });
    console.log(`Authorization allowed: ${result.phase} ${result.atomicOpId} for ${result.targets.join(', ')}`);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
