import { MigrationInterface, QueryRunner } from 'typeorm';

/** An invited agent or tenant is linked to their account only once they say yes. */
export class InvitesWaitForYes1802200000000 implements MigrationInterface {
  name = 'InvitesWaitForYes1802200000000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "landlord_tenant" ADD "acceptedById" uuid, ADD "declinedAt" timestamptz`);
    await q.query(`ALTER TABLE "landlord_tenant" ADD CONSTRAINT "FK_landlord_tenant_acceptedById" FOREIGN KEY ("acceptedById") REFERENCES "user"("id") ON DELETE SET NULL`);
    await q.query(`CREATE INDEX "IDX_landlord_tenant_acceptedById" ON "landlord_tenant" ("acceptedById")`);
    await q.query(`CREATE INDEX "IDX_landlord_tenant_email" ON "landlord_tenant" (LOWER("email"))`);
    // Tenants who already have a chat with this landlord about the home don't need to be asked.
    await q.query(`UPDATE "landlord_tenant" t SET "acceptedById" = u."id" FROM "user" u
      WHERE LOWER(u."email") = LOWER(t."email") AND u."emailVerified" = true
      AND EXISTS (SELECT 1 FROM "conversation" c WHERE c."propertyId" = t."propertyId"
        AND ((c."participantOneId" = u."id" AND c."participantTwoId" = t."landlordUserId") OR (c."participantTwoId" = u."id" AND c."participantOneId" = t."landlordUserId")))`);
    await q.query(`UPDATE "agent_assignment" SET "agentId" = NULL WHERE "status" = 'pending' AND "source" = 'landlord_invite' AND "inviteEmail" IS NOT NULL`);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP INDEX "IDX_landlord_tenant_email"`);
    await q.query(`ALTER TABLE "landlord_tenant" DROP COLUMN "acceptedById", DROP COLUMN "declinedAt"`);
  }
}
