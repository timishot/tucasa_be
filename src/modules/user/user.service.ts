// modules/user/user.service.ts
import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ConflictException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, Like } from 'typeorm';
import { Users, Role } from '@/database/entities';
import { PagedResponseDto } from '@/common/dto/paged.response.dto';
import { UpdateUserDto } from '@/common/dto/user.dto';
import { phoneOf } from '@/common/utils/phone';
import { IdentityCheckService } from '@/modules/identity-check/identity-check.service';

@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(Users)
    private readonly userRepo: Repository<Users>,
    private readonly identity: IdentityCheckService,
  ) {}

  /**
   * Find user by ID
   */
  async findById(id: string) {
    const user = await this.userRepo.findOne({ where: { id } });
    if (!user) {
      throw new NotFoundException(`User with ID ${id} not found`);
    }
    return user;
  }

  /**
   * Find user by email
   */
  async findByEmail(email: string) {
    return this.userRepo.findOne({ where: { email } });
  }

  /**
   * Find all users with pagination and filters
   */
  async findAll(page: number, limit: number, search?: string, role?: string) {
    if (page < 1) page = 1;
    if (limit < 1 || limit > 100) limit = 50;

    const where: any = {};

    if (search) {
      where.email = Like(`%${search}%`);
    }

    if (role) {
      where.role = role;
    }

    const [users, total] = await this.userRepo.findAndCount({
      where,
      skip: (page - 1) * limit,
      take: limit,
      order: { createdAt: 'DESC' },
    });

    // Remove sensitive data
    const sanitizedUsers = users.map((user) => this.sanitizeUser(user));

    return PagedResponseDto.of(sanitizedUsers, total, page, limit);
  }

  /**
   * Update user (with role-based permissions)
   */
  async update(id: string, dto: UpdateUserDto, admin?: Users) {
    const user = await this.findById(id);

    // Only staff can change an email. Anyone else would just learn which ones are taken.
    if (admin?.role === Role.ADMIN && dto.email && dto.email !== user.email) {
      const existingUser = await this.findByEmail(dto.email);
      if (existingUser) {
        throw new ConflictException(`Email ${dto.email} is already in use`);
      }
    }

    // Role-based field restrictions
    const allowedFields = this.getAllowedFields(admin?.role);

    // Filter DTO to only include allowed fields
    const filteredDto: any = {};
    for (const field of allowedFields) {
      if (dto[field] !== undefined) {
        filteredDto[field] = dto[field];
      }
    }

    // Apply updates
    if (
      admin?.role !== Role.ADMIN &&
      ['firstName', 'lastName', 'dateOfBirth'].some((k) => k in filteredDto) &&
      (await this.identity.nameIsLocked(id))
    )
      throw new ConflictException('Your name and date of birth match your ID, so they can only be changed by TuCasa Help.');

    if (filteredDto.phoneNumber !== undefined) {
      const phone = filteredDto.phoneNumber ? phoneOf(filteredDto.phoneNumber) : null;
      if (filteredDto.phoneNumber && !phone) throw new BadRequestException("That isn't a phone number.");
      if (phone && phone !== user.phoneNumber && (await this.userRepo.existsBy({ phoneNumber: phone }))) throw new ConflictException('That number is already used on another account.');
      // A new number hasn't been checked with a code yet.
      if (phone !== user.phoneNumber) filteredDto.phoneNumberVerified = false;
      filteredDto.phoneNumber = phone;
    }

    // Only what they changed: saving the whole account could undo a suspension made at the same moment.
    if (Object.keys(filteredDto).length) await this.userRepo.update(id, filteredDto);
    return this.sanitizeUser(await this.findById(id));
  }

  /**
   * Get allowed fields based on user role
   */
  private getAllowedFields(role?: string): string[] {
    // Admin can update all fields
    if (role === Role.ADMIN) {
      return [
        'firstName',
        'lastName',
        'email',
        'phoneNumber',
        'dateOfBirth',
        'image',
        'banned',
        'banReason',
        'role',
      ];
    }

    // Regular users can only update certain fields
    // The phone number changes only with a code sent to it (better-auth's phone check).
    return ['firstName', 'lastName', 'dateOfBirth', 'image'];
  }

  /**
   * Sanitize user object (remove sensitive data)
   */
  private sanitizeUser(user: Users): Partial<Users> {
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { ...sanitized } = user;
    return sanitized;
  }

  /**
   * Check if user exists
   */
  async exists(id: string): Promise<boolean> {
    const count = await this.userRepo.count({ where: { id } });
    return count > 0;
  }

  /**
   * Get user statistics (for admin dashboard)
   */
  async getStats() {
    const totalUsers = await this.userRepo.count();
    const totalAdmins = await this.userRepo.count({
      where: { role: Role.ADMIN },
    });
    const totalLandlords = await this.userRepo.count({
      where: { role: Role.LANDLORD },
    });
    const totalAgents = await this.userRepo.count({
      where: { role: Role.AGENT },
    });
    const totalTenants = await this.userRepo.count({
      where: { role: Role.TENANT },
    });
    const bannedUsers = await this.userRepo.count({
      where: { banned: true },
    });

    return {
      totalUsers,
      totalAdmins,
      totalLandlords,
      totalAgents,
      totalTenants,
      bannedUsers,
    };
  }
}
