import { buildContext, csv, LIMITS } from './memory-store.mjs';

function parseArgs(args) {
  const parsed = { keys: [], tags: [], budget: LIMITS.initial };
  for (let index = 0; index < args.length; index += 1) {
    const flag = args[index];
    const value = args[index + 1];
    if (!['--mission', '--keys', '--tags', '--objective', '--budget'].includes(flag) || value === undefined) throw new Error('Usage: memory:context -- --mission <id> [--keys a,b] [--tags a,b] [--objective texte] [--budget 1..2500]');
    if (flag === '--mission') parsed.missionId = value;
    if (flag === '--keys') parsed.keys = csv(value);
    if (flag === '--tags') parsed.tags = csv(value);
    if (flag === '--objective') parsed.objective = value;
    if (flag === '--budget') parsed.budget = Number(value);
    index += 1;
  }
  if (!parsed.missionId) throw new Error('--mission is required');
  return parsed;
}

try {
  console.log(JSON.stringify(buildContext(process.cwd(), parseArgs(process.argv.slice(2))), null, 2));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
