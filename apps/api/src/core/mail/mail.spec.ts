import { mailConfigFromEnv } from './mail.config';
import { escapeHtml, renderWelcomeEmail } from './welcome-email';

describe('mailConfigFromEnv', () => {
  it('is off without SMTP_HOST', () => {
    expect(mailConfigFromEnv({})).toBeNull();
    expect(mailConfigFromEnv({ SMTP_HOST: '  ' })).toBeNull();
  });

  it('reads a Gmail setup: port 465 is TLS, App Password spaces are removed', () => {
    const c = mailConfigFromEnv({
      SMTP_HOST: 'smtp.gmail.com',
      SMTP_PORT: '465',
      SMTP_USER: 'me@gmail.com',
      SMTP_PASS: 'abcd efgh ijkl mnop',
      WEB_ORIGIN: 'http://localhost:3000/',
    })!;
    expect(c.transport).toMatchObject({
      host: 'smtp.gmail.com',
      port: 465,
      secure: true,
      requireTLS: false,
      auth: { user: 'me@gmail.com', pass: 'abcdefghijklmnop' },
    });
    expect(c.from).toBe('me@gmail.com');
    expect(c.appUrl).toBe('http://localhost:3000');
  });

  it('uses STARTTLS on 587 and refuses a bad port', () => {
    const c = mailConfigFromEnv({ SMTP_HOST: 'h', SMTP_PORT: '587', SMTP_USER: 'u@x', MAIL_FROM: 'ERP <u@x>' })!;
    expect(c.transport).toMatchObject({ secure: false, requireTLS: true });
    expect(c.from).toBe('ERP <u@x>');
    expect(() => mailConfigFromEnv({ SMTP_HOST: 'h', SMTP_PORT: 'abc', SMTP_USER: 'u' })).toThrow(/SMTP_PORT/);
  });
});

describe('renderWelcomeEmail', () => {
  const input = {
    fullName: 'Sami <b>Ben Ali</b>',
    email: 'sami@test.tn',
    password: 'P@ss<word>&1',
    companyName: 'Codequest\r\nBcc: evil@x',
    loginUrl: 'http://localhost:3000/login',
  };

  it('contains the login, the password and the link, in French and English', () => {
    const m = renderWelcomeEmail(input);
    expect(m.text).toContain('Identifiant (e-mail) : sami@test.tn');
    expect(m.text).toContain('Mot de passe : P@ss<word>&1');
    expect(m.text).toContain('Password: P@ss<word>&1');
    expect(m.text).toContain('http://localhost:3000/login');
    expect(m.html).toContain('href="http://localhost:3000/login"');
  });

  it('escapes HTML and keeps the subject on one line', () => {
    const m = renderWelcomeEmail(input);
    expect(m.html).toContain('P@ss&lt;word&gt;&amp;1');
    expect(m.html).toContain('Sami &lt;b&gt;Ben Ali&lt;/b&gt;');
    expect(m.html).not.toContain('<b>Ben Ali</b>');
    expect(m.subject).not.toMatch(/[\r\n]/);
    expect(escapeHtml(`"'`)).toBe('&quot;&#39;');
  });
});
