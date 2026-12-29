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
  UploadedFile,
  UseInterceptors,
  ParseUUIDPipe,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';

import { Roles } from '@thallesp/nestjs-better-auth';
import { Role as ROLE } from '@/common/enums/role.enum';
import { CurrentUser } from '@/common/decorators/current-user.decorator';
import { Users } from '@/database/entities';
import {
  DecideCertificateDto,
  RejectIdentityVerificationDto,
  SubmitIdentityVerificationDto,
} from '@/common/dto/landlord-verification.dto';
import { MAX_ID_FILE_BYTES, type UploadedDocument } from '@/common/utils/file-type';
import { VerificationStatus } from '@entities/landlord/landlord-verification.entity';
import { LandlordsService } from '@/modules/landords/landlords.service';
import { VerificationService } from '@/modules/verification/verification.service';
import { StaffCan } from '@/modules/staff/staff-can';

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
  @StaffCan('identity', { item: 'landlord', param: 'landlordId', did: ({ name }) => `Opened ID photos for ${name}` })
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

  @Post('identity')
  @Roles([ROLE.LANDLORD, ROLE.AGENT])
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: 'Send my ID for checking' })
  @UseInterceptors(FileInterceptor('document', { limits: { fileSize: MAX_ID_FILE_BYTES, files: 1 } }))
  async submitIdentity(
    @CurrentUser() user: Users,
    @Body() dto: SubmitIdentityVerificationDto,
    @UploadedFile() file?: UploadedDocument,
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
      file,
    );
  }

  // ─── Admin approve / reject ───────────────────────────────

  @Post('certificate')
  @Roles([ROLE.LANDLORD, ROLE.AGENT])
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: "Send my agency's CAC certificate for checking" })
  @UseInterceptors(FileInterceptor('document', { limits: { fileSize: MAX_ID_FILE_BYTES, files: 1 } }))
  async sendCertificate(@CurrentUser() user: Users, @UploadedFile() file?: UploadedDocument) {
    const landlord = await this.landlordsService.findByUserId(user.id);
    if (!landlord) throw new NotFoundException('Landlord profile not found. Please create a landlord profile first.');
    return this.verificationService.sendCertificate(landlord.id, file);
  }

  @Put('certificate/:landlordId')
  @StaffCan('identity', { item: 'landlord', param: 'landlordId', did: ({ name, body }) => `${body.yes ? 'Accepted' : 'Turned down'} ${name}'s CAC certificate`, why: 'reason' })
  @Roles([ROLE.ADMIN])
  @ApiOperation({ summary: 'Accept a CAC certificate, or turn it down with a reason' })
  decideCertificate(@Param('landlordId', ParseUUIDPipe) landlordId: string, @Body() dto: DecideCertificateDto, @CurrentUser() user: Users) {
    return this.verificationService.decideCertificate(landlordId, dto.yes, user.id, dto.reason, dto.seen);
  }

  @Put('identity/:landlordId/approve')
  @StaffCan('identity', { item: 'landlord', param: 'landlordId', did: ({ name }) => `Approved ${name}'s identity check` })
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
  @StaffCan('identity', { item: 'landlord', param: 'landlordId', did: ({ name }) => `Turned down ${name}'s identity check`, why: 'reason' })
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
