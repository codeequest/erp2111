'use client';

import { useEffect, useState } from 'react';
import { Download, Eye, FileText, RefreshCw } from 'lucide-react';
import { ApiRequestError, apiDownload, refreshSession } from '@/lib/api';
import { useT } from '@/i18n/provider';
import { Alert, Button, Card, CardBody, CardHeader, EmptyState, Spinner } from '@/components/ui';
import { useErrorText } from './shared';

const PATH = '/settings/pdf-preview';

/**
 * The access token lives only in lib/api memory; refreshSession() hands back a
 * fresh one so the PDF can be fetched as a blob and shown inline.
 */
async function fetchPreview(): Promise<Blob> {
  const session = await refreshSession();
  if (!session) throw new ApiRequestError(401, undefined);
  const res = await fetch(`/api/v1${PATH}`, {
    headers: { Authorization: `Bearer ${session.accessToken}` },
    credentials: 'include',
  });
  if (!res.ok) throw new ApiRequestError(res.status, await res.json().catch(() => undefined));
  return res.blob();
}

export function PdfTab() {
  const t = useT('settings');
  const errorText = useErrorText();
  const [url, setUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => () => {
    if (url) URL.revokeObjectURL(url);
  }, [url]);

  async function preview() {
    setLoading(true);
    setError(null);
    try {
      const blob = await fetchPreview();
      setUrl(URL.createObjectURL(blob));
    } catch (e) {
      setError(errorText(e, t('pdf.failed')));
    } finally {
      setLoading(false);
    }
  }

  async function download() {
    setDownloading(true);
    setError(null);
    try {
      await apiDownload(PATH, 'preview.pdf');
    } catch (e) {
      setError(errorText(e, t('pdf.failed')));
    } finally {
      setDownloading(false);
    }
  }

  return (
    <Card>
      <CardHeader
        title={t('pdf.title')}
        description={t('pdf.description')}
        actions={
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="secondary" icon={Download} loading={downloading} onClick={download}>
              {t('pdf.download')}
            </Button>
            <Button icon={url ? RefreshCw : Eye} loading={loading} onClick={preview}>
              {url ? t('pdf.refresh') : t('pdf.preview')}
            </Button>
          </div>
        }
      />
      <CardBody className="space-y-4">
        <Alert tone="info">{t('pdf.hint')}</Alert>
        {error && <Alert tone="error">{error}</Alert>}
        {url ? (
          <iframe
            src={url}
            title={t('pdf.frameTitle')}
            className="h-[70dvh] w-full rounded-lg border border-slate-200"
          />
        ) : loading ? (
          <div className="grid h-64 place-items-center">
            <Spinner label={t('common:labels.loading')} />
          </div>
        ) : (
          <EmptyState icon={FileText} module="admin" title={t('pdf.title')} description={t('pdf.placeholder')} />
        )}
      </CardBody>
    </Card>
  );
}
