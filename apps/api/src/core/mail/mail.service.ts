import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { createTransport, type Transporter } from 'nodemailer';
import { mailConfigFromEnv, type MailConfig } from './mail.config';
import { renderWelcomeEmail, type WelcomeEmailInput } from './welcome-email';

export type SendResult = { ok: true; messageId: string } | { ok: false; error: string };

/**
 * Sends the app's e-mails through the SMTP server set in apps/api/.env (see mail.config.ts).
 * When SMTP_HOST is empty, `enabled` is false and nothing is sent.
 */
@Injectable()
export class MailService implements OnModuleInit {
  private readonly logger = new Logger('Mail');
  private readonly config: MailConfig | null;
  private readonly transporter: Transporter | null;

  constructor() {
    this.config = mailConfigFromEnv(process.env);
    this.transporter = this.config ? createTransport(this.config.transport) : null;
  }

  get enabled(): boolean {
    return this.transporter !== null;
  }

  get appUrl(): string {
    return this.config?.appUrl ?? 'http://localhost:3000';
  }

  /** Checks the SMTP login once at start-up so a wrong password shows in the API log. */
  onModuleInit(): void {
    if (!this.transporter || !this.config) {
      this.logger.warn('SMTP_HOST is not set: welcome e-mails are disabled');
      return;
    }
    const { host, port, auth } = this.config.transport;
    if (auth?.user && !('pass' in auth && auth.pass)) {
      this.logger.error(
        `SMTP_PASS is empty: set it in apps/api/.env (for Gmail, an App Password of ${auth.user})`,
      );
      return;
    }
    this.transporter
      .verify()
      .then(() => this.logger.log(`SMTP ready on ${host}:${port}, sending as ${this.config!.from}`))
      .catch((e: Error) =>
        this.logger.error(`SMTP login to ${host}:${port} failed: ${e.message}`),
      );
  }

  async sendWelcome(input: WelcomeEmailInput): Promise<SendResult> {
    const mail = renderWelcomeEmail(input);
    return this.send(input.email, mail.subject, mail.text, mail.html);
  }

  async send(to: string, subject: string, text: string, html?: string): Promise<SendResult> {
    if (!this.transporter || !this.config) return { ok: false, error: 'SMTP is not configured' };
    try {
      const info = await this.transporter.sendMail({ from: this.config.from, to, subject, text, html });
      this.logger.log(`E-mail "${subject}" sent to ${to}`);
      return { ok: true, messageId: String(info.messageId ?? '') };
    } catch (e) {
      const error = (e as Error).message;
      this.logger.error(`E-mail to ${to} failed: ${error}`);
      return { ok: false, error };
    }
  }
}
