import path from 'node:path';
import { assertValidProposal, readJson, readRegistry } from './memory-store.mjs';

function parseArgs(args) {
  if (args.length !== 2 || args[0] !== '--proposal') throw new Error('Usage: memory:validate -- --proposal <file>');
  return { proposal: args[1] };
}

try {
  const args = parseArgs(process.argv.slice(2));
  const proposal = readJson(path.resolve(process.cwd(), args.proposal));
  const result = assertValidProposal(proposal, readRegistry(process.cwd()));
  console.log(JSON.stringify({ valid: true, proposal: proposal.id, conflicts: result.conflicts }, null, 2));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
