import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import type { StaffMember } from '@entities/staff/staff-member.entity';
import { LANDLORD_ZONES_OF_USER, TENANT_ZONES } from '@/modules/staff/staff-items.service';
import type { ChecksDto } from './desk.dto';
import { Filter, like, PAGE, personAs } from './sql';
import { ZonesService } from './zones.service';

/** Everyone's ID in one list. A landlord's and a tenant's are kept apart in the database. */
const CHECKS = `(
  SELECT 'person' AS "kind", c."userId" AS "id", c."userId", c."documentType"::text AS "document", c."sentAt", c."checkedAt" AS "decidedAt", CASE c."status" WHEN 'pending' THEN 'waiting' WHEN 'verified' THEN 'approved' ELSE 'rejected' END AS "step", c."reason"
    FROM "identity_checks" c WHERE c."status" IN ('pending', 'verified', 'rejected')
  UNION ALL
  SELECT 'landlord', v."landlordId", l."userId", v."identityDocumentType"::text, v."updatedAt", v."identityVerifiedAt", CASE v."identityVerificationStatus"::text WHEN 'pending' THEN 'waiting' WHEN 'verified' THEN 'approved' ELSE 'rejected' END, v."rejectionReason"
    FROM "landlord_verification" v JOIN "landlord" l ON l."id" = v."landlordId" WHERE v."identityVerificationStatus"::text IN ('pending', 'verified', 'rejected') AND (v."identityVerificationStatus"::text <> 'pending' OR v."identityDocumentUrl" IS NOT NULL)
  UNION ALL
  SELECT 'company', v."landlordId", l."userId", 'cac', v."updatedAt", v."cacDecidedAt", CASE v."cacStatus"::text WHEN 'pending' THEN 'waiting' WHEN 'verified' THEN 'approved' ELSE 'rejected' END, v."cacReason"
    FROM "landlord_verification" v JOIN "landlord" l ON l."id" = v."landlordId" WHERE v."cacStatus"::text IN ('pending', 'verified', 'rejected')
) c`;

@Injectable()
export class ChecksService {
  constructor(
    private readonly ds: DataSource,
    private readonly zones: ZonesService,
  ) {}

  async list(me: StaffMember, q: ChecksDto) {
    const page = q.page ?? 1;
    const status = q.status ?? 'waiting';
    const from = `FROM ${CHECKS} JOIN "user" u ON u."id" = c."userId" AND u."deletedAt" IS NULL`;
    const zones = await this.zones.seen(me, q);
    const base = () => {
      const f = new Filter();
      if (zones) f.and(this.zones.people(`(${TENANT_ZONES} || ${LANDLORD_ZONES_OF_USER})`, q), zones);
      return f;
    };
    const [f, all] = [base().and(`c."step" = ?`, status), base()];
    if (q.search) {
      const s = like(q.search);
      f.and(`${personAs('u')} ILIKE ? OR u."email" ILIKE ?`, s, s);
    }
    const [items, [{ total }], counts] = await Promise.all([
      this.ds.query(
        `SELECT c.*, ${personAs('u')} AS "name", u."email", u."image", u."role"::text AS "role" ${from} ${f.sql} ORDER BY ${status === 'waiting' ? 'c."sentAt" ASC' : 'c."decidedAt" DESC NULLS LAST'}, c."id" LIMIT ${PAGE} OFFSET ${(page - 1) * PAGE}`,
        f.args,
      ),
      this.ds.query(`SELECT COUNT(*)::int AS total ${from} ${f.sql}`, f.args),
      this.ds.query(`SELECT c."step", COUNT(*)::int AS "n" ${from} ${all.sql} GROUP BY 1`, all.args),
    ]);
    return { items, total, page, limit: PAGE, counts: { waiting: 0, approved: 0, rejected: 0, ...Object.fromEntries(counts.map((c: any) => [c.step, c.n])) } };
  }
}
