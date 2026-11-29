'use client';

import { useEffect, useId, useState } from 'react';
import clsx from 'clsx';
import { Mail } from 'lucide-react';
import {
  ADMIN_PASSWORD_MIN_LENGTH,
  type AdminCreateUserRequest,
  type AdminCreateUserResponse,
  type AdminRoleOption,
  type AdminUpdateUserRequest,
  type AdminUserDetail,
  type WelcomeEmailStatus,
} from '@erp/shared';
import { api } from '@/lib/api';
import { useT } from '@/i18n/provider';
import { Alert, Button, Field, Input, Modal } from '@/components/ui';
import { EMAIL_RE, useAdminErrorMessage } from './shared';

interface Errors {
  fullName?: string;
  email?: string;
  password?: string;
  roles?: string;
}

/** Create (user = null) or edit a user: name, email, password (create only) and roles. */
export function UserFormModal({
  open,
  user,
  roles,
  onClose,
  onSaved,
}: {
  open: boolean;
  user: AdminUserDetail | null;
  roles: AdminRoleOption[];
  onClose: () => void;
  /** welcomeEmail is set when a user was created */
  onSaved: (user: AdminUserDetail, created: boolean, welcomeEmail?: WelcomeEmailStatus) => void;
}) {
  const t = useT('admin');
  const tc = useT('common');
  const errorMessage = useAdminErrorMessage();
  const rolesLabelId = useId();
  const rolesErrorId = useId();

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [roleIds, setRoleIds] = useState<Set<string>>(new Set());
  const [sendWelcome, setSendWelcome] = useState(true);
  const [errors, setErrors] = useState<Errors>({});
  const [apiError, setApiError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setFullName(user?.fullName ?? '');
    setEmail(user?.email ?? '');
    setPassword('');
    setRoleIds(new Set(user?.roles.map((r) => r.id) ?? []));
    setSendWelcome(true);
    setErrors({});
    setApiError(null);
  }, [open, user]);

  function validate(): Errors {
    const e: Errors = {};
    if (!fullName.trim()) e.fullName = t('validation.required');
    if (!email.trim()) e.email = t('validation.required');
    else if (!EMAIL_RE.test(email.trim())) e.email = t('validation.email');
    if (!user && password.length < ADMIN_PASSWORD_MIN_LENGTH) {
      e.password = t('validation.passwordMin', { min: ADMIN_PASSWORD_MIN_LENGTH });
    }
    if (roleIds.size === 0) e.roles = t('validation.rolesMin');
    return e;
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const e = validate();
    setErrors(e);
    if (Object.keys(e).length > 0) return;

    setSaving(true);
    setApiError(null);
    try {
      let saved: AdminUserDetail;
      let welcomeEmail: WelcomeEmailStatus | undefined;
      if (user) {
        const body: AdminUpdateUserRequest = {
          fullName: fullName.trim(),
          email: email.trim(),
          roleIds: [...roleIds],
        };
        saved = await api<AdminUserDetail>(`/users/${user.id}`, {
          method: 'PATCH',
          body: JSON.stringify(body),
        });
      } else {
        const body: AdminCreateUserRequest = {
          fullName: fullName.trim(),
          email: email.trim(),
          password,
          roleIds: [...roleIds],
          sendWelcomeEmail: sendWelcome,
        };
        const res = await api<AdminCreateUserResponse>('/users', {
          method: 'POST',
          body: JSON.stringify(body),
        });
        saved = res;
        welcomeEmail = res.welcomeEmail;
      }
      onSaved(saved, !user, welcomeEmail);
    } catch (err) {
      setApiError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  function toggleRole(id: string) {
    setRoleIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  const formId = 'admin-user-form';

  return (
    <Modal
      open={open}
      onClose={onClose}
      loading={saving}
      title={user ? t('users.form.editTitle') : t('users.form.createTitle')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            {tc('actions.cancel')}
          </Button>
          <Button type="submit" form={formId} loading={saving}>
            {user ? tc('actions.saveChanges') : t('users.form.create')}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={submit} noValidate className="grid gap-4 sm:grid-cols-2">
        {apiError && (
          <Alert tone="error" className="sm:col-span-2">
            {apiError}
          </Alert>
        )}
        <Field label={t('users.form.fullName')} required error={errors.fullName}>
          <Input
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            autoComplete="off"
            maxLength={100}
          />
        </Field>
        <Field label={t('users.form.email')} required error={errors.email}>
          <Input
            type="email"
            dir="ltr"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="off"
            maxLength={254}
          />
        </Field>
        {!user && (
          <Field
            label={t('users.form.password')}
            required
            error={errors.password}
            hint={t('users.form.passwordHint', { min: ADMIN_PASSWORD_MIN_LENGTH })}
            className="sm:col-span-2"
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
        )}
        {!user && (
          <label
            className={clsx(
              'flex cursor-pointer items-start gap-2.5 rounded-lg px-3 py-2.5 text-sm ring-1 transition sm:col-span-2',
              sendWelcome ? 'bg-primary/5 ring-primary/30' : 'ring-slate-200 hover:bg-slate-50',
            )}
          >
            <input
              type="checkbox"
              checked={sendWelcome}
              onChange={(e) => setSendWelcome(e.target.checked)}
              className="mt-0.5 size-4 shrink-0 rounded border-slate-300 accent-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            />
            <span className="min-w-0">
              <span className="flex items-center gap-1.5 font-medium text-slate-900">
                <Mail aria-hidden className="size-4 text-primary" />
                {t('users.form.sendWelcome')}
              </span>
              <span className="block text-xs text-slate-500">{t('users.form.sendWelcomeHint')}</span>
            </span>
          </label>
        )}

        <fieldset
          className="sm:col-span-2"
          aria-labelledby={rolesLabelId}
          aria-describedby={errors.roles ? rolesErrorId : undefined}
        >
          <legend id={rolesLabelId} className="mb-1 block text-sm font-medium text-slate-700">
            {t('users.form.roles')}
            <span aria-hidden className="ms-0.5 text-red-700">
              *
            </span>
          </legend>
          <p className="mb-2 text-xs text-slate-500">{t('users.form.rolesHint')}</p>
          <div
            className={clsx(
              'grid gap-2 rounded-lg border p-2 sm:grid-cols-2',
              errors.roles ? 'border-red-600' : 'border-slate-200',
            )}
          >
            {roles.map((role) => {
              const checked = roleIds.has(role.id);
              return (
                <label
                  key={role.id}
                  className={clsx(
                    'flex min-h-11 cursor-pointer items-start gap-2 rounded-lg px-2 py-2 text-sm transition pointer-fine:min-h-9',
                    checked ? 'bg-primary/5 ring-1 ring-primary/30' : 'hover:bg-slate-50',
                  )}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleRole(role.id)}
                    className="mt-0.5 size-4 shrink-0 rounded border-slate-300 accent-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                  />
                  <span className="min-w-0">
                    <span className="font-medium text-slate-900">{role.name}</span>
                    {role.isSystem && (
                      <span className="ms-1.5 rounded-full bg-slate-100 px-1.5 text-xs text-slate-600">
                        {t('users.form.systemRole')}
                      </span>
                    )}
                    {role.description && (
                      <span className="block text-xs text-slate-500">{role.description}</span>
                    )}
                  </span>
                </label>
              );
            })}
          </div>
          {errors.roles && (
            <p id={rolesErrorId} className="mt-1.5 text-xs text-red-700">
              {errors.roles}
            </p>
          )}
        </fieldset>
      </form>
    </Modal>
  );
}
