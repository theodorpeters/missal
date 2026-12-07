import { Inject, Injectable, Logger } from '@nestjs/common';
import { isPlaceholderEmail } from '@missal/domain';
import { isLanguage, translate, type Language } from '@missal/i18n';
import { createTransport, type Transporter } from 'nodemailer';
import { ENV } from '../config/config.module';
import type { Env } from '../config/env';

export interface SentMail {
  to: string;
  subject: string;
  text: string;
}

/**
 * Versand von Transaktions-E-Mails. Hinter dieser Schnittstelle kann später ein
 * anderer Anbieter stehen, ohne dass sich der Rest der API ändert.
 *
 * Betreffzeilen enthalten nie sensible Details (Teil A, 5.6).
 */
@Injectable()
export class MailService {
  private readonly logger = new Logger('Mail');
  private readonly transporter: Transporter | null;
  /** Nur bei MAIL_TRANSPORT=memory: für Tests. */
  readonly outbox: SentMail[] = [];

  constructor(@Inject(ENV) private readonly env: Env) {
    this.transporter =
      env.MAIL_TRANSPORT === 'smtp'
        ? createTransport(env.SMTP_URL ?? 'smtp://localhost:1025')
        : null;
  }

  async sendMagicLink(
    to: string,
    url: string,
    language: string,
  ): Promise<void> {
    await this.send(to, language, 'mail.magicLink', { url });
  }

  async sendInvitation(
    to: string,
    params: { url: string; school: string; expires: string },
    language: string,
  ): Promise<void> {
    await this.send(to, language, 'mail.invitation', params);
  }

  /**
   * E-Mail aus der i18n-Vorlage `<key>.subject` / `<key>.body`.
   * Liefert `false`, wenn an diese Adresse nichts verschickt wird.
   */
  async sendTemplate(
    to: string,
    language: string,
    key: string,
    params: Record<string, string>,
  ): Promise<boolean> {
    return this.send(to, language, key, params);
  }

  private async send(
    to: string,
    language: string,
    key: string,
    params: Record<string, string>,
  ): Promise<boolean> {
    // An Platzhalter-Adressen (Konten ohne E-Mail) wird nie etwas verschickt.
    if (isPlaceholderEmail(to)) return false;
    const lang: Language = isLanguage(language) ? language : 'de';
    const mail: SentMail = {
      to,
      subject: translate(lang, `${key}.subject`, params),
      text: `${translate(lang, `${key}.body`, params)}\n\n--\n${translate(lang, 'mail.footer')}`,
    };
    if (this.env.MAIL_TRANSPORT === 'memory') {
      this.outbox.push(mail);
      return true;
    }
    if (!this.transporter) {
      // log: nur Betreff und Empfänger-Domain, keine Adressen oder Links im Log.
      this.logger.log(
        `Mail "${mail.subject}" to *@${to.split('@')[1] ?? '?'} (MAIL_TRANSPORT=log)`,
      );
      if (this.env.NODE_ENV === 'development') this.logger.debug(mail.text);
      return true;
    }
    await this.transporter.sendMail({
      from: this.env.MAIL_FROM,
      to,
      subject: mail.subject,
      text: mail.text,
    });
    return true;
  }
}
