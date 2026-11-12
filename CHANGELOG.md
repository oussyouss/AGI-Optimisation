# Historique des versions

## 0.3.2

- `og sync` limite les écritures à `gouvernance/`. `og cleanup` présente les doublons à la racine et les retire après approbation de l’empreinte, avec sauvegarde et reçu.
- Mise à jour de la mémoire L0 à L3 au fil de la mission, avec récupération ciblée des références L2 et génération du reçu d’exécution.
- Proposition d’équipes par OG, sélection des skills et délégation des mandats approuvés avec accès limité à la sous-tâche.

## 0.3.1

- Contrôle en lecture de la version du CLI et du skill à chaque `og init`, `og adopt` et `og sync`.
- Comparaison avec le skill livré localement lorsque le contrôle GitHub est indisponible.

## 0.3.0

- Installation, adoption et synchronisation dans `gouvernance/`, à côté du code métier placé dans `projet/`.
- Migration par copie des espaces OG historiques, avec conservation de la mission, de la mémoire et des reçus.
- Refus des cibles et liens qui redirigent une écriture vers le code métier.

## 0.2.1

- Guide de démarrage pour Codex, ChatGPT et les autres agents.
- Exemple reproductible de mesure de la sélection L0/L1/L3.
- Distribution aux testeurs via GitHub, avec un paquet CLI et un ZIP du skill.

## 0.2.0

- Installation locale avec `og init` et intégration à un projet avec `og adopt`.
- Mises à jour ciblées avec `og sync`, aperçu, détection des conflits et sauvegardes.
- Reprise des clones 0.1.0 et conservation de la mission, de la mémoire et de l’historique local.
