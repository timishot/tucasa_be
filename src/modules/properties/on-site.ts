// modules/properties/on-site.ts: live homes tenants can find. A suspended landlord's homes stay "published"
// but are hidden everywhere until the suspension is lifted.

/** SQL for a home under this alias. */
export const hostAllowed = (home = 'p') =>
  `NOT EXISTS (SELECT 1 FROM "landlord" "hl" JOIN "user" "hu" ON "hu"."id" = "hl"."userId" WHERE "hl"."id" = ${home}."landlordId" AND "hu"."banned")`;

export const onSite = (home = 'p') => `${home}."status" = 'published' AND ${hostAllowed(home)}`;
