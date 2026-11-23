# Brief – chantier ERP (menu, i18n, 12 tâches)

## Objectif
Rendre l'ERP utilisable de bout en bout : menu moderne, interface en anglais / français / arabe (RTL),
et les 12 tâches du document « ERP: task breakdown » (T1–T12).

## Stack et lancement
- Monorepo pnpm : `apps/web` (Next.js 15, React 19, Tailwind 4), `apps/api` (NestJS 11, Prisma 6, PostgreSQL 17), `packages/shared`.
- pnpm n'est pas dans le PATH : faire `export PATH="/c/Users/HASSEN-007/.erp-tools:$PATH"` (bash) avant `pnpm`.
- Docker : `docker compose up -d --build` (Dockerfile + docker-compose.override.yml). Web :3000, API :4000 (Swagger /api/docs), Adminer :8081.
- Base partagée : PostgreSQL Docker `localhost:5432` (erp/erp). Compte : admin@erp.local / Admin123!

## Règles non négociables
- Montants et quantités en `Decimal` (jamais Float). Calcul des totaux : `apps/api/src/common/document-totals.ts` (déjà fourni, testé).
- Le stock ne bouge que via `StockService.post()` (StockMove + StockBalance dans la même transaction).
- Documents validés / confirmés immuables : correction par avoir, retour ou annulation.
- `@RequirePermissions` sur chaque endpoint. Nouvelle permission : `permissions.ts` + `roles.ts` + seed (demander au team leader).
- AuditLog à chaque création, modification, changement de statut.
- DTO avec class-validator. Jamais de `.env` commité. **Pas de `git push`.**
- Pas de nouvelle dépendance npm ni de migration Prisma sans accord du team leader (le lockfile et le schéma sont partagés).

## Fondation déjà livrée (branche feature/foundation)
- Migration `foundation_erp_tasks` : `DocumentSequence.includeYear`, `Product.purchasePrice` / `preferredSupplierId`,
  `UnitConversion`, `Warehouse.isDefault` (un seul par index partiel), `unitCost` sur lignes de réception / commande client / livraison / facture,
  `InvoiceLine.unitFactor`, `salesOrderLineId`, `purchaseOrderLineId`, `CustomerReturnLine.taxRate` / `salesOrderLineId`.
- Permission `dashboard.reports.view`. Menu (`navigation.ts`) complété : reports, categories, units, stock-ledger, suggested-orders, statements, aging.
- Fichiers de contrat vides dans `packages/shared/src/` : admin, settings, reference, stock, purchasing, receiving, sales, deliveries, invoicing, payments, reports.
- Dépendances API : `exceljs`, `pdfkit`.

## Services transverses (contrats)
- T2 `SequenceService.next(type: DocumentType, tx: Prisma.TransactionClient, date?: Date): Promise<string>` (verrou `FOR UPDATE`, sans trou).
- T2 `AuditService.log(user, entity, action, before, after, opts?: { entityId?: string; tx?: Prisma.TransactionClient })`.
- T2 `PdfService` : `render(title, draw)` avec en-tête société, pied de page, numéros de page ; `businessDocument(spec)` pour BC / devis / facture / BL.
- T3 utilitaire Excel `apps/api/src/common/excel.ts` : lecture (lignes avec en-têtes) et écriture (feuilles, colonnes), envoi xlsx.
- T5 `StockService.post(moves, user, tx?)` : écrit les mouvements, met à jour les soldes, recalcule le coût moyen pondéré sur les entrées, contrôle le stock négatif.
Ces services sont `@Global()` ou exportés pour être injectables partout.

## i18n (web)
- Dictionnaires par espace de noms dans `apps/web/src/i18n/messages/<ns>.ts` (en, fr, ar dans le même fichier), un fichier par tâche.
- `useT()` / `useLocale()`, choix mémorisé (cookie + localStorage), `<html lang dir>` ; arabe en RTL, classes logiques Tailwind (`ms-`, `me-`, `ps-`, `pe-`, `start-`, `end-`).

## Vagues
0. Fondation (team leader), design system + menu (ux), shell i18n + menu + login + dashboard (frontend).
1. T2, T3, T4 (+ T1). 2. T5, T6, T8. 3. T7 et T10, puis T9. 4. T11. T12 à tout moment (après les données de vente).

## Critères d'acceptation
- Chaque module livré marche de bout en bout (API + écran), permissions respectées, traduit dans les 3 langues.
- `pnpm typecheck` et `pnpm test` verts sur main après chaque fusion.
- Run Docker final : /inventory/products chargé après connexion, captures en/fr/ar dans `docs/screenshots/`.
