# Deltas mémoire proposés

Chaque fichier JSON décrit une mise à jour atomique : une ou plusieurs mémoires, leurs preuves, leur confiance et leur destination. Il est validé avant toute écriture, puis archivé avec son reçu A1 dans `../updates/`.

Les items L0/L3 doivent être `confirmed`, `durable: true`, soutenus par une preuve `user-confirmed` ou `validator-pass`, et sans contradiction active.

Le bloc facultatif `telemetry` peut consigner `context_tokens` et `retrieved_items` observés pendant la mission ; il sert à mesurer, jamais à ajuster le routage automatiquement.
