import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { DataSource, In } from 'typeorm';
import { Role } from '@/common/enums/role.enum';
import { stayOf } from '@/modules/booking/tenancy';
import { BookingsService } from '@/modules/booking/booking.service';
import { MarketplaceService } from '@/modules/marketplace/marketplace.service';
import { DocumentsService } from '@/modules/minio/documents.service';
import { MinioService } from '@/modules/minio/minio.service';
import { ViewingMoneyService } from '@/modules/viewings/viewing-money.service';
import { Users } from '@database/entities';
import type { IdentityCheck } from '@entities/auth/identity-check.entity';
import { Booking, BookingStatus } from '@entities/booking/booking.entity';
import { ItemStatus, MarketItem } from '@entities/marketplace/market-item.entity';

const DATE = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Africa/Lagos' });
/** After a stay ends, how long its caution fee may take to appear as a move-out. */
const SETTLING_DAYS = 14;
/** What everyone else sees in place of their name. */
const GONE = 'Former tenant';

/**
 * Deleting an account. Payments, stays and agreements have to be kept, so the person is taken off
 * the account rather than the row being removed: nothing left says who they were.
 */
@Injectable()
export class AccountService {
  constructor(
    private readonly ds: DataSource,
    private readonly bookings: BookingsService,
    private readonly viewings: ViewingMoneyService,
    private readonly market: MarketplaceService,
    private readonly files: MinioService,
    private readonly documents: DocumentsService,
  ) {}

  /** Why the account can't be deleted yet, in words for them. Null when it can. */
  async blockedBy(user: Users): Promise<string | null> {
    if (user.role !== Role.TENANT) return 'Message TuCasa Help to close a landlord or agent account. We check your homes and payouts first.';
    const living = await this.ds.getRepository(Booking).findOne({ where: { userId: user.id, status: BookingStatus.COMPLETED }, order: { moveInDate: 'DESC' } });
    if (living)
      return `You have a home until ${DATE.format(new Date(stayOf(living).to))}. You can delete your account after you move out and your caution fee is settled.`;
    const [{ settling, refunding }] = await this.ds.query(
      `SELECT EXISTS (SELECT 1 FROM "bookings" b LEFT JOIN "move_outs" m ON m."bookingId" = b."id"
                       WHERE b."userId" = $1
                         AND (m."status" <> 'closed'
                              OR (m."id" IS NULL AND b."status" = 'expired' AND b."completedAt" IS NOT NULL AND b."updatedAt" > now() - $2 * interval '1 day'))) AS "settling",
              EXISTS (SELECT 1 FROM "refunds" r JOIN "bookings" b ON b."id" = r."bookingId"
                       WHERE b."userId" = $1 AND r."status" NOT IN ('SUCCESS', 'REJECTED')) AS "refunding"`,
      [user.id, SETTLING_DAYS],
    );
    if (settling) return 'Your move-out is still being settled. You can delete your account once your caution fee is sorted out.';
    if (refunding) return 'You have a refund on the way. You can delete your account once it reaches you.';
    return null;
  }

  async delete(user: Users): Promise<void> {
    const blocked = await this.blockedBy(user);
    if (blocked) throw new ConflictException(blocked);

    // Through the usual services first, so landlords, buyers and refunds are handled as they always are.
    const open = await this.ds.getRepository(Booking).find({ where: { userId: user.id, status: In([BookingStatus.PENDING, BookingStatus.CONFIRMED]) } });
    for (const b of open) {
      await this.bookings.cancelBooking(b.id, user.id, 'The tenant deleted their account');
      await this.viewings.cancelForBooking(b.id, 'tenant');
    }
    const selling = await this.ds.getRepository(MarketItem).find({ where: { sellerId: user.id, status: In([ItemStatus.SELLING, ItemStatus.RESERVED]) } });
    for (const item of selling) await this.market.remove(user.id, item.id);

    const { files, stays } = await this.ds.transaction(async (tx) => {
      const [row] = await tx.query(`SELECT "deletedAt" FROM "user" WHERE "id" = $1 FOR UPDATE`, [user.id]);
      if (!row || row.deletedAt) throw new BadRequestException('This account is already deleted.');
      const [checks] = await tx.query(`DELETE FROM "identity_checks" WHERE "userId" = $1 RETURNING "files"`, [user.id]);
      await tx.query(`DELETE FROM "message" WHERE "senderId" = $1`, [user.id]);
      await tx.query(
        `UPDATE "conversation" c SET "lastMessage" = (SELECT m."content" FROM "message" m WHERE m."conversationId" = c."id" ORDER BY m."createdAt" DESC LIMIT 1)
          WHERE $1 IN (c."participantOneId", c."participantTwoId")`,
        [user.id],
      );
      // What they wrote and sent with requests that never became a stay.
      await tx.query(`UPDATE "bookings" SET "documents" = '[]', "specialRequests" = NULL WHERE "userId" = $1 AND "completedAt" IS NULL`, [user.id]);
      await tx.query(`UPDATE "agent_profile" SET "idDocumentUrl" = NULL WHERE "userId" = $1`, [user.id]);
      const stays: { url: string }[] = await tx.query(`SELECT d->>'url' AS "url" FROM "bookings", json_array_elements(CASE WHEN json_typeof("documents") = 'array' THEN "documents" ELSE '[]'::json END) d WHERE "userId" = $1`, [user.id]);
      for (const table of ['wishlists', 'saved_item', 'saved_places', 'saved_searches', 'notifications', 'twoFactor', 'account', 'session'])
        await tx.query(`DELETE FROM "${table}" WHERE "userId" = $1`, [user.id]);
      await tx.query(`DELETE FROM "city_requests" WHERE "userId" = $1 OR "email" = $2`, [user.id, user.email.toLowerCase()]);
      await tx.query(
        `UPDATE "user" SET "name" = $2, "firstName" = $2, "lastName" = '', "email" = 'deleted-' || "id" || '@deleted.invalid', "emailVerified" = false,
                "image" = '', "dateOfBirth" = NULL, "phoneNumber" = NULL, "phoneNumberVerified" = false, "occupation" = NULL, "bio" = NULL, "languages" = NULL,
                "notificationPrefs" = NULL, "twoFactorEnabled" = false, "banned" = true, "banReason" = 'Account deleted', "deletedAt" = now()
          WHERE "id" = $1`,
        [user.id, GONE],
      );
      return { files: (checks as IdentityCheck[]).flatMap((c) => c.files.map((f) => f.key)), stays };
    });
    // The account is gone either way; a file that won't delete is logged there.
    await this.files.removePrivate(files);
    await this.documents.forget(user.id, stays.map((d) => d.url));
  }
}
