// payouts/bank-problem.ts: which failed transfers the landlord or agent can put right, and how we say so.

/** The bank account a payout went to, so we can tell when it has been changed since. Empty when there was none. */
export const accountOf = (e: { payoutBankCode?: string | null; payoutAccountNumber?: string | null }) =>
  e.payoutBankCode && e.payoutAccountNumber ? `${e.payoutBankCode}:${e.payoutAccountNumber}` : '';

export const NO_BANK = "hasn't added a checked bank account yet";

const OURS = /balance|one-time|\botp\b|no record|timed? ?out|unavailable|not available|try again|limit/i;

/**
 * Why their bank details stopped the money, in words for them. Null when
 * they can't do anything about it: that's ours to sort out, so they aren't
 * told their payout failed.
 */
export function bankProblem(reason?: string | null): string | null {
  if (!reason) return null;
  if (reason.includes(NO_BANK)) return "You haven't added a bank account we could check with the bank.";
  if (OURS.test(reason)) return null;
  if (/name/i.test(reason) && /match|mismatch|different/i.test(reason)) return "The name on the bank account doesn't match the name we have for it.";
  if (/account|recipient|beneficiary/i.test(reason)) {
    if (/clos|dormant|inactive|restrict|block|frozen/i.test(reason)) return "Your bank says the account can't take money right now.";
    return "Your bank couldn't find that account number.";
  }
  return null;
}
