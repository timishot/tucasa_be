import { PaystackService } from './paystack.service';

describe('Checking the name on a bank account', () => {
  it('stops one person after 20 in a day, before the bank is asked, and nobody else', async () => {
    const svc = new PaystackService({}, {} as any);
    jest.spyOn(svc, 'listBanks').mockResolvedValue([{ name: 'GTBank', code: '058' }] as any);
    const ask = jest.spyOn(svc, 'resolveAccount').mockResolvedValue({ accountName: 'ADA OBI' });
    for (let i = 0; i < 20; i++) await svc.verifyBankAccount('0123456789', '058', 'u-1');
    await expect(svc.verifyBankAccount('0123456789', '058', 'u-1')).rejects.toMatchObject({ status: 429 });
    expect(ask).toHaveBeenCalledTimes(20);
    await expect(svc.verifyBankAccount('0123456789', '058', 'u-2')).resolves.toMatchObject({ accountName: 'ADA OBI' });
  });
});
