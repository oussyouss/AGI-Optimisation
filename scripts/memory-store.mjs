import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { ogInstructions } from './template-manifest.mjs';

export const LIMITS = Object.freeze({ l0: 600, initial: 1500, retrieval: 2500, l1: 900 });
const tiers = new Set(['L0', 'L1', 'L3']);
const kinds = new Set(['fact', 'decision', 'procedure', 'lesson', 'pointer']);
const confidences = new Set(['confirmed', 'proposed', 'uncertain']);
const statuses = new Set(['active', 'conflicted', 'superseded', 'archived']);
const evidenceTypes = new Set(['user-confirmed', 'validator-pass', 'observation']);
const slug = /^[a-z0-9][a-z0-9-]{2,63}$/;
const memoryKey = /^[a-z0-9][a-z0-9._-]{2,127}$/;

export function estimateTokens(value) {
  return Math.ceil(String(value ?? '').trim().length / 4);
}

export function fail(message) {
  throw new Error(`Memory validation failed: ${message}`);
}

export function pathsFor(root) {
  const memory = path.join(root, '.codex', 'memory');
  return {
    memory,
    registry: path.join(memory, 'memory-registry.json'),
    l0: path.join(memory, 'project-context-compact.md'),
    l3: path.join(memory, 'project-context.md'),
    index: path.join(memory, 'retrieval-index.md'),
    missions: path.join(memory, 'missions'),
    updates: path.join(memory, 'updates'),
    snapshots: path.join(memory, 'snapshots'),
    telemetry: path.join(root, '.codex', 'telemetry', 'mission-events.jsonl')
  };
}

export function readJson(file) {
  return JSON.parse(readFileSync(file, 'utf8'));
}

export function readRegistry(root) {
  const registry = readJson(pathsFor(root).registry);
  if (registry?.version !== 1 || !Array.isArray(registry.items)) fail('memory registry must be version 1 with an items array');
  return registry;
}

export function ensureDirectories(root) {
  const paths = pathsFor(root);
  for (const folder of [paths.missions, paths.updates, paths.snapshots]) mkdirSync(folder, { recursive: true });
}

function requiredString(item, field, errors, label) {
  if (typeof item[field] !== 'string' || !item[field].trim()) errors.push(`${label}.${field} is required`);
}

function validateItem(item, label, errors) {
  if (!item || typeof item !== 'object' || Array.isArray(item)) {
    errors.push(`${label} must be an object`);
    return;
  }
  requiredString(item, 'id', errors, label);
  requiredString(item, 'memory_key', errors, label);
  requiredString(item, 'summary', errors, label);
  requiredString(item, 'source', errors, label);
  if (!slug.test(item.id ?? '')) errors.push(`${label}.id must be a lowercase slug`);
  if (!memoryKey.test(item.memory_key ?? '')) errors.push(`${label}.memory_key must be a lowercase dotted key`);
  if (!tiers.has(item.tier)) errors.push(`${label}.tier is invalid`);
  if (!kinds.has(item.kind)) errors.push(`${label}.kind is invalid`);
  if (!confidences.has(item.confidence)) errors.push(`${label}.confidence is invalid`);
  if (!statuses.has(item.status)) errors.push(`${label}.status is invalid`);
  if (!Array.isArray(item.tags) || item.tags.some((tag) => typeof tag !== 'string' || !tag.trim())) errors.push(`${label}.tags must be non-empty strings`);
  if (!item.evidence || typeof item.evidence !== 'object' || !evidenceTypes.has(item.evidence.type) || typeof item.evidence.ref !== 'string' || !item.evidence.ref.trim()) errors.push(`${label}.evidence must contain an allowed type and a reference`);
  if (!Number.isInteger(item.token_estimate) || item.token_estimate < estimateTokens(item.summary)) errors.push(`${label}.token_estimate must cover the summary`);
  if (typeof item.durable !== 'boolean') errors.push(`${label}.durable must be boolean`);
  if (!Number.isFinite(Date.parse(item.updated_at ?? ''))) errors.push(`${label}.updated_at must be ISO-8601`);
  if (typeof item.summary === 'string' && (item.summary.length > 1200 || /\n|```|\b(role|assistant|user)\s*:/i.test(item.summary))) errors.push(`${label}.summary must be a compact statement, not a raw trace`);
  if (['L0', 'L3'].includes(item.tier)) {
    if (item.confidence !== 'confirmed' || item.durable !== true) errors.push(`${label}.${item.tier} requires confirmed durable content`);
    if (!['user-confirmed', 'validator-pass'].includes(item.evidence?.type)) errors.push(`${label}.${item.tier} requires user-confirmed or validator-pass evidence`);
  }
  if (item.kind === 'lesson' && item.tier === 'L3' && item.evidence?.type !== 'validator-pass') errors.push(`${label}.lesson in L3 requires validator-pass evidence`);
}

export function validateProposal(proposal, registry) {
  const errors = [];
  const conflicts = [];
  if (!proposal || typeof proposal !== 'object' || Array.isArray(proposal)) return { valid: false, errors: ['proposal must be an object'], conflicts };
  if (proposal.version !== 1) errors.push('proposal.version must be 1');
  if (!slug.test(proposal.id ?? '')) errors.push('proposal.id must be a lowercase slug');
  if (typeof proposal.mission_id !== 'string' || !proposal.mission_id.trim()) errors.push('proposal.mission_id is required');
  if (!Array.isArray(proposal.items) || proposal.items.length === 0) errors.push('proposal.items must not be empty');
  if (proposal.telemetry !== undefined && (!proposal.telemetry || !['context_tokens', 'retrieved_items'].every((field) => proposal.telemetry[field] === undefined || (Number.isInteger(proposal.telemetry[field]) && proposal.telemetry[field] >= 0)))) errors.push('proposal.telemetry must contain non-negative integer counters');
  const seenIds = new Set();
  const currentItems = Array.isArray(registry?.items) ? registry.items : [];
  for (const [index, item] of (proposal.items ?? []).entries()) {
    const label = `items[${index}]`;
    validateItem(item, label, errors);
    if (seenIds.has(item?.id) || currentItems.some((current) => current.id === item?.id)) errors.push(`${label}.id already exists`);
    seenIds.add(item?.id);
    const sameKey = currentItems.filter((current) => current.memory_key === item?.memory_key && current.status === 'active');
    const duplicate = sameKey.find((current) => current.summary === item?.summary);
    if (duplicate) errors.push(`${label} duplicates active item ${duplicate.id}`);
    const contradiction = sameKey.find((current) => current.summary !== item?.summary);
    if (contradiction) {
      conflicts.push({ itemId: item?.id, with: contradiction.id });
      if (item?.tier === 'L0') errors.push(`${label}.L0 conflicts with ${contradiction.id}; retain it in L3 or request a resolution`);
    }
  }
  const predictedL0 = currentItems.filter((item) => item.tier === 'L0' && item.status === 'active').concat((proposal.items ?? []).filter((item) => item.tier === 'L0'));
  const generatedTokens = estimateTokens(predictedL0.map(renderItem).join('\n'));
  if (generatedTokens > LIMITS.l0) errors.push(`L0 generated items exceed ${LIMITS.l0} tokens`);
  return { valid: errors.length === 0, errors, conflicts };
}

export function assertValidProposal(proposal, registry) {
  const result = validateProposal(proposal, registry);
  if (!result.valid) fail(result.errors.join('; '));
  return result;
}

export function renderItem(item) {
  const evidence = item.evidence?.ref ? ` — preuve: ${item.evidence.ref}` : '';
  return `- [${item.tier}/${item.memory_key}] ${item.summary}${evidence}`;
}

function replaceBlock(text, start, end, content) {
  const expression = new RegExp(`${escapeRegExp(start)}[\\s\\S]*?${escapeRegExp(end)}`);
  if (!expression.test(text)) fail(`missing generated block ${start}`);
  return text.replace(expression, `${start}\n${content}\n${end}`);
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function existingOr(file, fallback) {
  return existsSync(file) ? readFileSync(file, 'utf8') : fallback;
}

function missionFallback(missionId) {
  return `# Mission ${missionId}\n\n## Mémoire active\n\n<!-- MEMORY-L1:START -->\n<!-- MEMORY-L1:END -->\n`;
}

export function renderViews(root, registry, missionId) {
  const paths = pathsFor(root);
  const active = registry.items.filter((item) => item.status === 'active');
  const l0Items = active.filter((item) => item.tier === 'L0');
  const l3Items = registry.items.filter((item) => item.tier === 'L3' && ['active', 'conflicted'].includes(item.status));
  const l1Items = active.filter((item) => item.tier === 'L1' && item.mission_id === missionId);
  const l0 = replaceBlock(existingOr(paths.l0, ''), '<!-- MEMORY-L0:START -->', '<!-- MEMORY-L0:END -->', l0Items.length ? l0Items.map(renderItem).join('\n') : '<!-- Aucun invariant promu. -->');
  if (estimateTokens(l0) > LIMITS.l0) fail(`L0 view exceeds ${LIMITS.l0} tokens`);
  const boot = [ogInstructions(readFileSync(path.join(root, 'AGENTS.md'), 'utf8')), ...['.agents/og-ceo.md', '.codex/registry/agents.json'].map((file) => readFileSync(path.join(root, file), 'utf8')), l0].join('\n');
  if (estimateTokens(boot) > 1200) fail('initial context exceeds 1200 tokens');
  const l3 = replaceBlock(existingOr(paths.l3, ''), '<!-- MEMORY-L3:START -->', '<!-- MEMORY-L3:END -->', l3Items.length ? l3Items.map(renderItem).join('\n') : '<!-- Aucune capsule durable. -->');
  const rows = l3Items.map((item) => `| ${item.memory_key} | ${item.source} | ${item.summary} | ${item.updated_at.slice(0, 10)} | ${item.evidence.type}${item.status === 'conflicted' ? ' (conflit)' : ''} |`);
  const index = replaceBlock(existingOr(paths.index, ''), '<!-- MEMORY-INDEX:START -->', '<!-- MEMORY-INDEX:END -->', rows.length ? rows.join('\n') : '<!-- Aucun item L3 indexé. -->');
  const missionPath = path.join(paths.missions, `${missionId}.md`);
  const mission = replaceBlock(existingOr(missionPath, missionFallback(missionId)), '<!-- MEMORY-L1:START -->', '<!-- MEMORY-L1:END -->', l1Items.length ? l1Items.map(renderItem).join('\n') : '<!-- Aucune mémoire active confirmée. -->');
  if (estimateTokens(l1Items.map(renderItem).join('\n')) > LIMITS.l1) fail(`L1 for ${missionId} exceeds ${LIMITS.l1} tokens`);
  return new Map([[paths.l0, l0], [paths.l3, l3], [paths.index, index], [missionPath, mission]]);
}

export function prepareUpdate(root, proposal, registry = readRegistry(root)) {
  const validation = assertValidProposal(proposal, registry);
  const conflictByItem = new Map(validation.conflicts.map((conflict) => [conflict.itemId, conflict.with]));
  const stored = proposal.items.map((item) => ({
    ...item,
    mission_id: proposal.mission_id,
    conflicts_with: conflictByItem.get(item.id) ?? item.conflicts_with ?? null,
    status: conflictByItem.has(item.id) ? 'conflicted' : item.status,
    supersedes: item.supersedes ?? null
  }));
  const nextRegistry = { ...registry, items: [...registry.items, ...stored] };
  const views = renderViews(root, nextRegistry, proposal.mission_id);
  return { nextRegistry, views, validation, stored };
}

function relevance(item, keys, tags) {
  const exact = keys.includes(item.memory_key) ? 1 : 0;
  const matches = item.tags.filter((tag) => tags.includes(tag)).length;
  return { exact, matches };
}

function compareCandidates(keys, tags) {
  return (left, right) => {
    const a = relevance(left, keys, tags);
    const b = relevance(right, keys, tags);
    return b.exact - a.exact || b.matches - a.matches || Date.parse(right.updated_at) - Date.parse(left.updated_at) || left.token_estimate - right.token_estimate || left.id.localeCompare(right.id);
  };
}

export function buildContext(root, { missionId, keys = [], tags = [], objective = '', budget = LIMITS.initial } = {}) {
  if (!Number.isInteger(budget) || budget < 1 || budget > LIMITS.retrieval) fail(`context budget must be between 1 and ${LIMITS.retrieval}`);
  if (typeof objective !== 'string') fail('objective must be a string');
  const registry = readRegistry(root);
  const paths = pathsFor(root);
  const selected = [];
  const omitted = [];
  let used = 0;
  const add = (entry, text) => {
    const tokens = estimateTokens(text);
    if (used + tokens > budget) { omitted.push({ id: entry.id, reason: 'budget' }); return false; }
    selected.push({ ...entry, tokens, text });
    used += tokens;
    return true;
  };
  const l0 = readFileSync(paths.l0, 'utf8').trim();
  add({ id: 'l0-governance', tier: 'L0', reason: 'always' }, l0);
  const active = registry.items.filter((item) => item.status === 'active' && item.confidence === 'confirmed');
  const goalTerms = [...new Set(objective.toLocaleLowerCase('fr').match(/[\p{L}\p{N}]{4,}/gu) ?? [])];
  const l1 = active.filter((item) => item.tier === 'L1' && item.mission_id === missionId);
  const l1Matches = (item) => relevance(item, keys, tags).exact || relevance(item, keys, tags).matches || goalTerms.some((term) => `${item.memory_key} ${item.summary} ${item.tags.join(' ')}`.toLocaleLowerCase('fr').includes(term));
  for (const item of l1.filter(l1Matches).sort(compareCandidates(keys, tags))) add(item, renderItem(item));
  for (const item of l1.filter((item) => !l1Matches(item))) omitted.push({ id: item.id, reason: keys.length || tags.length || goalTerms.length ? 'unmatched' : 'not-requested' });
  const l3 = active.filter((item) => item.tier === 'L3');
  for (const item of registry.items.filter((item) => item.status === 'conflicted' || item.status === 'superseded')) omitted.push({ id: item.id, reason: item.status });
  const hasQuery = keys.length > 0 || tags.length > 0;
  if (hasQuery) {
    for (const item of l3.filter((item) => relevance(item, keys, tags).exact || relevance(item, keys, tags).matches).sort(compareCandidates(keys, tags))) add(item, renderItem(item));
    for (const item of l3.filter((item) => !relevance(item, keys, tags).exact && !relevance(item, keys, tags).matches)) omitted.push({ id: item.id, reason: 'unmatched' });
  } else {
    for (const item of l3) omitted.push({ id: item.id, reason: 'not-requested' });
  }
  return { budget, used_tokens: used, selected, omitted, content: selected.map((entry) => entry.text).join('\n\n') };
}

export function csv(value) {
  return typeof value === 'string' && value.trim() ? value.split(',').map((item) => item.trim()).filter(Boolean) : [];
}
