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
| T9 Livraisons et retours | feature/sales-deliveries-returns | dev-backend + dev-frontend | T5, T8, T10 | fait : fusionné (56965f0, 2eb1d4b), QA écran faite sur Docker le 2026-11-27 |
| T11 Paiements, relevés, balance âgée | feature/invoicing-payments | dev-backend + dev-frontend | T7, T10 | fait : fusionné (ddc236b), QA faite, correctifs QA fusionnés (d3bb637) |
| T12 Tableau de bord et rapports | feature/dashboard-reports | dev-backend + dev-frontend | T10 | fait : fusionné (6dc83e7), QA API + écran faites (2026-11-27) |
| QA par tâche | – | qa | chaque fusion | faite pour toutes les tâches |
| Run Docker + captures | – | team leader / qa | tout | fait : image reconstruite le 2026-11-27, 29 captures dans docs/captures/final/ |
| Correctifs finaux (paiements, onglets, titres) | fix/qa-final | team leader | tout | fusionné (3e9cac9) |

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
- T11 : données d'essai RCPT-2026-00002 (15,00) et RCPT-2026-00003 (5,00) pour T8-C1 (non supprimables). Pas de bouton « Enregistrer un paiement » sur les fiches facture (fichiers T10/achats). Paiement fournisseur et compte sans droit non vérifiés à l'écran par le dev.
- T11 QA (docs/captures/t11/, 19 PNG) : majeur dates impossibles -> 500 (corrigé dans d3bb637) ; mineurs : 2026-02-30 accepté, dateFrom > dateTo -> 200 vide, libellés PDF tronqués, xlsx arabe non RTL (corrigés dans d3bb637) ; date de paiement future acceptée (RCPT-2030-00001 créé, séquence 2030 ouverte) : règle à trancher par le client ; titre d'onglet « ERP » partout (shell). Données QA : client QA-T11-C1, fournisseur QA-T11-S1, INV-2026-00008..00011, BILL-2026-00003, RCPT-2026-00004..00012, PAY-2026-00002/00003, rôles « QA-T11 … », comptes qa-t11-lecture@erp.local / qa-t11-aucun@erp.local (QaT11pass!).
- T12 : rôle Admin complété par `pnpm run prisma:seed` (dashboard.reports.view) ; à relancer sur toute nouvelle base (Docker). Mineurs : « CA: » sans espace insécable en fr, espace vide sous le graphique du dashboard en grand écran.
- T9 : pas de brouillon (livraison/retour validés à l'enregistrement, conformément au contrat) ; pas de PDF de retour. Données d'essai : SO-2026-00005, DN-2026-00003..00005, RET-2026-00002..00004, INV-2026-00006, CN-2026-00003.
- Après chaque fusion touchant packages/shared : `pnpm --filter @erp/shared build` avant de lancer l'API.

## Décisions client (2026-11-27)
- Paiements : uniquement **espèces (sur place)** ou **virement bancaire** pour tout nouveau paiement. Les autres modes (chèque, carte, autre) restent lisibles sur les anciens enregistrements et dans le filtre de la liste, mais sont refusés à la création (400).
- Date de paiement future refusée (400), tolérance d'un jour sur l'UTC pour l'heure locale. Le formulaire bloque aussi la saisie (max = aujourd'hui).
- Bouton « Enregistrer un paiement » ajouté sur les factures clients et fournisseurs validées avec un reste dû : formulaire pré-rempli (partenaire, montant = reste dû, affectation sur la facture).
- Titre d'onglet = titre de la page (« INV-2026-00008 · ERP »). Barre de défilement parasite des onglets corrigée. « CA : » avec espace insécable en français.

## Contrôle final (2026-11-27, Docker 3000/4000)
- API : CHEQUE/CARD refusés (400), date future refusée (400), CASH et BANK_TRANSFER acceptés, filtre CHEQUE de la liste toujours valide.
- Écran : bouton « Enregistrer un paiement » sur INV-2026-00008 → formulaire pré-rempli (client QA-T11-C1, 108,89, affecté à la facture), seuls « Espèces (sur place) » et « Virement » proposés, date max = aujourd'hui.
- Tableau de bord, rapports, livraisons, retours, paiements : fr/ar × 1366/360 px, aucune erreur JS ni 5xx, aucun débordement horizontal, RTL correct.
- Titre d'onglet du tableau de bord ajouté après le contrôle (commit suivant, typecheck vert) : visible à la prochaine reconstruction Docker.
- Restent ouverts : données d'essai à nettoyer (accord client requis), tests automatisés web.

## Finitions (2026-11-27, après le contrôle)
- Erreurs de l'API traduites en fr/ar côté web (`apps/web/src/i18n/api-errors.ts`, hook `useApiText`) : phrases connues + modèles « <champ> must be … » ; message inconnu = texte générique + détail anglais.
- PDF en arabe : police Amiri (OFL, `apps/api/assets/fonts/`), mise en page miroir et ordre bidi mot par mot (`pdf-rtl.ts`), libellés arabes pour facture/avoir, devis/commande, bon de livraison, bon de commande, relevé. Vérifiés sur Docker (captures du rendu : facture, relevé, bon de livraison). Les PDF fr/en sont inchangés (Helvetica).
