import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Property } from '@entities/property/property.entity';
import { AgentsService } from '@/modules/agents/agents.service';
import { MailService } from '@/modules/mail/mail.service';

type Host = { userId: string; isAgent: boolean; email: string; name: string | null };

/** Who shows a home, and emailing them. */
@Injectable()
export class ViewingHostsService {
  private readonly logger = new Logger(ViewingHostsService.name);

  constructor(
    @InjectRepository(Property) private readonly properties: Repository<Property>,
    private readonly agents: AgentsService,
    private readonly mail: MailService,
  ) {}

  /** The agent looking after the home, else the landlord. */
  async hostFor(propertyId: string): Promise<Host> {
    const agent = await this.agents.agentLookingAfter(propertyId);
    if (agent) return { userId: agent.userId, isAgent: true, email: agent.email, name: agent.name };
    const property = await this.properties.findOne({
      where: { id: propertyId },
      relations: ['landlord', 'landlord.user'],
    });
    if (!property) throw new NotFoundException('Home not found');
    const u = property.landlord.user;
    return { userId: u.id, isAgent: false, email: u.email, name: u.name ?? null };
  }

  /** Emails the landlord, and the agent if the home has one. */
  async tellOwners(propertyId: string, subject: string, lines: string[]) {
    const property = await this.properties.findOne({ where: { id: propertyId }, relations: ['landlord', 'landlord.user'] });
    const agent = await this.agents.agentLookingAfter(propertyId);
    await this.notify(property?.landlord?.user?.email, subject, lines);
    await this.notify(agent?.email, subject, lines);
  }

  async notify(to: string | undefined, subject: string, lines: string[]) {
    if (!to) return;
    try {
      await this.mail.sendAgentNotice(to, subject, lines);
    } catch (err) {
      this.logger.warn(`Email "${subject}" to ${to} failed: ${err.message}`);
    }
  }
}
