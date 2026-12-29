// common/dto/user.dto.ts
import {
  IsEmail,
  IsOptional,
  IsString,
  IsBoolean,
  IsDate,
  IsEnum,
  MinLength,
  MaxLength,
  Matches,
} from 'class-validator';
import { LONGEST_NAME, NAME_OK, NAME_WORDS } from '@/common/utils/person-name';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Role } from '@database/entities';
import { Type } from 'class-transformer';

export class CreateUserDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(LONGEST_NAME, { message: NAME_WORDS })
  @Matches(NAME_OK, { message: NAME_WORDS })
  firstName?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(LONGEST_NAME, { message: NAME_WORDS })
  @Matches(NAME_OK, { message: NAME_WORDS })
  lastName?: string;

  @ApiProperty({ example: 'user@example.com' })
  @IsEmail()
  email: string;

  @ApiPropertyOptional({ minLength: 8 })
  @IsOptional()
  @IsString()
  @MinLength(8)
  password?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  phoneNumber?: string;

}

export class UpdateUserDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(LONGEST_NAME, { message: NAME_WORDS })
  @Matches(NAME_OK, { message: NAME_WORDS })
  firstName?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(LONGEST_NAME, { message: NAME_WORDS })
  @Matches(NAME_OK, { message: NAME_WORDS })
  lastName?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsEmail()
  email?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  phoneNumber?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Date)
  @IsDate()
  dateOfBirth?: Date;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  image?: string;


  @IsOptional()
  @IsBoolean()
  banned?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  banReason?: string;


  @ApiPropertyOptional({ enum: Role, description: 'Admin only' })
  @IsOptional()
  @IsEnum(Role)
  role?: Role;
}

export class UserResponseDto {
  @ApiProperty()
  id: string;

  @ApiProperty()
  firstName: string;

  @ApiProperty()
  lastName: string;

  @ApiProperty()
  email: string;

  @ApiProperty()
  emailVerified: boolean;

  @ApiProperty({ nullable: true })
  phoneNumber: string;

  @ApiProperty()
  phoneNumberVerified: boolean;

  @ApiProperty()
  image: string;

  @ApiProperty({ enum: Role })
  role: Role;

  @ApiProperty({ nullable: true })
  dateOfBirth: Date;

  @ApiProperty()
  banned: boolean;

  @ApiProperty({ nullable: true })
  banReason: string;

  @ApiProperty()
  createdAt: Date;

  @ApiProperty()
  updatedAt: Date;
}
