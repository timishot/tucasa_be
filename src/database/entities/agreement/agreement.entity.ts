import { Column, CreateDateColumn, Entity, Index, JoinColumn, OneToOne, PrimaryGeneratedColumn } from 'typeorm';
import { Booking } from '@entities/booking/booking.entity';
import type { HomeFee } from '@/modules/payments/home-fees';

/** Everything filled in at the landlord's yes. Later changes to the listing don't touch it. */
export interface AgreementTerms {
  landlord: string;
  tenant: string;
  agent: string | null;
  home: { listingType: string | null; lga: string | null; state: string | null };
  /** The tenant sees it once they've paid. */
  address: string;
  /** Days, "2027-01-01". */
  from: string;
  to: string;
  months: number;
  rentKobo: number;
  fees: HomeFee[];
  cautionKobo: number;
  rules: string[];
}

/** The agreement for one stay. Each renewed year adds a page, read from its booking and renewal. */
@Entity('agreements')
@Index(['bookingId'], { unique: true })
export class Agreement {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** The first year's booking. */
  @Column('uuid')
  bookingId: string;

  @OneToOne(() => Booking, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'bookingId' })
  booking?: Booking;

  @Column('int')
  version: number;

  @Column('jsonb')
  terms: AgreementTerms;

  /** When the landlord agreed to this version. */
  @Column({ type: 'timestamptz' })
  landlordAgreedAt: Date;

  @Column({ type: 'timestamptz', nullable: true })
  tenantAgreedAt: Date | null;

  /** When the tenant's payment went through. */
  @Column({ type: 'timestamptz', nullable: true })
  inForceAt: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
