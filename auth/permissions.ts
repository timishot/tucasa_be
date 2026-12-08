import { createAccessControl } from 'better-auth/plugins/access';
import { defaultStatements, userAc } from 'better-auth/plugins/admin/access';

/**
 * merge default permissions
 */
export const statement = {
  ...defaultStatements,
} as const;

export const ac = createAccessControl(statement);

/**
 * tenant role -> same permissions as default user
 */
export const tenant = ac.newRole({
  ...userAc.statements,
});

/**
 * landlord role -> same permissions as default user
 */
export const landlord = ac.newRole({
  ...userAc.statements,
});
