import type SMTPTransport from 'nodemailer/lib/smtp-transport';

/**
 * SMTP settings, read from the environment (apps/api/.env):
 *
 *   SMTP_HOST     smtp.gmail.com            empty = e-mails are disabled
 *   SMTP_PORT     465                       465 = TLS from the start, 587 = STARTTLS
 *   SMTP_SECURE   true                      default: true when the port is 465
 *   SMTP_USER     you@gmail.com             the account that logs in to the SMTP server
 *   SMTP_PASS     abcd efgh ijkl mnop       Gmail: an App Password, not the account password
 *   MAIL_FROM     "Codequest ERP <you@gmail.com>"   default: SMTP_USER
 *   APP_URL       http://localhost:3000     link in the e-mail; default: WEB_ORIGIN
 *   SMTP_REQUIRE_TLS  false                 only for a local test server without STARTTLS
 */
export interface MailConfig {
  transport: SMTPTransport.Options;
  from: string;
  appUrl: string;
}

type Env = Record<string, string | undefined>;

/** null when SMTP_HOST is not set: the app runs, it just sends no e-mail. */
export function mailConfigFromEnv(env: Env): MailConfig | null {
  const host = env.SMTP_HOST?.trim();
  if (!host) return null;

  const port = Number(env.SMTP_PORT?.trim() || 465);
  if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    throw new Error(`SMTP_PORT must be a port number, got "${env.SMTP_PORT}"`);
  }
  const secureRaw = env.SMTP_SECURE?.trim().toLowerCase();
  const secure = secureRaw ? secureRaw === 'true' || secureRaw === '1' : port === 465;
  const requireTlsRaw = env.SMTP_REQUIRE_TLS?.trim().toLowerCase();
  const requireTLS = requireTlsRaw ? requireTlsRaw === 'true' || requireTlsRaw === '1' : !secure;

  const user = env.SMTP_USER?.trim();
  // Google shows App Passwords as "abcd efgh ijkl mnop": the spaces are not part of it.
  const pass = env.SMTP_PASS?.replace(/\s+/g, '');

  const from = env.MAIL_FROM?.trim() || user;
  if (!from) throw new Error('Set MAIL_FROM (or SMTP_USER) to send e-mails');

  const appUrl = (env.APP_URL?.trim() || env.WEB_ORIGIN?.trim() || 'http://localhost:3000').replace(
    /\/+$/,
    '',
  );

  return {
    transport: {
      host,
      port,
      secure,
      // On 587, refuse to send the password in clear text if STARTTLS is not offered.
      requireTLS,
      auth: user ? { user, pass } : undefined,
      connectionTimeout: 15_000,
      greetingTimeout: 10_000,
      socketTimeout: 20_000,
    },
    from,
    appUrl,
  };
}
