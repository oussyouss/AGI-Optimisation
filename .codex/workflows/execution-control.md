# Garde locale d’exécution

Cette garde coopérative est obligatoire pour les mutations A1, A2 et A3 réalisées via le workflow projet. Elle ne remplace pas le sandbox du système d’exploitation.

1. OG crée un reçu `authorized` conforme à `.codex/schemas/execution-receipt.schema.json`, avec mission, opération atomique, chemins prévus, empreinte d’entrée, périmètre et rollback.
2. Avant toute mutation, valider le reçu avec `node scripts/agents-authorize.mjs --receipt <fichier> --phase authorized --target <chemin>`. Répéter `--target` pour transmettre tous les chemins prévus dans le même appel.
3. Après mutation et validation, compléter le même reçu en phase `completed` avec les chemins réellement touchés, l’empreinte de résultat et un validateur `pass`.
4. Lancer à nouveau la commande avec `--phase completed` et les chemins réellement touchés, puis stocker le reçu terminé sous `.codex/execution-receipts/<mission-id>.json`.

La garde refuse une opération inconnue, A0, un niveau incompatible, un chemin hors périmètre, une liste de chemins différente du reçu, une sauvegarde absente en A2 ou une approbation absente en A3.
