# Télémétrie OG

`mission-events.jsonl` est un journal local append-only. Chaque ligne est un objet JSON décrivant une mission terminée : `mission_id`, `route`, `model`, tokens, coût éventuel, validation, reprises et date. Les événements mémoire peuvent ajouter `memory_context_tokens`, `memory_retrieved`, `memory_promotions`, `memory_conflicts` et `memory_rejections`.

Exécuter `npm run telemetry:summary` pour agréger les lignes valides. Les mesures servent à comparer des missions équivalentes ; elles ne changent jamais automatiquement les agents, le graphe, les budgets ou les modèles.
