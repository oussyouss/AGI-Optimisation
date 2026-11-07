# Récupération de sous-graphe

1. Charger L0 et classifier l’intention avec `route-and-scope`.
2. Sélectionner au plus deux skills nécessaires et vérifier leur propriétaire, plafond d’autonomie et statut.
3. Ajouter au plus cinq opérations atomiques, profondeur deux, avec une unique récupération après échec si nécessaire.
4. Consigner dans L1 la route, les clés de récupération, l’autonomie, la validation et le budget de contexte.
5. Charger seulement les ressources L2/L3 nommées ; résumer leurs sorties dans L1.
6. Après validation, consigner coût, résultat et leçon. Toute évolution du graphe reste une proposition approuvée, jamais automatique.

Priorité : sécurité et autorisation utilisateur > autonomie > contrat métier > graphe > commodité de routage.
