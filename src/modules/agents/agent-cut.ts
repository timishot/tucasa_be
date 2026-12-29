// modules/agents/agent-cut.ts: who earns on a booking, worked out when someone says yes and then kept on it.
import type { EntityManager } from 'typeorm';
import { AgentAssignment, AssignmentStatus } from '@entities/agent/agent-assignment.entity';
import { AgentProfile } from '@entities/agent/agent-profile.entity';
import type { AgentCut, Booking } from '@entities/booking/booking.entity';
import { Property } from '@entities/property/property.entity';

export type Accepted = Pick<Booking, 'confirmedBy' | 'confirmedAt' | 'propertyId'> & { agentCut?: AgentCut | null };

/** Only the agent who accepted it, under an assignment that was live for this home when they did. */
export async function agentCutAt(em: EntityManager, booking: Accepted): Promise<AgentCut | null> {
  if (booking.agentCut) return booking.agentCut;
  if (!booking.confirmedBy) return null;
  const agent = await em.findOne(AgentProfile, { where: { userId: booking.confirmedBy } });
  if (!agent) return null;
  const property = await em.findOne(Property, { where: { id: booking.propertyId }, select: { id: true, landlordId: true } });
  if (!property) return null;

  const when = booking.confirmedAt ?? new Date();
  const assignments = await em.find(AgentAssignment, {
    where: { agentId: agent.id, landlordId: property.landlordId },
    order: { createdAt: 'DESC' },
  });
  const assignment = assignments.find(
    (a) =>
      a.status !== AssignmentStatus.PENDING &&
      a.createdAt <= when &&
      (!a.endedAt || a.endedAt >= when) &&
      (!a.propertyIds?.length || a.propertyIds.includes(property.id)),
  );
  if (!assignment || !(assignment.commissionPct > 0)) return null;
  return { agentId: agent.id, assignmentId: assignment.id, commissionPct: assignment.commissionPct };
}
