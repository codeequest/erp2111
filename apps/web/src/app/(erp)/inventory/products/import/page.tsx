'use client';

import { useRef, useState } from 'react';
import clsx from 'clsx';
import { ArrowLeft, CheckCircle2, FileSpreadsheet, FileText, FileUp, Upload } from 'lucide-react';
import {
  PRODUCT_CSV_COLUMNS,
  PRODUCT_XLSX_HEADERS,
  type ImportReport,
  type ImportRowAction,
} from '@erp/shared';
import {
  Alert,
  Button,
  Card,
  CardBody,
  CardHeader,
  Checkbox,
  ConfirmDialog,
  PageHeader,
  Spinner,
  StatusBadge,
  useToast,
  type BadgeTone,
} from '@/components/ui';
import { useFormat, useT } from '@/i18n';
import { api, apiDownload } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useErrorText } from '@/components/products/ui';

const MAX_MB = 10;
const ACCEPT =
  '.csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

const ACTION_TONE: Record<ImportRowAction, BadgeTone> = {
  create: 'success',
  update: 'info',
  unchanged: 'neutral',
  error: 'danger',
};

const CSV_TEMPLATE =
  PRODUCT_CSV_COLUMNS.join(',') +
  '\r\nSKU-0001,6190000000011,Olive oil 1L,Extra virgin,Food › Oils,PCS,VAT 19%,12.50,5,yes\r\n';

type Step = 1 | 2 | 3;

export default function ImportProductsPage() {
  const t = useT('products');
  const tc = useT('common');
  const f = useFormat();
  const toast = useToast();
  const errorText = useErrorText();
  const { can } = useAuth();
  const canSeeCost = can('inventory.cost.view');
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [report, setReport] = useState<ImportReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<'preview' | 'import' | 'template' | null>(null);
  const [onlyProblems, setOnlyProblems] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [dragging, setDragging] = useState(false);

  async function send(fl: File, dryRun: boolean) {
    setError(null);
    setBusy(dryRun ? 'preview' : 'import');
    try {
      const body = new FormData();
      body.append('file', fl);
      const res = await api<ImportReport>(`/inventory/products/import?dryRun=${dryRun}`, {
        method: 'POST',
        body,
      });
      setReport(res);
      if (!dryRun) {
        setOnlyProblems(false);
        toast.success(tc('toast.imported'));
      }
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
    if (!/\.(csv|xlsx)$/i.test(fl.name)) {
      setFile(null);
      setError(t('import.wrongType'));
      return;
    }
    if (fl.size > MAX_MB * 1024 * 1024) {
      setFile(null);
      setError(t('import.tooBig', { max: MAX_MB }));
      return;
    }
    setFile(fl);
    void send(fl, true);
  }

  async function downloadXlsxTemplate() {
    setBusy('template');
    try {
      await apiDownload('/inventory/products/import/template', 'products-import-template.xlsx');
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setBusy(null);
    }
  }

  function downloadCsvTemplate() {
    const url = URL.createObjectURL(new Blob(['﻿' + CSV_TEMPLATE], { type: 'text/csv' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'products-template.csv';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function reset() {
    setFile(null);
    setReport(null);
    setError(null);
  }

  const header = (
    <PageHeader
      module="inventory"
      breadcrumbs={[{ label: t('title'), href: '/inventory/products' }, { label: tc('actions.import') }]}
      title={t('import.title')}
      subtitle={t('import.subtitle')}
      actions={
        <Button variant="secondary" icon={ArrowLeft} iconClassName="rtl:rotate-180" href="/inventory/products">
          {t('import.back')}
        </Button>
      }
    />
  );

  if (!can('inventory.product.write')) {
    return (
      <div className="mx-auto max-w-5xl space-y-6">
        {header}
        <Alert tone="error">{tc('errors.forbidden')}</Alert>
      </div>
    );
  }

  const toWrite = report ? report.totals.create + report.totals.update : 0;
  const rows = report?.rows.filter((r) => !onlyProblems || r.action === 'error') ?? [];
  const step: Step = !report ? 1 : report.dryRun ? 2 : 3;
  const headerList = [
    ...PRODUCT_CSV_COLUMNS.map((c) => PRODUCT_XLSX_HEADERS[c]),
    ...(canSeeCost ? [PRODUCT_XLSX_HEADERS.purchase_price] : []),
  ];

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      {header}

      {/* Steps */}
      <ol className="grid grid-cols-3 gap-2 text-sm" aria-label={t('import.stepsLabel')}>
        {([1, 2, 3] as const).map((s) => (
          <li
            key={s}
            aria-current={step === s ? 'step' : undefined}
            className={clsx(
              'flex items-center gap-2 rounded-lg border px-3 py-2',
              step === s
                ? 'border-primary bg-blue-50 font-medium text-blue-800'
                : step > s
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                  : 'border-slate-200 bg-white text-slate-500',
            )}
          >
            <span
              className={clsx(
                'grid size-6 shrink-0 place-items-center rounded-full text-xs font-semibold',
                step === s ? 'bg-primary text-white' : step > s ? 'bg-emerald-700 text-white' : 'bg-slate-100',
              )}
            >
              {step > s ? <CheckCircle2 aria-hidden className="size-4" /> : s}
            </span>
            <span className="truncate">{t(`import.steps.s${s}`)}</span>
          </li>
        ))}
      </ol>

      {/* Step 1: choose a file */}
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
          'flex flex-col items-center rounded-xl border-2 border-dashed bg-white px-6 py-10 text-center transition',
          dragging ? 'border-primary bg-blue-50' : 'border-slate-300',
        )}
      >
        <FileUp aria-hidden className="size-8 text-slate-400" />
        <p className="mt-3 text-sm text-slate-700">
          {file ? (
            <>
              <span dir="ltr" className="font-medium">
                {file.name}
              </span>{' '}
              ({t('import.size', { kb: f.number(Math.ceil(file.size / 1024)) })})
            </>
          ) : (
            t('import.drop')
          )}
        </p>
        <p className="mt-1 text-xs text-slate-500">{t('import.formats', { max: MAX_MB })}</p>
        <input
          ref={inputRef}
          type="file"
          accept={ACCEPT}
          className="hidden"
          aria-label={t('import.choose')}
          onChange={(e) => {
            choose(e.target.files?.[0]);
            e.target.value = '';
          }}
        />
        <div className="mt-4 flex flex-wrap justify-center gap-2">
          <Button icon={Upload} onClick={() => inputRef.current?.click()} disabled={busy === 'import'}>
            {file ? t('import.chooseAnother') : t('import.choose')}
          </Button>
          <Button
            variant="secondary"
            icon={FileSpreadsheet}
            onClick={downloadXlsxTemplate}
            loading={busy === 'template'}
          >
            {t('import.templateXlsx')}
          </Button>
          <Button variant="secondary" icon={FileText} onClick={downloadCsvTemplate}>
            {t('import.templateCsv')}
          </Button>
        </div>
      </div>

      <details className="rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-600">
        <summary className="cursor-pointer rounded font-medium text-slate-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus">
          {t('import.howTitle')}
        </summary>
        <ul className="mt-3 list-disc space-y-1 ps-5">
          <li>
            {t('import.how.columns')}{' '}
            <code dir="ltr" className="text-xs">
              {headerList.join(', ')}
            </code>
          </li>
          <li>{t('import.how.sku')}</li>
          <li>{t('import.how.empty')}</li>
          <li>{t('import.how.categories')}</li>
          <li>{t('import.how.excel')}</li>
          {canSeeCost && <li>{t('import.how.purchase')}</li>}
          <li>{t('import.how.confirm')}</li>
        </ul>
      </details>

      {error && <Alert tone="error">{error}</Alert>}
      {busy === 'preview' && <Spinner label={t('import.checking')} className="py-4" />}
      {busy === 'preview' && (
        <p className="text-center text-sm text-slate-500" aria-hidden>
          {t('import.checking')}
        </p>
      )}

      {/* Step 2: preview, step 3: report */}
      {report && (
        <div className="space-y-4">
          {!report.dryRun && (
            <Alert
              tone="success"
              title={t('import.doneTitle')}
              action={
                <div className="flex flex-wrap gap-2">
                  <Button variant="secondary" size="sm" onClick={reset}>
                    {t('import.another')}
                  </Button>
                  <Button size="sm" href="/inventory/products">
                    {t('import.back')}
                  </Button>
                </div>
              }
            >
              {t('import.doneBody', {
                created: report.totals.create,
                updated: report.totals.update,
                skipped: report.totals.error,
              })}
            </Alert>
          )}

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {(['create', 'update', 'unchanged', 'error'] as const).map((a) => (
              <Card key={a} className="p-4">
                <p className="text-sm text-slate-500">
                  {t(`import.totals.${report.dryRun ? 'preview' : 'done'}.${a}`)}
                </p>
                <p
                  className={clsx(
                    'mt-1 text-2xl font-semibold tabular-nums',
                    a === 'error' && report.totals.error > 0 ? 'text-red-700' : 'text-slate-900',
                  )}
                >
                  {f.number(report.totals[a])}
                </p>
              </Card>
            ))}
          </div>

          {report.dryRun && (
            <Card>
              <CardBody className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-sm text-slate-700">
                  {toWrite === 0
                    ? t('import.nothing')
                    : t('import.ready', { count: toWrite }) +
                      (report.totals.error
                        ? ` ${t('import.willSkip', { count: report.totals.error })}`
                        : '')}
                </p>
                <Button
                  icon={CheckCircle2}
                  onClick={() => setConfirming(true)}
                  disabled={!file || toWrite === 0 || busy !== null}
                >
                  {t('import.confirm', { count: toWrite })}
                </Button>
              </CardBody>
            </Card>
          )}

          <Card className="overflow-hidden">
            <CardHeader
              title={t('import.rows')}
              description={t('import.format', { format: report.format.toUpperCase() })}
              actions={
                <Checkbox
                  label={t('import.onlyErrors')}
                  checked={onlyProblems}
                  onChange={(e) => setOnlyProblems(e.target.checked)}
                />
              }
            />
            <div className="max-h-[32rem] overflow-auto">
              <table className="w-full text-sm">
                <caption className="sr-only">{t('import.rows')}</caption>
                <thead className="sticky top-0 bg-slate-50 text-xs font-semibold tracking-wide text-slate-600 uppercase rtl:tracking-normal rtl:normal-case">
                  <tr>
                    <th scope="col" className="h-10 w-16 px-4 text-end">
                      {t('import.line')}
                    </th>
                    <th scope="col" className="h-10 px-4 text-start">
                      {t('fields.sku')}
                    </th>
                    <th scope="col" className="hidden h-10 px-4 text-start md:table-cell">
                      {t('fields.name')}
                    </th>
                    <th scope="col" className="h-10 px-4 text-start">
                      {t('import.result')}
                    </th>
                    <th scope="col" className="h-10 px-4 text-start">
                      {tc('actions.details')}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr
                      key={r.line}
                      className={clsx('border-t border-slate-100 align-top', r.action === 'error' && 'bg-red-50/40')}
                    >
                      <td className="px-4 py-2 text-end text-slate-500 tabular-nums">{r.line}</td>
                      <td dir="ltr" className="px-4 py-2 text-start font-mono text-xs">
                        {r.sku || '—'}
                      </td>
                      <td className="hidden px-4 py-2 text-slate-700 md:table-cell">{r.name ?? '—'}</td>
                      <td className="px-4 py-2">
                        <StatusBadge
                          status={r.action}
                          tone={ACTION_TONE[r.action]}
                          label={t(`import.actions.${r.action}`)}
                        />
                      </td>
                      <td className="px-4 py-2 text-slate-600">
                        {r.action === 'error' ? (
                          <ul className="space-y-0.5 text-red-700">
                            {r.errors.map((e) => (
                              <li key={e}>{e}</li>
                            ))}
                          </ul>
                        ) : r.changes.length ? (
                          `${t('import.changes')} ${r.changes
                            .map((c) => t.raw(`history.fields.${c}`, undefined, c))
                            .join(', ')}`
                        ) : (
                          '—'
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {rows.length === 0 && (
                <p className="px-4 py-8 text-center text-sm text-slate-500">
                  {onlyProblems ? t('import.noErrors') : tc('table.empty')}
                </p>
              )}
            </div>
          </Card>
        </div>
      )}

      <ConfirmDialog
        open={confirming}
        onClose={() => setConfirming(false)}
        onConfirm={() => file && send(file, false)}
        loading={busy === 'import'}
        title={t('import.confirmTitle', { count: toWrite })}
        message={
          <>
            <p>
              {t('import.confirmBody', {
                created: report?.totals.create ?? 0,
                updated: report?.totals.update ?? 0,
              })}
            </p>
            {!!report?.totals.error && (
              <p className="mt-2">{t('import.willSkip', { count: report.totals.error })}</p>
            )}
          </>
        }
        confirmLabel={t('import.confirm', { count: toWrite })}
      />
    </div>
  );
}
