import { BadRequestException, Injectable, type OnModuleInit } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import type { StaffMember } from '@entities/staff/staff-member.entity';
import { StaffSetting } from '@entities/staff/staff-setting.entity';
import { ApprovalsService } from '@/modules/approvals/approvals.service';
import { NOTICE_KINDS, useSwitches } from '@/modules/notifications/notice-switches';
import { StaffService } from '@/modules/staff/staff.service';
import type { NoticeSettingsDto, SettlementDto } from './staff-team.dto';

const last4 = (n: string) => n.slice(-4);

export interface StaffSettingsMap {
  /** Which channels are off for each message. Missing means on. */
  notices: { messages: Record<string, Record<string, boolean>> };
  maintenance: { on: boolean };
  /** Only the last 4 digits are ever sent to the website. */
  settlement: { bankName: string; accountNumber: string; accountName: string };
}

/** TuCasa-wide choices made on the Settings pages. */
@Injectable()
export class StaffSettingsService implements OnModuleInit {
  constructor(
    @InjectRepository(StaffSetting) private readonly repo: Repository<StaffSetting>,
    private readonly staff: StaffService,
    private readonly approvals: ApprovalsService,
  ) {}

  onModuleInit() {
    this.approvals.handle('settlement', {
      approve: async (a, by) => {
        const { bankName, accountNumber, accountName } = a.data;
        await this.set('settlement', { bankName, accountNumber, accountName }, by.userId);
      },
    });
    void this.readSwitches();
  }

  /** Another server may have changed them. */
  @Interval(60_000)
  async readSwitches(): Promise<void> {
    const saved = await this.get('notices').catch(() => undefined);
    if (saved !== undefined) useSwitches(saved?.messages);
  }

  async get<K extends keyof StaffSettingsMap>(key: K): Promise<StaffSettingsMap[K] | null> {
    return ((await this.repo.findOneBy({ key }))?.value as StaffSettingsMap[K]) ?? null;
  }

  async set<K extends keyof StaffSettingsMap>(key: K, value: StaffSettingsMap[K], byId: string): Promise<void> {
    await this.repo.save({ key, value, updatedById: byId });
  }

  // ─── What TuCasa sends ───────────────────────────────────

  async notices() {
    const saved = await this.get('notices');
    return {
      messages: NOTICE_KINDS.map(({ key, label, to, channels, staff }) => ({
        key, label, to, staff: !!staff,
        channels: Object.fromEntries(channels.map((c) => [c, saved?.messages?.[key]?.[c] !== false])),
      })),
      /** Texts only go out once a sender is set up on the server. */
      textsOn: !!process.env.TWILIO_FROM,
    };
  }

  async saveNotices(me: StaffMember, dto: NoticeSettingsDto) {
    const messages: Record<string, Record<string, boolean>> = {};
    for (const [key, channels] of Object.entries(dto.messages)) {
      const kind = NOTICE_KINDS.find((k) => k.key === key);
      if (!kind || !channels || typeof channels !== 'object') throw new BadRequestException("We don't know that message");
      messages[key] = {};
      for (const [c, on] of Object.entries(channels)) {
        if (!kind.channels.includes(c as never) || typeof on !== 'boolean') throw new BadRequestException(`${kind.label} doesn't go out that way`);
        messages[key][c] = on;
      }
    }
    const before = await this.notices();
    const all = { ...(await this.get('notices'))?.messages, ...messages };
    await this.set('notices', { messages: all }, me.userId);
    useSwitches(all);
    const words = { email: 'email', sms: 'text', app: 'in app' } as Record<string, string>;
    const changed = before.messages.flatMap((m) => Object.entries(m.channels).filter(([c, on]) => messages[m.key]?.[c] !== undefined && messages[m.key][c] !== on).map(([c, on]) => `${m.label} by ${words[c]} ${on ? 'off' : 'on'}`));
    if (changed.length) await this.staff.log(me, { did: 'Changed what TuCasa sends', itemType: 'setting', item: 'Notifications', why: changed.join('. ') });
    return this.notices();
  }

  // ─── Maintenance ─────────────────────────────────────────

  async maintenance() {
    return { on: !!(await this.get('maintenance'))?.on };
  }

  async setMaintenance(me: StaffMember, on: boolean) {
    if ((await this.maintenance()).on !== on) {
      await this.set('maintenance', { on }, me.userId);
      await this.staff.log(me, { did: on ? 'Turned on maintenance mode' : 'Turned off maintenance mode', itemType: 'setting', item: 'Maintenance' });
    }
    return this.maintenance();
  }

  // ─── Where tenants' payments settle ──────────────────────

  async settlement(me: StaffMember) {
    const [now, waiting] = await Promise.all([this.get('settlement'), this.approvals.latestFor(me, 'settlement', 'settlement')]);
    return {
      account: now && { bankName: now.bankName, last4: last4(now.accountNumber), accountName: now.accountName },
      waiting: waiting?.status === 'waiting' ? waiting : null,
    };
  }

  async askSettlement(me: StaffMember, dto: SettlementDto) {
    const now = await this.get('settlement');
    const say = (b: { bankName: string; accountNumber: string; accountName: string } | null) => (b ? `${b.bankName}, ending ${last4(b.accountNumber)}, ${b.accountName}` : 'Not recorded yet');
    await this.approvals.raise(me, {
      kind: 'settlement',
      title: "Change TuCasa's settlement account",
      detail: {
        groups: [{ title: 'The change', rows: [['Now', say(now)], ['New account', say(dto)]] }],
        approve: { title: "Change TuCasa's settlement account?", text: `Record ${dto.bankName}, ending ${last4(dto.accountNumber)}, as the account payments settle into. Then change it in Paystack too: TuCasa can't do that part.`, action: 'Approve change' },
        back: { title: 'Send this back?', text: 'Payments keep settling into the account you use now.' },
        meanwhile: `Payments keep settling into ${now ? `${now.bankName}, ending ${last4(now.accountNumber)}` : 'the account set in Paystack'}.`,
        done: 'The new account is recorded. Change it in Paystack too, or payments keep going to the old one.',
        href: '/settings/payments',
      },
      data: { bankName: dto.bankName, accountNumber: dto.accountNumber, accountName: dto.accountName },
      reason: dto.why,
      itemType: 'setting',
      itemId: 'settlement',
      item: 'Settlement account',
    });
    return this.settlement(me);
  }
}
