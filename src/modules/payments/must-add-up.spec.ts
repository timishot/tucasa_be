import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { CreatePropertyDto, UpdatePropertyDto } from '@/common/dto/property.dto';
import { CreateRentalConditionsDto, UpdateRentalConditionsDto } from '@/common/dto/rental-conditions.dto';
import { homeFees } from './home-fees';
import { mustAddUp } from './must-add-up';
import { PaymentsService } from './payments.service';

const wrong = (Dto: any, body: object) => validateSync(plainToInstance(Dto, body, { enableImplicitConversion: true }) as object).map((e) => e.property);
const FEES = ['damageFee', 'miscellaneousFee', 'electricityFee', 'waterFee', 'wasteDisposalFee', 'internetFee'];

describe('prices a landlord can type', () => {
  it('takes no rent below 0', () => {
    for (const Dto of [CreatePropertyDto, UpdatePropertyDto]) {
      expect(wrong(Dto, { price: -1 })).toContain('price');
      for (const price of [0, 1_500_000, undefined]) expect(wrong(Dto, { price })).not.toContain('price');
    }
  });

  it.each(FEES)('takes %s only as an amount of 0 or more', (fee) => {
    for (const Dto of [CreateRentalConditionsDto, UpdateRentalConditionsDto]) {
      for (const bad of ['-1', ' -5', '1e9', 'Infinity', 'abc']) expect(wrong(Dto, { [fee]: bad })).toEqual([fee]);
      for (const good of ['', '0', '50000', '2500.50']) expect(wrong(Dto, { [fee]: good })).toEqual([]);
    }
  });
});

describe('what a payment is made of', () => {
  it('never has a caution fee below 0', () => {
    expect(homeFees({ hasDamageFee: true, damageType: 'refundable', damageFee: '-1000' } as any).cautionKobo).toBe(0);
    expect(homeFees({ hasDamageFee: true, damageType: 'refundable', damageFee: '1000' } as any).cautionKobo).toBe(100_000);
  });

  it('must add up, with nothing below 0', () => {
    expect(() => mustAddUp(110, [100, 10, 0])).not.toThrow();
    for (const [total, shares] of [[60, [100, 10, -50]], [109, [100, 10]], [0, [0]], [NaN, [NaN]], [100.5, [100.5]]] as [number, number[]][]) expect(() => mustAddUp(total, shares)).toThrow();
  });

  const work = (price: number, agreed: unknown = null) => {
    const no = {} as any;
    const service: any = Object.assign(Object.create(PaymentsService.prototype), no, {
      agreements: { toPayFor: async () => agreed },
      rentalConditionsRepo: { findOne: async () => null },
      pricing: { serviceFeeRate: async () => 0.1 },
    });
    return service.calculateBookingBreakdown({ id: 'b', propertyId: 'p', serviceFeePct: null, property: { id: 'p', price } });
  };

  it('is worked out as before for a normal home', async () => {
    expect(await work(1000)).toEqual({ rentKobo: 100_000, commissionKobo: 10_000, additionalFeesKobo: 0, cautionKobo: 0, total: 110_000 });
    expect(await work(1, { rentKobo: 100_000, cautionKobo: 5_000, fees: [{ kobo: 2_000 }] })).toMatchObject({ total: 117_000 });
  });

  it('is refused for a saved rent or an agreement with an amount below 0', async () => {
    await expect(work(-1000)).rejects.toThrow('price is not set');
    await expect(work(1, { rentKobo: -100_000, cautionKobo: 0, fees: [{ kobo: 900_000 }] })).rejects.toThrow();
    await expect(work(1, { rentKobo: 100_000, cautionKobo: -90_000, fees: [] })).rejects.toThrow("isn't right");
    await expect(work(1, { rentKobo: 100_000, cautionKobo: 0, fees: [{ kobo: -90_000 }] })).rejects.toThrow("isn't right");
  });
});
