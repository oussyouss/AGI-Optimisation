# AGI-Optimisation

AGI-Optimisation distribue **OG**, un socle de travail pour agents IA. OG aide à cadrer une mission, reprendre le travail déjà engagé et charger la mémoire utile à la demande. À partir de la version 0.3.0, `og init`, `og adopt` et `og sync` écrivent dans `gouvernance/`. Le responsable place le code métier dans le dossier voisin `projet/`.

```text
MonEspace/                   cible de --target
├── gouvernance/            géré par OG
│   ├── AGENTS.md
│   ├── MISSION.md
│   ├── .agents/
│   ├── .codex/             mémoire, workflows et reçus
│   └── scripts/
└── projet/                 code et fichiers métier
```

| Couche | Rôle |
| --- | --- |
| L0 | Invariants du projet et pointeurs de démarrage. |
| L1 | État de la mission active, décisions, preuves et prochain jalon. |
| L2 | Documents sources consultés selon le besoin. |
| L3 | Faits et leçons durables récupérés par clé ou par tag. |

## Installer OG

Ouvrir les [versions GitHub](https://github.com/oussyouss/AGI-Optimisation/releases) et télécharger le paquet CLI `og-reusable-template-<version>.tgz` de la préversion voulue. Si le paquet n’est pas encore disponible, construire l’archive depuis le dépôt avec `npm pack`. Le CLI a été vérifié avec Node.js 24 et s’installe localement avec npm.

```powershell
npm install -g ".\og-reusable-template-0.3.1.tgz"
og --version
```

### Codex

Installer le CLI, puis copier le skill dans le répertoire utilisateur pour le rendre disponible à tous les projets. [Documentation Codex sur les skills](https://learn.chatgpt.com/docs/build-skills#where-codex-loads-local-skills)

```powershell
$ogSkill = Join-Path $env:USERPROFILE '.agents\skills\og'
New-Item -ItemType Directory -Path $ogSkill -Force | Out-Null
Copy-Item -LiteralPath (Join-Path (og skill-path) 'SKILL.md') -Destination $ogSkill
```

Sous macOS ou Linux, le dossier utilisateur correspondant est `~/.agents/skills/og/`. Copier `SKILL.md` depuis le dossier affiché par `og skill-path`. Dans Codex, ouvrir un chat dans le dossier cible, puis appeler `$og`. Si le skill n’apparaît pas, redémarrer Codex.

> $og, aide-moi à préparer la mission de ce projet. Demande-moi ce qui manque sur le résultat attendu, les livrables, les contraintes et le critère de réussite. Puis montre-moi le plan d’installation.

Le responsable peut rédiger le brief dans le chat, fournir un Markdown existant ou éditer directement `gouvernance/MISSION.md`. Pour un projet en cours, préciser l’état du travail et le prochain jalon.

### ChatGPT et GPT personnalisé

Dans un espace ChatGPT qui autorise l’import de skills, télécharger `og-skill.zip`. Ouvrir **Plugins → Skills → Créer → Importer depuis l’ordinateur**. Une fois le skill disponible, demander à OG de préparer la mission et de générer les commandes. Exécuter les commandes dans le terminal de la machine qui héberge le projet, ou les faire exécuter par Codex ouvert sur ce dossier. [Skills dans ChatGPT](https://help.openai.com/en/articles/20001066-skills-in-chatgpt)

Dans un GPT personnalisé modifiable, reprendre le corps de [SKILL.md](skills/og/SKILL.md) dans le champ **Instructions**. Ajouter le brief du projet en connaissance si nécessaire, puis vérifier les réponses en mode aperçu. Ce parcours sert à préparer la mission et les commandes à lancer localement. [Édition d’un GPT](https://help.openai.com/en/articles/8554397-creating-and-editing-gpts)

### Autre agent

Pour un agent compatible avec le format Agent Skills, copier le dossier `skills/og/` dans son répertoire de skills selon sa documentation. Dans un assistant qui accepte des instructions Markdown, utiliser le corps de `SKILL.md` comme consigne. Pour exécuter OG, l’agent doit disposer d’un terminal avec Node.js et d’un accès en écriture au dossier cible. À défaut, utiliser le terminal local.

## Choisir la commande

| Commande | Situation | Résultat |
| --- | --- | --- |
| `og init` | Nouvel espace | Installe le socle et la mission dans `gouvernance/`. Le responsable crée `projet/` lorsqu’il souhaite y mettre du code. |
| `og adopt` | Espace existant avec le code dans `projet/` | Installe le socle dans `gouvernance/`. Fournir un brief ou préparer `gouvernance/MISSION.md`. |
| `og sync` | Espace déjà équipé | Met à jour `gouvernance/` en préservant la mission, les agents autorisés et la mémoire. |

### Prévisualiser

Donner à `--target` la racine commune de l’espace. La simulation affiche le chemin de `gouvernance/`, la version, les créations, les remplacements, les personnalisations conservées et les conflits. Les chemins des fichiers affichés sont relatifs à `gouvernance/`. Utiliser `--mission` lorsque `gouvernance/MISSION.md` n’existe pas encore.

```powershell
og init  --target "C:\Projets\Nouveau" --mission "C:\Brouillons\mission.md" --dry-run
og adopt --target "C:\Projets\Existant" --mission "C:\Brouillons\adoption.md" --dry-run
og sync  --target "C:\Projets\Equipe" --dry-run
```

Si tu travailles depuis le dépôt source, tu peux remplacer `og` par `node scripts/og.mjs` ou `npm run og --`.

### Appliquer

Après lecture du plan, relancer la commande avec `--apply`. Exemple pour un projet déjà équipé.

```powershell
og sync --target "C:\Projets\Equipe" --apply
```

En cas de conflit, comparer la copie locale et le fichier entrant. Pour un `AGENTS.md` avec un bloc OG, placer les règles métier hors de ce bloc. Pour un autre fichier géré, isoler les instructions métier dans un fichier de projet et remettre la partie gérée à la version de référence ou à la version entrante. Relancer ensuite la simulation. Une différence de schéma mémoire nécessite une migration dédiée.

OG sauvegarde les fichiers remplacés sous `gouvernance/.og-backups/` et produit un reçu dans `gouvernance/.codex/execution-receipts/`. En cas d’échec de la validation, OG rétablit les fichiers remplacés et retire les créations de l’opération. Ouvrir Codex depuis `gouvernance/` pour charger automatiquement les instructions OG, ou appeler `$og` depuis la racine commune. Lancer `node scripts/check-governance.mjs` depuis `gouvernance/` pour vérifier le socle.

### Reprendre un ancien espace OG

Lancer `og sync --dry-run` sur la racine qui contient l’ancienne installation. Avec `--apply`, OG copie la mission, la mémoire, les mandats approuvés et l’historique pris en charge dans un dossier `gouvernance/` vide. L’ancienne copie reste à la racine et sert de sauvegarde. Pour les prochaines sessions, utiliser la mission et les outils de `gouvernance/`. Le responsable peut ranger séparément son code dans `projet/`.

## Versions et retours des testeurs

À chaque lancement valide de `og init`, `og adopt` ou `og sync`, le CLI compare sa version et le `SKILL.md` de `~/.agents/skills/og/` aux fichiers de la branche `main` sur GitHub. Les avis s’affichent sur la sortie d’erreur et le plan JSON reste sur la sortie standard. Un écart dans le skill peut aussi correspondre à une personnalisation locale. Examiner l’écart avant de remplacer le fichier.

Pour le dépôt privé, utiliser un compte déjà connecté via `gh auth login` ou fournir un jeton d’accès en lecture dans `GH_TOKEN` ou `GITHUB_TOKEN`. Lorsque le réseau ou l’accès GitHub manque, OG compare le skill utilisateur à celui livré avec le CLI et poursuit la commande. Ajouter `--no-update-check` pour omettre entièrement ce contrôle. [Accès GitHub au contenu du dépôt](https://docs.github.com/en/rest/repos/contents#get-repository-content)

Pour adopter une mise à jour, installer le nouveau paquet, rafraîchir le skill depuis `og skill-path`, puis lancer `og sync --dry-run` et `og sync --apply` avec la cible du projet. Les projets issus du modèle 0.1.0 peuvent passer par le même parcours.

Pour préparer une version, augmenter la version dans `package.json`, mettre à jour le [journal des changements](CHANGELOG.md), exécuter `npm run agents:test` et `node benchmarks/context.mjs`, puis pousser un tag Git `vX.Y.Z` correspondant au numéro du paquet. Le workflow de publication teste le socle et dépose les archives CLI et skill sur la préversion GitHub. Pour un retour, ouvrir une issue avec la version d’OG, la commande, le résultat attendu et un exemple sans données métier. [Gérer les versions sur GitHub](https://docs.github.com/en/repositories/releasing-projects-on-github/managing-releases-in-a-repository)

## Réduction des tokens et score d’efficacité

Le benchmark compare, sur **trois scénarios synthétiques**, un contexte qui charge les **12 capsules L3 actives** et un contexte qui récupère les **3 capsules utiles** à chaque scénario. Les deux variantes utilisent le même L0, le même L1 de mission et un budget identique de 1 500 tokens estimés. Le compteur OG estime les tokens à partir de la longueur du texte.

| Scénario | Chargement large | Recherche ciblée |
| --- | ---: | ---: |
| Livraison | 1 016 | 414 |
| Maintenance | 1 016 | 415 |
| Adoption | 1 016 | 412 |

**Réduction moyenne estimée de 59,3 %** sur le contexte assemblé. Formule `100 × (1 − contexte ciblé / contexte large)`.

**Score d’efficacité du contexte de 77,5 % à 100 %** sur ces trois cas. Le score sur 100 attribue 40 points à la couverture des capsules utiles, 30 à la précision de la sélection L3, 20 au respect du budget et 10 au maintien de L0/L1 avec exclusion des éléments conflictuels ou hors mission. Le score décrit les informations fournies à l’agent dans ce benchmark. Les clés utiles sont connues à l’avance.

Reproduire la mesure depuis le dépôt avec `node benchmarks/context.mjs`. Pour estimer un gain en mission réelle, faire exécuter les mêmes tâches avec le même modèle et les mêmes outils, avec et sans OG, en partant de conversations neuves. Comparer les tokens d’entrée et le total consommé, puis évaluer les livrables à l’aveugle selon un barème fixé à l’avance. Par exemple, attribuer 40 points au résultat métier, 25 aux validations, 20 à l’intégrité des données et 15 à la traçabilité. Publier les scores des deux variantes avec la taille de l’échantillon et les éventuels échecs.
