/**
 * Whether the name and birthday on an account have to stay as they are, because TuCasa has an ID
 * that proves them or is looking at one: a tenant's, a landlord's, or a TuCasa agent's. Takes the user's id as $1.
 */
export const NAME_LOCKED = `(
  EXISTS (SELECT 1 FROM "identity_checks" c WHERE c."userId" = $1 AND c."status" IN ('pending', 'verified'))
  OR EXISTS (SELECT 1 FROM "landlord" l JOIN "landlord_verification" v ON v."landlordId" = l."id"
              WHERE l."userId" = $1 AND (v."identityVerificationStatus"::text = 'verified' OR (v."identityVerificationStatus"::text = 'pending' AND v."identityDocumentUrl" IS NOT NULL)))
  OR EXISTS (SELECT 1 FROM "agent_profile" g
              WHERE g."userId" = $1 AND (g."idCheckedAt" IS NOT NULL OR (g."kind"::text = 'tucasa' AND g."status"::text IN ('pending', 'active'))))
)`;
