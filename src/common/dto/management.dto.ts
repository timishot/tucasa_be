// common/dto/management.dto.ts
import { IsEnum, IsOptional, IsUUID, IsNotEmpty } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { MANAGEMENT_TYPE } from '@entities/management/management.entity';
import { UserResponseDto } from './user.dto';

export class CreateManagementDto {
  @ApiProperty({
    example: '123e4567-e89b-12d3-a456-426614174000',
    description: 'User ID',
  })
  @IsUUID()
  @IsNotEmpty()
  userId: string;

  @ApiPropertyOptional({ enum: MANAGEMENT_TYPE, default: MANAGEMENT_TYPE.SELF })
  @IsOptional()
  @IsEnum(MANAGEMENT_TYPE)
  type?: MANAGEMENT_TYPE;
}

export class UpdateManagementDto {
  @ApiPropertyOptional({ enum: MANAGEMENT_TYPE })
  @IsOptional()
  @IsEnum(MANAGEMENT_TYPE)
  type?: MANAGEMENT_TYPE;
}

export class ManagementResponseDto {
  @ApiProperty()
  id: string;

  @ApiProperty()
  userId: string;

  @ApiProperty({ enum: MANAGEMENT_TYPE })
  type: MANAGEMENT_TYPE;

  @ApiProperty()
  createdAt: Date;

  @ApiProperty()
  updatedAt: Date;

}
