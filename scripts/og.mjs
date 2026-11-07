#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { applyWorkspace, planWorkspace } from './og-sync.mjs';
import { checkForUpdates } from './og-update-check.mjs';
import { sourceIsBlank } from './template-clone.mjs';

const source = fileURLToPath(new URL('..', import.meta.url));
const version = JSON.parse(readFileSync(path.join(source, 'package.json'), 'utf8')).version;
const usage = `OG ${version}
  og init  --target <racine-espace> [--mission <brief.md>] [--dry-run | --apply]
  og adopt --target <racine-espace> [--mission <brief.md>] [--dry-run | --apply]
  og sync  --target <racine-espace> [--dry-run | --apply]
  og skill-path

Simulation par défaut. Utiliser --apply pour exécuter le plan.
Les chemins du plan sont relatifs à gouvernance/. Placer le code dans projet/.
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
    if (!['--target', '--mission'].includes(flag) || !flags[index + 1] || flags[index + 1].startsWith('--')) {
      throw new Error(`Option invalide ou sans valeur : ${flag}`);
    }
    args[flag === '--target' ? 'target' : 'instructions'] = flags[++index];
  }
  if (seen.has('--apply') && seen.has('--dry-run')) throw new Error('Choisir --dry-run ou --apply.');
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
    const plan = planWorkspace({ ...args, source });
    const { mode, workspace, destination, migrating, fromVersion, version, creates, replaces, kept, conflicts } = plan;
    if (args.checkUpdates) await checkForUpdates({ source, version });
    console.log(JSON.stringify({ mode, target: workspace, governance: destination, migrating, fromVersion, version, creates, replaces, kept, conflicts }, null, 2));
    if (conflicts.length) process.exitCode = 1;
    else if (args.apply) console.log(JSON.stringify(applyWorkspace(plan), null, 2));
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
