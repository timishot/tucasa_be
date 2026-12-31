import { Users } from '@database/entities';
import { Landlord } from '@entities/landlord/landlord.entity';
import { AgentAssignment, AgentPermissions, DEFAULT_AGENT_PERMISSIONS } from '@entities/agent/agent-assignment.entity';
import { Property } from '@entities/property/property.entity';
import { getAllowedOrigins } from '@/config/origins.config';

/** User fields safe to show other parties (no auth or ban details). */
export type PublicUser = Pick<
  Users,
  'id' | 'email' | 'firstName' | 'lastName' | 'name' | 'image' | 'phoneNumber'
>;

export const toPublicUser = (user?: Users | null): PublicUser | null =>
  user
    ? {
        id: user.id,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        name: user.name,
        image: user.image,
        phoneNumber: user.phoneNumber,
      }
    : null;

export function landlordName(landlord: Landlord) {
  return (
    [landlord.user?.firstName, landlord.user?.lastName].filter(Boolean).join(' ') ||
    landlord.user?.name ||
    'A landlord'
  );
}

export function nameOf(user?: Pick<Users, 'firstName' | 'lastName' | 'name' | 'email'> | null) {
  return (
    [user?.firstName, user?.lastName].filter(Boolean).join(' ') ||
    user?.name ||
    user?.email ||
    'Someone'
  );
}

export function siteUrl() {
  return process.env.FRONTEND_URL ?? getAllowedOrigins()[0];
}

export function agentPortalUrl() {
  const url = new URL(siteUrl());
  url.host = `agent.${url.host}`;
  return url.origin;
}

export function permissionsOrDefault(p?: Partial<AgentPermissions>): AgentPermissions {
  return { ...DEFAULT_AGENT_PERMISSIONS, ...(p ?? {}) };
}

export function assignmentView(a: AgentAssignment) {
  const { agent, landlord, ...rest } = a;
  return {
    ...rest,
    agent: agent
      ? { id: agent.id, kind: agent.kind, status: agent.status, user: toPublicUser(agent.user) }
      : undefined,
    landlord: landlord
      ? { id: landlord.id, type: landlord.type, user: toPublicUser(landlord.user) }
      : undefined,
  };
}

export function propertyCard(p: Property) {
  return {
    id: p.id,
    status: p.status,
    propertyType: p.propertyType,
    title: p.title, listingType: p.listingType,
    street: p.street,
    address: p.address,
    lga: p.lga,
    state: p.state,
    price: Number(p.price),
    currency: p.currency,
    period: p.period,
    image: p.media?.imageUrls?.[0] ?? null,
    verifiedAt: p.verifiedAt,
    changesAsked: p.changesAsked,
    changesAskedAt: p.changesAskedAt,
    turnedDownFor: p.turnedDownFor,
    sentAt: p.sentAt,
    listedById: p.listedById,
    forLandlordSince: p.forLandlordSince,
    forIdCheckSince: p.forIdCheckSince,
    sentBackAt: p.sentBackAt,
    sentBackAbout: p.sentBackAbout,
    sentBackNote: p.sentBackNote,
    landlordNudges: p.landlordNudges,
    changeWaiting: !!p.agentChange,
    rentalConditions: p.rentalConditions ?? null,
  };
}
