import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { BookingStatus as S } from '@entities/booking/booking.entity';
import { BookingsController } from './booking.controller';

const booking = (status: S) => ({ id: 'b', userId: 'tenant', status, documents: [{ id: 'd', url: 'private:documents/tenant/1.jpg' }] });

function open(status: S, viewer: { id: string; role: string }, mayView = true) {
  const link = jest.fn(async () => 'https://signed.test/1');
  const self = {
    bookingsService: { findById: async () => booking(status) },
    assertCanViewBooking: async () => { if (!mayView) throw new ForbiddenException(); },
    documents: { link },
  };
  return { link, answer: BookingsController.prototype.documentLink.call(self as never, 'b', 'd', viewer as never) };
}

describe('Opening a document from a request', () => {
  const landlord = { id: 'landlord', role: 'landlord' };
  const tenant = { id: 'tenant', role: 'tenant' };

  it('gives whoever answers an open request a link', async () => {
    await expect(open(S.PENDING, landlord).answer).resolves.toEqual({ url: 'https://signed.test/1' });
  });

  it('gives nobody else one', async () => {
    const { answer, link } = open(S.PENDING, { id: 'x', role: 'tenant' }, false);
    await expect(answer).rejects.toBeInstanceOf(ForbiddenException);
    expect(link).not.toHaveBeenCalled();
  });

  it.each([S.REJECTED, S.CANCELLED, S.EXPIRED])('stops the landlord once the request is %s, but not the tenant', async (status) => {
    const { answer, link } = open(status, landlord);
    await expect(answer).rejects.toBeInstanceOf(NotFoundException);
    expect(link).not.toHaveBeenCalled();
    await expect(open(status, tenant).answer).resolves.toBeDefined();
  });
});
