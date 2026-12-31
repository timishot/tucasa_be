import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as nodemailer from 'nodemailer';
import { sends } from '@/modules/notifications/notice-switches';

@Injectable()
export class MailService {
  private transporter: nodemailer.Transporter;
  private readonly logger = new Logger(MailService.name);

  constructor(private readonly configService: ConfigService) {
    const host = this.configService.get<string>('mail.host');
    const port = Number(this.configService.get<any>('mail.port') || 587);
    const secure =
      String(this.configService.get<any>('mail.secure') || 'false') === 'true';
    const user = this.configService.get<string>('mail.user');
    const pass = this.configService.get<string>('mail.password');

    this.transporter = nodemailer.createTransport({
      host,
      port,
      secure,
      auth: user && pass ? { user, pass } : undefined,
      pool: true, // enable pooling for reliability under load
      maxConnections: 5,
      maxMessages: 100,
      // Its own log names everyone we email.
      logger: false,
      // Never send a code or our own password over a connection that isn't encrypted.
      requireTLS: !secure,
    });

    // verify transporter on startup and log result
    this.transporter
      .verify()
      .then(() =>
        this.logger.log(
          `Mail transporter verified (host=${host}, port=${port}, secure=${secure})`,
        ),
      )
      .catch((err) =>
        this.logger.error(
          'Mail transporter verification failed',
          err?.message ?? err,
        ),
      );
  }

  private async sendWithRetry(
    mailOptions: nodemailer.SendMailOptions,
    retries = 3,
    backoffMs = 500,
  ) {
    for (let attempt = 1; attempt <= retries; attempt++) {
      try {
        const info = await this.transporter.sendMail(mailOptions);
        this.logger.log(
          `Email sent: messageId=${info.messageId} accepted=${info.accepted?.length ?? 0} rejected=${info.rejected?.length ?? 0}`,
        );
        return info;
      } catch (err) {
        // Whoever asked for the email logs this too, and mail servers often repeat the address in it.
        if (err instanceof Error) err.message = withoutEmails(err.message);
        this.logger.warn(
          `sendMail attempt ${attempt} failed: ${err?.message ?? err}`,
        );
        if (attempt === retries) {
          this.logger.error(
            'All sendMail attempts failed',
            err?.message ?? err,
          );
          throw err;
        }
        await new Promise((res) => setTimeout(res, backoffMs * attempt));
      }
    }
  }

  /** A landlord invited this person to be their agent on TuCasa. */
  /** A Contact us message, to the support inbox. Replying goes to the sender. */
  async sendSupportMessageEmail(
    to: string,
    m: { name: string; email: string; topic: string; bookingReference: string | null; message: string; id: string },
  ): Promise<void> {
    const from = this.configService.get<string>('mail.from', 'noreply@tucasa.me');
    const html = `
      <p><b>From:</b> ${escapeHtml(m.name)} &lt;${escapeHtml(m.email)}&gt;</p>
      <p><b>About:</b> ${escapeHtml(m.topic)}${m.bookingReference ? ` · booking ${escapeHtml(m.bookingReference)}` : ''}</p>
      <p style="white-space:pre-wrap">${escapeHtml(m.message)}</p>
      <p style="color:#6B7587">Message ${escapeHtml(m.id)}</p>
    `;
    await this.sendWithRetry({ to, from, replyTo: m.email, subject: `Contact us: ${m.topic} from ${m.name}`, html });
  }

  async sendAgentInviteEmail(
    to: string,
    landlordName: string,
    commissionPct: number,
    acceptUrl: string,
  ): Promise<void> {
    const from = this.configService.get<string>('mail.from', 'noreply@tucasa.me');
    const html = `
      <h4>Hello,</h4>
      <p>${escapeHtml(landlordName)} has invited you to be their agent on Tu Casa,
      earning ${commissionPct}% of the rent on the bookings you manage.</p>
      <p><a href="${acceptUrl}">See the invitation</a></p>
      <p>Sign in, or create a free account, with this email address to accept or decline it.</p>
      <p>Best regards,<br>Tu Casa</p>
    `;
    await this.sendWithRetry({
      to,
      from,
      subject: 'A landlord invited you to be their agent on Tu Casa',
      html,
    });
  }

  async sendAgentApplicationResultEmail(
    to: string,
    approved: boolean,
    portalUrl: string,
    reason?: string | null,
  ): Promise<void> {
    const from = this.configService.get<string>('mail.from', 'noreply@tucasa.me');
    const html = approved
      ? `
      <h4>Welcome to the team,</h4>
      <p>Your application to be a TuCasa agent has been approved.</p>
      <p><a href="${portalUrl}">Open the agent portal</a></p>
      <p>Best regards,<br>Tu Casa</p>
    `
      : `
      <h4>Hello,</h4>
      <p>Thank you for applying to be a TuCasa agent. We can't take your application forward right now.</p>
      ${reason ? `<p>${escapeHtml(reason)}</p>` : ''}
      <p>You can keep using Tu Casa to find a home.</p>
      <p>Best regards,<br>Tu Casa</p>
    `;
    await this.sendWithRetry({
      to,
      from,
      subject: approved
        ? 'You are now a TuCasa agent'
        : 'Your TuCasa agent application',
      html,
    });
  }

  /** Told about every notice as it goes out, so landlords and agents also find it on their Notifications page. */
  onNotice?: (to: string, subject: string, paragraphs: string[], link?: { url: string; label: string }) => void;

  /**
   * Short notice about agent work (bookings, assignments, invites): a few
   * plain paragraphs and one link. Text is escaped here.
   */
  async sendAgentNotice(
    to: string,
    subject: string,
    paragraphs: string[],
    link?: { url: string; label: string },
    attachments?: { filename: string; content: Buffer }[],
    /** Already on their Notifications page. */
    listed = false,
    /** Which switch on Settings > Notifications turns it off. */
    kind?: string,
  ): Promise<void> {
    if (!listed && sends(kind, 'app')) this.onNotice?.(to, subject, paragraphs, link);
    if (!sends(kind, 'email')) return;
    const from = this.configService.get<string>('mail.from', 'noreply@tucasa.me');
    const html = `
      <h4>Hello,</h4>
      ${paragraphs.map((p) => `<p>${escapeHtml(p)}</p>`).join('\n')}
      ${link ? `<p><a href="${link.url}">${escapeHtml(link.label)}</a></p>` : ''}
      <p>Best regards,<br>Tu Casa</p>
    `;
    await this.sendWithRetry({ to, from, subject, html, attachments });
  }

  async sendPasswordResetEmail(
    to: string,
    resetUrl: string,
    token?: string,
    fullName?: string,
  ): Promise<void> {
    const from = this.configService.get<string>(
      'mail.from',
      'noreply@tucasa.me',
    );
    const html = `
      <h4>Hello ${escapeHtml(fullName || 'there')},</h4>
      <p>We received a request to reset your password for your Tu Casa account.</p>
      <p>Click the link below to reset your password:</p>
      <p><a href="${resetUrl}">Reset Password</a></p>
      ${token ? `<h4>Your reset token:</h4><h4>${token}</h4>` : ''}
      <p>This link will expire in 1 hour.</p>
      <p>If you didn't request this, please ignore this email.</p>
      <p>Best regards,<br>Tu Casa</p>
    `;

    try {
      await this.sendWithRetry({
        to,
        from,
        subject: 'Reset your TuCasa password',
        html,
      });
      this.logger.log('Password reset email sent');
    } catch (error) {
      this.logger.error(
        'Error sending password reset email',
        error?.message ?? error,
      );
      throw error;
    }
  }

  /** Instead of a code, when someone signs up with an email that already has an account. */
  async sendHasAccountEmail(to: string, loginUrl: string, resetUrl: string): Promise<void> {
    await this.sendWithRetry({
      to,
      from: this.configService.get<string>('mail.from', 'noreply@tucasa.me'),
      subject: 'You already have a TuCasa account',
      html: `
        <h4>Hello,</h4>
        <p>Someone, probably you, asked for a code to confirm this email on TuCasa. It is already confirmed, so you don't need one.</p>
        <p><a href="${loginUrl}">Log in with your password</a></p>
        <p>Forgot it? <a href="${resetUrl}">Set a new password</a>. If you usually log in with Google, use that.</p>
        <p>If this wasn't you, ignore this email.</p>
        <p>Best regards,<br>Tu Casa</p>
      `,
    });
  }

  /** A 6-digit code, to check a new email address or to finish logging in. */
  async sendCodeEmail(to: string, code: string, reason: 'verify' | 'login' | 'phone', minutes: number): Promise<void> {
    const what = { verify: 'confirm your email', login: 'finish logging in', phone: 'change your phone number' }[reason];
    const notYou = {
      verify: "If you didn't sign up, ignore this email.",
      login: "If this wasn't you, change your password now.",
      phone: "If this wasn't you, don't share the code. Log out your other devices in your TuCasa settings.",
    }[reason];
    await this.sendWithRetry({
      to,
      from: this.configService.get<string>('mail.from', 'noreply@tucasa.me'),
      subject: `${code} is your TuCasa code`,
      html: `
        <h4>Hello,</h4>
        <p>Type this code on TuCasa to ${what}:</p>
        <h2 style="letter-spacing:6px">${code}</h2>
        <p>It works for ${minutes} minutes. TuCasa will never call or message you to ask for it.</p>
        <p>${notYou}</p>
        <p>Best regards,<br>Tu Casa</p>
      `,
    });
  }
}

const withoutEmails = (text: string) => text.replace(/[^\s<>"'(),:;]+@[^\s<>"'(),:;]+/g, '(email)');

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string,
  );
}
