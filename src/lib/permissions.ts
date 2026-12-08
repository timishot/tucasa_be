import { createAccessControl } from 'better-auth/plugins/access';
import {
  defaultStatements,
  adminAc,
  userAc,
} from 'better-auth/plugins/admin/access';
import { Role } from '@/common/enums/role.enum';

export const statement = {
  ...defaultStatements,
} as const;

export const ac = createAccessControl(statement);

// Admin keeps full user/session management permissions.
export const admin = ac.newRole({ ...adminAc.statements });

// Non-admin roles get the default user permissions (none on user/session
// management). App-level authorization is enforced with @Roles() in Nest.
export const tenant = ac.newRole({ ...userAc.statements });
export const landlord = ac.newRole({ ...userAc.statements });
export const agent = ac.newRole({ ...userAc.statements });

export const roles = {
  [Role.ADMIN]: admin,
  [Role.TENANT]: tenant,
  [Role.LANDLORD]: landlord,
  [Role.AGENT]: agent,
};
