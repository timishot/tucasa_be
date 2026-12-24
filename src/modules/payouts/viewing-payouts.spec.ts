import { ConflictException } from '@nestjs/common';
import { PayoutsService } from './payouts.service';
import { Payout, PayoutStatus } from '@entities/payments';
import { Landlord } from '@entities/landlord/landlord.entity';
import { AgentProfile } from '@entities/agent/agent-profile.entity';
import { HostPayout, Viewing, ViewingStatus } from '@database/entities/viewing/viewing.entity';

// Tunde showed Ada the flat near FUTA; the ₦5,000 fee leaves him ₦4,500.
function make({ viewing = {}, bank = true, transferStatus = 'success' }: any = {}) {
  const v = {
    id: 'v-1',
    bookingId: 'b-1',
    hostUserId: 'u-tunde',
    status: ViewingStatus.DONE,
    hostPayout: HostPayout.DUE,
    hostShareKobo: 450_000,
    ...viewing,
  };
  const agent = {
    id: 'a-1',
    user: { name: 'Tunde Bakare' },
    payoutBankCode: bank ? '058' : null,
    payoutAccountNumber: bank ? '0123456789' : null,
    payoutRecipientCode: 'RCP_tunde',
  };
  const payouts: any[] = [];
  const viewingUpdates: any[] = [];
  const em: any = {
    // Nothing holds this payout back.
    query: jest.fn(async () => [{ refund: false, bank: false }]),
    findOne: jest.fn(async (entity: any, opts: any) => {
      if (entity === Viewing) return v;
      if (entity === Landlord) return null;
      if (entity === AgentProfile) return agent;
      if (entity === Payout) {
        if (opts.where.viewingId) return payouts.filter((p) => p.viewingId === opts.where.viewingId).at(-1) ?? null;
        return payouts.find((p) => p.id === opts.where.id) ?? null;
      }
      return null;
    }),
    create: jest.fn((_e: any, x: any) => ({ ...x })),
    save: jest.fn(async (x: any) => {
      if (!x.id) {
        x.id = `po-${payouts.length + 1}`;
        payouts.push(x);
      }
      return x;
    }),
    update: jest.fn(async (entity: any, where: any, set: any) => {
      if (entity === Viewing) {
        viewingUpdates.push({ where, set });
        Object.assign(v, set);
      }
    }),
  };
  const ds: any = {
    manager: em,
    transaction: jest.fn(async (cb: any) => cb(em)),
    getRepository: jest.fn(() => ({
      save: em.save,
      findOne: async ({ where }: any) => payouts.find((p) => p.reference === where.reference) ?? null,
    })),
  };
  const paystack: any = {
    initiateTransfer: jest.fn(async () => ({ transferCode: 'TRF_1', status: transferStatus })),
    createRecipient: jest.fn(),
  };
  const svc = new PayoutsService(ds, paystack, {} as any);
  return { svc, v, payouts, paystack, viewingUpdates };
}

describe('Viewing fee payouts', () => {
  it("sends the host's share and marks the viewing paid", async () => {
    const { svc, v, paystack } = make();
    const p = await svc.sendViewing('v-1', null);
    expect(paystack.initiateTransfer).toHaveBeenCalledWith(
      expect.objectContaining({ amountKobo: 450_000, recipientCode: 'RCP_tunde', reason: 'TuCasa inspection fee' }),
    );
    expect(p.status).toBe(PayoutStatus.SUCCESS);
    expect(p.viewingId).toBe('v-1');
    expect(p.agentId).toBe('a-1');
    expect(v.hostPayout).toBe(HostPayout.PAID);
  });

  it('waits for the webhook when Paystack says pending', async () => {
    const { svc, v } = make({ transferStatus: 'pending' });
    const p = await svc.sendViewing('v-1', null);
    expect(p.status).toBe(PayoutStatus.PROCESSING);
    expect(v.hostPayout).toBe(HostPayout.DUE);
  });

  it('fails without moving money when the host has no bank account', async () => {
    const { svc, paystack, v } = make({ bank: false });
    const p = await svc.sendViewing('v-1', null);
    expect(p.status).toBe(PayoutStatus.FAILED);
    expect(p.failureReason).toMatch(/bank account/);
    expect(paystack.initiateTransfer).not.toHaveBeenCalled();
    expect(v.hostPayout).toBe(HostPayout.DUE);
  });

  it.each([
    ['held while the home is flagged', { hostPayout: HostPayout.HELD }],
    ['already paid', { hostPayout: HostPayout.PAID }],
    ['not done yet', { status: ViewingStatus.CONFIRMED }],
  ])('refuses a viewing that is %s', async (_label, viewing) => {
    const { svc, paystack } = make({ viewing });
    await expect(svc.sendViewing('v-1', null)).rejects.toBeInstanceOf(ConflictException);
    expect(paystack.initiateTransfer).not.toHaveBeenCalled();
  });

  it('refuses to send twice while a transfer is on its way', async () => {
    const { svc, paystack } = make({ transferStatus: 'pending' });
    await svc.sendViewing('v-1', null);
    await expect(svc.sendViewing('v-1', null)).rejects.toBeInstanceOf(ConflictException);
    expect(paystack.initiateTransfer).toHaveBeenCalledTimes(1);
  });

  it('owes the fee again when Paystack reverses a paid transfer', async () => {
    const { svc, v } = make();
    const p = await svc.sendViewing('v-1', null);
    await svc.handleTransferEvent('transfer.reversed', { reference: p.reference });
    expect(p.status).toBe(PayoutStatus.REVERSED);
    expect(v.hostPayout).toBe(HostPayout.DUE);
  });
});
