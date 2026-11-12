# Cycle de mission

`intake` → `scoped` → `delegated` (si utile) → `implemented` → `verified` → `learned` → `closed`.

- Créer un L1 pour toute mission multi-étapes, déléguée ou reprise sur plusieurs tours.
- A2 documente une sauvegarde, un contrôle d’intégrité et un rollback ; A3 reste bloquée jusqu’à confirmation explicite.
- Aucun état `closed` sans résultat de validation explicite.
- À la clôture, consigner coût observé ou estimé, résultat et leçon locale testable. Une leçon ne modifie jamais automatiquement le routage ou le graphe.
- Au démarrage, à la reprise et après un changement d’objectif, OG lance depuis `gouvernance/` `node scripts/memory-context.mjs --mission <id> --objective "<objectif>"`. Ajouter `--keys` ou `--tags` selon les indices de la mission. Le L2 fournit des références ciblées propres à la mission, et le L3 des entrées durables ciblées par clé ou tag.
- À un jalon vérifié, avant une reprise ou à la clôture, OG prépare un delta sourcé pour tout changement utile. Il consigne l’état en L1, indexe en L2 les références validées, et réserve L0 et L3 aux invariants et connaissances confirmés, durables et sans conflit. Une correction prouvée peut désigner l’entrée précédente avec `supersedes`. Les corrections aux sources L2 suivent leur propre périmètre d’autorité.
- Dans un espace installé, OG exécute `node scripts/memory-apply.mjs --proposal <fichier> --auto-receipt` dès que le delta est prêt et autorisé en A1. La commande valide le delta, sauvegarde, applique et enregistre le reçu. La mise à jour fait partie du travail courant. Un jalon sans changement utile ne produit aucun delta.
