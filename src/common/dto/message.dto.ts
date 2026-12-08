// // common/dto/message.dto.ts
// import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
// import { IsString, IsUUID, IsOptional, IsArray, IsEnum } from 'class-validator';
//
// export enum MessageTypeDto {
//   TEXT = 'text',
//   IMAGE = 'image',
//   FILE = 'file',
// }
//
// export class SendMessageDto {
//   @ApiProperty()
//   @IsUUID()
//   conversationId: string;
//
//   @ApiProperty()
//   @IsString()
//   content: string;
//
//   @ApiPropertyOptional({ enum: MessageTypeDto })
//   @IsOptional()
//   @IsEnum(MessageTypeDto)
//   type?: MessageTypeDto;
//
//   @ApiPropertyOptional()
//   @IsOptional()
//   @IsArray()
//   attachments?: {
//     id: string;
//     name: string;
//     url: string;
//     type: string;
//     size: number;
//   }[];
// }
//
// export class CreateConversationDto {
//   @ApiProperty()
//   @IsUUID()
//   participantTwoId: string;
//
//   @ApiProperty()
//   @IsUUID()
//   propertyId: string;
// }
//
// export class MarkMessageReadDto {
//   @ApiProperty()
//   @IsUUID()
//   messageId: string;
// }
//
// export class MessageResponseDto {
//   @ApiProperty()
//   id: string;
//
//   @ApiProperty()
//   conversationId: string;
//
//   @ApiProperty()
//   senderId: string;
//
//   @ApiProperty()
//   receiverId: string;
//
//   @ApiProperty()
//   content: string;
//
//   @ApiProperty()
//   type: string;
//
//   @ApiProperty()
//   status: string;
//
//   @ApiPropertyOptional()
//   attachments?: any[];
//
//   @ApiProperty()
//   createdAt: Date;
//
//   @ApiPropertyOptional()
//   sender?: {
//     id: string;
//     firstName: string;
//     lastName: string;
//     image: string;
//   };
// }
//
// export class ConversationResponseDto {
//   @ApiProperty()
//   id: string;
//
//   @ApiProperty()
//   participantOneId: string;
//
//   @ApiProperty()
//   participantTwoId: string;
//
//   @ApiProperty()
//   propertyId: string;
//
//   @ApiPropertyOptional()
//   lastMessage: string;
//
//   @ApiPropertyOptional()
//   lastMessageAt: Date;
//
//   @ApiProperty()
//   createdAt: Date;
//
//   @ApiProperty()
//   property?: {
//     id: string;
//     address: string;
//     price: number;
//     currency: string;
//     imageUrl?: string;
//   };
//
//   @ApiProperty()
//   otherParticipant?: {
//     id: string;
//     firstName: string;
//     lastName: string;
//     image: string;
//   };
//
//   @ApiProperty()
//   unreadCount: number;
// }

// common/dto/message.dto.ts
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsString, IsUUID, IsOptional, IsArray, IsEnum } from 'class-validator';

export enum MessageTypeDto {
  TEXT = 'text',
  IMAGE = 'image',
  FILE = 'file',
}

export class SendMessageDto {
  @ApiProperty()
  @IsUUID()
  conversationId: string;

  @ApiProperty()
  @IsString()
  content: string;

  @ApiPropertyOptional({ enum: MessageTypeDto })
  @IsOptional()
  @IsEnum(MessageTypeDto)
  type?: MessageTypeDto;

  @ApiPropertyOptional()
  @IsOptional()
  @IsArray()
  attachments?: {
    id: string;
    name: string;
    url: string;
    type: string;
    size: number;
  }[];
}

export class CreateConversationDto {
  @ApiProperty()
  @IsUUID()
  participantTwoId: string;

  @ApiProperty()
  @IsUUID()
  propertyId: string;
}

export class MarkMessageReadDto {
  @ApiProperty()
  @IsUUID()
  messageId: string;
}

export class MessageResponseDto {
  @ApiProperty()
  id: string;

  @ApiProperty()
  conversationId: string;

  @ApiProperty()
  senderId: string;

  @ApiProperty()
  receiverId: string;

  @ApiProperty()
  content: string;

  @ApiProperty()
  type: string;

  @ApiProperty()
  status: string;

  @ApiPropertyOptional()
  attachments?: any[];

  @ApiProperty()
  createdAt: Date;

  @ApiPropertyOptional()
  sender?: {
    id: string;
    firstName: string;
    lastName: string;
    image: string;
  };
}

export class ConversationResponseDto {
  @ApiProperty()
  id: string;

  @ApiProperty()
  participantOneId: string;

  @ApiProperty()
  participantTwoId: string;

  @ApiProperty()
  propertyId: string;

  @ApiPropertyOptional()
  lastMessage: string;

  @ApiPropertyOptional()
  lastMessageAt: Date;

  @ApiProperty()
  createdAt: Date;

  @ApiProperty()
  property?: {
    id: string;
    address: string;
    price: number;
    currency: string;
    imageUrl?: string;
  };

  @ApiProperty()
  otherParticipant?: {
    id: string;
    firstName: string;
    lastName: string;
    image: string;
  };

  @ApiProperty()
  unreadCount: number;
}