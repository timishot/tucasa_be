import { Column, Entity, PrimaryColumn } from 'typeorm';

/** The nine parts of TuCasa's agreement. New wording changes their text, never which parts there are. */
export const AGREEMENT_PARTS = [
  { key: 'home', title: 'The home' },
  { key: 'dates', title: 'Dates' },
  { key: 'money', title: 'Rent and fees' },
  { key: 'caution', title: 'Caution fee' },
  { key: 'repairs', title: 'Repairs' },
  { key: 'rules', title: 'House rules' },
  { key: 'visits', title: 'Visits by the landlord' },
  { key: 'leaving', title: 'Renewing or leaving' },
  { key: 'cancelling', title: 'Cancelling' },
] as const;
export type AgreementPart = (typeof AGREEMENT_PARTS)[number]['key'];
export type AgreementWording = Record<AgreementPart, string>;

/** One published wording of the agreement every booking uses. Never edited: tenancies keep the one they were agreed on. */
@Entity('agreement_versions')
export class AgreementVersion {
  @PrimaryColumn('int')
  number: number;

  @Column('jsonb')
  wording: AgreementWording;

  /** What's new since the version before, in the words landlords see. */
  @Column({ type: 'varchar', length: 2000, nullable: true })
  changes: string | null;

  @Column({ type: 'timestamptz' })
  publishedAt: Date;

  @Column({ type: 'uuid', nullable: true })
  publishedById: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  lawyerCheckedAt: Date | null;
}
