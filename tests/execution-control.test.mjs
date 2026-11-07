import assert from 'node:assert/strict';
import test from 'node:test';
import { validateReceipt } from '../scripts/agents-authorize.mjs';

const hash = 'a'.repeat(64);
const graph = {
  atomicOps: [
    { id: 'apply-governance-change', preconditions: ['A1 ou supérieur', 'changement approuvé', 'reçu autorisé'], validator: 'execution-receipt-recorded' }
  ]
};

function receipt(overrides = {}) {
  return {
    version: 1,
    phase: 'completed',
    mission_id: 'bootstrap-governance',
    atomic_op_id: 'apply-governance-change',
    authority_level: 'A1',
    issued_by: 'og',
    allowed_write_scope: ['docs/policy.md'],
    actual_touched_paths: ['docs/policy.md'],
    preconditions: ['A1 ou supérieur', 'changement approuvé', 'reçu autorisé'],
    input_hash: hash,
    approval_ref: null,
    backup_ref: null,
    rollback_ref: 'git diff',
    validator: { id: 'execution-receipt-recorded', status: 'pass' },
    tool_receipt: { tool: 'apply_patch', result_hash: hash },
    ...overrides
  };
}

function validate(value, targets = ['docs/policy.md']) {
  return validateReceipt(value, { phase: 'completed', targets, graph });
}

test('allows a valid A1 completed receipt', () => {
  assert.equal(validate(receipt()).atomicOpId, 'apply-governance-change');
});

test('denies a missing receipt', () => {
  assert.throws(() => validate(null), /receipt must be a JSON object/);
});

test('denies a target outside its write scope', () => {
  assert.throws(() => validate(receipt({ actual_touched_paths: ['src/secret.mjs'] }), ['src/secret.mjs']), /outside allowed_write_scope/);
});

test('denies A0 mutation', () => {
  assert.throws(() => validate(receipt({ authority_level: 'A0' })), /authority_level must be A1, A2 or A3/);
});

test('denies A2 without backup', () => {
  assert.throws(() => validate(receipt({ authority_level: 'A2' })), /A2 requires backup_ref/);
});

test('denies A3 without approval', () => {
  assert.throws(() => validate(receipt({ authority_level: 'A3' })), /A3 requires approval_ref/);
});
