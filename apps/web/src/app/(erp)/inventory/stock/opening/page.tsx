'use client';

import { useRef, useState } from 'react';
import clsx from 'clsx';
import { ArrowLeft, FileSpreadsheet, FileUp, Upload } from 'lucide-react';
import type { StockOpeningReport, StockOpeningRow } from '@erp/shared';
import {
  Alert,
  Button,
  Card,
  CardBody,
  CardHeader,
  Checkbox,
  ConfirmDialog,
  DataTable,
  PageHeader,
  Spinner,
  StatusBadge,
  useToast,
  type DataTableColumn,
} from '@/components/ui';
import { useFormat, useT } from '@/i18n';
import { api, apiDownload } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useStockErrorText } from '@/components/stock/stock-ui';

const MAX_MB = 10;

export default function OpeningStockPage() {
  const t = useT('stock');
  const tc = useT('common');
  const f = useFormat();
  const toast = useToast();
  const errorText = useStockErrorText();
  const { can } = useAuth();
  const canSeeCost = can('inventory.cost.view');
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [report, setReport] = useState<StockOpeningReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<'preview' | 'import' | 'template' | null>(null);
  const [onlyErrors, setOnlyErrors] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [dragging, setDragging] = useState(false);

  async function send(fl: File, dryRun: boolean) {
    setError(null);
    setBusy(dryRun ? 'preview' : 'import');
    try {
      const body = new FormData();
      body.append('file', fl);
      const res = await api<StockOpeningReport>(`/inventory/stock/opening-balances?dryRun=${dryRun}`, {
        method: 'POST',
        body,
      });
      setReport(res);
      if (!dryRun) toast.success(t('opening.done', { reference: res.reference ?? '' }));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(null);
      setConfirming(false);
    }
  }

  function choose(fl: File | undefined) {
    if (!fl) return;
    setReport(null);
    setError(null);
    if (!/\.xlsx$/i.test(fl.name)) {
      setFile(null);
      setError(t('opening.wrongType'));
      return;
    }
    if (fl.size > MAX_MB * 1024 * 1024) {
      setFile(null);
      setError(t('opening.tooBig', { max: MAX_MB }));
      return;
    }
    setFile(fl);
    void send(fl, true);
  }

  async function downloadTemplate() {
    setBusy('template');
    try {
      await apiDownload('/inventory/stock/opening-balances/template', 'opening-stock-template.xlsx');
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setBusy(null);
    }
  }

  function reset() {
    setFile(null);
    setReport(null);
    setError(null);
    if (inputRef.current) inputRef.current.value = '';
  }

  const header = (
    <PageHeader
      module="inventory"
      breadcrumbs={[{ label: t('levels.title'), href: '/inventory/stock' }, { label: t('opening.title') }]}
      title={t('opening.title')}
      subtitle={t('opening.subtitle')}
      actions={
        <Button variant="secondary" icon={ArrowLeft} iconClassName="rtl:rotate-180" href="/inventory/stock">
          {t('opening.back')}
        </Button>
      }
    />
  );

  if (!can('inventory.stock.adjust')) {
    return (
      <div className="mx-auto max-w-5xl space-y-6">
        {header}
        <Alert tone="error">{tc('errors.forbidden')}</Alert>
      </div>
    );
  }

  const rows = report?.rows.filter((r) => !onlyErrors || r.status === 'error') ?? [];
  const columns: DataTableColumn<StockOpeningRow>[] = [
    { key: 'line', header: t('opening.line'), align: 'end', width: '4rem', cell: (r) => <span className="tabular-nums">{r.line}</span> },
    {
      key: 'status',
      header: t('opening.status'),
      cell: (r) => (
        <StatusBadge
          status={r.status}
          tone={r.status === 'valid' ? 'success' : 'danger'}
          label={r.status === 'valid' ? t('opening.valid') : t('opening.error')}
        />
      ),
    },
    {
      key: 'product',
      header: t('fields.product'),
      cell: (r) => (
        <div className="min-w-0">
          <div className="truncate font-medium text-slate-900">{r.productName ?? '—'}</div>
          <div dir="ltr" className="text-start font-mono text-xs text-slate-500">{r.sku || '—'}</div>
        </div>
      ),
    },
    { key: 'warehouse', header: t('fields.warehouse'), cell: (r) => <span dir="ltr">{r.warehouseCode ?? '—'}</span> },
    { key: 'qty', header: t('fields.quantity'), align: 'end', cell: (r) => <span className="tabular-nums">{f.qty(r.quantity)}</span> },
    ...(canSeeCost
      ? ([
          {
            key: 'cost',
            header: t('fields.unitCost'),
            align: 'end',
            cell: (r) => <span className="tabular-nums">{f.money(r.unitCost)}</span>,
          },
        ] satisfies DataTableColumn<StockOpeningRow>[])
      : []),
    {
      key: 'errors',
      header: t('opening.errors'),
      cell: (r) =>
        r.errors.length ? (
          <ul className="space-y-0.5 text-xs text-red-700">
            {r.errors.map((e) => (
              <li key={e}>{e}</li>
            ))}
          </ul>
        ) : (
          '—'
        ),
    },
  ];

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      {header}

      <Card>
        <CardHeader
          title={t('opening.template')}
          actions={
            <Button variant="secondary" icon={FileSpreadsheet} loading={busy === 'template'} onClick={downloadTemplate}>
              {tc('actions.download')}
            </Button>
          }
        />
        <CardBody className="space-y-2 text-sm text-slate-600">
          <p>{t('opening.templateHint')}</p>
          {!canSeeCost && <p>{t('opening.noCostHint')}</p>}
          <p>{t('opening.firstMoveRule')}</p>
        </CardBody>
      </Card>

      {(!report || report.dryRun) && (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            choose(e.dataTransfer.files[0]);
          }}
          className={clsx(
            'flex flex-col items-center gap-3 rounded-xl border-2 border-dashed px-6 py-10 text-center transition',
            dragging ? 'border-primary bg-blue-50' : 'border-slate-300 bg-white',
          )}
        >
          <FileUp aria-hidden className="size-8 text-mod-inventory-strong" />
          <input
            ref={inputRef}
            type="file"
            accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            className="sr-only"
            id="opening-file"
            onChange={(e) => choose(e.target.files?.[0])}
          />
          <label
            htmlFor="opening-file"
            className="inline-flex h-11 cursor-pointer items-center gap-2 rounded-lg bg-primary px-4 text-sm font-medium text-white hover:bg-primary-hover focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-focus pointer-fine:h-10"
          >
            <Upload aria-hidden className="size-4" />
            {t('opening.choose')}
          </label>
          <p className="text-sm text-slate-500">{t('opening.drop')}</p>
          {file && (
            <p dir="ltr" className="text-sm font-medium text-slate-700">
              {file.name}
            </p>
          )}
        </div>
      )}

      {busy === 'preview' && <Spinner label={t('opening.previewing')} />}
      {error && <Alert tone="error">{error}</Alert>}

      {report && (
        <>
          {report.dryRun ? (
            <Alert tone={report.totals.error ? 'warning' : 'info'}>
              {t('opening.summary', { valid: report.totals.valid, error: report.totals.error })}
            </Alert>
          ) : (
            <Alert
              tone="success"
              title={t('opening.done', { reference: report.reference ?? '' })}
              action={
                <Button variant="secondary" size="sm" onClick={reset}>
                  {t('opening.another')}
                </Button>
              }
            >
              {t('opening.summary', { valid: report.totals.valid, error: report.totals.error })}
            </Alert>
          )}

          <Card>
            <CardHeader
              title={t('lines.title')}
              actions={
                <Checkbox
                  label={t('opening.onlyErrors')}
                  checked={onlyErrors}
                  onChange={(e) => setOnlyErrors(e.target.checked)}
                />
              }
            />
            <DataTable columns={columns} rows={rows} rowKey={(r) => String(r.line)} caption={t('opening.title')} />
            {report.dryRun && (
              <div className="sticky bottom-0 flex justify-end gap-2 rounded-b-xl border-t border-slate-100 bg-white/95 px-4 py-3 backdrop-blur">
                <Button variant="secondary" onClick={reset}>
                  {tc('actions.cancel')}
                </Button>
                <Button
                  disabled={!report.totals.valid || busy !== null}
                  loading={busy === 'import'}
                  onClick={() => setConfirming(true)}
                >
                  {t('opening.confirm', { count: report.totals.valid })}
                </Button>
              </div>
            )}
          </Card>
        </>
      )}

      <ConfirmDialog
        open={confirming}
        onClose={() => setConfirming(false)}
        onConfirm={() => file && send(file, false)}
        loading={busy === 'import'}
        title={t('opening.confirmTitle')}
        message={t('opening.confirmBody', { count: report?.totals.valid ?? 0 })}
        confirmLabel={t('opening.confirm', { count: report?.totals.valid ?? 0 })}
      />
    </div>
  );
}
