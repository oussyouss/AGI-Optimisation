// Explicitly copied files. Historical receipts, mission records and user data stay out.
export const TEMPLATE_FILES = Object.freeze([
  'AGENTS.md', 'README.md', 'package.json',
  '.agents/og-ceo.md', '.agents/agent-charter-template.md',
  '.codex/instance.json',
  '.codex/registry/agents.json',
  '.codex/schemas/agent-charter.schema.json',
  '.codex/schemas/execution-receipt.schema.json',
  '.codex/schemas/memory-proposal.schema.json',
  '.codex/skill-graph/skill-graph.json',
  '.codex/skill-graph/mission-state.template.json',
  '.codex/workflows/og-dispatch.md',
  '.codex/workflows/artifact-contract.md',
  '.codex/workflows/execution-control.md',
  '.codex/workflows/mission-lifecycle.md',
  '.codex/workflows/skill-graph-retrieval.md',
  '.codex/evals/og-routing-cases.json',
  '.codex/evals/execution-receipt-cases.json',
  '.codex/execution-receipts/README.md',
  '.codex/execution-receipts/receipt.template.json',
  '.codex/memory/project-context-compact.md',
  '.codex/memory/project-context.md',
  '.codex/memory/retrieval-index.md',
  '.codex/memory/memory-registry.json',
  '.codex/memory/change-log.md',
  '.codex/memory/routing-feedback.md',
  '.codex/memory/missions/README.md',
  '.codex/memory/missions/template.md',
  '.codex/memory/proposals/README.md',
  '.codex/memory/updates/README.md',
  '.codex/memory/snapshots/README.md',
  '.codex/metrics/skill-graph-ledger.csv',
  '.codex/telemetry/README.md',
  '.codex/telemetry/mission-events.jsonl',
  'scripts/agents-authorize.mjs',
  'scripts/check-governance.mjs',
  'scripts/memory-apply.mjs',
  'scripts/memory-context.mjs',
  'scripts/memory-store.mjs',
  'scripts/memory-validate.mjs',
  'scripts/telemetry-summary.mjs',
  'scripts/template-manifest.mjs',
  'scripts/template-clone.mjs',
  'scripts/og.mjs',
  'scripts/og-update-check.mjs',
  'scripts/og-sync.mjs',
  'scripts/og-cleanup.mjs',
  'scripts/og-legacy-v0.1.json',
  'skills/og/SKILL.md',
  'tests/governance.test.mjs',
  'tests/execution-control.test.mjs',
  'tests/memory.test.mjs',
  'tests/template-clone.test.mjs',
  'tests/og-sync.test.mjs'
]);

export const INSTANCE_FILE = '.codex/instance.json';
export const WORKSPACE_SEEDS = Object.freeze([
  '.codex/registry/agents.json',
  '.codex/memory/project-context-compact.md',
  '.codex/memory/project-context.md',
  '.codex/memory/retrieval-index.md',
  '.codex/memory/memory-registry.json',
  '.codex/memory/change-log.md',
  '.codex/memory/routing-feedback.md',
  '.codex/metrics/skill-graph-ledger.csv',
  '.codex/telemetry/mission-events.jsonl'
]);
export const WORKSPACE_FILES = Object.freeze(TEMPLATE_FILES.filter((file) =>
  !['README.md', 'package.json', 'scripts/og.mjs', 'scripts/og-update-check.mjs', 'scripts/og-sync.mjs', 'scripts/og-cleanup.mjs', 'scripts/og-legacy-v0.1.json', 'scripts/template-clone.mjs'].includes(file) &&
  !file.startsWith('tests/') && !file.startsWith('skills/')));
export const CORE_FILES = Object.freeze(WORKSPACE_FILES.filter((file) =>
  file !== INSTANCE_FILE && !WORKSPACE_SEEDS.includes(file)));

export const OG_START = '<!-- OG-CORE:START -->';
export const OG_END = '<!-- OG-CORE:END -->';

export function ogInstructions(text) {
  const start = text.indexOf(OG_START);
  const end = text.indexOf(OG_END);
  if (start === -1 && end === -1) return text;
  if (start === -1 || end < start || text.lastIndexOf(OG_START) !== start || text.lastIndexOf(OG_END) !== end) {
    throw new Error('Bloc OG ambigu dans AGENTS.md.');
  }
  return text.slice(start + OG_START.length, end).trim();
}
