# Suivi du chantier

Statuts : `à faire`, `en cours`, `à contrôler`, `fait`.

| Tâche | Branche | Responsable | Dépend de | Statut |
|---|---|---|---|---|
| Fondation (schéma, permissions, menu, deps, Docker) | feature/foundation | team leader | – | fait |
| Design system + menu | feature/ui-shell-i18n | ux-ui-designer | fondation | fait |
| Shell : i18n, menu, en-tête, login, dashboard | feature/ui-shell-i18n | dev-frontend | design | fait |
| T2 Paramètres, séquences, audit, PDF | feature/admin-settings | dev-backend + dev-frontend | fondation | fait (fusionné) |
| T3 Produits (xlsx, prix d'achat, marge, prix en masse) | feature/inventory-products-xlsx | dev-backend + dev-frontend | fondation | fait (fusionné) |
| T4 Catégories, unités, entrepôts | feature/inventory-reference | dev-backend + dev-frontend | fondation | fait (fusionné) |
| T1 Utilisateurs et rôles | feature/admin-users-roles | dev-backend + dev-frontend | fondation | fait (fusionné) |
| T5 Moteur de stock | feature/inventory-stock-engine | dev-backend + dev-frontend | vague 1 | en cours |
| T6 Fournisseurs et BC | feature/purchasing-orders | dev-backend + dev-frontend | vague 1 | en cours |
| T8 Clients, devis, commandes | feature/sales-orders | dev-backend + dev-frontend | vague 1 | en cours |
| T7 Réceptions et factures fournisseurs | feature/purchasing-receipts-bills | dev-backend + dev-frontend | T5, T6 | à faire |
| T10 Factures clients et avoirs | feature/invoicing-invoices | dev-backend + dev-frontend | T8 | à faire |
| T9 Livraisons et retours | feature/sales-deliveries-returns | dev-backend + dev-frontend | T5, T8, T10 | à faire |
| T11 Paiements, relevés, balance âgée | feature/invoicing-payments | dev-backend + dev-frontend | T7, T10 | à faire |
| T12 Tableau de bord et rapports | feature/dashboard-reports | dev-backend + dev-frontend | T10 | à faire |
| QA par vague | – | qa | chaque vague | à faire |
| Run Docker + captures | – | team leader / qa | tout | à faire |

## Points ouverts consignés
- T2 : la base partagée contient des données d'essai (société modifiée, logo, TVA 19 % par défaut, taux « VAT 9% T2 »).
- T2 : l'aperçu PDF contourne `api()` via `refreshSession()` ; à factoriser en helper `apiBlob` dans `lib/api.ts`.
- UI : `ui/tabs.tsx` affiche une barre de défilement verticale parasite.
- Web : pas de tests automatisés (vérifications Playwright manuelles par les agents).
- T3 : données d'essai en base (produits T3-UI-687526, T3X-49054 ; prix BEV-004 passé à 3,30). Erreurs 400 de l'API (dont erreurs par ligne d'import) non traduites. Champ fournisseur préféré masqué tant que /purchasing/suppliers répond 501 : à réactiver après T6.
- T1 : grille de permissions vérifiée en anglais seulement ; comptes de test désactivés qa.t1@test.local et qa.magasin@test.local ; noms des rôles par défaut non traduits (données en base).
- T4 : écrans fusionnés, vérification Playwright de l'agent interrompue par la limite d'usage (à couvrir par la QA).
- Outillage : navigateur Playwright partagé entre agents (cookie de langue), vérifications à sérialiser.
