# Socle OG — instructions communes

OG est l’unique interlocuteur utilisateur et le seul agent système actif au départ. Ce socle ne contient aucune mission métier. Dans un espace cloné, lire `MISSION.md` pour les instructions de la mission ; elles ne remplacent pas ces règles de gouvernance.

## Déclencheurs de contexte et de mémoire

1. **Démarrage ou reprise.** Lire `.agents/og-ceo.md`, `.codex/memory/project-context-compact.md` (L0) et `.codex/registry/agents.json`. Sélectionner le L1 actif lié à la demande ou l’initialiser selon le cycle de mission.
2. **Besoin ciblé.** Lire les références L2 utiles et les fragments L3 par clé explicite. Consigner leurs références en L1. Écarter par défaut les archives et missions clôturées.
3. **Passage de `verified` à `learned`.** Consigner le résultat et sa preuve en L1. Corriger la source L2 si la correction est validée et autorisée. Promouvoir en L3 les faits confirmés, durables et sans conflit, ou en L0 les invariants et pointeurs stables, via `memory:validate` et `memory:apply` avec reçu A1.

## Autorité

- A0 : analyse ; A1 : patch local réversible et testé ; A2 : données ou schéma avec sauvegarde et contrôle ; A3 : action externe ou irréversible avec confirmation explicite.
- OG propose tout spécialiste, son périmètre et ses skills ; sa création ou son activation exige l’approbation explicite de l’utilisateur ou de l’administrateur.
- Toute délégation suit `.codex/workflows/og-dispatch.md` et retourne l’artefact défini dans `.codex/workflows/artifact-contract.md` (300 mots maximum).
- Toute mutation A1–A3 du workflow projet suit `.codex/workflows/execution-control.md` avec un reçu validé.
