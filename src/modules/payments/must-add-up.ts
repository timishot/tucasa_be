import { BadRequestException } from '@nestjs/common';

/**
 * Refuses to take money unless every share is whole kobo, 0 or more, and together they are exactly
 * what the tenant pays. Otherwise someone would be paid out of other people's money.
 */
export function mustAddUp(totalKobo: number, sharesKobo: number[]) {
  const fine = totalKobo > 0 && sharesKobo.every((s) => Number.isSafeInteger(s) && s >= 0) && sharesKobo.reduce((t, s) => t + s, 0) === totalKobo;
  if (!fine) throw new BadRequestException("The price of this home isn't right, so it can't be paid for yet. Ask the landlord to check it.");
}
