'use client';

import { useEffect, useState } from 'react';
import { ADMIN_PASSWORD_MIN_LENGTH, type AdminUserListItem } from '@erp/shared';
import { api } from '@/lib/api';
import { useT } from '@/i18n/provider';
import { Alert, Button, Field, Input, Modal } from '@/components/ui';
import { useAdminErrorMessage } from './shared';

/** Sets a new password for a user (the API signs them out everywhere). */
export function ResetPasswordModal({
  user,
  onClose,
  onDone,
}: {
  user: AdminUserListItem | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const t = useT('admin');
  const tc = useT('common');
  const errorMessage = useAdminErrorMessage();
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [apiError, setApiError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setPassword('');
    setError(null);
    setApiError(null);
  }, [user]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!user) return;
    if (password.length < ADMIN_PASSWORD_MIN_LENGTH) {
      setError(t('validation.passwordMin', { min: ADMIN_PASSWORD_MIN_LENGTH }));
      return;
    }
    setError(null);
    setSaving(true);
    try {
      await api<void>(`/users/${user.id}/reset-password`, {
        method: 'POST',
        body: JSON.stringify({ password }),
      });
      onDone();
    } catch (err) {
      setApiError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open={user !== null}
      onClose={onClose}
      loading={saving}
      size="sm"
      title={t('users.reset.title')}
      description={user ? t('users.reset.description', { name: user.fullName }) : undefined}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            {tc('actions.cancel')}
          </Button>
          <Button type="submit" form="admin-reset-form" loading={saving}>
            {t('users.reset.confirm')}
          </Button>
        </>
      }
    >
      <form id="admin-reset-form" onSubmit={submit} noValidate className="space-y-4">
        {apiError && <Alert tone="error">{apiError}</Alert>}
        <Field
          label={t('users.reset.password')}
          required
          error={error}
          hint={t('users.form.passwordHint', { min: ADMIN_PASSWORD_MIN_LENGTH })}
        >
          <Input
            type="password"
            dir="ltr"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="new-password"
            maxLength={128}
          />
        </Field>
      </form>
    </Modal>
  );
}
