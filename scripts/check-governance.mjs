import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { estimateTokens } from './memory-store.mjs';
import { ogInstructions, TEMPLATE_FILES, WORKSPACE_FILES } from './template-manifest.mjs';

const root = process.cwd();
const read = (file) => readFileSync(join(root, file), 'utf8');
const instance = JSON.parse(read('.codex/instance.json'));
for (const file of instance.kind === 'workspace' ? WORKSPACE_FILES : TEMPLATE_FILES) {
  if (!existsSync(join(root, file))) throw new Error(`Fichier du socle absent : ${file}`);
}

if (!['template', 'workspace'].includes(instance.kind)) throw new Error('Type d’instance inconnu.');
if (instance.kind === 'template') {
  if (instance.missionBrief !== null || existsSync(join(root, 'MISSION.md'))) throw new Error('Le modèle doit rester sans mission.');
  const genericFiles = ['AGENTS.md', '.agents/og-ceo.md', '.codex/memory/project-context-compact.md', '.codex/memory/project-context.md', 'README.md', 'package.json'];
  for (const file of genericFiles) {
    if (/LIDAR|lidar|AGI-Gouvernance|Inventaire des forces/i.test(read(file))) throw new Error(`Contexte hérité détecté dans ${file}`);
  }
  for (const [file, tier] of [['.codex/memory/project-context-compact.md', 'L0'], ['.codex/memory/project-context.md', 'L3']]) {
    const block = read(file).match(new RegExp(`<!-- MEMORY-${tier}:START -->([\\s\\S]*?)<!-- MEMORY-${tier}:END -->`))?.[1]?.trim();
    if (!block || !/^<!--[^]*?-->$/.test(block)) throw new Error(`Mémoire ${tier} du modèle non vierge.`);
  }
} else if (instance.missionBrief !== 'MISSION.md' || !existsSync(join(root, 'MISSION.md')) || !read('MISSION.md').trim()) {
  throw new Error('Le clone exige un MISSION.md non vide.');
}

const registry = JSON.parse(read('.codex/registry/agents.json'));
const agents = registry.agents;
if (registry.defaultAutonomy !== 'A0' || !Array.isArray(agents) || agents[0]?.id !== 'og' || agents[0]?.status !== 'active' || agents[0]?.maxAutonomy !== 'A3') {
  throw new Error('Le registre doit démarrer avec OG actif, A0 par défaut et A3 conditionnel.');
}
const ids = new Set();
for (const agent of agents) {
  if (!agent?.id || ids.has(agent.id)) throw new Error('Identifiant d’agent absent ou dupliqué.');
  ids.add(agent.id);
  if (agent.id === 'og') continue;
  if (instance.kind === 'template') throw new Error('Le modèle doit garder OG seul.');
  if (agent.status !== 'active' || !agent.approvalRef || !Array.isArray(agent.skills) || agent.skills.length < 1 || agent.skills.length > 2 || !['A0', 'A1', 'A2'].includes(agent.maxAutonomy)) {
    throw new Error(`Spécialiste non approuvé ou incomplet : ${agent.id}`);
  }
  if (agent.prompt !== `.agents/${agent.id}.md` || !existsSync(join(root, agent.prompt))) throw new Error(`Mandat absent : ${agent.id}`);
}
const agentFiles = readdirSync(join(root, '.agents')).filter((name) => name.endsWith('.md')).sort();
const expectedAgentFiles = ['agent-charter-template.md', 'og-ceo.md', ...agents.slice(1).map((agent) => `${agent.id}.md`)].sort();
if (JSON.stringify(agentFiles) !== JSON.stringify(expectedAgentFiles)) throw new Error('Mandats et registre des agents désynchronisés.');

const graph = JSON.parse(read('.codex/skill-graph/skill-graph.json'));
if (graph.limits?.maxSkills !== 2 || graph.limits?.maxAtomicOps !== 5) throw new Error('Limites du graphe invalides.');
const memory = JSON.parse(read('.codex/memory/memory-registry.json'));
if (memory.version !== 1 || !Array.isArray(memory.items)) throw new Error('Registre mémoire invalide.');
if (instance.kind === 'template' && (memory.items.length || read('.codex/telemetry/mission-events.jsonl').trim() || readdirSync(join(root, '.codex/memory/missions')).some((name) => name.endsWith('.md') && !['README.md', 'template.md'].includes(name)))) {
  throw new Error('Le modèle doit garder mémoire, missions et télémétrie vides.');
}

const l0 = read('.codex/memory/project-context-compact.md');
if (estimateTokens(l0) > 600) throw new Error('Le contexte L0 dépasse 600 tokens estimés.');
const boot = [ogInstructions(read('AGENTS.md')), ...['.agents/og-ceo.md', '.codex/memory/project-context-compact.md', '.codex/registry/agents.json'].map(read)].join('\n');
if (estimateTokens(boot) > 1200) throw new Error('Les quatre fichiers d’entrée dépassent 1 200 tokens estimés.');
console.log(`Governance check passed: ${instance.kind} with standalone OG; entry context ${estimateTokens(boot)} estimated tokens.`);
