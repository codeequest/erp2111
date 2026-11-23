# Design – shell ERP, menu et design system

Public : personnel de boutique / dépôt / comptabilité, sur PC (usage principal) et tablette / téléphone (inventaire, réception).
Parcours type : connexion → tableau de bord → menu de gauche → liste (filtrer, trier) → fiche / document → action (créer, confirmer, valider, payer).
Action attendue par page : **liste** = trouver ou créer (bouton primaire en haut à droite du PageHeader) ; **fiche** = faire avancer le statut (action primaire unique) ; **tableau de bord** = repérer une anomalie (KPI → lien vers la liste filtrée).

Règles d'intégration : tout composant vit dans `apps/web/src/components/ui/`, aucun texte en dur (`useT('common')` pour les libellés du design system), classes logiques uniquement (`ms/me/ps/pe/start/end`, `text-start/end`, `border-s/e`, `rounded-s/e`). Jamais `left/right/ml/mr/pl/pr/text-left/text-right`.

## 1. Tokens (`app/globals.css`, bloc `@theme`)

```css
--font-sans: 'Segoe UI', system-ui, -apple-system, 'Noto Sans', 'Noto Sans Arabic', 'Geeza Pro', Tahoma, Arial, sans-serif;
--color-primary: #2563eb;  --color-primary-hover: #1d4ed8;   /* blanc dessus : 5,2:1 / 6,7:1 */
--color-danger:  #dc2626;  --color-danger-hover:  #b91c1c;   /* blanc dessus : 4,8:1 / 6,5:1 */
--color-focus:   #2563eb;  /* anneau focus sur fond clair */  --color-focus-dark: #38bdf8; /* sur sidebar */
/* Modules : base (existant, fonds/barres), -strong (texte sur blanc, ≥ 4,5:1), -dark (icône/texte sur slate-900, ≥ 6:1) */
--color-mod-dashboard-strong:#be185d;  --color-mod-dashboard-dark:#f472b6;
--color-mod-inventory-strong:#047857;  --color-mod-inventory-dark:#34d399;
--color-mod-purchasing-strong:#b45309; --color-mod-purchasing-dark:#fbbf24;
--color-mod-sales-strong:#1d4ed8;      --color-mod-sales-dark:#60a5fa;
--color-mod-invoicing-strong:#6d28d9;  --color-mod-invoicing-dark:#a78bfa;
--color-mod-admin-strong:#334155;      --color-mod-admin-dark:#94a3b8;
```
- **Contraste** : `#059669` (inventory) et `#d97706` (purchasing) n'atteignent que 3,8:1 et 3,2:1 sur blanc : interdits pour le texte et comme fond de bouton à texte blanc. Les couleurs de base servent aux barres, pastilles, fonds `/10`, bordures ; le texte coloré utilise `-strong` ; la sidebar sombre utilise `-dark`. Le bouton primaire est **toujours** `bg-primary` (pas de bouton à la couleur du module).
- Texte : titres `text-slate-900`, corps `text-slate-700`, secondaire `text-slate-500` (4,8:1 sur blanc, 4,6:1 sur slate-50 : minimum autorisé). Fond de page `bg-slate-50`, surfaces `bg-white`, bordures `border-slate-200`, champs `border-slate-300`.
- Rayons : contrôles `rounded-lg`, cartes / modales `rounded-xl` / `rounded-2xl`, badges `rounded-full`.
- Ombres : carte `shadow-xs`, menus déroulants `shadow-lg`, modale `shadow-2xl`.
- Espacements : page `p-4 md:p-6 lg:p-8`, contenu `mx-auto max-w-screen-2xl`, sections `space-y-6`, carte `p-4 md:p-5`, grilles de formulaire `gap-4`.
- Focus (partout) : `focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus` ; jamais `outline-none` sans remplacement.
- **Cibles tactiles** : tout contrôle fait `h-11` (44 px) sur écran tactile ; il peut descendre à `h-9/h-10` seulement avec souris : `h-11 pointer-fine:h-10` (variantes Tailwind 4.1).
- Mouvement : `transition duration-150`, `motion-reduce:transition-none` sur sidebar, tiroir, modale.

### Arabe / RTL
- `<html lang dir>` posé par le shell. En `ar` : `:root:lang(ar){ --font-sans: 'Segoe UI', 'Noto Sans Arabic', 'Geeza Pro', Tahoma, system-ui, sans-serif }` (polices système, aucun téléchargement) et `body:lang(ar){ line-height: 1.7 }`.
- Pas de `uppercase` ni `tracking-wider` en arabe : écrire `uppercase tracking-wider rtl:normal-case rtl:tracking-normal`.
- Icônes directionnelles : `rtl:rotate-180` sur `ChevronLeft/Right`, `ArrowLeft/Right`, `LogOut`, `Undo2`, `PanelLeftClose/Open`, `ChevronsLeft/Right`. Pas sur les icônes symétriques (`ArrowLeftRight`, `Search`…).
- Nombres et montants : `tabular-nums`, alignés `text-end` ; chiffres latins conservés en arabe (`Intl.NumberFormat('ar', { numberingSystem: 'latn' })`) pour rester identiques aux PDF. Codes, références, e-mails : `dir="ltr"` sur la cellule ou le span.
- Animations de tiroir : `-translate-x-full rtl:translate-x-full`.

## 2. Menu de gauche (`components/sidebar.tsx`)

Fond `bg-slate-900`, `border-e border-slate-800`, texte `text-slate-300`, hauteur `h-dvh`, `flex flex-col`.
- **En-tête marque** (`h-16 px-4 flex items-center gap-3 border-b border-slate-800`) : tuile `size-9 rounded-lg bg-linear-to-br from-blue-500 to-violet-600 text-white font-bold grid place-items-center` + nom société `text-base font-semibold text-white truncate` (masqué en mode réduit).
- **Zone de navigation** : `flex-1 overflow-y-auto px-3 py-4 space-y-1`, `aria-label` traduit (« Menu principal »).
- **Groupe = un module** (les 6, y compris dashboard ; masqué si l'utilisateur n'a aucun item permis, items filtrés par `can(item.permission)`).
  - En-tête : `<button aria-expanded aria-controls>` `group flex w-full items-center gap-3 rounded-lg px-2 h-11 pointer-fine:h-10 text-sm font-semibold text-slate-200 hover:bg-white/5`.
    Tuile icône : `grid size-7 place-items-center rounded-md bg-mod-{m}/15 text-mod-{m}-dark` ; libellé `flex-1 text-start` ; chevron `ChevronDown size-4 text-slate-500 transition-transform` + fermé `-rotate-90 rtl:rotate-90`.
  - Liste : `ms-5 border-s border-slate-800 ps-2 py-1 space-y-0.5` (effet arbre). Animation d'ouverture : `grid grid-rows-[0fr]` → `grid-rows-[1fr]` avec `transition-[grid-template-rows]`.
  - Ouverture : le groupe de la page active s'ouvre automatiquement ; plusieurs groupes peuvent être ouverts ; état mémorisé.
- **Item** : `<Link aria-current={active ? 'page' : undefined}>` `relative flex items-center gap-3 rounded-lg px-2.5 h-11 pointer-fine:h-9 text-sm`.
  - Repos : `text-slate-300 hover:bg-white/5 hover:text-white`, icône `size-4 text-slate-500 group-hover:text-slate-300`.
  - **Actif** : `bg-white/10 font-medium text-white` + barre d'accent `before:absolute before:inset-y-1.5 before:start-0 before:w-1 before:rounded-e-full before:bg-mod-{m}-dark` + icône `text-mod-{m}-dark`. L'en-tête du groupe actif passe en `text-white`.
  - Focus : `focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus-dark`.
  - Actif = `pathname === href || pathname.startsWith(href + '/')` (même règle que `findNavItem`).
- **Pied** (`border-t border-slate-800 p-3`) : bouton réduire/étendre `PanelLeftClose` / `PanelLeftOpen` (`rtl:rotate-180`), `size-11 pointer-fine:size-9`, `aria-label` traduit, `aria-pressed={collapsed}` ; version `text-xs text-slate-500` à côté (masquée en mode réduit).

### Mode réduit (≥ lg seulement)
- Largeur `w-64` → `w-[4.5rem]`, `transition-[width] duration-200`. Contenu principal suit (flex).
- Les en-têtes de groupe disparaissent ; tous les items permis s'affichent en icônes seules `mx-auto grid size-11 pointer-fine:size-10 place-items-center rounded-lg`, même état actif (fond + barre start + icône colorée).
- Séparateur entre modules : `<li role="separator" class="mx-3 my-2 h-px bg-slate-800">` ; le premier item de chaque module porte une pastille `size-1.5 rounded-full bg-mod-{m}` en `absolute top-1.5 end-1.5`.
- **Infobulle** (`ui/tooltip.tsx`) au survol **et** au focus, rendue en `position: fixed` (portal) pour ne pas être coupée par l'`overflow` : à droite du lien en LTR, à gauche en RTL, centrée verticalement ; `rounded-md bg-slate-950 px-2 py-1 text-xs font-medium text-white shadow-lg`, délai 300 ms, Échap la ferme. Le lien garde `aria-label={label}`.
- **Mémorisation** : `localStorage['erp.sidebar.collapsed'] = '1'|'0'` et `localStorage['erp.sidebar.groups'] = JSON` des modules ouverts ; lus dans un `useEffect` (rendu initial = étendu, pas d'erreur d'hydratation), lectures/écritures dans `try/catch`.

### Tiroir mobile (< lg)
- Bouton `Menu` dans l'en-tête (`lg:hidden`, `size-11`, `aria-expanded`, `aria-controls="erp-drawer"`).
- Conteneur `fixed inset-0 z-40` ; voile `bg-slate-900/60 backdrop-blur-sm` (clic = fermer) ; panneau `role="dialog" aria-modal="true"` `absolute inset-y-0 start-0 w-72 max-w-[85vw] shadow-2xl transition-transform`, fermé : `-translate-x-full rtl:translate-x-full`.
- Toujours en mode étendu (la préférence « réduit » ne s'applique pas). Bouton `X` en haut côté end du panneau.
- Échap ferme ; clic sur un lien ferme ; focus placé sur le bouton fermer à l'ouverture, piégé dans le panneau, rendu au bouton `Menu` à la fermeture ; `inert` sur le reste de la page et `overflow-hidden` sur `body` pendant l'ouverture ; fermeture auto au changement de route.

### Icônes (lucide-react, `components/icons.tsx`)
Modules : dashboard `Gauge`, inventory `Boxes`, purchasing `ShoppingBag`, sales `Store`, invoicing `Banknote`, admin `ShieldCheck`.

| clé | icône | clé | icône | clé | icône |
|---|---|---|---|---|---|
| dashboard | `LayoutDashboard` | suppliers | `Building2` | invoices | `Receipt` |
| reports | `ChartColumn` | purchase-orders | `ClipboardList` | bills | `ReceiptText` |
| products | `Package` | suggested-orders | `PackagePlus` | payments | `Wallet` |
| categories | `FolderTree` | receipts | `PackageCheck` | statements | `FileStack` |
| units | `Ruler` | customers | `Users` | aging | `CalendarClock` |
| stock | `Layers` | quotations | `FileText` | users | `UserCog` |
| stock-ledger | `ScrollText` | sales-orders | `ShoppingCart` | roles | `KeyRound` |
| adjustments | `SlidersHorizontal` | deliveries | `Truck` | settings | `Settings` |
| transfers | `ArrowLeftRight` | returns | `Undo2` (rtl:rotate-180) | audit | `History` |
| warehouses | `Warehouse` | | | | |

`MODULE_COLORS` gagne deux entrées : `strong: 'text-mod-{m}-strong'`, `dark: 'text-mod-{m}-dark'` (+ `bar: 'before:bg-mod-{m}-dark'`) ; classes écrites en entier (pas de concaténation dynamique, sinon Tailwind ne les génère pas).

## 3. En-tête (`components/topbar.tsx`)

`sticky top-0 z-20 flex h-16 items-center gap-2 border-b border-slate-200 bg-white/90 px-4 backdrop-blur md:px-6`. Ordre (start → end) :
1. `Menu` (mobile). 2. **Recherche** : `relative hidden max-w-md flex-1 sm:block`, icône `Search absolute start-3 top-1/2 -translate-y-1/2 size-4 text-slate-400`, input `h-10 w-full rounded-lg border-slate-200 bg-slate-50 ps-9 pe-14 text-sm`, raccourci `<kbd>` « Ctrl K » `absolute end-2 … rounded border px-1.5 text-[11px] text-slate-500` ; sous `sm` : bouton icône `Search` qui déplie un champ pleine largeur sous l'en-tête. Tant que la recherche n'existe pas : `disabled` + placeholder « bientôt disponible » traduit.
3. `ms-auto` puis **Langue** (`ui/language-switcher.tsx`) : bouton `h-10 rounded-lg px-2.5 gap-1.5 text-sm text-slate-700 hover:bg-slate-100` avec `Languages size-4` + code `EN|FR|ع` (code masqué < sm). Menu `role="menu"` `absolute end-0 mt-2 w-44 rounded-xl border bg-white p-1 shadow-lg` ; options `role="menuitemradio" aria-checked` `h-11 pointer-fine:h-9 w-full rounded-lg px-3 text-start text-sm hover:bg-slate-100`, libellés natifs avec `lang` : « English », « Français », « عربي » ; coche `Check size-4 ms-auto text-primary` sur la langue active. Le choix change `lang/dir` sans recharger, mémorisé (cookie + localStorage).
4. **Notifications** `Bell` (bouton icône, `size-10`). 5. **Utilisateur** : bouton avatar `size-9 rounded-full bg-primary text-white text-sm font-semibold` + nom/rôles (`hidden md:block text-start`) ; menu déroulant : nom, e-mail, rôles, lien Paramètres (si permis), séparateur, « Se déconnecter » `text-red-700` avec `LogOut rtl:rotate-180`.
Tous les menus : Échap ferme et rend le focus au bouton, flèches haut/bas, clic extérieur ferme.

## 4. Composants (`components/ui/`)

**Button** (`button.tsx`) – `variant` × `size`, `loading` (spinner `Loader2 animate-spin`, `aria-busy`, désactivé), `icon` placé côté start, `asChild`/`href` pour liens.
- Base : `inline-flex items-center justify-center gap-2 rounded-lg font-medium transition disabled:cursor-not-allowed disabled:opacity-50` + focus commun.
- `primary` `bg-primary text-white shadow-xs hover:bg-primary-hover` · `secondary` `border border-slate-300 bg-white text-slate-700 hover:bg-slate-50` · `ghost` `text-slate-600 hover:bg-slate-100 hover:text-slate-900` · `danger` `bg-danger text-white hover:bg-danger-hover`.
- Tailles : `sm` `h-11 pointer-fine:h-8 px-3 text-xs` · `md` `h-11 pointer-fine:h-10 px-4 text-sm` · `lg` `h-12 px-5 text-base` · `icon` `size-11 pointer-fine:size-9` (avec `aria-label` obligatoire).

**Field / Input / Select / Textarea** (`field.tsx`, `input.tsx`) – `Field` reçoit `label`, `hint`, `error`, `required`, et relie `htmlFor`, `aria-describedby` (hint + erreur), `aria-invalid`.
- Label `mb-1.5 block text-sm font-medium text-slate-700`, astérisque `text-red-700 ms-0.5` + texte masqué « obligatoire ».
- Contrôle : `h-11 pointer-fine:h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 shadow-xs placeholder:text-slate-400 focus:border-primary focus:ring-3 focus:ring-primary/20 disabled:bg-slate-50 disabled:text-slate-500` ; Textarea `min-h-24 py-2` ; Select `appearance-none pe-9` + `ChevronDown absolute end-3`.
- Erreur : `border-red-600 focus:border-red-600 focus:ring-red-600/20`, message `mt-1.5 flex gap-1 text-xs text-red-700` avec `CircleAlert size-3.5` ; aide `mt-1.5 text-xs text-slate-500`.
- Champs numériques : `text-end tabular-nums`, `inputMode="decimal"`. Formulaires : `grid gap-4 sm:grid-cols-2`, pleine largeur `sm:col-span-2`.

**Card** (`card.tsx`) – `rounded-xl border border-slate-200 bg-white shadow-xs` ; `CardHeader` `flex items-center justify-between gap-3 border-b border-slate-100 px-4 py-3 md:px-5` (titre `text-sm font-semibold text-slate-900`) ; `CardBody` `p-4 md:p-5` ; `CardFooter` `border-t border-slate-100 px-4 py-3 bg-slate-50/60 rounded-b-xl`.

**PageHeader** (`page-header.tsx`) – props `module`, `title`, `subtitle?`, `breadcrumbs`, `actions?`, `status?`.
- Fil d'Ariane `nav aria-label` : `flex flex-wrap items-center gap-1 text-xs text-slate-500`, séparateur `ChevronRight size-3 rtl:rotate-180`, module en `text-mod-{m}-strong font-medium`, dernier élément `aria-current="page" truncate max-w-64`.
- Ligne titre : `mt-2 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between` ; titre `text-2xl font-semibold text-slate-900` (+ StatusBadge à côté sur une fiche) ; sous-titre `mt-1 text-sm text-slate-500` ; actions `flex flex-wrap gap-2` (une seule `primary`, en dernier côté end ; sur mobile `w-full` → boutons `flex-1`).
- Repère module : barre `h-1 w-10 rounded-full bg-mod-{m}` au-dessus du titre.

**DataTable** (`data-table.tsx`) – colonnes `{ key, header, cell, sortable?, align?: 'start'|'end', width? }`, `rows`, `loading`, `sort`, `onSortChange`, `empty`, `onRowClick?`.
- Conteneur dans une Card : `overflow-x-auto` (seul le tableau défile, jamais la page). `<table class="w-full text-sm">`.
- En-tête `bg-slate-50 text-xs font-semibold text-slate-600 uppercase tracking-wide rtl:normal-case rtl:tracking-normal`, cellules `h-10 px-4 text-start` (ou `text-end` pour les nombres), `sticky top-0`.
- Tri : l'en-tête est un `<button>` `inline-flex items-center gap-1 hover:text-slate-900`, icône `ArrowUp`/`ArrowDown` (active, `text-slate-900`) ou `ChevronsUpDown` (`text-slate-400`) ; `aria-sort` sur le `<th>`.
- Lignes `border-t border-slate-100 hover:bg-slate-50`, cellules `h-12 px-4` ; ligne cliquable : `cursor-pointer` + le lien principal de la ligne reste un vrai `<Link>` (accessible clavier).
- Chargement : 5 lignes squelette `h-4 rounded bg-slate-200 animate-pulse` + `aria-busy="true"` ; vide : `EmptyState` dans une cellule `colSpan` ; erreur : `Alert` au-dessus.

**Pagination** (`pagination.tsx`) – `flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between px-4 py-3 border-t text-sm text-slate-600` : « 1–25 sur 340 » (`tabular-nums`), sélecteur 25/50/100, boutons `secondary size=icon` `ChevronLeft`/`ChevronRight` (`rtl:rotate-180`), libellés `aria-label` « Page précédente / suivante », « Page 2 / 14 ».

**StatusBadge** (`status-badge.tsx`) – `inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset` + pastille `size-1.5 rounded-full`. Libellé via `t('status.<code>')`, jamais la couleur seule.

| ton | classes | statuts |
|---|---|---|
| neutral | `bg-slate-100 text-slate-700 ring-slate-200` (pastille slate-400) | draft, inactive |
| info | `bg-blue-50 text-blue-700 ring-blue-200` (blue-500) | confirmed, sent |
| warning | `bg-amber-50 text-amber-800 ring-amber-200` (amber-500) | partial, partially_paid, pending |
| success | `bg-emerald-50 text-emerald-700 ring-emerald-200` (emerald-500) | received, delivered, active |
| validated | `bg-violet-50 text-violet-700 ring-violet-200` (violet-500) | validated, posted |
| paid | `bg-emerald-700 text-white ring-emerald-700 font-semibold` (pastille blanche) | paid |
| danger | `bg-red-50 text-red-700 ring-red-200` (red-500) | cancelled, overdue, rejected |

Contrastes : `amber-700` sur `amber-50` ne fait que 4,4:1, d'où `amber-800` ; blanc sur `emerald-600` = 3,8:1, d'où `emerald-700` (5,5:1) pour `paid`.

**Modal** (`modal.tsx`) – `role="dialog" aria-modal aria-labelledby`, voile `fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm`, panneau `w-full max-w-{sm|lg|2xl} rounded-2xl bg-white shadow-2xl` centré (`grid place-items-center p-4`) ; mobile : `items-end` + `rounded-b-none` (feuille du bas). En-tête `px-5 pt-5` titre `text-lg font-semibold` + bouton `X` `absolute top-3 end-3` ; pied `flex justify-end gap-2 px-5 pb-5` (annuler `secondary`, action `primary`/`danger`). Échap et clic voile ferment (sauf `loading`), focus piégé, rendu à l'élément déclencheur. `ConfirmDialog` dérivé pour confirmer / valider / annuler un document (texte rappelant que l'action est irréversible).

**Tabs** (`tabs.tsx`) – `role="tablist"` `flex gap-1 border-b border-slate-200 overflow-x-auto` ; onglet `role="tab" aria-selected` `-mb-px h-11 px-3 text-sm font-medium border-b-2 border-transparent text-slate-500 hover:text-slate-800`, actif `border-primary text-primary` ; compteur `ms-1.5 rounded-full bg-slate-100 px-1.5 text-xs`. Flèches gauche/droite inversées en RTL, Home/End.

**EmptyState** (`empty-state.tsx`) – `flex flex-col items-center gap-3 px-6 py-12 text-center` : tuile `grid size-12 place-items-center rounded-full bg-mod-{m}/10 text-mod-{m}-strong` + icône du menu, titre `text-sm font-semibold text-slate-900`, texte `max-w-sm text-sm text-slate-500`, action `primary` optionnelle (si permis).

**Alert / Toast** (`alert.tsx`, `toast.tsx`) – Alert `flex gap-3 rounded-lg border px-4 py-3 text-sm` : info `border-blue-200 bg-blue-50 text-blue-800` `Info` · success `border-emerald-200 bg-emerald-50 text-emerald-800` `CircleCheck` · warning `border-amber-200 bg-amber-50 text-amber-900` `TriangleAlert` · error `border-red-200 bg-red-50 text-red-800` `CircleAlert` (`role="alert"`). Toast : `useToast()`, pile `fixed bottom-4 end-4 z-[60] flex w-[min(24rem,calc(100vw-2rem))] flex-col gap-2`, carte `rounded-xl bg-white shadow-lg ring-1 ring-slate-200 p-4` + barre `border-s-4` du ton ; succès 4 s, erreur reste jusqu'à fermeture ; `role="status"` (`alert` pour erreur), bouton fermer `size-11 pointer-fine:size-8`.

**KpiCard** (`kpi-card.tsx`) – Card `relative overflow-hidden p-5` + bande `absolute inset-x-0 top-0 h-1 bg-mod-{m}` ; ligne `flex items-start justify-between` : libellé `text-sm font-medium text-slate-500`, tuile icône `size-10 rounded-lg bg-mod-{m}/10 text-mod-{m}-strong` ; valeur `mt-3 text-2xl font-semibold text-slate-900 tabular-nums` ; variation `mt-1 text-xs font-medium` hausse `text-emerald-700` `TrendingUp`, baisse `text-red-700` `TrendingDown` (+ texte « vs mois dernier ») ; carte cliquable = `<Link>` `hover:shadow-md hover:ring-1 hover:ring-slate-300`. Squelette pendant le chargement. Grille : `grid gap-4 sm:grid-cols-2 xl:grid-cols-4`.

**LanguageSwitcher** – voir §3 ; variante `compact` (icône seule) pour la page de connexion, `absolute top-4 end-4`.

## 5. Gabarits de page (les 12 modules)

- **Liste** : PageHeader (actions : Exporter `secondary`, Importer `secondary`, Nouveau `primary` `Plus`) → barre de filtres Card `flex flex-col gap-3 p-4 md:flex-row md:items-end` (recherche `md:max-w-xs`, selects, case « stock bas », bouton Réinitialiser `ghost`) → Card DataTable + Pagination. Mobile : filtres repliables derrière un bouton `SlidersHorizontal` ; colonnes secondaires `hidden md:table-cell`.
- **Fiche / document** : PageHeader (titre = numéro de document `dir="ltr"`, StatusBadge, actions selon statut et permission) → Tabs (Détails, Lignes, Historique) → `grid gap-6 lg:grid-cols-3` : lignes du document `lg:col-span-2`, colonne latérale Card « Totaux » (HT, TVA, TTC `text-end tabular-nums`, total `text-lg font-semibold`) et Card « Informations ». Document validé : champs en lecture seule + Alert info « document validé, correction par avoir ».
- **Formulaire** : Card avec sections titrées `text-sm font-semibold`, pied collant `sticky bottom-0 border-t bg-white/95 backdrop-blur px-4 py-3 flex justify-end gap-2`.
- **Tableau de bord** : rangée KpiCard, puis `grid gap-6 lg:grid-cols-2` de Cards (graphiques, listes « à traiter »).

## 6. Points ouverts pour le Team Leader
- Pas de logo ni de charte fournie : tuile monogramme dégradé + nom société lu dans les paramètres (T admin/settings) ; à remplacer si un logo arrive.
- Chiffres latins en arabe : choix proposé (cohérence avec les PDF) ; à confirmer avec le client.
- Toutes les icônes citées existent dans lucide-react 0.577 (vérifié dans `lucide-react.d.ts`).
