/** The e-mail a new user receives with their login and password (French, then English). */

export interface WelcomeEmailInput {
  fullName: string;
  email: string;
  password: string;
  companyName: string;
  loginUrl: string;
}

export interface RenderedEmail {
  subject: string;
  text: string;
  html: string;
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Header-safe: a name with a line break must not inject e-mail headers. */
function oneLine(value: string): string {
  return value.replace(/[\r\n]+/g, ' ').trim();
}

export function renderWelcomeEmail(input: WelcomeEmailInput): RenderedEmail {
  const company = oneLine(input.companyName) || 'ERP';
  const subject = `${company} — vos identifiants / your login details`;

  const text = [
    `Bonjour ${input.fullName},`,
    '',
    `Un compte a été créé pour vous sur l’ERP de ${company}.`,
    '',
    `Adresse de connexion : ${input.loginUrl}`,
    `Identifiant (e-mail) : ${input.email}`,
    `Mot de passe : ${input.password}`,
    '',
    'Pour votre sécurité, ne transférez pas cet e-mail et supprimez-le après votre première connexion.',
    '',
    '— — —',
    '',
    `Hello ${input.fullName},`,
    '',
    `An account was created for you on the ${company} ERP.`,
    '',
    `Sign in at: ${input.loginUrl}`,
    `Login (e-mail): ${input.email}`,
    `Password: ${input.password}`,
    '',
    'For your security, do not forward this e-mail and delete it after you first sign in.',
  ].join('\n');

  const e = {
    name: escapeHtml(input.fullName),
    email: escapeHtml(input.email),
    password: escapeHtml(input.password),
    company: escapeHtml(company),
    url: escapeHtml(input.loginUrl),
  };

  const credentials = (login: string, password: string) => `
    <table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;border-collapse:separate;border-spacing:0;background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;margin:16px 0">
      <tr><td style="padding:12px 16px 4px;font-size:12px;color:#64748b;text-transform:uppercase;letter-spacing:.04em">${login}</td></tr>
      <tr><td style="padding:0 16px 10px;font:600 15px/1.4 ui-monospace,Consolas,monospace;color:#0f172a">${e.email}</td></tr>
      <tr><td style="padding:4px 16px 4px;font-size:12px;color:#64748b;text-transform:uppercase;letter-spacing:.04em">${password}</td></tr>
      <tr><td style="padding:0 16px 14px;font:600 15px/1.4 ui-monospace,Consolas,monospace;color:#0f172a">${e.password}</td></tr>
    </table>`;

  const button = (label: string) => `
    <a href="${e.url}" style="display:inline-block;background:#2563eb;background-image:linear-gradient(#3b82f6,#2563eb);color:#ffffff;text-decoration:none;font-weight:600;font-size:14px;padding:10px 18px;border-radius:8px">${label}</a>`;

  const html = `<!doctype html>
<html lang="fr">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(subject)}</title></head>
<body style="margin:0;padding:0;background:#f1f5f9;font-family:-apple-system,'Segoe UI',Roboto,Arial,sans-serif;color:#334155">
  <table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;background:#f1f5f9;padding:24px 12px">
    <tr><td align="center">
      <table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;max-width:560px;background:#ffffff;border-radius:14px;overflow:hidden;box-shadow:0 1px 3px rgba(15,23,42,.08)">
        <tr><td style="background:#1d4ed8;background-image:linear-gradient(135deg,#38bdf8,#1d4ed8);padding:22px 24px;color:#ffffff;font-size:18px;font-weight:700">${e.company}</td></tr>
        <tr><td style="padding:24px;font-size:14px;line-height:1.6">
          <p style="margin:0 0 8px">Bonjour <strong>${e.name}</strong>,</p>
          <p style="margin:0">Un compte a été créé pour vous sur l’ERP de ${e.company}. Voici vos identifiants :</p>
          ${credentials('Identifiant (e-mail)', 'Mot de passe')}
          <p style="margin:0 0 16px">${button('Se connecter')}</p>
          <p style="margin:0;font-size:12px;color:#64748b">Pour votre sécurité, ne transférez pas cet e-mail et supprimez-le après votre première connexion.</p>

          <hr style="border:none;border-top:1px solid #e2e8f0;margin:24px 0">

          <p style="margin:0 0 8px" lang="en">Hello <strong>${e.name}</strong>,</p>
          <p style="margin:0" lang="en">An account was created for you on the ${e.company} ERP. Here are your login details:</p>
          ${credentials('Login (e-mail)', 'Password')}
          <p style="margin:0 0 16px">${button('Sign in')}</p>
          <p style="margin:0;font-size:12px;color:#64748b" lang="en">For your security, do not forward this e-mail and delete it after you first sign in.</p>
        </td></tr>
        <tr><td style="padding:14px 24px;background:#f8fafc;font-size:12px;color:#94a3b8;border-top:1px solid #e2e8f0">${e.url}</td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;

  return { subject, text, html };
}
