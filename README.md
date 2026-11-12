# AGI-Optimisation

Quand un agent IA reprend un projet, il lui faut le brief, l’état du travail et les décisions utiles. **OG** fournit un cadre pour définir la mission, garder une trace du travail et charger la mémoire liée à la demande. Il installe ses fichiers dans `gouvernance/`, à côté du code dans `projet/`.

## Installer OG

Avec Node.js 24 et npm, télécharger `og-reusable-template-<version>.tgz` depuis les [versions GitHub](https://github.com/oussyouss/AGI-Optimisation/releases), ou créer l’archive avec `npm pack` depuis le dépôt.

```sh
npm install -g "./og-reusable-template-<version>.tgz"
og --version
```

| Assistant | Où copier `SKILL.md` | Comment lancer OG |
| --- | --- | --- |
| Codex | `~/.agents/skills/og/` | `$og` |
| Claude Code | `~/.claude/skills/og/` | `/og` |

`og skill-path` affiche le dossier source de `SKILL.md`. Sous Windows, `~` désigne `$env:USERPROFILE`. Pour Claude Code, remplacer `.agents\skills\og` par `.claude\skills\og` dans cet exemple PowerShell.

```powershell
$skill = Join-Path $env:USERPROFILE '.agents\skills\og'
New-Item -ItemType Directory -Path $skill -Force | Out-Null
Copy-Item -LiteralPath (Join-Path (og skill-path) 'SKILL.md') -Destination $skill
```

Ouvrir l’espace cible dans l’assistant et lancer `$og` ou `/og`.

[Skills Codex](https://learn.chatgpt.com/docs/build-skills#where-codex-loads-local-skills) · [Skills Claude Code](https://code.claude.com/docs/en/skills)

**Autre assistant**. Importer le [skill OG](skills/og/SKILL.md) selon sa documentation ou coller son contenu dans les instructions. Sur ChatGPT, importer `og-skill.zip` si l’espace prend en charge les skills. Si l’assistant n’a pas accès au dossier cible, lancer les commandes dans le terminal local.

## Choisir la commande

| Commande | Quand l’utiliser |
| --- | --- |
| `og init` | Créer un nouvel espace. |
| `og adopt` | Équiper un espace existant dont le code est dans `projet/`. |
| `og sync` | Mettre à jour un espace OG en conservant sa mission et sa mémoire. |
| `og cleanup` | Prévisualiser et retirer les doublons historiques à la racine, avec accord sur le plan. |

## Prévisualiser et appliquer

Donner à `--target` la racine de l’espace et fournir un brief Markdown à `init` ou `adopt` avec `--mission` si la mission reste à créer. Vérifier les changements et les conflits dans l’aperçu, puis relancer avec `--apply`.

```sh
og init --target "./MonEspace" --mission "./brief.md" --dry-run
og init --target "./MonEspace" --mission "./brief.md" --apply
```

Le brief se trouve ensuite dans `gouvernance/MISSION.md`. Depuis le dépôt source, remplacer `og` par `node scripts/og.mjs`.

## Mettre à jour OG

Le CLI vérifie s’il existe une version plus récente sur GitHub lors de `init`, `adopt` et `sync`. Pour mettre à jour, installer le nouveau paquet et recopier `SKILL.md` depuis `og skill-path`. Dans chaque espace, lancer `og sync --target <racine> --dry-run`, puis relancer avec `--apply` après vérification.

`sync` écrit uniquement dans `gouvernance/` et signale les entrées à ranger à la racine. Après une migration, lancer `og cleanup --target <racine> --dry-run` pour obtenir la liste des doublons, leurs copies conservées et les entrées restantes. Après accord sur cette liste, relancer `og cleanup --target <racine> --apply --approve-cleanup <empreinte>`. Ranger les fichiers uniques et les divergences dans le dossier qui leur correspond.

Ouvrir le chat dans `gouvernance/` pour charger ses instructions automatiquement. OG recharge le contexte à la reprise, consigne les jalons vérifiés en L1, indexe les sources de mission en L2 et promeut les connaissances validées en L0 ou L3. Chaque delta appliqué possède un reçu local et une sauvegarde.

## Réduction des tokens et score d’efficacité

Sur six scénarios synthétiques aux clés utiles connues, la recherche ciblée réduit de **51,6 %** les tokens estimés du contexte assemblé. Le score moyen passe de **80,4 à 100 sur 100** et évalue la couverture, la précision, le respect du budget et l’isolation de la mémoire.

![Deux courbes comparant le nombre de tokens estimés et le score d’efficacité selon le nombre de capsules utiles](benchmarks/context.svg)

Reproduire avec `node benchmarks/context.mjs`.
