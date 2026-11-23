# Règles communes aux agents (chantier ERP)

Lis d'abord `docs/brief.md` (dans ton worktree) : règles métier, contrats des services transverses, vagues.

## Environnement
- Bash : `export PATH="/c/Users/HASSEN-007/.erp-tools:$PATH"` avant toute commande `pnpm`. Chemins absolus (le cwd est réinitialisé entre deux appels).
- Tu travailles **uniquement** dans ton worktree `C:/Users/HASSEN-007/Documents/formation-claude/rep-wt/<nom>`, sur la branche déjà créée. Ne touche pas au dossier principal `REP application` ni aux autres worktrees.
- Base de données partagée : Docker `localhost:5432` (déjà migrée, ne lance **ni** `prisma migrate dev` **ni** `db:reset`). Pas de nouvelle migration, pas de nouvelle dépendance npm : demande au team leader (`SendMessage` à `main`/au lead) si c'est indispensable.
- Pour tester en vrai : API de ton worktree `cd apps/api && PORT=<port api> pnpm dev` (lance-le en arrière-plan, arrête-le à la fin), web `cd apps/web && API_URL=http://localhost:<port api> pnpm exec next dev --port <port web>`. Compte admin@erp.local / Admin123!. Les conteneurs Docker rep-web/rep-api (3000/4000) tournent une vieille version : ne t'en sers pas et ne les arrête pas.
- Fichiers partagés interdits sans accord : `schema.prisma`, migrations, `package.json`, `pnpm-lock.yaml`, `permissions.ts`, `roles.ts`, `navigation.ts`, `app.module.ts`, `packages/shared/src/index.ts`.

## Découpage backend / frontend
- Le backend et le frontend d'une même tâche partagent le worktree et la branche. Backend : `apps/api/**` + le fichier de contrat `packages/shared/src/<module>.ts` de la tâche. Frontend : `apps/web/**` sauf les fichiers d'autres tâches.
- Le backend écrit le contrat (types partagés + liste des endpoints) **en premier**, le commite, puis prévient le frontend par `SendMessage` (nom donné dans ta mission). Préfixe les noms exportés (ex. `PoListItem`) pour éviter les collisions entre modules.
- Commits : `git add <tes chemins seulement>` puis `git commit` ; si `index.lock` existe, réessaie quelques secondes plus tard. Messages clairs en anglais, terminés par la ligne :
  `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`
- Commite par étapes (checkpoints) pour ne rien perdre en cas d'interruption. **Jamais de `git push`, jamais de merge dans main** (le team leader fusionne).

## Qualité
- Avant de rendre : `pnpm typecheck` et `pnpm test` verts depuis la racine du worktree. Ajoute des tests Jest pour les règles métier (totaux, statuts, stock, numérotation).
- Chaque endpoint : `@RequirePermissions`, DTO class-validator, AuditLog sur création / modification / changement de statut, montants en Decimal (helpers `apps/api/src/common/document-totals.ts`).
- UI : composants de `apps/web/src/components/ui/` (créés par le shell), aucun texte en dur : tout passe par `useT()` avec ton espace de noms `apps/web/src/i18n/messages/<ns>.ts` (en, fr, ar complets). Classes logiques Tailwind (`ms/me/ps/pe/start/end`, `text-start`), vérifie l'arabe en RTL.
- Ne présente pas comme fait ce qui n'est pas vérifié. Ton rapport final (court) : ce qui marche, comment tu l'as vérifié, commits, ce qui reste.
