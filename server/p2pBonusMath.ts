/**
 * Pure integer-cents financial math for the Nepefy P2P Trading Ecosystem:
 * - 5% (configurable) Deposit Bonus Engine
 * - Source-aware P2P Escrow allocation (Deposit/Main + Bonus)
 * - Double-entry Ledger balance invariant validation
 */

export const DEFAULT_DEPOSIT_BONUS_PCT = 5;

export function toCents(value: number): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100);
}

export function fromCents(cents: number): number {
  const n = Number(cents);
  if (!Number.isFinite(n)) return 0;
  return Number((Math.round(n) / 100).toFixed(2));
}

export interface DepositBonusResult {
  eligible: boolean;
  bonusPct: number;
  bonusAmount: number;
  reason?: string;
}

export function computeDepositBonus(params: {
  depositAmountUsd: number;
  enabled: boolean;
  bonusPct?: number;
  minDepositUsd?: number;
  maxBonusUsd?: number;
  alreadyClaimed?: boolean;
}): DepositBonusResult {
  if (!params.enabled) {
    return { eligible: false, bonusPct: 0, bonusAmount: 0, reason: 'BONUS_DISABLED' };
  }
  if (params.alreadyClaimed) {
    return { eligible: false, bonusPct: 0, bonusAmount: 0, reason: 'ALREADY_CREDITED' };
  }
  const depositCents = Math.max(0, toCents(params.depositAmountUsd));
  if (depositCents <= 0) {
    return { eligible: false, bonusPct: 0, bonusAmount: 0, reason: 'INVALID_AMOUNT' };
  }
  const minDepositCents = Math.max(0, toCents(params.minDepositUsd ?? 0));
  if (depositCents < minDepositCents) {
    return { eligible: false, bonusPct: 0, bonusAmount: 0, reason: 'BELOW_MIN_DEPOSIT' };
  }

  const rawPct = Number(params.bonusPct ?? DEFAULT_DEPOSIT_BONUS_PCT);
  const safePct = Number.isFinite(rawPct) && rawPct > 0 ? Math.min(100, rawPct) : 0;
  if (safePct <= 0) {
    return { eligible: false, bonusPct: 0, bonusAmount: 0, reason: 'ZERO_RATE' };
  }

  let bonusCents = Math.round((depositCents * safePct) / 100);
  const maxBonusUsd = Number(params.maxBonusUsd ?? 0);
  if (Number.isFinite(maxBonusUsd) && maxBonusUsd > 0) {
    const maxBonusCents = toCents(maxBonusUsd);
    if (bonusCents > maxBonusCents) bonusCents = maxBonusCents;
  }

  return {
    eligible: bonusCents > 0,
    bonusPct: safePct,
    bonusAmount: fromCents(bonusCents),
  };
}

export interface P2PFundAllocation {
  ok: boolean;
  totalRequired: number;
  fromMain: number;
  fromBonus: number;
  remainingMain: number;
  remainingBonus: number;
  error?: string;
}

/**
 * Allocate P2P escrow funds across a user's main (deposit) balance and bonus
 * balance. Always uses main_balance first, then bonus_balance, strictly in
 * integer cents so balances never drift or go negative.
 */
export function allocateP2PFunds(params: {
  mainBalance: number;
  bonusBalance: number;
  requiredAmountUsd: number;
  useBonusFirst?: boolean;
}): P2PFundAllocation {
  const mainCents = Math.max(0, toCents(params.mainBalance));
  const bonusCents = Math.max(0, toCents(params.bonusBalance));
  const reqCents = Math.max(0, toCents(params.requiredAmountUsd));

  if (mainCents + bonusCents < reqCents) {
    return {
      ok: false,
      totalRequired: fromCents(reqCents),
      fromMain: 0,
      fromBonus: 0,
      remainingMain: fromCents(mainCents),
      remainingBonus: fromCents(bonusCents),
      error: 'Insufficient total balance (Main + Bonus)',
    };
  }

  let fromMainCents = 0;
  let fromBonusCents = 0;
  if (params.useBonusFirst) {
    fromBonusCents = Math.min(bonusCents, reqCents);
    fromMainCents = reqCents - fromBonusCents;
  } else {
    fromMainCents = Math.min(mainCents, reqCents);
    fromBonusCents = reqCents - fromMainCents;
  }

  return {
    ok: true,
    totalRequired: fromCents(reqCents),
    fromMain: fromCents(fromMainCents),
    fromBonus: fromCents(fromBonusCents),
    remainingMain: fromCents(mainCents - fromMainCents),
    remainingBonus: fromCents(bonusCents - fromBonusCents),
  };
}

export interface DoubleEntryLine {
  account: string;
  direction: 'DEBIT' | 'CREDIT';
  amountUsd: number;
}

/**
 * Every double-entry financial transaction must have balanced debits and
 * credits in integer cents and only positive entry amounts.
 */
export function isLedgerBalanced(entries: DoubleEntryLine[]): boolean {
  if (!Array.isArray(entries) || entries.length < 2) return false;
  let debitCents = 0;
  let creditCents = 0;
  for (const e of entries) {
    const c = toCents(e.amountUsd);
    if (c <= 0) return false;
    if (e.direction === 'DEBIT') debitCents += c;
    else if (e.direction === 'CREDIT') creditCents += c;
    else return false;
  }
  return debitCents > 0 && debitCents === creditCents;
}
