import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, resolve } from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { buildContext, prepareUpdate, readRegistry, validateProposal } from '../scripts/memory-store.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const hash = 'a'.repeat(64);

function fixture() {
  const directory = mkdtempSync(resolve(tmpdir(), 'og-memory-'));
  cpSync(root, directory, { recursive: true });
  return directory;
}

function proposal(overrides = {}) {
  return {
    version: 1,
    id: 'proposal-one',
    mission_id: 'memory-test',
    items: [{
      id: 'memory-one',
      memory_key: 'project.memory.policy',
      tier: 'L3',
      kind: 'decision',
      summary: 'La mémoire durable reste locale, versionnée et récupérée uniquement sur une clé ciblée.',
      source: 'user request',
      evidence: { type: 'user-confirmed', ref: 'thread:memory-plan' },
      confidence: 'confirmed',
      status: 'active',
      tags: ['memory', 'governance'],
      updated_at: '2026-09-25T00:00:00.000Z',
      token_estimate: 24,
      durable: true,
      conflicts_with: null,
      supersedes: null
    }],
    ...overrides
  };
}

function targets() {
  return [
    '.codex/memory/memory-registry.json',
    '.codex/memory/missions/memory-test.md',
    '.codex/memory/project-context-compact.md',
    '.codex/memory/project-context.md',
    '.codex/memory/retrieval-index.md',
    '.codex/memory/snapshots/proposal-one.json',
    '.codex/memory/updates/proposal-one.json',
    '.codex/telemetry/mission-events.jsonl'
  ].sort();
}

function receipt(phase = 'authorized') {
  return {
    version: 1,
    phase,
    mission_id: 'memory-test',
    atomic_op_id: 'apply-memory-delta',
    authority_level: 'A1',
    issued_by: 'og',
    allowed_write_scope: ['.codex/memory/**', '.codex/telemetry/mission-events.jsonl'],
    ...(phase === 'authorized' ? { planned_touched_paths: targets() } : { actual_touched_paths: targets() }),
    preconditions: ['A1 ou supérieur', 'delta validé', 'reçu autorisé'],
    input_hash: hash,
    approval_ref: 'user request',
    backup_ref: null,
    rollback_ref: '.codex/memory/snapshots/proposal-one.json',
    validator: { id: 'execution-receipt-recorded', status: phase === 'authorized' ? 'pending' : 'pass' },
    tool_receipt: { tool: 'memory:apply', result_hash: phase === 'authorized' ? null : hash }
  };
}

test('validates a durable, evidenced proposal', () => {
  const result = validateProposal(proposal(), { version: 1, items: [] });
  assert.equal(result.valid, true);
  assert.deepEqual(result.conflicts, []);
});

test('allows a compact confirmed L0 promotion', () => {
  const directory = fixture();
  try {
    const l0 = proposal({ items: [{ ...proposal().items[0], tier: 'L0', id: 'l0-policy', memory_key: 'project.memory.l0-policy' }] });
    const prepared = prepareUpdate(directory, l0, readRegistry(directory));
    assert.equal(prepared.stored[0].status, 'active');
    assert.match([...prepared.views.values()].find((content) => content.includes('MEMORY-L0:START')), /project\.memory\.l0-policy/);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('rejects missing evidence and L0 overflow', () => {
  const missingEvidence = proposal({ items: [{ ...proposal().items[0], evidence: {} }] });
  assert.equal(validateProposal(missingEvidence, { version: 1, items: [] }).valid, false);
  const l0Items = Array.from({ length: 30 }, (_, index) => ({ ...proposal().items[0], id: `item-${index}`, memory_key: `project.memory.item-${index}`, tier: 'L0', summary: 'x'.repeat(120), token_estimate: 30 }));
  const overflow = validateProposal(proposal({ items: l0Items }), { version: 1, items: [] });
  assert.equal(overflow.valid, false);
  assert.match(overflow.errors.join(' '), /exceed/);
});

test('preserves contradictions rather than overwriting active memory', () => {
  const existing = { ...proposal().items[0], id: 'existing-item', summary: 'La mémoire durable est stockée uniquement localement.' };
  const result = validateProposal(proposal(), { version: 1, items: [existing] });
  assert.equal(result.valid, true);
  assert.deepEqual(result.conflicts, [{ itemId: 'memory-one', with: 'existing-item' }]);
  const prepared = prepareUpdate(root, proposal(), { version: 1, items: [existing] });
  assert.equal(prepared.stored[0].status, 'conflicted');
  assert.equal(prepared.stored[0].conflicts_with, 'existing-item');
  const l0Conflict = proposal({ items: [{ ...proposal().items[0], tier: 'L0' }] });
  assert.equal(validateProposal(l0Conflict, { version: 1, items: [existing] }).valid, false);
});

test('builds a bounded deterministic context and excludes unrequested long memory', () => {
  const directory = fixture();
  try {
    const registryPath = resolve(directory, '.codex/memory/memory-registry.json');
    writeFileSync(registryPath, JSON.stringify({ version: 1, items: [proposal().items[0], { ...proposal().items[0], id: 'other-item', memory_key: 'other.key', tags: ['other'] }] }, null, 2));
    const first = buildContext(directory, { missionId: 'memory-test', keys: ['project.memory.policy'], budget: 1500 });
    const second = buildContext(directory, { missionId: 'memory-test', keys: ['project.memory.policy'], budget: 1500 });
    assert.equal(first.used_tokens <= 1500, true);
    assert.equal(first.content, second.content);
    assert.match(first.content, /project\.memory\.policy/);
    assert.equal(first.omitted.some((item) => item.id === 'other-item' && item.reason === 'unmatched'), true);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('selects only relevant L1 memory for the current objective', () => {
  const directory = fixture();
  try {
    const first = { ...proposal().items[0], id: 'l1-memory-one', tier: 'L1', mission_id: 'memory-test', memory_key: 'project.memory.routing', summary: 'Routage des demandes par OG.', tags: ['routing'] };
    const other = { ...first, id: 'l1-memory-other', memory_key: 'project.memory.billing', summary: 'Facturation du projet.', tags: ['billing'] };
    writeFileSync(resolve(directory, '.codex/memory/memory-registry.json'), JSON.stringify({ version: 1, items: [first, other] }));
    const context = buildContext(directory, { missionId: 'memory-test', objective: 'Améliorer le routage', budget: 1500 });
    assert.match(context.content, /Routage des demandes/);
    assert.doesNotMatch(context.content, /Facturation du projet/);
    assert.equal(context.omitted.some((item) => item.id === 'l1-memory-other' && item.reason === 'unmatched'), true);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('rejects L0 promotion that exceeds the total entry budget', () => {
  const directory = fixture();
  try {
    const items = ['one', 'two'].map((suffix) => ({
      ...proposal().items[0], id: `large-l0-${suffix}`, memory_key: `project.memory.${suffix}`,
      tier: 'L0', summary: 'x'.repeat(750), token_estimate: 188
    }));
    assert.throws(() => prepareUpdate(directory, proposal({ items }), readRegistry(directory)), /initial context exceeds 1200/);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('requires an A1 receipt and completes an applied delta', () => {
  const directory = fixture();
  try {
    writeFileSync(resolve(directory, 'proposal.json'), JSON.stringify(proposal(), null, 2));
    const denied = spawnSync(process.execPath, ['scripts/memory-apply.mjs', '--proposal', 'proposal.json', '--receipt', 'missing.json'], { cwd: directory, encoding: 'utf8' });
    assert.notEqual(denied.status, 0);
    writeFileSync(resolve(directory, 'receipt.json'), JSON.stringify(receipt(), null, 2));
    const applied = execFileSync(process.execPath, ['scripts/memory-apply.mjs', '--proposal', 'proposal.json', '--receipt', 'receipt.json'], { cwd: directory, encoding: 'utf8' });
    assert.match(applied, /"applied": true/);
    assert.equal(readRegistry(directory).items.length, 1);
    writeFileSync(resolve(directory, 'receipt.json'), JSON.stringify(receipt('completed'), null, 2));
    const completed = execFileSync(process.execPath, ['scripts/memory-apply.mjs', '--proposal', 'proposal.json', '--receipt', 'receipt.json', '--phase', 'completed'], { cwd: directory, encoding: 'utf8' });
    assert.match(completed, /"completed": true/);
    assert.match(readFileSync(resolve(directory, '.codex/memory/project-context.md'), 'utf8'), /project\.memory\.policy/);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('applies a mission L2 delta with an automatic receipt and keeps retrieval scoped', () => {
  const temporary = mkdtempSync(resolve(tmpdir(), 'og-memory-auto-'));
  const directory = resolve(temporary, 'gouvernance');
  try {
    cpSync(root, directory, { recursive: true });
    writeFileSync(resolve(directory, '.codex/instance.json'), JSON.stringify({ kind: 'workspace', layout: 'gouvernance-v1' }));
    const delta = proposal({ items: [{
      ...proposal().items[0], tier: 'L2', kind: 'pointer', source: '../projet/docs/architecture.md#stockage'
    }] });
    const file = resolve(temporary, 'proposal.json');
    writeFileSync(file, JSON.stringify(delta));
    const args = ['scripts/memory-apply.mjs', '--proposal', file, '--auto-receipt'];
    const result = JSON.parse(execFileSync(process.execPath, args, { cwd: directory, encoding: 'utf8' }));
    assert.equal(result.completed, true);
    const generated = JSON.parse(readFileSync(resolve(directory, result.receipt), 'utf8'));
    assert.deepEqual(generated.actual_touched_paths, generated.planned_touched_paths);
    assert.equal(generated.phase, 'completed');
    const query = { keys: [delta.items[0].memory_key] };
    assert.match(buildContext(directory, { missionId: delta.mission_id, ...query }).content, /architecture\.md#stockage/);
    assert.doesNotMatch(buildContext(directory, { missionId: delta.mission_id }).content, /architecture\.md/);
    assert.doesNotMatch(buildContext(directory, { missionId: 'other-mission', ...query }).content, /architecture\.md/);
    assert.notEqual(spawnSync(process.execPath, args, { cwd: directory }).status, 0);
    assert.equal(readRegistry(directory).items.length, 1);
    const revision = { ...delta, id: 'proposal-revised', items: [{
      ...delta.items[0], id: 'memory-revised', summary: 'Nouvelle référence de stockage.',
      source: '../projet/docs/stockage.md', supersedes: delta.items[0].id
    }] };
    writeFileSync(file, JSON.stringify(revision));
    assert.equal(spawnSync(process.execPath, args, { cwd: directory }).status, 0);
    assert.equal(readRegistry(directory).items[0].status, 'superseded');
    assert.match(buildContext(directory, { missionId: delta.mission_id, ...query }).content, /stockage\.md/);
    assert.doesNotMatch(buildContext(directory, { missionId: delta.mission_id, ...query }).content, /architecture\.md/);
    const malicious = { ...delta, id: 'bad-path', mission_id: '../projet' };
    writeFileSync(file, JSON.stringify(malicious));
    assert.match(spawnSync(process.execPath, args, { cwd: directory, encoding: 'utf8' }).stderr, /safe mission identifier/);
  } finally {
    rmSync(temporary, { recursive: true, force: true });
  }
});
