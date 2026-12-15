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
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import {
  SubmitIdentityVerificationDto,
  SubmitPhoneVerificationDto,
} from '@/common/dto/landlord-verification.dto';
import {
  LandlordVerification,
  VerificationStatus,
} from '@entities/landlord/landlord-verification.entity';
import { Landlord } from '@entities/landlord/landlord.entity';
import { TwilioService } from '@/modules/twilio/twilio.service';

@Injectable()
export class VerificationService {
  private readonly logger = new Logger(VerificationService.name);

  constructor(
    @InjectRepository(LandlordVerification)
    private readonly verificationRepo: Repository<LandlordVerification>,
    @InjectRepository(Landlord)
    private readonly landlordRepo: Repository<Landlord>,
    private readonly twilioService: TwilioService,
  ) {}

  /**
   * The phone number being verified is always the one on the landlord
   * profile, never a number sent by the client.
   */
  private async getLandlordPhone(landlordId: string): Promise<string> {
    const landlord = await this.landlordRepo.findOne({
      where: { id: landlordId },
    });
    if (!landlord) {
      throw new NotFoundException(`Landlord with ID ${landlordId} not found`);
    }
    if (!landlord.phoneNumber) {
      throw new BadRequestException(
        'Add a phone number to your landlord profile before verifying it',
      );
    }
    return landlord.phoneNumber;
  }

  /** Send a one-time code to the landlord's phone (Twilio Verify). */
  async requestPhoneVerification(landlordId: string) {
    const phoneNumber = await this.getLandlordPhone(landlordId);
    try {
      await this.twilioService.sendOTP(phoneNumber);
    } catch (err) {
      this.logger.error(`Sending OTP failed: ${err.message}`);
      throw new ServiceUnavailableException(
        'Could not send a verification code. Please try again later.',
      );
    }
    return { sent: true };
  }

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

  async submitPhoneVerification(
    landlordId: string,
    dto: SubmitPhoneVerificationDto,
  ) {
    if (!dto.code) {
      throw new BadRequestException('Verification code is required');
    }
    const phoneNumber = await this.getLandlordPhone(landlordId);

    // Only mark the phone verified when Twilio confirms the code.
    let approved = false;
    try {
      const result = await this.twilioService.verifyOTP(phoneNumber, dto.code);
      approved = result.status === 'approved';
    } catch (err) {
      this.logger.warn(`OTP check failed: ${err.message}`);
      // Twilio answers 404 for an expired/used code; treat as not approved.
      if (err?.status && err.status !== 404) {
        throw new ServiceUnavailableException(
          'Could not check the verification code. Please try again later.',
        );
      }
    }
    if (!approved) {
      throw new BadRequestException('Invalid or expired verification code');
    }

    let verification = await this.findByLandlordId(landlordId);
    if (!verification) {
      verification = await this.create(landlordId);
    }

    verification.phoneVerificationStatus = VerificationStatus.VERIFIED;
    verification.phoneVerifiedAt = new Date();

    return this.verificationRepo.save(verification);
  }

  async submitIdentityVerification(
    landlordId: string,
    dto: SubmitIdentityVerificationDto,
  ) {
    let verification = await this.findByLandlordId(landlordId);
    if (!verification) {
      verification = await this.create(landlordId);
    }

    verification.identityVerificationStatus = VerificationStatus.PENDING;
    verification.identityDocumentType = dto.documentType;
    verification.identityDocumentUrl = dto.documentUrl;
    verification.rejectionReason = null;

    return this.verificationRepo.save(verification);
  }

  // ─── Admin approve / reject ───────────────────────────────

  async approveIdentity(landlordId: string, adminId?: string) {
    const verification = await this.findByLandlordId(landlordId);
    if (!verification) throw new NotFoundException('Verification not found');

    verification.identityVerificationStatus = VerificationStatus.VERIFIED;
    verification.identityVerifiedAt = new Date();
    verification.identityVerifiedBy = adminId ?? null;
    verification.rejectionReason = null;

    return this.verificationRepo.save(verification);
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

    return this.verificationRepo.save(verification);
  }

  // ─── User-facing status ───────────────────────────────────

  async getVerificationStatus(landlordId: string) {
    const verification = await this.findByLandlordId(landlordId);

    const landlord = await this.landlordRepo.findOne({
      where: { id: landlordId },
      relations: ['user'],
    });

    if (!verification) {
      return {
        emailVerified: landlord?.user?.emailVerified || false,
        phoneVerified: false,
        identityVerified: false,
        identityState: 'none',
        identityDocumentType: null,
        identityRejectionReason: null,
      };
    }

    return {
      emailVerified: landlord?.user?.emailVerified || false,
      phoneVerified:
        verification.phoneVerificationStatus === VerificationStatus.VERIFIED,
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
      data: rows.map((v) => this.mapToAdminDto(v)),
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

  private mapToAdminDto(v: LandlordVerification) {
    const landlord = v.landlord;
    const user = landlord?.user;

    return {
      id: v.id,
      landlordId: v.landlordId,

      phoneVerificationStatus: v.phoneVerificationStatus,
      phoneVerifiedAt: v.phoneVerifiedAt,

      identityVerificationStatus: v.identityVerificationStatus,
      identityDocumentType: v.identityDocumentType,
      identityDocumentUrl: v.identityDocumentUrl,
      identityVerifiedAt: v.identityVerifiedAt,
      identityVerifiedBy: v.identityVerifiedBy,
      rejectionReason: v.rejectionReason,

      createdAt: v.createdAt,
      updatedAt: v.updatedAt,

      landlord: landlord
        ? {
          id: landlord.id,
          userId: landlord.userId,
          type: landlord.type,
          status: landlord.status,
          country: landlord.country,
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