/**
 * ERP UI kit (design: docs/design.md §4). Every page uses these components; no
 * hard-coded text (labels come from useT), logical classes only (ms/me/ps/pe/start/end).
 *
 * Button        variant 'primary'|'secondary'|'ghost'|'danger', size 'sm'|'md'|'lg'|'icon',
 *               icon (LucideIcon, start side), iconClassName ('rtl:rotate-180'), loading, href (→ Link).
 *               size="icon" requires aria-label. buttonClasses(variant, size) for custom elements.
 * Field         label, hint, error, required, hideLabel, id — wraps ONE control and wires
 *               htmlFor / aria-describedby / aria-invalid / required.
 * Input         native input props + invalid, numeric (text-end tabular-nums, decimal keypad).
 * Select        native select props + invalid (chevron on the end side). Textarea, Checkbox (label).
 * Card          + CardHeader (title, description, actions), CardBody, CardFooter.
 * PageHeader    module, title, subtitle, breadcrumbs: {label, href?, ltr?}[], actions, status, titleLtr.
 *               Breadcrumbs (items, module) on its own: Home › Module › … (last = current page).
 * DataTable<T>  columns: {key, header, cell(row), sortable?, align?: 'start'|'end', width?, className?}[],
 *               rows, rowKey, loading (skeleton), sort {key, dir}, onSortChange, empty, onRowClick, caption.
 * Pagination    page (1-based), pageSize, total, onPageChange, onPageSizeChange?, pageSizes.
 * StatusBadge   status (draft, confirmed, partially_paid… or API enum), tone?, label? — text from common.status.
 * Modal         open, onClose, title, description, children, footer, size 'sm'|'lg'|'2xl', loading.
 * ConfirmDialog open, onClose, onConfirm, title, message, confirmLabel, danger, loading.
 * Tabs          items: {key, label, count?, disabled?}[], value, onChange, label, children (active panel).
 * EmptyState    icon, module, title, description, action.
 * Alert         tone 'info'|'success'|'warning'|'error', title, children, action.
 * useToast()    toast.success(title, desc?) / toast.error(title, desc?) / toast.show({tone, title, duration}).
 * KpiCard       module, label, value, icon, delta (%), hint, href, loading, alert, muted.
 * Tooltip       content, children (one element), delay, disabled — portal, end side, hover + focus.
 * Menu          label, buttonContent, buttonClassName, panelClassName, align; MenuItem (onSelect | href,
 *               icon, checked → menuitemradio, danger, lang), MenuSeparator, MenuHeader.
 * LanguageSwitcher  compact? — EN / FR / ع.
 * Skeleton (className), Spinner (label).
 */
export { Alert, type AlertTone } from './alert';
export { Button, buttonClasses, type ButtonProps, type ButtonSize, type ButtonVariant } from './button';
export { Card, CardBody, CardFooter, CardHeader } from './card';
export {
  DataTable,
  type DataTableColumn,
  type DataTableProps,
  type SortState,
} from './data-table';
export { EmptyState } from './empty-state';
export {
  Checkbox,
  Field,
  Input,
  Select,
  Textarea,
  type CheckboxProps,
  type FieldProps,
  type InputProps,
  type SelectProps,
  type TextareaProps,
} from './field';
export { KpiCard, type KpiCardProps } from './kpi-card';
export { LanguageSwitcher } from './language-switcher';
export { Menu, MenuHeader, MenuItem, MenuSeparator } from './menu';
export { ConfirmDialog, Modal, type ModalProps } from './modal';
export { Breadcrumbs, PageHeader, type BreadcrumbItem, type PageHeaderProps } from './page-header';
export { Pagination, type PaginationProps } from './pagination';
export { Skeleton, Spinner } from './skeleton';
export { STATUS_TONES, StatusBadge, type BadgeTone } from './status-badge';
export { Tabs, type TabItem } from './tabs';
export { ToastProvider, useToast, type ToastOptions } from './toast';
export { Tooltip } from './tooltip';
export { focusRing } from './utils';
