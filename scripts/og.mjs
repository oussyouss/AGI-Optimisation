#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { applyRootCleanup, applyWorkspace, planRootCleanup, planWorkspace } from './og-sync.mjs';
import { checkForUpdates } from './og-update-check.mjs';
import { sourceIsBlank } from './template-clone.mjs';

const source = fileURLToPath(new URL('..', import.meta.url));
const version = JSON.parse(readFileSync(path.join(source, 'package.json'), 'utf8')).version;
const usage = `OG ${version}
  og init  --target <racine-espace> [--mission <brief.md>] [--dry-run | --apply]
  og adopt --target <racine-espace> [--mission <brief.md>] [--dry-run | --apply]
  og sync  --target <racine-espace> [--dry-run | --apply]
  og cleanup --target <racine-espace> [--dry-run | --apply --approve-cleanup <empreinte>]
  og skill-path

Simulation par défaut. Utiliser --apply pour exécuter le plan.
Les changements OG sont relatifs à gouvernance/. Les chemins de nettoyage sont relatifs à la racine.
Le nettoyage exige l’approbation explicite de cleanup.approval affichée par la simulation.
Ajouter --no-update-check pour désactiver la vérification GitHub et du skill.
Lancer la commande depuis le socle source ou depuis le paquet OG installé.`;

function parseArgs([mode, ...flags]) {
  const args = { mode };
  const seen = new Set();
  for (let index = 0; index < flags.length; index += 1) {
    const flag = flags[index];
    if (seen.has(flag)) throw new Error(`Option répétée : ${flag}`);
    seen.add(flag);
    if (['--apply', '--dry-run', '--no-update-check'].includes(flag)) continue;
    const options = { '--target': 'target', '--mission': 'instructions', '--approve-cleanup': 'cleanupApproval' };
    if (!Object.hasOwn(options, flag) || !flags[index + 1] || flags[index + 1].startsWith('--')) {
      throw new Error(`Option invalide ou sans valeur : ${flag}`);
    }
    args[options[flag]] = flags[++index];
  }
  if (seen.has('--apply') && seen.has('--dry-run')) throw new Error('Choisir --dry-run ou --apply.');
  if (args.cleanupApproval && mode !== 'cleanup') throw new Error('Utiliser og cleanup pour nettoyer la racine.');
  if (mode === 'cleanup' && args.instructions) throw new Error('og cleanup ne prend pas --mission.');
  if (mode === 'cleanup' && seen.has('--apply') && !args.cleanupApproval) {
    throw new Error('og cleanup --apply exige --approve-cleanup.');
  }
  if (args.cleanupApproval && (!seen.has('--apply') || !/^[a-f0-9]{64}$/.test(args.cleanupApproval))) {
    throw new Error('--approve-cleanup exige --apply et une empreinte SHA-256 issue de la simulation.');
  }
  return { ...args, apply: seen.has('--apply'), checkUpdates: !seen.has('--no-update-check') };
}

try {
  const flags = process.argv.slice(2);
  if (!flags.length || (flags.length === 1 && flags[0] === '--help')) {
    console.log(usage);
  } else if (flags.length === 1 && flags[0] === '--version') {
    console.log(version);
  } else if (flags.length === 1 && flags[0] === 'skill-path') {
    console.log(path.join(source, 'skills', 'og'));
  } else if (flags.length === 1 && flags[0] === 'verify-release') {
    sourceIsBlank(source);
    execFileSync(process.execPath, [path.join(source, 'scripts/check-governance.mjs')], { cwd: source, stdio: 'pipe' });
  } else {
    const args = parseArgs(flags);
    if (args.mode === 'cleanup') {
      const plan = planRootCleanup(args.target);
      console.log(JSON.stringify({ mode: plan.mode, target: plan.workspace, cleanup: plan.cleanup }, null, 2));
      if (args.apply) console.log(JSON.stringify(applyRootCleanup(plan, args.cleanupApproval), null, 2));
    } else {
      const plan = planWorkspace({ ...args, source });
      const { mode, workspace, destination, migrating, fromVersion, version, creates, replaces, kept, conflicts, remainingAtRoot } = plan;
      if (args.checkUpdates) await checkForUpdates({ source, version });
      console.log(JSON.stringify({ mode, target: workspace, governance: destination, migrating, fromVersion, version, creates, replaces, kept, conflicts, remainingAtRoot }, null, 2));
      if (conflicts.length) process.exitCode = 1;
      else if (args.apply) console.log(JSON.stringify(applyWorkspace(plan), null, 2));
    }
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
