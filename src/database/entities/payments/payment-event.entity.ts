import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  Index,
} from 'typeorm';

export enum PaymentEventProcessingStatus {
  PENDING = 'PENDING',
  PROCESSED = 'PROCESSED',
  FAILED = 'FAILED',
  SKIPPED = 'SKIPPED',
}

export enum PaymentEventSource {
  WEBHOOK = 'WEBHOOK',
  CALLBACK = 'CALLBACK',
  RECONCILIATION = 'RECONCILIATION',
}

@Entity('payment_events')
@Index(['eventKey'], { unique: true })
@Index(['paymentId'])
@Index(['processingStatus'])
export class PaymentEvent {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', nullable: true })
  paymentId: string;

  @Column({ type: 'varchar', length: 255 })
  eventKey: string;

  @Column({ type: 'varchar', length: 100 })
  eventType: string;

  @Column({
    type: 'enum',
    enum: PaymentEventSource,
    default: PaymentEventSource.WEBHOOK,
  })
  source: PaymentEventSource;

  @Column({ type: 'jsonb' })
  payload: Record<string, any>;

  @Column({ type: 'varchar', length: 500, nullable: true })
  signature: string;

  @Column({ type: 'boolean', default: false })
  signatureValid: boolean;

  @Column({
    type: 'enum',
    enum: PaymentEventProcessingStatus,
    default: PaymentEventProcessingStatus.PENDING,
  })
  processingStatus: PaymentEventProcessingStatus;

  @Column({ type: 'text', nullable: true })
  processingError: string;

  @Column({ type: 'int', default: 0 })
  retryCount: number;

  @Column({ type: 'timestamp', nullable: true })
  processedAt: Date;

  @CreateDateColumn()
  createdAt: Date;
}
