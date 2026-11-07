import { execFile } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const repository = 'oussyouss/AGI-Optimisation';
const installGuide = `https://github.com/${repository}#installer-og`;
const skillFile = 'skills/og/SKILL.md';
const run = promisify(execFile);

async function githubToken(source) {
  const configured = process.env.GH_TOKEN?.trim() || process.env.GITHUB_TOKEN?.trim();
  if (configured) return configured;
  const executable = process.platform === 'win32' ? 'gh.exe' : 'gh';
  const cli = (process.env.PATH ?? '').split(path.delimiter)
    .filter(path.isAbsolute)
    .map((directory) => path.join(directory, executable))
    .find((candidate) => existsSync(candidate));
  if (!cli) return '';
  try {
    const { stdout } = await run(cli, ['auth', 'token', '--hostname', 'github.com', '--no-refresh'], {
      cwd: source, signal: AbortSignal.timeout(1_000), windowsHide: true, maxBuffer: 16_384
    });
    return stdout.trim();
  } catch {
    return '';
  }
}

async function readGitHub(file, token, signal) {
  const response = await fetch(`https://api.github.com/repos/${repository}/contents/${file}?ref=main`, {
    headers: {
      Accept: 'application/vnd.github.raw+json',
      Authorization: `Bearer ${token}`,
      'User-Agent': 'AGI-Optimisation-OG'
    },
    redirect: 'error',
    signal
  });
  if (!response.ok) throw new Error('Lecture GitHub indisponible.');
  return response.text();
}

function localSkill(file) {
  try {
    return readFileSync(file, 'utf8');
  } catch (error) {
    return error.code === 'ENOENT' ? null : undefined;
  }
}

export async function checkForUpdates({ source, version }) {
  const installed = localSkill(path.join(homedir(), '.agents', skillFile));
  const bundled = localSkill(path.join(source, skillFile));
  if (installed === null) {
    console.error('[OG] Skill utilisateur absent. Voir og skill-path et le guide d’installation.');
  }
  const compareSkill = (reference, label) => {
    if (typeof installed === 'string' && typeof reference === 'string' &&
        installed.replaceAll('\r\n', '\n') !== reference.replaceAll('\r\n', '\n')) {
      console.error(`[OG] Le skill installé diffère de ${label}. Examiner les changements avant de le remplacer.`);
    }
  };

  const token = await githubToken(source);
  if (!token) {
    compareSkill(bundled, 'la copie livrée avec le CLI');
    console.error('[OG] Contrôle GitHub indisponible. Connecter GitHub CLI ou définir GH_TOKEN avec un accès en lecture au dépôt privé.');
    return;
  }
  try {
    const signal = AbortSignal.timeout(2_000);
    const [manifest, skill] = await Promise.all([
      readGitHub('package.json', token, signal),
      readGitHub(skillFile, token, signal)
    ]);
    const remoteVersion = JSON.parse(manifest).version;
    if (typeof remoteVersion !== 'string' || !/^\d+\.\d+\.\d+$/.test(remoteVersion)) {
      throw new Error('Version distante invalide.');
    }
    const order = remoteVersion.localeCompare(version, 'en', { numeric: true });
    if (order > 0) console.error(`[OG] Version ${remoteVersion} disponible sur GitHub (CLI local ${version}). ${installGuide}`);
    if (order < 0) compareSkill(bundled, 'la copie livrée avec le CLI');
    else compareSkill(skill, 'la copie sur GitHub');
  } catch {
    compareSkill(bundled, 'la copie livrée avec le CLI');
    console.error('[OG] Contrôle GitHub indisponible. Vérifier le réseau et l’accès en lecture au dépôt privé.');
  }
}
