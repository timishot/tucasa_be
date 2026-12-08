/**
 * Platform roles, stored in better-auth's `user.role` column.
 * The value is set server-side only (admin plugin / landlord onboarding),
 * never from client input.
 */
export enum Role {
  ADMIN = 'admin',
  TENANT = 'tenant',
  LANDLORD = 'landlord',
  AGENT = 'agent',
}

export const ALL_ROLES: Role[] = Object.values(Role);
