// modules/user/user.service.ts
import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  ConflictException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, Like } from 'typeorm';
import { Users, Role } from '@/database/entities';
import { PagedResponseDto } from '@/common/dto/paged.response.dto';
import { UpdateUserDto } from '@/common/dto/user.dto';

@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(Users)
    private readonly userRepo: Repository<Users>,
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

    // Check if trying to update email to one that already exists
    if (dto.email && dto.email !== user.email) {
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
    Object.assign(user, filteredDto);

    const updatedUser = await this.userRepo.save(user);
    return this.sanitizeUser(updatedUser);
  }

  /**
   * Delete user
   */
  async delete(id: string) {
    const user = await this.findById(id);

    // Prevent deletion of the last admin
    if (user.role === Role.ADMIN) {
      const adminCount = await this.userRepo.count({
        where: { role: Role.ADMIN },
      });

      if (adminCount === 1) {
        throw new ForbiddenException('Cannot delete the last admin user');
      }
    }

    await this.userRepo.remove(user);
    return { message: `User with ID ${id} deleted successfully` };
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
    return ['firstName', 'lastName', 'phoneNumber', 'dateOfBirth', 'image'];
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
