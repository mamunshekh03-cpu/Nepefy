/**
 * Investment / emergency-exit financial math.
 *
 * All money math runs in integer cents so that rounding is deterministic and
 * never depends on binary floating point. The exported helpers are pure and
 * shared by the API layer and the unit tests.
 */

export const EXIT_PENALTY_RATE = 0.05;

export type PlanCode = '6M' | '12M' | '24M' | '36M';

export interface PlanTerm {
  months: number;
  minLockInMonths: number;
}

export const PLAN_TERMS: Record<PlanCode, PlanTerm> = {
  '6M': { months: 6, minLockInMonths: 3 },
  '12M': { months: 12, minLockInMonths: 6 },
  '24M': { months: 24, minLockInMonths: 12 },
  '36M': { months: 36, minLockInMonths: 12 },
};

export type ExitEligibility = 'LOCKIN_BLOCKED' | 'NEGATIVE' | 'ZERO' | 'ELIGIBLE';

export interface EmergencySettlement {
  principal: number;
  penaltyRate: number;
  penaltyAmount: number;
  balanceAfterPenalty: number;
  totalProfitWithdrawn: number;
  finalRefund: number;
  lockInMonths: number;
  lockInComplete: boolean;
  lockInEndsAt: string | null;
  eligibility: ExitEligibility;
  message: string;
}

export const EXIT_MESSAGES: Record<ExitEligibility, string> = {
  LOCKIN_BLOCKED:
    'You are not eligible at the moment. Your minimum investment lock-in period has not been completed. Please wait until you become eligible for an Emergency Exit.',
  NEGATIVE:
    'You are not eligible at the moment. Your withdrawn profit exceeds your remaining investment balance after the early exit penalty. Your Emergency Exit request cannot be processed.',
  ZERO:
    'Your final refundable balance is $0.00. This will be recorded as a zero-refund settlement and no payment will be processed.',
  ELIGIBLE:
    'You are eligible for an Emergency Exit. Review the settlement breakdown and confirm to submit your request.',
};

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

export function roundMoney(value: number): number {
  return fromCents(toCents(value));
}

/** Calendar-month addition in UTC, clamping to the last day of the target month. */
export function addMonthsUtc(date: Date, months: number): Date {
  const d = new Date(date.getTime());
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  const daysInTargetMonth = new Date(
    Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)
  ).getUTCDate();
  d.setUTCDate(Math.min(day, daysInTargetMonth));
  return d;
}

export function computeMaturityDate(startMs: number, durationMonths: number): Date {
  const months = Math.max(1, Math.floor(Number(durationMonths) || 0));
  return addMonthsUtc(new Date(startMs), months);
}

export function computeLockInEndDate(startMs: number, minLockInMonths: number): Date {
  const months = Math.max(0, Math.floor(Number(minLockInMonths) || 0));
  return addMonthsUtc(new Date(startMs), months);
}

/**
 * Monthly profit for a plan. Uses integer cents: principalCents * roiPct / 1200.
 * Example: $1,000 at 20% APR → 100000 * 20 / 1200 = 1666.67 cents → $16.67.
 */
export function computeMonthlyProfit(principal: number, annualRoiPct: number): number {
  const principalCents = Math.max(0, toCents(principal));
  const roi = Math.max(0, Number(annualRoiPct) || 0);
  const monthlyCents = Math.round((principalCents * roi) / 1200);
  return fromCents(monthlyCents);
}

/** Daily profit derived from the exact monthly amount (30-day cycle). */
export function computeDailyProfit(principal: number, annualRoiPct: number): number {
  const monthlyCents = toCents(computeMonthlyProfit(principal, annualRoiPct));
  const dailyCents = Math.round(monthlyCents / 30);
  return fromCents(dailyCents);
}

/**
 * Count how many full monthly anniversaries have elapsed since the start,
 * capped at the plan duration. Uses calendar months, not 30-day blocks.
 */
export function countCompletedMonths(
  startMs: number,
  nowMs: number,
  durationMonths: number
): number {
  const duration = Math.max(0, Math.floor(Number(durationMonths) || 0));
  if (!Number.isFinite(startMs) || !Number.isFinite(nowMs) || nowMs < startMs) return 0;
  let months = 0;
  while (months < duration) {
    const anniversary = addMonthsUtc(new Date(startMs), months + 1).getTime();
    if (anniversary > nowMs) break;
    months += 1;
  }
  return months;
}

export function isLockInComplete(params: {
  startMs: number;
  nowMs: number;
  minLockInMonths: number;
}): boolean {
  const end = computeLockInEndDate(params.startMs, params.minLockInMonths).getTime();
  return params.nowMs >= end;
}

/**
 * Emergency exit settlement.
 *
 * Strict sequence required by the business rules:
 *   1. penalty = original principal × 5%
 *   2. balanceAfterPenalty = principal − penalty
 *   3. finalRefund = balanceAfterPenalty − total profit actually withdrawn
 *
 * The penalty is always taken from the original principal, never from the
 * remaining balance, and unwithdrawn credited profit is never recovered.
 */
export function computeEmergencySettlement(params: {
  principal: number;
  totalProfitWithdrawn: number;
  startMs: number;
  nowMs: number;
  minLockInMonths: number;
  penaltyRate?: number;
}): EmergencySettlement {
  const principalCents = Math.max(0, toCents(params.principal));
  const withdrawnCents = Math.max(0, toCents(params.totalProfitWithdrawn));
  const rate =
    typeof params.penaltyRate === 'number' && Number.isFinite(params.penaltyRate) && params.penaltyRate >= 0
      ? params.penaltyRate
      : EXIT_PENALTY_RATE;
  const penaltyCents = Math.round(principalCents * rate);
  const balanceAfterPenaltyCents = principalCents - penaltyCents;
  const finalRefundCents = balanceAfterPenaltyCents - withdrawnCents;

  const startMs = Number.isFinite(params.startMs) ? params.startMs : params.nowMs;
  const lockInEnd = computeLockInEndDate(startMs, params.minLockInMonths);
  const lockInComplete = params.nowMs >= lockInEnd.getTime();

  let eligibility: ExitEligibility;
  if (!lockInComplete) eligibility = 'LOCKIN_BLOCKED';
  else if (finalRefundCents < 0) eligibility = 'NEGATIVE';
  else if (finalRefundCents === 0) eligibility = 'ZERO';
  else eligibility = 'ELIGIBLE';

  return {
    principal: fromCents(principalCents),
    penaltyRate: rate,
    penaltyAmount: fromCents(penaltyCents),
    balanceAfterPenalty: fromCents(balanceAfterPenaltyCents),
    totalProfitWithdrawn: fromCents(withdrawnCents),
    finalRefund: fromCents(finalRefundCents),
    lockInMonths: Math.max(0, Math.floor(Number(params.minLockInMonths) || 0)),
    lockInComplete,
    lockInEndsAt: lockInEnd.toISOString(),
    eligibility,
    message: EXIT_MESSAGES[eligibility],
  };
}

/** Idempotency key for a monthly profit credit (prevents duplicate credits). */
export function monthlyCreditKey(positionId: string, monthNumber: number): string {
  return `MONTHLY_CREDIT:${positionId}:M${Math.max(1, Math.floor(monthNumber))}`;
}

/** Idempotency key for a profit withdrawal (prevents replay of the same request). */
export function profitWithdrawalKey(positionId: string, nonce: string): string {
  return `PROFIT_WITHDRAWAL:${positionId}:${nonce}`;
}
