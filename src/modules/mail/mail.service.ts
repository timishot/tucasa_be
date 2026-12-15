import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as nodemailer from 'nodemailer';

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
      logger: true,
      tls: { rejectUnauthorized: false }, // adjust if your provider needs it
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
          `Email sent: messageId=${info.messageId} accepted=${JSON.stringify(info.accepted)} rejected=${JSON.stringify(info.rejected)}`,
        );
        return info;
      } catch (err) {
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
      subject: `${landlordName} invited you to be their agent on Tu Casa`,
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

  /**
   * Short notice about agent work (bookings, assignments, invites): a few
   * plain paragraphs and one link. Text is escaped here.
   */
  async sendAgentNotice(
    to: string,
    subject: string,
    paragraphs: string[],
    link?: { url: string; label: string },
  ): Promise<void> {
    const from = this.configService.get<string>('mail.from', 'noreply@tucasa.me');
    const html = `
      <h4>Hello,</h4>
      ${paragraphs.map((p) => `<p>${escapeHtml(p)}</p>`).join('\n')}
      ${link ? `<p><a href="${link.url}">${escapeHtml(link.label)}</a></p>` : ''}
      <p>Best regards,<br>Tu Casa</p>
    `;
    await this.sendWithRetry({ to, from, subject, html });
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
      <h4>Hello ${fullName},</h4>
      <p>We received a request to reset your password for your Tu Casa account.</p>
      <p>Click the link below to reset your password:</p>
      <p><a href="${resetUrl}">Reset Password</a></p>
      ${token ? `<h4>Your reset token:</h4><h4>${token}</h4>` : ''}
      <p>This link will expire in 1 hour.</p>
      <p>If you didn't request this, please ignore this email.</p>
      <p>Best regards,<br>TutorTrack Team</p>
    `;

    try {
      this.logger.log(`Preparing to send password reset email to: ${to}`);
      await this.sendWithRetry({
        to,
        from,
        subject: 'Reset Your Password - TutorTrack',
        html,
      });
      this.logger.log(`Password reset email sent to: ${to}`);
    } catch (error) {
      this.logger.error(
        'Error sending password reset email',
        error?.message ?? error,
      );
      throw error;
    }
  }

  async sendEmailVerificationEmail(
    email: string,
    url: string,
    firstName: string,
    token?: string,
  ) {
    const from = this.configService.get<string>(
      'mail.from',
      'noreply@tucasa.me',
    );
    const html = `
      <h4>Hello ${firstName},</h4>
      <p>Thank you for registering with Tu Casa! Please verify your email address by clicking the link below:</p>
      <h4><a href="${url}">Verify Email</a></h4>
      ${token ? `<p>Use the following token to complete the verification:</p><h4>${token}</h4>` : ''}
      <p>This link will expire in 15 minutes.</p>
      <p>If you didn't create an account, please ignore this email.</p>
      <p>Best regards,<br>TutorTrack Team</p>
    `;

    try {
      this.logger.log(`Preparing to send email verification to: ${email}`);
      await this.sendWithRetry({
        to: email,
        from,
        subject: 'Verify Your Email - Tu Casa',
        html,
      });
      this.logger.log(`Email verification sent to: ${email}`);
    } catch (error) {
      this.logger.error(
        'Error sending email verification email',
        error?.message ?? error,
      );
      throw error;
    }
  }
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string,
  );
}
