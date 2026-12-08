// // modules/verification/verification.controller.ts
// import {
//   Body,
//   Controller,
//   Get,
//   Post,
//   Put,
//   Param,
//   UseGuards,
//   NotFoundException,
//   BadRequestException,
// } from '@nestjs/common';
// import { ApiOperation, ApiTags } from '@nestjs/swagger';
//
//
// import { Roles } from '@thallesp/nestjs-better-auth';
// import { Roles as ROLE } from '@/lib/auth';
// import { CurrentUser } from '@/common/decorators/current-user.decorator';
// import { Users } from '@/database/entities';
// import {
//   RejectIdentityVerificationDto,
//   SubmitIdentityVerificationDto,
//   SubmitPhoneVerificationDto,
// } from '@/common/dto/landlord-verification.dto';
// import { LandlordsService } from '@/modules/landords/landlords.service';
// import { VerificationService } from '@/modules/verification/verification.service';
//
// @ApiTags('Verification')
// @Controller('verification')
// export class VerificationController {
//   constructor(
//     private readonly verificationService: VerificationService,
//     private readonly landlordsService: LandlordsService,
//   ) {}
//
//   @Get('status')
//   @ApiOperation({ summary: 'Get verification status' })
//   async getStatus(@CurrentUser() user: Users) {
//     // ✅ Get landlord profile by user ID
//     const landlord = await this.landlordsService.findByUserId(user.id);
//
//     if (!landlord) {
//       throw new NotFoundException(
//         'Landlord profile not found. Please create a landlord profile first.',
//       );
//     }
//
//     return this.verificationService.getVerificationStatus(landlord.id);
//   }
//
//   @Post('phone')
//   @ApiOperation({ summary: 'Submit phone verification' })
//   async submitPhone(
//     @CurrentUser() user: Users,
//     @Body() dto: SubmitPhoneVerificationDto,
//   ) {
//     // ✅ Get landlord profile by user ID
//     const landlord = await this.landlordsService.findByUserId(user.id);
//
//     if (!landlord) {
//       throw new NotFoundException(
//         'Landlord profile not found. Please create a landlord profile first.',
//       );
//     }
//
//     return this.verificationService.submitPhoneVerification(landlord.id, dto);
//   }
//
//   @Post('identity')
//   @ApiOperation({ summary: 'Submit identity verification' })
//   async submitIdentity(
//     @CurrentUser() user: Users,
//     @Body() dto: SubmitIdentityVerificationDto,
//   ) {
//     // ✅ Get landlord profile by user ID
//     const landlord = await this.landlordsService.findByUserId(user.id);
//
//     if (!landlord) {
//       throw new NotFoundException(
//         'Landlord profile not found. Please create a landlord profile first.',
//       );
//     }
//
//     return this.verificationService.submitIdentityVerification(
//       landlord.id,
//       dto,
//     );
//   }
//
//   @Put('identity/:landlordId/approve')
//   @Roles([ROLE.ADMIN])
//   @ApiOperation({ summary: 'Approve identity verification' })
//   async approveIdentity(
//     @Param('landlordId') landlordId: string,
//     @CurrentUser() user: Users,
//   ) {
//     // ✅ Validate UUID format
//     if (!this.isValidUUID(landlordId)) {
//       throw new BadRequestException('Invalid landlord ID format');
//     }
//
//     return this.verificationService.approveIdentity(landlordId);
//   }
//
//   @Put('identity/:landlordId/reject')
//   @Roles([ROLE.ADMIN])
//   @ApiOperation({ summary: 'Reject identity verification' })
//   async rejectIdentity(
//     @Param('landlordId') landlordId: string,
//     @Body() dto: RejectIdentityVerificationDto,
//     @CurrentUser() user: Users,
//   ) {
//     // ✅ Validate UUID format
//     if (!this.isValidUUID(landlordId)) {
//       throw new BadRequestException('Invalid landlord ID format');
//     }
//
//     return this.verificationService.rejectIdentity(landlordId, dto.reason);
//   }
//
//   // Helper method to validate UUID
//   private isValidUUID(uuid: string): boolean {
//     const uuidRegex =
//       /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
//     return uuidRegex.test(uuid);
//   }
// }

// modules/verification/verification.controller.ts
import {
  Body,
  Controller,
  Get,
  Post,
  Put,
  Param,
  Query,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';

import { Roles } from '@thallesp/nestjs-better-auth';
import { Role as ROLE } from '@/common/enums/role.enum';
import { CurrentUser } from '@/common/decorators/current-user.decorator';
import { Users } from '@/database/entities';
import {
  RejectIdentityVerificationDto,
  SubmitIdentityVerificationDto,
  SubmitPhoneVerificationDto,
} from '@/common/dto/landlord-verification.dto';
import { VerificationStatus } from '@entities/landlord/landlord-verification.entity';
import { LandlordsService } from '@/modules/landords/landlords.service';
import { VerificationService } from '@/modules/verification/verification.service';

@ApiTags('Verification')
@Controller('verification')
export class VerificationController {
  constructor(
    private readonly verificationService: VerificationService,
    private readonly landlordsService: LandlordsService,
  ) {}

  // ─── Admin routes (declared FIRST so they take priority) ──

  @Get('admin/all')
  @Roles([ROLE.ADMIN])
  @ApiOperation({ summary: 'List all verifications (Admin only)' })
  async findAllForAdmin(
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('status') status?: VerificationStatus,
    @Query('search') search?: string,
  ) {
    return this.verificationService.findAllForAdmin({
      status,
      search,
      page: page ? parseInt(page, 10) : 1,
      limit: limit ? parseInt(limit, 10) : 20,
    });
  }

  @Get('admin/stats')
  @Roles([ROLE.ADMIN])
  @ApiOperation({ summary: 'Verification counts by status (Admin only)' })
  async getAdminStats() {
    return this.verificationService.getAdminStats();
  }

  @Get('admin/:landlordId')
  @Roles([ROLE.ADMIN])
  @ApiOperation({ summary: 'Get verification by landlord ID (Admin only)' })
  async findOneForAdmin(@Param('landlordId') landlordId: string) {
    if (!this.isValidUUID(landlordId)) {
      throw new BadRequestException('Invalid landlord ID format');
    }
    return this.verificationService.findOneForAdmin(landlordId);
  }

  // ─── User-facing status ───────────────────────────────────

  @Get('status')
  @Roles([ROLE.LANDLORD, ROLE.AGENT])
  @ApiOperation({ summary: 'Get verification status' })
  async getStatus(@CurrentUser() user: Users) {
    const landlord = await this.landlordsService.findByUserId(user.id);

    if (!landlord) {
      throw new NotFoundException(
        'Landlord profile not found. Please create a landlord profile first.',
      );
    }

    return this.verificationService.getVerificationStatus(landlord.id);
  }

  @Post('phone/request')
  @Roles([ROLE.LANDLORD, ROLE.AGENT])
  @ApiOperation({ summary: 'Send a verification code to the landlord phone' })
  async requestPhone(@CurrentUser() user: Users) {
    const landlord = await this.landlordsService.findByUserId(user.id);

    if (!landlord) {
      throw new NotFoundException(
        'Landlord profile not found. Please create a landlord profile first.',
      );
    }

    return this.verificationService.requestPhoneVerification(landlord.id);
  }

  @Post('phone')
  @Roles([ROLE.LANDLORD, ROLE.AGENT])
  @ApiOperation({ summary: 'Submit phone verification' })
  async submitPhone(
    @CurrentUser() user: Users,
    @Body() dto: SubmitPhoneVerificationDto,
  ) {
    const landlord = await this.landlordsService.findByUserId(user.id);

    if (!landlord) {
      throw new NotFoundException(
        'Landlord profile not found. Please create a landlord profile first.',
      );
    }

    return this.verificationService.submitPhoneVerification(landlord.id, dto);
  }

  @Post('identity')
  @Roles([ROLE.LANDLORD, ROLE.AGENT])
  @ApiOperation({ summary: 'Submit identity verification' })
  async submitIdentity(
    @CurrentUser() user: Users,
    @Body() dto: SubmitIdentityVerificationDto,
  ) {
    const landlord = await this.landlordsService.findByUserId(user.id);

    if (!landlord) {
      throw new NotFoundException(
        'Landlord profile not found. Please create a landlord profile first.',
      );
    }

    return this.verificationService.submitIdentityVerification(
      landlord.id,
      dto,
    );
  }

  // ─── Admin approve / reject ───────────────────────────────

  @Put('identity/:landlordId/approve')
  @Roles([ROLE.ADMIN])
  @ApiOperation({ summary: 'Approve identity verification' })
  async approveIdentity(
    @Param('landlordId') landlordId: string,
    @CurrentUser() user: Users,
  ) {
    if (!this.isValidUUID(landlordId)) {
      throw new BadRequestException('Invalid landlord ID format');
    }

    return this.verificationService.approveIdentity(landlordId, user.id);
  }

  @Put('identity/:landlordId/reject')
  @Roles([ROLE.ADMIN])
  @ApiOperation({ summary: 'Reject identity verification' })
  async rejectIdentity(
    @Param('landlordId') landlordId: string,
    @Body() dto: RejectIdentityVerificationDto,
    @CurrentUser() user: Users,
  ) {
    if (!this.isValidUUID(landlordId)) {
      throw new BadRequestException('Invalid landlord ID format');
    }

    return this.verificationService.rejectIdentity(
      landlordId,
      dto.reason,
      user.id,
    );
  }

  // ─── Helper ───────────────────────────────────────────────

  private isValidUUID(uuid: string): boolean {
    const uuidRegex =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    return uuidRegex.test(uuid);
  }
}
