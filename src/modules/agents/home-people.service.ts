import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { Role, Users } from '@database/entities';
import { Property } from '@entities/property/property.entity';
import { personName } from '@/common/utils/format';
import { AgentsService } from './agents.service';

export interface Person {
  id: string;
  name: string | null;
  firstName: string | null;
  email: string;
  phone: string | null;
}

/** Everyone around a rented home. The agent answers if the home has one; otherwise the landlord does. */
export interface HomePeople {
  tenant: Person;
  landlord: Person;
  /** `pct` is what they take from the landlord's rent. */
  agent: (Person & { pct: number }) | null;
  answers: Person;
}

/** agent: looks after the home now. */
export type HomeRole = 'tenant' | 'landlord' | 'agent' | 'staff';

export function roleAt(user: Pick<Users, 'id' | 'role'>, p: HomePeople): HomeRole | null {
  if (p.tenant.id === user.id) return 'tenant';
  if (p.agent?.id === user.id) return 'agent';
  if (p.landlord.id === user.id) return 'landlord';
  return user.role === Role.ADMIN ? 'staff' : null;
}

/** What anyone around a home may see of it. Never the street. */
export const homeView = (p?: Property | null) => ({
  id: p?.id ?? null,
  title: p?.title ?? null, listingType: p?.listingType ?? null,
  lga: p?.lga ?? null,
  state: p?.state ?? null,
});

/** Who lives in a home, who owns it and who looks after it. */
@Injectable()
export class HomePeopleService {
  constructor(
    private readonly ds: DataSource,
    private readonly agents: AgentsService,
  ) {}

  async at(propertyId: string, tenant: Users): Promise<HomePeople> {
    const [home, now] = await Promise.all([
      this.ds.getRepository(Property).findOneOrFail({ where: { id: propertyId }, relations: ['landlord', 'landlord.user'] }),
      this.agents.agentLookingAfter(propertyId),
    ]);
    const landlord = this.person(home.landlord.user, home.landlord.phoneNumber);
    const agentUser = now && (await this.ds.getRepository(Users).findOne({ where: { id: now.userId } }));
    const agent = agentUser ? { ...this.person(agentUser), pct: Number(now.commissionPct) } : null;
    return { tenant: this.person(tenant), landlord, agent, answers: agent ?? landlord };
  }

  private person(u: Users, phone?: string | null): Person {
    const name = personName(u);
    return { id: u.id, name, firstName: u.firstName || name?.split(' ')[0] || null, email: u.email, phone: u.phoneNumber || phone || null };
  }
}
