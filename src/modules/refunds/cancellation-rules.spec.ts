import { cancelUntil, canStillCancel, cancellationAmounts } from './cancellation-rules';

describe('Cancelling after paying', () => {
  const paidAt = new Date('2026-12-14T09:30:00Z');

  it('is open for exactly 48 hours', () => {
    expect(cancelUntil(paidAt).toISOString()).toBe('2026-12-16T09:30:00.000Z');
    expect(canStillCancel(paidAt, new Date('2026-12-16T09:29:59Z'))).toBe(true);
    expect(canStillCancel(paidAt, new Date('2026-12-16T09:30:00Z'))).toBe(false);
  });

  it('gives back everything except the service fee', () => {
    expect(cancellationAmounts(74_200_000, 5_500_000)).toEqual({
      paidKobo: 74_200_000,
      serviceFeeKobo: 5_500_000,
      refundKobo: 68_700_000,
    });
  });

  it('never works out less than nothing', () => {
    expect(cancellationAmounts(100, 500).refundKobo).toBe(0);
    expect(cancellationAmounts(100, -5).refundKobo).toBe(100);
  });
});
