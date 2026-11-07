import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const journal = join(process.cwd(), '.codex/telemetry/mission-events.jsonl');
if (!existsSync(journal)) throw new Error('Telemetry journal is missing.');

let completed = 0;
let invalid = 0;
let tokens = 0;
let cost = 0;
let memoryPromotions = 0;
let memoryConflicts = 0;
let memoryRejections = 0;
let memoryContextTokens = 0;
let memoryRetrieved = 0;
for (const line of readFileSync(journal, 'utf8').split(/\r?\n/)) {
  if (!line.trim()) continue;
  try {
    const event = JSON.parse(line);
    completed += event.event_type === 'completed' ? 1 : 0;
    tokens += Number.isFinite(event.total_tokens) ? event.total_tokens : 0;
    cost += Number.isFinite(event.cost_eur) ? event.cost_eur : 0;
    memoryPromotions += Number.isFinite(event.memory_promotions) ? event.memory_promotions : 0;
    memoryConflicts += Number.isFinite(event.memory_conflicts) ? event.memory_conflicts : 0;
    memoryRejections += Number.isFinite(event.memory_rejections) ? event.memory_rejections : 0;
    memoryContextTokens += Number.isFinite(event.memory_context_tokens) ? event.memory_context_tokens : 0;
    memoryRetrieved += Number.isFinite(event.memory_retrieved) ? event.memory_retrieved : 0;
  } catch {
    invalid += 1;
  }
}

console.log(JSON.stringify({ completed, total_tokens: tokens, cost_eur: Number(cost.toFixed(6)), memory_promotions: memoryPromotions, memory_conflicts: memoryConflicts, memory_rejections: memoryRejections, memory_context_tokens: memoryContextTokens, memory_retrieved: memoryRetrieved, invalid_lines: invalid }, null, 2));
