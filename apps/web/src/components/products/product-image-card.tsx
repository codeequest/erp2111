'use client';

import { useRef, useState } from 'react';
import clsx from 'clsx';
import { ImageIcon, Loader2, Trash2, Upload } from 'lucide-react';
import type { ProductDetail } from '@erp/shared';
import { Alert, Button, Card, CardBody, CardHeader, ConfirmDialog } from '@/components/ui';
import { useT } from '@/i18n';
import { api } from '@/lib/api';
import { useErrorText } from './ui';

const MAX_BYTES = 2 * 1024 * 1024;
const ACCEPT = 'image/jpeg,image/png,image/webp';

/** Product photo with upload / replace / remove. */
export function ProductImageCard({
  product,
  canWrite,
  onSaved,
}: {
  product: ProductDetail;
  canWrite: boolean;
  onSaved: (p: ProductDetail) => void;
}) {
  const t = useT('products');
  const tc = useT('common');
  const errorText = useErrorText();
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);

  async function upload(file: File | undefined) {
    if (!file) return;
    setError(null);
    if (!ACCEPT.split(',').includes(file.type)) return setError(t('image.wrongType'));
    if (file.size > MAX_BYTES) return setError(t('image.tooBig'));
    const body = new FormData();
    body.append('file', file);
    setBusy(true);
    try {
      onSaved(
        await api<ProductDetail>(`/inventory/products/${product.id}/image`, {
          method: 'POST',
          body,
        }),
      );
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    setBusy(true);
    setError(null);
    try {
      onSaved(
        await api<ProductDetail>(`/inventory/products/${product.id}/image`, { method: 'DELETE' }),
      );
      setConfirmRemove(false);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader title={t('image.title')} />
      <CardBody>
        <div
          className={clsx(
            'relative grid aspect-square w-full place-items-center overflow-hidden rounded-lg bg-slate-50',
            !product.imageUrl && 'border border-dashed border-slate-300',
          )}
        >
          {product.imageUrl ? (
            <img src={product.imageUrl} alt={product.name} className="size-full object-contain" />
          ) : (
            <div className="flex flex-col items-center text-slate-500">
              <ImageIcon aria-hidden className="size-8 text-slate-400" />
              <span className="mt-1 text-xs">{t('image.none')}</span>
            </div>
          )}
          {busy && (
            <div className="absolute inset-0 grid place-items-center bg-white/70">
              <Loader2 aria-hidden className="size-6 animate-spin text-slate-500" />
            </div>
          )}
        </div>

        {error && (
          <Alert tone="error" className="mt-3">
            {error}
          </Alert>
        )}

        {canWrite && (
          <div className="mt-3 flex flex-wrap gap-2">
            <input
              ref={inputRef}
              type="file"
              accept={ACCEPT}
              className="hidden"
              aria-label={t('image.upload')}
              onChange={(e) => {
                void upload(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
            <Button
              variant="secondary"
              size="sm"
              icon={Upload}
              onClick={() => inputRef.current?.click()}
              disabled={busy}
            >
              {product.imageUrl ? t('image.replace') : t('image.upload')}
            </Button>
            {product.imageUrl && (
              <Button
                variant="secondary"
                size="sm"
                icon={Trash2}
                onClick={() => setConfirmRemove(true)}
                disabled={busy}
              >
                {tc('actions.remove')}
              </Button>
            )}
            <p className="w-full text-xs text-slate-500">{t('image.hint')}</p>
          </div>
        )}
      </CardBody>
      <ConfirmDialog
        open={confirmRemove}
        onClose={() => setConfirmRemove(false)}
        onConfirm={remove}
        loading={busy}
        danger
        title={t('image.removeTitle')}
        confirmLabel={tc('actions.remove')}
      />
    </Card>
  );
}
