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
| T5 Moteur de stock | feature/inventory-stock-engine | dev-backend + dev-frontend | vague 1 | fait (fusionné) |
| T6 Fournisseurs et BC | feature/purchasing-orders | dev-backend + dev-frontend | vague 1 | fait (fusionné) |
| T8 Clients, devis, commandes | feature/sales-orders | dev-backend + dev-frontend | vague 1 | fait (fusionné) |
| T7 Réceptions et factures fournisseurs | feature/purchasing-receipts-bills | dev-backend + dev-frontend | T5, T6 | fait (fusionné) |
| T10 Factures clients et avoirs | feature/invoicing-invoices | dev-backend + dev-frontend | T8 | fait (fusionné) |
| T9 Livraisons et retours | feature/sales-deliveries-returns | dev-backend + dev-frontend | T5, T8, T10 | en cours |
| T11 Paiements, relevés, balance âgée | feature/invoicing-payments | dev-backend + dev-frontend | T7, T10 | en cours |
| T12 Tableau de bord et rapports | feature/dashboard-reports | dev-backend + dev-frontend | T10 | en cours |
| QA par vague | – | qa | chaque vague | à faire |
| Run Docker + captures | – | team leader / qa | tout | à faire |

## Points ouverts consignés
- T2 : la base partagée contient des données d'essai (société modifiée, logo, TVA 19 % par défaut, taux « VAT 9% T2 »).
- T2 : l'aperçu PDF contourne `api()` via `refreshSession()` ; à factoriser en helper `apiBlob` dans `lib/api.ts`.
- UI : `ui/tabs.tsx` affiche une barre de défilement verticale parasite.
- Web : pas de tests automatisés (vérifications Playwright manuelles par les agents).
- T3 : données d'essai en base (produits T3-UI-687526, T3X-49054 ; prix BEV-004 passé à 3,30). Erreurs 400 de l'API (dont erreurs par ligne d'import) non traduites. Champ fournisseur préféré masqué tant que /purchasing/suppliers répond 501 : à réactiver après T6.
- T1 : grille de permissions vérifiée en anglais seulement ; comptes de test désactivés qa.t1@test.local et qa.magasin@test.local ; noms des rôles par défaut non traduits (données en base).
- T4 : écrans fusionnés et vérifiés (fr/ar, 320/360 px). Données d'essai en base : catégories « UI Alpha/Bravo/Charlie 9832 », unité UA241, entrepôt WT206.
- Serveurs de dev : 3 serveurs de l'agent T4 encore actifs (PID 12948, 12804, 7428), arrêt refusé par la règle d'autorisation : décision laissée au client. Mémoire limitée : un serveur de dev par agent, arrêté par lui.
- Outillage : navigateur Playwright partagé entre agents (cookie de langue), vérifications à sérialiser.
- T8 : PDF en anglais quand la langue est l'arabe (pas de police arabe dans pdfkit). Données d'essai : client T8-C1, SO-2026-00001/00002, QUO-2026-00003/00004. `sales.credit.override` existait déjà dans permissions.ts ; seul le rôle Admin l'a (choix volontaire : dépassement réservé au responsable).
- T5 : règle ajoutée et conservée : stock d'ouverture refusé si le produit a déjà des mouvements dans l'entrepôt. StockService n'écrit pas d'AuditLog (l'appelant le fait). Masquage des coûts sans `inventory.cost.view` à vérifier par la QA.
- T6 : quantité suggérée = minimum − stock − quantités déjà commandées sur BC ouverts (écart assumé, conservé). Dernier commit UI (078f44d) non revérifié à l'écran. Données d'essai : SUP-00001, MEDI, PO-2026-00001 à 00004.
- Tests : `sequence.service.spec.ts` (concurrence réelle) a échoué une fois de façon intermittente ; à surveiller.
- PDF : pas de police arabe dans PdfService (PDF en anglais/français quand l'interface est en arabe).
