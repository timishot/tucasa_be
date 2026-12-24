// database/entities/viewing/charge-report.entity.ts
import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, OneToOne, PrimaryGeneratedColumn } from 'typeorm';
import { Users } from '@database/entities/auth/user.entity';
import { Property } from '@entities/property/property.entity';
import { Viewing } from './viewing.entity';

/** Who the tenant says asked for money at the visit. */
export const ASKED_BY = ['landlord', 'caretaker', 'agent', 'other'] as const;
export type AskedBy = (typeof ASKED_BY)[number];

export enum ReportStatus {
  OPEN = 'open',
  /** The tenant gets the inspection fee back and the landlord is warned. */
  CONFIRMED = 'confirmed',
  NOT_CONFIRMED = 'not_confirmed',
}

/** A tenant says someone asked them for money at an inspection. One for each inspection. */
@Entity('charge_reports')
@Index('IDX_charge_reports_property_status', ['propertyId', 'status'])
export class ChargeReport {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', unique: true })
  viewingId: string;

  @OneToOne(() => Viewing, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'viewingId' })
  viewing?: Viewing;

  @Column({ type: 'uuid' })
  propertyId: string;

  @ManyToOne(() => Property, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'propertyId' })
  property?: Property;

  @Column({ type: 'uuid' })
  tenantId: string;

  @ManyToOne(() => Users, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'tenantId' })
  tenant?: Users;

  @Column({ type: 'varchar', length: 20 })
  askedBy: AskedBy;

  /** Empty only on reports sent before we asked for it. */
  @Column({ type: 'int', nullable: true })
  amountKobo: number | null;

  @Column({ type: 'boolean', nullable: true })
  paid: boolean | null;

  @Column({ type: 'text' })
  details: string;

  /** What the tenant added afterwards, oldest first. */
  @Column({ type: 'jsonb', default: () => `'[]'` })
  additions: { text: string; at: string }[];

  @Column({ type: 'varchar', length: 20, default: ReportStatus.OPEN })
  status: ReportStatus;

  @Column({ type: 'timestamptz' })
  decideBy: Date;

  /** When staff spoke to the tenant. */
  @Column({ type: 'timestamptz', nullable: true })
  calledAt: Date | null;

  /** When staff heard the landlord's or agent's side. */
  @Column({ type: 'timestamptz', nullable: true })
  talkedAt: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  decidedAt: Date | null;

  @Column({ type: 'uuid', nullable: true })
  decidedBy: string | null;

  /** What we told the tenant with the decision. */
  @Column({ type: 'text', nullable: true })
  answer: string | null;

  /** The inspection fee sent back because of this report. */
  @Column({ type: 'int', default: 0 })
  refundedKobo: number;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
