import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildContext, estimateTokens, LIMITS, pathsFor } from '../scripts/memory-store.mjs';

const source = fileURLToPath(new URL('..', import.meta.url));
const groups = {
  livraison: ['critere', 'archive', 'verification'],
  maintenance: ['rollback', 'journal', 'alerte'],
  adoption: ['perimetre', 'inventaire', 'jalon'],
  recherche: ['source', 'validation', 'fraicheur']
};
const capsule = (group, key, tier = 'L3', extra = {}) => {
  const memoryKey = `${group}.${key}`;
  const summary = `Pour la reprise de ${group}, consulter la preuve ${key} dans le dossier de référence. Vérifier la date, le responsable et le résultat avant de prendre une décision. Consigner la vérification dans le journal de mission.`;
  return {
    id: `${group}-${key}`, memory_key: memoryKey, tier, kind: 'fact', summary,
    source: 'corpus-synthetique', confidence: 'confirmed', status: 'active', tags: [group],
    evidence: { type: 'validator-pass', ref: 'fixture' }, durable: true,
    token_estimate: estimateTokens(summary), updated_at: '2026-01-01T00:00:00Z',
    ...extra
  };
};
const corpus = Object.entries(groups).flatMap(([group, keys]) => keys.map((key) => capsule(group, key)));
const allKeys = corpus.map((item) => item.memory_key);
const current = capsule('reprise', 'courante', 'L1', { mission_id: 'mission-test' });
const foreign = capsule('reprise', 'exterieure', 'L1', { mission_id: 'mission-autre' });
const conflict = capsule('reprise', 'conflit', 'L3', { status: 'conflicted' });
const scenarios = [
  ['Vérification de livraison', ['livraison.verification']],
  ['Incident de maintenance', ['maintenance.rollback', 'maintenance.alerte']],
  ['Adoption du projet', ['adoption.perimetre', 'adoption.inventaire', 'adoption.jalon']],
  ['Contrôle des sources', ['recherche.source', 'recherche.validation', 'recherche.fraicheur', 'livraison.archive']],
  ['Passation de livraison', allKeys.filter((key) => /^(livraison|maintenance)\./.test(key))],
  ['Reprise complète', allKeys.filter((key) => !key.startsWith('recherche.'))]
];

function score(context, relevantKeys) {
  const retrieved = context.selected.filter((entry) => entry.tier === 'L3');
  const matches = retrieved.filter((entry) => relevantKeys.includes(entry.memory_key)).length;
  const recall = matches / relevantKeys.length;
  const precision = retrieved.length ? matches / retrieved.length : 0;
  const budget = context.used_tokens <= LIMITS.initial;
  const ids = new Set(context.selected.map((entry) => entry.id));
  const isolation = ids.has('l0-governance') && ids.has(current.id) && !ids.has(foreign.id) && !ids.has(conflict.id);
  return {
    tokens_estimes: estimateTokens(context.content), capsules_l3: retrieved.length,
    couverture_pct: 100 * recall, precision_pct: 100 * precision,
    score_pct: 40 * recall + 30 * precision + 20 * Number(budget) + 10 * Number(isolation)
  };
}

const temporary = path.resolve(tmpdir());
const root = mkdtempSync(path.join(temporary, 'og-context-bench-'));
try {
  const files = pathsFor(root);
  mkdirSync(files.memory, { recursive: true });
  writeFileSync(files.l0, readFileSync(pathsFor(source).l0));
  writeFileSync(files.registry, JSON.stringify({ version: 1, items: [...corpus, current, foreign, conflict] }));
  const options = { missionId: 'mission-test', objective: 'Reprise de la mission', budget: LIMITS.initial };
  const baseline = buildContext(root, { ...options, keys: [...allKeys, conflict.memory_key] });
  if (baseline.selected.filter(({ tier }) => tier === 'L3').length !== corpus.length) {
    throw new Error('Le chargement de référence doit tenir dans le budget et contenir toutes les capsules actives.');
  }
  const results = scenarios.map(([scenario, relevantKeys]) => {
    const targeted = buildContext(root, { ...options, keys: [...relevantKeys, conflict.memory_key] });
    return {
      scenario, capsules_utiles: relevantKeys.length,
      chargement_large: score(baseline, relevantKeys),
      recherche_ciblee: score(targeted, relevantKeys)
    };
  });
  const average = (variant, field) => results.reduce((sum, row) => sum + row[variant][field], 0) / results.length;
  const broad = average('chargement_large', 'tokens_estimes');
  const targeted = average('recherche_ciblee', 'tokens_estimes');
  console.log(JSON.stringify({
    scenarios: results,
    reduction_moyenne_pct: Number((100 * (1 - targeted / broad)).toFixed(1)),
    score_moyen_large_pct: average('chargement_large', 'score_pct'),
    score_moyen_cible_pct: average('recherche_ciblee', 'score_pct')
  }, null, 2));
} finally {
  if (path.dirname(root) !== temporary) throw new Error('Dossier temporaire inattendu.');
  rmSync(root, { recursive: true, force: true });
}
