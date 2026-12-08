// modules/landlords/landlords.service.ts
import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  Landlord,
  LandlordStatus,
  LandlordType,
} from '@entities/landlord/landlord.entity';
import { Users } from '@database/entities';
import { Role } from '@/common/enums/role.enum';
import {
  CreateLandlordDto,
  UpdateLandlordDto,
} from '@/common/dto/landlord.dto';
import { PagedResponseDto } from '@/common/dto/paged.response.dto';
import { ManagementService } from '@/modules/management/management.service';

@Injectable()
export class LandlordsService {
  constructor(
    @InjectRepository(Landlord)
    private readonly landlordRepo: Repository<Landlord>,
    @InjectRepository(Users)
    private readonly userRepo: Repository<Users>,
    private readonly managementService: ManagementService,
  ) {}

  /**
   * Create a new landlord profile
   */
  async create(dto: CreateLandlordDto): Promise<Landlord> {
    // Validate UUID format
    if (!this.isValidUUID(dto.userId)) {
      throw new BadRequestException('Invalid user ID format');
    }

    // Check if user exists
    const user = await this.userRepo.findOne({ where: { id: dto.userId } });
    if (!user) {
      throw new NotFoundException(`User with ID ${dto.userId} not found`);
    }

    // Check if user already has a landlord profile
    const existingLandlord = await this.findByUserId(dto.userId);
    if (existingLandlord) {
      throw new ConflictException(
        'Landlord profile already exists for this user',
      );
    }

    // ✅ Get or create management preference (creates with SELF if doesn't exist)
    const management = await this.managementService.getOrCreate(dto.userId);

    // Create landlord profile
    const landlord = this.landlordRepo.create({
      ...dto,
      user,
      management,
      status: LandlordStatus.PENDING,
      totalProperties: dto.totalProperties || '0',
    });

    const savedLandlord = await this.landlordRepo.save(landlord);

    await this.syncUserRole(user.id, savedLandlord.type);

    return savedLandlord;
  }

  /**
   * Find landlord by ID with all relations
   */
  async findById(id: string): Promise<Landlord> {
    if (!this.isValidUUID(id)) {
      throw new BadRequestException('Invalid landlord ID format');
    }

    const landlord = await this.landlordRepo.findOne({
      where: { id },
      relations: ['user', 'properties', 'verification', 'management'],
    });

    if (!landlord) {
      throw new NotFoundException(`Landlord with ID ${id} not found`);
    }

    return landlord;
  }

  /**
   * Find landlord by user ID
   */
  async findByUserId(userId: string): Promise<Landlord | null> {
    if (!this.isValidUUID(userId)) {
      throw new BadRequestException('Invalid user ID format');
    }

    return this.landlordRepo.findOne({
      where: { userId },
      relations: ['user', 'properties', 'verification', 'management'],
    });
  }

  /**
   * Get all landlords with pagination and filters
   */
  async findAll(page: number, limit: number, status?: LandlordStatus) {
    if (page < 1) page = 1;
    if (limit < 1 || limit > 100) limit = 50;

    const where: any = {};
    if (status) where.status = status;

    const [landlords, total] = await this.landlordRepo.findAndCount({
      where,
      relations: ['user'],
      skip: (page - 1) * limit,
      take: limit,
      order: { createdAt: 'DESC' },
    });

    return PagedResponseDto.of(landlords, total, page, limit);
  }

  /**
   * Get pending landlord applications
   */
  async findPendingApplications(page: number, limit: number) {
    return this.findAll(page, limit, LandlordStatus.PENDING);
  }

  /**
   * Get active landlords
   */
  async findActiveLandlords(page: number, limit: number) {
    return this.findAll(page, limit, LandlordStatus.ACTIVE);
  }

  /**
   * Get suspended landlords
   */
  async findSuspendedLandlords(page: number, limit: number) {
    return this.findAll(page, limit, LandlordStatus.SUSPENDED);
  }

  /**
   * Update own profile (limited fields)
   */
  async updateSelf(id: string, dto: UpdateLandlordDto): Promise<Landlord> {
    const landlord = await this.findById(id);

    // Only allow specific fields for self-update
    const allowedFields = ['phoneNumber', 'country', 'type'];
    const updates: any = {};

    for (const field of allowedFields) {
      if (dto[field] !== undefined) {
        updates[field] = dto[field];
      }
    }

    Object.assign(landlord, updates);
    const saved = await this.landlordRepo.save(landlord);
    await this.syncUserRole(landlord.userId, saved.type);
    return saved;
  }

  /**
   * Admin update - full control
   */
  async updateByAdmin(
    id: string,
    dto: UpdateLandlordDto,
    admin: Users,
  ): Promise<Landlord> {
    const landlord = await this.findById(id);

    // Admin can update all fields
    Object.assign(landlord, dto);

    // Track who made the change
    if (dto.status) {
      landlord.verifiedBy = admin.id;
      if (dto.status === LandlordStatus.ACTIVE) {
        landlord.verifiedAt = new Date();
      }
    }

    const saved = await this.landlordRepo.save(landlord);
    await this.syncUserRole(landlord.userId, saved.type);
    return saved;
  }

  /**
   * Approve landlord application
   */
  async approve(id: string, adminId: string): Promise<Landlord> {
    const landlord = await this.findById(id);

    if (landlord.status !== LandlordStatus.PENDING) {
      throw new BadRequestException(
        `Cannot approve landlord with status: ${landlord.status}`,
      );
    }

    landlord.status = LandlordStatus.ACTIVE;
    landlord.verifiedAt = new Date();
    landlord.verifiedBy = adminId;

    return this.landlordRepo.save(landlord);
  }

  /**
   * Suspend landlord
   */
  async suspend(id: string, adminId: string): Promise<Landlord> {
    const landlord = await this.findById(id);

    if (landlord.status === LandlordStatus.SUSPENDED) {
      throw new BadRequestException('Landlord is already suspended');
    }

    landlord.status = LandlordStatus.SUSPENDED;
    landlord.verifiedBy = adminId;

    return this.landlordRepo.save(landlord);
  }

  /**
   * Activate suspended landlord
   */
  async activate(id: string, adminId: string): Promise<Landlord> {
    const landlord = await this.findById(id);

    if (landlord.status !== LandlordStatus.SUSPENDED) {
      throw new BadRequestException(
        `Cannot activate landlord with status: ${landlord.status}`,
      );
    }

    landlord.status = LandlordStatus.ACTIVE;
    landlord.verifiedBy = adminId;

    return this.landlordRepo.save(landlord);
  }

  /**
   * Delete landlord
   */
  async delete(id: string): Promise<void> {
    const landlord = await this.findById(id);

    const userId = landlord.userId;
    await this.landlordRepo.remove(landlord);

    // Revert the user to tenant now that they no longer list properties
    await this.syncUserRole(userId, null);
  }

  /**
   * Keep better-auth's user.role in step with the landlord profile:
   * any profile (private or agency) → landlord, no profile → tenant.
   * Admins and agents are never changed here: `agent` means a property
   * agent (TuCasa caretaker or a landlord's personal agent), granted by
   * admin assignment or a landlord's invite, not by a landlord profile.
   */
  private async syncUserRole(
    userId: string,
    type: LandlordType | null,
  ): Promise<void> {
    const role = type === null ? Role.TENANT : Role.LANDLORD;

    await this.userRepo
      .createQueryBuilder()
      .update(Users)
      .set({ role })
      .where('id = :userId', { userId })
      .andWhere('role NOT IN (:...kept)', { kept: [Role.ADMIN, Role.AGENT] })
      .execute();
  }

  /**
   * Get landlord statistics
   */
  async getStats(): Promise<{
    total: number;
    pending: number;
    active: number;
    suspended: number;
  }> {
    const [total, pending, active, suspended] = await Promise.all([
      this.landlordRepo.count(),
      this.landlordRepo.count({ where: { status: LandlordStatus.PENDING } }),
      this.landlordRepo.count({ where: { status: LandlordStatus.ACTIVE } }),
      this.landlordRepo.count({ where: { status: LandlordStatus.SUSPENDED } }),
    ]);

    return { total, pending, active, suspended };
  }

  /**
   * Update property count for landlord
   */
  async updatePropertyCount(landlordId: string): Promise<void> {
    const landlord = await this.findById(landlordId);
    const propertyCount = landlord.properties?.length || 0;
    landlord.totalProperties = propertyCount.toString();
    await this.landlordRepo.save(landlord);
  }

  /**
   * Validate UUID format
   */
  private isValidUUID(uuid: string): boolean {
    const uuidRegex =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    return uuidRegex.test(uuid);
  }
}
