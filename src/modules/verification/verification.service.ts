// // modules/verification/verification.service.ts
// import { Injectable, NotFoundException } from '@nestjs/common';
// import { InjectRepository } from '@nestjs/typeorm';
// import { Repository } from 'typeorm';
//
// import {
//   SubmitIdentityVerificationDto,
//   SubmitPhoneVerificationDto,
// } from '@/common/dto/landlord-verification.dto';
// import {
//   LandlordVerification,
//   VerificationStatus,
// } from '@entities/landlord/landlord-verification.entity';
// import { Landlord } from '@entities/landlord/landlord.entity';
//
//
// @Injectable()
// export class VerificationService {
//   constructor(
//     @InjectRepository(LandlordVerification)
//     private readonly verificationRepo: Repository<LandlordVerification>,
//     @InjectRepository(Landlord)
//     private readonly landlordRepo: Repository<Landlord>,
//   ) {}
//
//   async create(landlordId: string) {
//     const landlord = await this.landlordRepo.findOne({
//       where: { id: landlordId },
//     });
//     if (!landlord) throw new NotFoundException('Landlord not found');
//
//     const verification = this.verificationRepo.create({
//       landlordId,
//       landlord,
//     });
//
//     return this.verificationRepo.save(verification);
//   }
//
//   async findByLandlordId(landlordId: string) {
//     return this.verificationRepo.findOne({
//       where: { landlordId },
//     });
//   }
//
//   async submitPhoneVerification(
//     landlordId: string,
//     dto: SubmitPhoneVerificationDto,
//   ) {
//     let verification = await this.findByLandlordId(landlordId);
//     if (!verification) {
//       verification = await this.create(landlordId);
//     }
//
//     // In production, verify with SMS service
//     verification.phoneVerificationStatus = VerificationStatus.VERIFIED;
//     verification.phoneVerifiedAt = new Date();
//
//     return this.verificationRepo.save(verification);
//   }
//
//   async submitIdentityVerification(
//     landlordId: string,
//     dto: SubmitIdentityVerificationDto,
//   ) {
//     let verification = await this.findByLandlordId(landlordId);
//     if (!verification) {
//       verification = await this.create(landlordId);
//     }
//
//     verification.identityVerificationStatus = VerificationStatus.PENDING;
//     verification.identityDocumentType = dto.documentType;
//     verification.identityDocumentUrl = dto.documentUrl;
//
//     return this.verificationRepo.save(verification);
//   }
//
//   async approveIdentity(landlordId: string) {
//     const verification = await this.findByLandlordId(landlordId);
//     if (!verification) throw new NotFoundException('Verification not found');
//
//     verification.identityVerificationStatus = VerificationStatus.VERIFIED;
//     verification.identityVerifiedAt = new Date();
//     verification.identityVerifiedBy = 'admin';
//
//     return this.verificationRepo.save(verification);
//   }
//
//   async rejectIdentity(landlordId: string, reason: string) {
//     const verification = await this.findByLandlordId(landlordId);
//     if (!verification) throw new NotFoundException('Verification not found');
//
//     verification.identityVerificationStatus = VerificationStatus.REJECTED;
//     verification.rejectionReason = reason;
//
//     return this.verificationRepo.save(verification);
//   }
//
//   // Current implementation - INCORRECT
//   async getVerificationStatus(landlordId: string) {
//     const verification = await this.findByLandlordId(landlordId);
//
//
//     const landlord = await this.landlordRepo.findOne({
//       where: { id: landlordId },
//       relations: ['user'],
//     });
//
//     if (!verification) {
//       return {
//         emailVerified: landlord?.user?.emailVerified || false,
//         phoneVerified: false,
//         identityVerified: false,
//       };
//     }
//
//     return {
//       emailVerified: landlord?.user?.emailVerified || false,
//       phoneVerified:
//         verification.phoneVerificationStatus === VerificationStatus.VERIFIED,
//       identityVerified:
//         verification.identityVerificationStatus === VerificationStatus.VERIFIED,
//     };
//   }
// }

// modules/verification/verification.service.ts
import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';

import {
  SubmitIdentityVerificationDto,
} from '@/common/dto/landlord-verification.dto';
import {
  LandlordVerification,
  VerificationStatus,
} from '@entities/landlord/landlord-verification.entity';
import { Landlord, LandlordType } from '@entities/landlord/landlord.entity';
import { NotificationsService } from '@/modules/notifications/notifications.service';
import { createHash, randomUUID } from 'crypto';
import { idFileType, type UploadedDocument } from '@/common/utils/file-type';
import { MinioService, PRIVATE_FILE } from '@/modules/minio/minio.service';

@Injectable()
export class VerificationService {
  private readonly logger = new Logger(VerificationService.name);

  constructor(
    @InjectRepository(LandlordVerification)
    private readonly verificationRepo: Repository<LandlordVerification>,
    @InjectRepository(Landlord)
    private readonly landlordRepo: Repository<Landlord>,
    private readonly files: MinioService,
    private readonly notifications: NotificationsService,
  ) {}

  // ─── Existing user-facing methods ─────────────────────────

  async create(landlordId: string) {
    const landlord = await this.landlordRepo.findOne({
      where: { id: landlordId },
    });
    if (!landlord) throw new NotFoundException('Landlord not found');

    const verification = this.verificationRepo.create({
      landlordId,
      landlord,
    });

    return this.verificationRepo.save(verification);
  }

  async findByLandlordId(landlordId: string) {
    return this.verificationRepo.findOne({
      where: { landlordId },
    });
  }

  async submitIdentityVerification(
    landlordId: string,
    dto: SubmitIdentityVerificationDto,
    file?: UploadedDocument,
  ) {
    if (!file?.buffer?.length) throw new BadRequestException('Add a photo of your ID');
    const kind = idFileType(file.buffer);
    if (!kind) throw new BadRequestException('Use a JPG, PNG or PDF');

    let verification = await this.findByLandlordId(landlordId);
    if (!verification) {
      verification = await this.create(landlordId);
    }

    // IDs live in the private store; staff open them through short-lived links.
    const key = `landlord-id/${landlordId}/${randomUUID()}.${kind.ext}`;
    await this.files.putPrivate(key, file.buffer, kind.type);
    const replaced = verification.identityDocumentUrl;

    verification.identityVerificationStatus = VerificationStatus.PENDING;
    verification.identityDocumentType = dto.documentType;
    verification.identityDocumentUrl = `${PRIVATE_FILE}${key}`;
    verification.rejectionReason = null;
    await this.verificationRepo.save(verification);

    if (replaced?.startsWith(PRIVATE_FILE)) await this.files.removePrivate([replaced.slice(PRIVATE_FILE.length)]);
    return this.getVerificationStatus(landlordId);
  }

  // ─── Admin approve / reject ───────────────────────────────

  async approveIdentity(landlordId: string, adminId?: string) {
    const verification = await this.findByLandlordId(landlordId);
    if (!verification) throw new NotFoundException('Verification not found');

    verification.identityVerificationStatus = VerificationStatus.VERIFIED;
    verification.identityVerifiedAt = new Date();
    verification.identityVerifiedBy = adminId ?? null;
    verification.rejectionReason = null;

    const saved = await this.verificationRepo.save(verification);
    await this.tellLandlord(landlordId, 'id', 'We checked your ID, and it passed.', 'See your details');
    return saved;
  }

  async rejectIdentity(
    landlordId: string,
    reason: string,
    adminId?: string,
  ) {
    const verification = await this.findByLandlordId(landlordId);
    if (!verification) throw new NotFoundException('Verification not found');

    verification.identityVerificationStatus = VerificationStatus.REJECTED;
    verification.rejectionReason = reason;
    verification.identityVerifiedBy = adminId ?? null;

    const saved = await this.verificationRepo.save(verification);
    await this.tellLandlord(landlordId, 'id', `We couldn't accept your ID: ${reason} Send a new photo or scan.`, 'Send it again');
    return saved;
  }

  // ─── An agency's CAC certificate ───────────────────────────

  async sendCertificate(landlordId: string, file?: UploadedDocument) {
    const landlord = await this.landlordRepo.findOne({ where: { id: landlordId } });
    if (landlord?.type !== LandlordType.AGENCY) throw new BadRequestException('Only agencies send a CAC certificate');
    if (!landlord.cacNumber) throw new BadRequestException({ code: 'BUSINESS_NEEDED', message: 'Add your business details first' });
    const kind = file?.buffer?.length ? idFileType(file.buffer) : null;
    if (!file?.buffer?.length) throw new BadRequestException('Add your CAC certificate');
    if (!kind) throw new BadRequestException('Use a JPG, PNG or PDF');
    const verification = (await this.findByLandlordId(landlordId)) ?? (await this.create(landlordId));
    if (verification.cacStatus === 'verified') throw new BadRequestException('Your certificate is already checked');

    const key = `landlord-cac/${landlordId}/${randomUUID()}.${kind.ext}`;
    await this.files.putPrivate(key, file.buffer, kind.type);
    const replaced = verification.cacDocumentKey;
    await this.verificationRepo.update(verification.id, { cacStatus: 'pending', cacDocumentKey: key, cacReason: null, cacDecidedAt: null, cacDecidedBy: null });
    if (replaced) await this.files.removePrivate([replaced]);
    return this.getVerificationStatus(landlordId);
  }

  /** Changes whenever the certificate or the company's details do. */
  private seenOf(landlord: Landlord, cacDocumentKey: string | null) {
    const { businessName, cacNumber, businessRole, officeAddress } = landlord;
    return createHash('sha256').update(JSON.stringify([cacDocumentKey, businessName, cacNumber, businessRole, officeAddress])).digest('hex');
  }

  async decideCertificate(landlordId: string, yes: boolean, staffId: string, reason?: string, seen?: string) {
    if (!yes && !reason?.trim()) throw new BadRequestException('Say why, so they know what to send');
    const verification = await this.findByLandlordId(landlordId);
    if (!verification) throw new NotFoundException('Verification not found');
    const done = await this.verificationRepo.manager.transaction(async (m) => {
      // Locked, so the details can't change between this look and the answer.
      const landlord = await m.findOneOrFail(Landlord, { where: { id: landlordId }, lock: { mode: 'pessimistic_write' } });
      const now = await m.findOneOrFail(LandlordVerification, { where: { id: verification.id } });
      if (yes && now.cacStatus === 'pending' && seen !== this.seenOf(landlord, now.cacDocumentKey))
        throw new ConflictException({ code: 'DETAILS_CHANGED', message: 'They changed their company details or certificate while you were looking. Open it again and check.' });
      return m.update(
        LandlordVerification,
        { id: verification.id, cacStatus: 'pending', cacDocumentKey: now.cacDocumentKey ?? IsNull() },
        { cacStatus: yes ? 'verified' : 'rejected', cacReason: yes ? null : reason!.trim(), cacDecidedAt: new Date(), cacDecidedBy: staffId },
      );
    });
    if (!done.affected) throw new BadRequestException('There is no certificate waiting to be checked');
    await this.tellLandlord(
      landlordId,
      'cac',
      yes ? 'We checked your CAC certificate. Your business details are confirmed.' : `We couldn't accept your CAC certificate: ${reason!.trim()} Send it again.`,
      yes ? 'See your details' : 'Send it again',
    );
    return this.findOneForAdmin(landlordId);
  }

  private async tellLandlord(landlordId: string, what: 'id' | 'cac', text: string, label: string) {
    const landlord = await this.landlordRepo.findOne({ where: { id: landlordId }, select: { id: true, userId: true } });
    if (!landlord) return;
    await this.notifications.tell(landlord.userId, { key: `check:${what}:${Date.now()}`, text, link: { label, href: '/landlord/profile/edit?section=documents' }, hosts: true });
  }

  // ─── User-facing status ───────────────────────────────────

  async getVerificationStatus(landlordId: string) {
    const verification = await this.findByLandlordId(landlordId);

    const landlord = await this.landlordRepo.findOne({
      where: { id: landlordId },
      relations: ['user'],
    });
    const phoneNumber = landlord?.user?.phoneNumber || landlord?.phoneNumber || null;
    const agency = landlord?.type === LandlordType.AGENCY;

    if (!verification) {
      return {
        emailVerified: landlord?.user?.emailVerified || false,
        phoneVerified: !!landlord?.user?.phoneNumberVerified,
        phoneNumber,
        identityVerified: false,
        identityState: 'none',
        identityDocumentType: null,
        identityRejectionReason: null,
        /** An agency's CAC certificate. Null for a private landlord. */
        certificate: agency ? { state: 'none', reason: null } : null,
      };
    }

    return {
      emailVerified: landlord?.user?.emailVerified || false,
      // Checked on the account, or on the landlord profile before accounts kept a number.
      phoneVerified:
        !!landlord?.user?.phoneNumberVerified || verification.phoneVerificationStatus === VerificationStatus.VERIFIED,
      phoneNumber,
      identityVerified:
        verification.identityVerificationStatus ===
        VerificationStatus.VERIFIED,
      /** Where the ID check is: not sent yet, waiting for us, checked, or turned down (with why). */
      identityState: !verification.identityDocumentUrl
        ? 'none'
        : verification.identityVerificationStatus === VerificationStatus.VERIFIED
          ? 'verified'
          : verification.identityVerificationStatus === VerificationStatus.REJECTED
            ? 'rejected'
            : 'pending',
      identityDocumentType: verification.identityDocumentUrl ? verification.identityDocumentType : null,
      identityRejectionReason:
        verification.identityVerificationStatus === VerificationStatus.REJECTED ? verification.rejectionReason : null,
      certificate: agency ? { state: verification.cacStatus, reason: verification.cacStatus === 'rejected' ? verification.cacReason : null } : null,
    };
  }

  // ─── Admin list ───────────────────────────────────────────

  async findAllForAdmin(filters: {
    status?: VerificationStatus;
    search?: string;
    page?: number;
    limit?: number;
  }) {
    const page = Math.max(1, filters.page ?? 1);
    const limit = Math.min(100, Math.max(1, filters.limit ?? 20));

    const qb = this.verificationRepo
      .createQueryBuilder('v')
      .leftJoinAndSelect('v.landlord', 'landlord')
      .leftJoinAndSelect('landlord.user', 'user')
      .orderBy('v.updatedAt', 'DESC')
      .skip((page - 1) * limit)
      .take(limit);

    if (filters.status) {
      qb.andWhere('v.identityVerificationStatus = :status', {
        status: filters.status,
      });
    }

    if (filters.search?.trim()) {
      const q = `%${filters.search.trim().toLowerCase()}%`;
      qb.andWhere(
        `(LOWER(user.email) LIKE :q
          OR LOWER(user.firstName) LIKE :q
          OR LOWER(user.lastName) LIKE :q
          OR LOWER(landlord.country) LIKE :q)`,
        { q },
      );
    }

    const [rows, total] = await qb.getManyAndCount();

    return {
      data: await Promise.all(rows.map((v) => this.mapToAdminDto(v))),
      total,
      page,
      limit,
    };
  }

  // ─── Admin single ─────────────────────────────────────────

  async findOneForAdmin(landlordId: string) {
    const verification = await this.verificationRepo.findOne({
      where: { landlordId },
      relations: ['landlord', 'landlord.user'],
    });

    if (!verification) {
      throw new NotFoundException(
        `Verification for landlord ${landlordId} not found`,
      );
    }

    return this.mapToAdminDto(verification);
  }

  // ─── Admin stats ──────────────────────────────────────────

  async getAdminStats() {
    const [pending, verified, rejected, total] = await Promise.all([
      this.verificationRepo.count({
        where: { identityVerificationStatus: VerificationStatus.PENDING },
      }),
      this.verificationRepo.count({
        where: { identityVerificationStatus: VerificationStatus.VERIFIED },
      }),
      this.verificationRepo.count({
        where: { identityVerificationStatus: VerificationStatus.REJECTED },
      }),
      this.verificationRepo.count(),
    ]);

    return { pending, verified, rejected, total };
  }

  // ─── DTO mapper ───────────────────────────────────────────

  /** IDs sent before the private store was added still have an ordinary address. */
  private async openableUrl(stored: string | null) {
    return stored?.startsWith(PRIVATE_FILE) ? this.files.privateLink(stored.slice(PRIVATE_FILE.length)) : stored;
  }

  private async mapToAdminDto(v: LandlordVerification) {
    const landlord = v.landlord;
    const user = landlord?.user;

    return {
      id: v.id,
      landlordId: v.landlordId,

      phoneVerificationStatus: v.phoneVerificationStatus,
      phoneVerifiedAt: v.phoneVerifiedAt,

      identityVerificationStatus: v.identityVerificationStatus,
      identityDocumentType: v.identityDocumentType,
      identityDocumentUrl: await this.openableUrl(v.identityDocumentUrl),
      identityVerifiedAt: v.identityVerifiedAt,
      identityVerifiedBy: v.identityVerifiedBy,
      rejectionReason: v.rejectionReason,

      certificate:
        landlord?.type === LandlordType.AGENCY
          ? { state: v.cacStatus, reason: v.cacReason, decidedAt: v.cacDecidedAt, seen: this.seenOf(landlord, v.cacDocumentKey), url: v.cacDocumentKey ? await this.files.privateLink(v.cacDocumentKey) : null }
          : null,

      createdAt: v.createdAt,
      updatedAt: v.updatedAt,

      landlord: landlord
        ? {
          id: landlord.id,
          userId: landlord.userId,
          type: landlord.type,
          status: landlord.status,
          country: landlord.country,
          businessName: landlord.businessName,
          cacNumber: landlord.cacNumber,
          businessRole: landlord.businessRole,
          officeAddress: landlord.officeAddress,
          homesRange: landlord.homesRange,
          areas: landlord.areas,
          phoneNumber: landlord.phoneNumber,
          verifiedAt: landlord.verifiedAt,
          user: user
            ? {
              id: user.id,
              firstName: user.firstName,
              lastName: user.lastName,
              email: user.email,
              emailVerified: user.emailVerified,
              phoneNumberVerified: user.phoneNumberVerified,
              image: user.image,
              createdAt: user.createdAt,
            }
            : null,
        }
        : null,
    };
  }
}