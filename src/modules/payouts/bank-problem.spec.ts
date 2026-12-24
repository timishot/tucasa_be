import { accountOf, bankProblem, NO_BANK } from './bank-problem';

describe('bank problems', () => {
  it('says what the landlord or agent can put right', () => {
    expect(bankProblem(`The landlord ${NO_BANK}`)).toMatch(/haven't added/);
    expect(bankProblem('Paystack: Account number is invalid')).toMatch(/couldn't find/);
    expect(bankProblem('Account name mismatch')).toMatch(/doesn't match/);
    expect(bankProblem('Beneficiary account is dormant')).toMatch(/can't take money/);
  });

  it('keeps our own problems to ourselves', () => {
    expect(bankProblem('Paystack: Your balance is not enough to fulfil this request')).toBeNull();
    expect(bankProblem('Paystack wants a one-time code for transfers.')).toBeNull();
    expect(bankProblem('Paystack has no record of this transfer')).toBeNull();
    expect(bankProblem('Beneficiary bank not available')).toBeNull();
    expect(bankProblem(null)).toBeNull();
  });

  it('knows an account by its bank and number', () => {
    expect(accountOf({ payoutBankCode: '058', payoutAccountNumber: '0123456789' })).toBe('058:0123456789');
    expect(accountOf({ payoutBankCode: null, payoutAccountNumber: '0123456789' })).toBe('');
  });
});
