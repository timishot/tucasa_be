// modules/management/management.service.ts
import {
  Injectable,
  NotFoundException,
  ConflictException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  Management,
  MANAGEMENT_TYPE,
} from '@entities/management/management.entity';
import { Users } from '@database/entities';
import {
  CreateManagementDto,
  UpdateManagementDto,
} from '@/common/dto/management.dto';

@Injectable()
export class ManagementService {
  constructor(
    @InjectRepository(Management)
    private readonly managementRepo: Repository<Management>,
    @InjectRepository(Users)
    private readonly userRepo: Repository<Users>,
  ) {}

  /**
   * Create management preference for a user
   */
  async create(dto: CreateManagementDto): Promise<Management> {
    // Check if user exists
    const user = await this.userRepo.findOne({ where: { id: dto.userId } });
    if (!user) {
      throw new NotFoundException(`User with ID ${dto.userId} not found`);
    }

    // Check if management already exists
    const existing = await this.findByUserId(dto.userId);
    if (existing) {
      throw new ConflictException(
        'Management preference already exists for this user',
      );
    }

    // Create management preference
    const management = this.managementRepo.create({
      userId: dto.userId,
      user,
      type: dto.type || MANAGEMENT_TYPE.SELF,
    });

    return this.managementRepo.save(management);
  }

  /**
   * Find management by user ID
   */
  async findByUserId(userId: string): Promise<Management | null> {
    return this.managementRepo.findOne({
      where: { userId },
      relations: ['user'],
    });
  }

  /**
   * Find management by ID
   */
  async findById(id: string): Promise<Management> {
    const management = await this.managementRepo.findOne({
      where: { id },
      relations: ['user', 'landlord'],
    });

    if (!management) {
      throw new NotFoundException(`Management record with ID ${id} not found`);
    }

    return management;
  }

  /**
   * Update management preference
   */
  async update(userId: string, dto: UpdateManagementDto): Promise<Management> {
    const management = await this.findByUserId(userId);

    if (!management) {
      throw new NotFoundException(
        `Management record for user ${userId} not found`,
      );
    }

    if (dto.type !== undefined) {
      management.type = dto.type;
    }

    return this.managementRepo.save(management);
  }

  /**
   * Get or create management preference (ensures one exists)
   */
  async getOrCreate(userId: string): Promise<Management> {
    let management = await this.findByUserId(userId);

    if (!management) {
      management = await this.create({ userId, type: MANAGEMENT_TYPE.SELF });
    }

    return management;
  }

  /**
   * Get user's management type
   */
  async getManagementType(userId: string): Promise<MANAGEMENT_TYPE> {
    const management = await this.findByUserId(userId);
    return management?.type || MANAGEMENT_TYPE.SELF;
  }

  /**
   * Delete management record
   */
  async delete(userId: string): Promise<void> {
    const management = await this.findByUserId(userId);
    if (management) {
      await this.managementRepo.remove(management);
    }
  }
}
