import type { EntityManager } from 'typeorm';
import { StaffMember } from '@entities/staff/staff-member.entity';
import { adminSiteUrl } from '@/common/utils/site';
import type { MailService } from '@/modules/mail/mail.service';

/** Emails everyone at Finance, or the Super admins when there's nobody there. Never throws. */
export async function tellFinance(m: EntityManager, mail: MailService, subject: string, lines: string[], path: string, kind?: string): Promise<void> {
  try {
    const all = await m.find(StaffMember, { where: { active: true }, relations: ['user'] });
    const finance = all.filter((s) => s.role === 'finance');
    await send(finance.length ? finance : all.filter((s) => s.role === 'super_admin'), mail, subject, lines, path, kind);
  } catch {
    // The row on their dashboard still shows it.
  }
}

/** Emails the City leads of a zone, else the Head of ops, else the Super admins. Never throws. */
export async function tellLeads(m: EntityManager, mail: MailService, zoneId: string | null, subject: string, lines: string[], path: string, kind?: string): Promise<void> {
  try {
    const all = await m.find(StaffMember, { where: { active: true }, relations: ['user'] });
    const leads = all.filter((s) => s.cityLead && !s.headOfOps && !!zoneId && s.zoneIds.includes(zoneId));
    const heads = all.filter((s) => s.headOfOps);
    await send(leads.length ? leads : heads.length ? heads : all.filter((s) => s.role === 'super_admin'), mail, subject, lines, path, kind);
  } catch {
    // The row on their dashboard still shows it.
  }
}

async function send(to: StaffMember[], mail: MailService, subject: string, lines: string[], path: string, kind?: string) {
  await Promise.allSettled(to.filter((s) => s.user?.email).map((s) => mail.sendAgentNotice(s.user!.email, subject, lines, { url: `${adminSiteUrl()}${path}`, label: 'Open it' }, undefined, false, kind)));
}
