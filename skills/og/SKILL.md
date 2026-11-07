---
name: og
description: Installe le socle OG dans un nouveau projet Codex, adopte un projet existant ou met à jour une installation OG avec sa mémoire L0/L1/L3. Utiliser aussi pour préparer ou réviser MISSION.md avec le responsable du projet.
---

# Utiliser le socle OG

Déterminer le chemin absolu du projet à partir du chat ou des indications de l’utilisateur. Employer la commande `og` installée ou `node <chemin-du-socle>/scripts/og.mjs` si le socle source est disponible. Le script de déploiement doit provenir de la version du socle à installer.

- **Nouveau projet**. Utiliser `og init` pour un dossier neuf ou vide. Si le dossier contient déjà des fichiers de projet, utiliser `og adopt`.
- **Projet existant**. Lire les instructions et les fichiers de synthèse pertinents pour préparer la mission. Conserver les instructions métier, les fichiers et l’avancement existants. Le plan d’adoption indique les collisions.
- **Projet déjà équipé**. Utiliser `og sync` lorsque `.codex/instance.json` identifie un espace OG. Lire l’aperçu des changements et signaler les conflits à résoudre. Les modifications métier se font directement dans `MISSION.md`.

## Préparer la mission dans Codex

Utiliser le `MISSION.md` fourni par le responsable ou celui qui existe déjà dans le projet. Si l’utilisateur souhaite construire le brief dans le chat, reprendre les éléments connus et poser ensemble les questions utiles encore ouvertes. Demander en priorité le résultat attendu, les livrables et critères de réussite, le périmètre et les contraintes, puis l’autonomie si elle doit être précisée. Pour une adoption, demander aussi où le travail en est et quel est le prochain jalon si les documents du projet ne le précisent pas.

Présenter le brief dans le chat afin que le responsable puisse le corriger, ou lui indiquer le `MISSION.md` local pour l’éditer directement. Utiliser un brouillon Markdown avec `--mission <chemin>` si le fichier doit être installé avec le socle. Le CLI conserve un `MISSION.md` déjà présent et demande de le modifier directement si un brief fourni est différent.

## Exécuter

Lancer d’abord `og <init|adopt|sync> --target <chemin> --dry-run` avec `--mission <brief.md>` si nécessaire. Présenter les changements pertinents et appliquer avec `--apply` si la demande autorise déjà l’installation ou la mise à jour. En cas de conflit, résoudre les fichiers signalés avec le responsable du projet, puis relancer l’aperçu. Après installation, indiquer le chemin de `MISSION.md` et ouvrir un nouveau chat dans le projet pour charger ses instructions OG.
