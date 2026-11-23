# Suivi du chantier

Statuts : `à faire`, `en cours`, `à contrôler`, `fait`.

| Tâche | Branche | Responsable | Dépend de | Statut |
|---|---|---|---|---|
| Fondation (schéma, permissions, menu, deps, Docker) | feature/foundation | team leader | – | fait |
| Design system + menu | feature/ui-shell-i18n | ux-ui-designer | fondation | à faire |
| Shell : i18n, menu, en-tête, login, dashboard | feature/ui-shell-i18n | dev-frontend | design | à faire |
| T2 Paramètres, séquences, audit, PDF | feature/admin-settings | dev-backend + dev-frontend | fondation | à faire |
| T3 Produits (xlsx, prix d'achat, marge, prix en masse) | feature/inventory-products-xlsx | dev-backend + dev-frontend | fondation | à faire |
| T4 Catégories, unités, entrepôts | feature/inventory-reference | dev-backend + dev-frontend | fondation | à faire |
| T1 Utilisateurs et rôles | feature/admin-users-roles | dev-backend + dev-frontend | fondation | à faire |
| T5 Moteur de stock | feature/inventory-stock-engine | dev-backend + dev-frontend | vague 1 | à faire |
| T6 Fournisseurs et BC | feature/purchasing-orders | dev-backend + dev-frontend | vague 1 | à faire |
| T8 Clients, devis, commandes | feature/sales-orders | dev-backend + dev-frontend | vague 1 | à faire |
| T7 Réceptions et factures fournisseurs | feature/purchasing-receipts-bills | dev-backend + dev-frontend | T5, T6 | à faire |
| T10 Factures clients et avoirs | feature/invoicing-invoices | dev-backend + dev-frontend | T8 | à faire |
| T9 Livraisons et retours | feature/sales-deliveries-returns | dev-backend + dev-frontend | T5, T8, T10 | à faire |
| T11 Paiements, relevés, balance âgée | feature/invoicing-payments | dev-backend + dev-frontend | T7, T10 | à faire |
| T12 Tableau de bord et rapports | feature/dashboard-reports | dev-backend + dev-frontend | T10 | à faire |
| QA par vague | – | qa | chaque vague | à faire |
| Run Docker + captures | – | team leader / qa | tout | à faire |
