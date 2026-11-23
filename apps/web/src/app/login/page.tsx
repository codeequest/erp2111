'use client';

import { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { LogIn } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { ApiRequestError } from '@/lib/api';
import { useT } from '@/i18n/provider';
import { APP_VERSION } from '@/lib/version';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/field';
import { LanguageSwitcher } from '@/components/ui/language-switcher';

function LoginForm() {
  const { status, login } = useAuth();
  const t = useT('auth');
  const router = useRouter();
  const next = useSearchParams().get('next') || '/dashboard';
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (status === 'authenticated') router.replace(next);
  }, [status, router, next]);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await login(email, password);
    } catch (err) {
      if (err instanceof ApiRequestError && (err.status === 401 || err.status === 400)) {
        setError(t('invalidCredentials'));
      } else if (err instanceof ApiRequestError) {
        setError(t('common:errors.generic'));
      } else {
        setError(t('common:errors.network'));
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <Field label={t('email')}>
        <Input
          type="email"
          dir="ltr"
          autoComplete="username"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className="text-start"
        />
      </Field>
      <Field label={t('password')}>
        <Input
          type="password"
          dir="ltr"
          autoComplete="current-password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className="text-start"
        />
      </Field>
      {error && <Alert tone="error">{error}</Alert>}
      <Button type="submit" loading={submitting} icon={LogIn} iconClassName="rtl:rotate-180" className="w-full">
        {submitting ? t('submitting') : t('submit')}
      </Button>
    </form>
  );
}

export default function LoginPage() {
  const t = useT('auth');
  const tc = useT('common');

  useEffect(() => {
    document.title = `${t('metaTitle')} · ${tc('appName')}`;
  }, [t, tc]);

  return (
    <div className="grid min-h-dvh lg:grid-cols-2">
      <div className="hidden flex-col justify-between bg-slate-900 p-10 text-white lg:flex">
        <div className="flex items-center gap-3">
          <div className="grid size-9 place-items-center rounded-lg bg-linear-to-br from-blue-500 to-violet-600 font-bold">
            E
          </div>
          <span className="text-xl font-semibold">{tc('appName')}</span>
        </div>
        <div>
          <p className="text-3xl font-semibold">{t('heroTitle')}</p>
          <p className="mt-3 max-w-md text-slate-400">{t('heroText')}</p>
        </div>
        <p className="text-sm text-slate-400" dir="ltr">
          v{APP_VERSION}
        </p>
      </div>

      <div className="relative flex items-center justify-center p-6">
        <div className="absolute end-4 top-4">
          <LanguageSwitcher compact />
        </div>
        <main className="w-full max-w-sm">
          <h1 className="text-2xl font-semibold text-slate-900">{t('title')}</h1>
          <p className="mt-1 mb-6 text-sm text-slate-500">{t('subtitle')}</p>
          <Suspense>
            <LoginForm />
          </Suspense>
        </main>
      </div>
    </div>
  );
}
