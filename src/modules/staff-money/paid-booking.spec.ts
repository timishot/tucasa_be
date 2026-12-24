import { AllocationStatus, AllocationType, PaymentStatus, Refund } from '@entities/payments';
import { Booking } from '@entities/booking/booking.entity';
import { assertNoneBack, paidBooking } from './paid-booking';

/** A paid booking whose tenant already got `back` of it, in kobo. */
const em = (...back: number[]) =>
  ({
    findOne: async (e: unknown) =>
      e === Booking ? { id: 'b', user: { name: 'Sam Ezenwa' }, property: null } : { id: 'p', amountKobo: '79200000', status: PaymentStatus.SUCCESS },
    find: async (e: unknown) =>
      e === Refund ? back.map((amountKobo) => ({ amountKobo: String(amountKobo) })) : [{ type: AllocationType.COMMISSION, amountKobo: '6000000', status: AllocationStatus.HELD }],
  }) as never;

describe('refunding a whole payment', () => {
  it('is fine when nothing has gone back', async () => {
    const paid = await paidBooking(em(), 'b');
    expect(paid.money).toMatchObject({ paidKobo: 79200000, feeKobo: 6000000, backKobo: 0 });
    expect(() => assertNoneBack(paid)).not.toThrow();
  });

  it('is refused, with the amount, once part of it has', async () => {
    const paid = await paidBooking(em(45000000, 6000000), 'b');
    expect(paid.money.backKobo).toBe(51000000);
    expect(() => assertNoneBack(paid)).toThrow('₦510,000 of this payment has already gone back');
  });
});
