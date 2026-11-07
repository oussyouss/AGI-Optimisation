# Snapshots de rollback mémoire

Avant une écriture A1, `memory:apply` crée ici un snapshot des vues et du registre affectés. Le chemin est utilisé comme `rollback_ref` du reçu.
