---
name: og
description: Installe, adopte ou met à jour le socle OG et sa mémoire L0 à L3. Utiliser aussi pour préparer ou réviser MISSION.md avec le responsable du projet.
---

# Utiliser le socle OG

Déterminer le chemin absolu de la racine de l’espace. Elle contient `gouvernance/` pour OG et `projet/` pour le code. Passer cette racine à `--target`. Employer `og` ou `node <chemin-du-socle>/scripts/og.mjs` depuis la version du socle à installer. Pour l’installation et les mises à jour OG, limiter les écritures au dossier `gouvernance/`. Le responsable range lui-même son code dans `projet/`.

- **Nouveau projet**. Utiliser `og init` pour installer le socle dans `gouvernance/`. Le responsable crée `projet/` pour son code.
- **Projet existant**. Utiliser `og adopt` si le code est déjà dans `projet/`. Lire les documents utiles pour préparer la mission et préserver les fichiers métier. Si le code est à la racine, demander au responsable de le ranger lui-même.
- **Projet déjà équipé**. Utiliser `og sync` lorsque `gouvernance/.codex/instance.json` identifie un espace OG. Sur un ancien espace OG à la racine, `sync` copie son état dans `gouvernance/`. Lire l’aperçu et traiter les conflits. Pour travailler sur la mission depuis un chat ouvert à la racine, lire `gouvernance/AGENTS.md` puis les références qu’il indique, en résolvant ses chemins depuis `gouvernance/`.

## Préparer la mission dans Codex

Utiliser le brief fourni par le responsable ou `gouvernance/MISSION.md`. Si l’utilisateur souhaite construire le brief dans le chat, reprendre les éléments connus et poser ensemble les questions utiles encore ouvertes. Demander en priorité le résultat attendu, les livrables et critères de réussite, le périmètre et les contraintes, puis l’autonomie si elle doit être précisée. Pour une adoption, demander aussi où le travail en est et quel est le prochain jalon si les documents du projet ne le précisent pas.

Présenter le brief dans le chat afin que le responsable puisse le corriger, ou lui indiquer `gouvernance/MISSION.md` pour l’éditer directement. Utiliser un brief Markdown avec `--mission <chemin>` pour l’installer avec le socle. Conserver un brief existant et appliquer les corrections demandées dans `gouvernance/MISSION.md`.

## Exécuter

Relayer les avis du contrôle de version lorsqu’ils signalent un CLI plus récent, un écart dans le skill ou un accès GitHub indisponible. L’installation d’un nouveau paquet et le remplacement du skill utilisateur sont des opérations distinctes de la mise à jour de `gouvernance/`.

Lancer d’abord `og <init|adopt|sync> --target <racine> --dry-run` avec `--mission <brief.md>` si nécessaire. Présenter les changements pertinents et appliquer avec `--apply` si la demande autorise déjà l’installation ou la mise à jour. En cas de conflit, résoudre les fichiers signalés avec le responsable, puis relancer l’aperçu. Après installation, indiquer `gouvernance/MISSION.md`. Ouvrir un nouveau chat depuis `gouvernance/` pour charger automatiquement ses instructions OG, ou appeler `$og` depuis la racine de l’espace.

Après installation ou migration, utiliser `og cleanup --target <racine> --dry-run` pour préparer le nettoyage. Présenter les doublons, leurs copies conservées, les dossiers qui deviendraient vides, les divergences et les entrées restantes. Après accord explicite sur la liste, relancer `og cleanup --target <racine> --apply --approve-cleanup <cleanup.approval>`. Une nouvelle empreinte exige un nouvel accord. Le nettoyage sauvegarde les documents retirés sous `gouvernance/.og-backups/` et écrit un reçu.

Pendant la mission, appliquer les déclencheurs de contexte, de mémoire et de délégation définis dans `gouvernance/AGENTS.md`. OG sélectionne les skills et actualise le contexte de sa propre initiative.
