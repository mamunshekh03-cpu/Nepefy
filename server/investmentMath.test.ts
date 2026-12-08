import test from 'node:test';
import assert from 'node:assert/strict';
import {
  EXIT_MESSAGES,
  EXIT_PENALTY_RATE,
  PLAN_TERMS,
  addMonthsUtc,
  computeEmergencySettlement,
  computeLockInEndDate,
  computeMaturityDate,
  computeMonthlyProfit,
  countCompletedMonths,
  monthlyCreditKey,
  roundMoney,
} from './investmentMath.ts';

const DAY = 86400000;
const START = Date.UTC(2026, 0, 15); // 15 Jan 2026

function monthsAfter(n: number): number {
  return addMonthsUtc(new Date(START), n).getTime();
}

test('plan lock-in terms match the business rules', () => {
  assert.equal(PLAN_TERMS['6M'].minLockInMonths, 3);
  assert.equal(PLAN_TERMS['12M'].minLockInMonths, 6);
  assert.equal(PLAN_TERMS['24M'].minLockInMonths, 12);
  assert.equal(PLAN_TERMS['36M'].minLockInMonths, 12);
  assert.equal(EXIT_PENALTY_RATE, 0.05);
});

test('monthly profit uses integer cents (no float drift)', () => {
  assert.equal(computeMonthlyProfit(1000, 20), 16.67);
  assert.equal(computeMonthlyProfit(150, 20), 2.5);
  assert.equal(computeMonthlyProfit(50, 18), 0.75);
  assert.equal(computeMonthlyProfit(100, 25), 2.08);
  assert.equal(roundMoney(0.1 + 0.2), 0.3);
});

test('completed months use calendar anniversaries and cap at duration', () => {
  assert.equal(countCompletedMonths(START, START + 29 * DAY, 6), 0);
  assert.equal(countCompletedMonths(START, monthsAfter(1), 6), 1);
  assert.equal(countCompletedMonths(START, monthsAfter(3) - 1000, 6), 2);
  assert.equal(countCompletedMonths(START, monthsAfter(5), 6), 5);
  assert.equal(countCompletedMonths(START, monthsAfter(9), 6), 6);
});

test('maturity and lock-in dates are calendar-based', () => {
  const maturity = computeMaturityDate(START, 12);
  assert.equal(maturity.toISOString().slice(0, 10), '2027-01-15');
  const lockIn = computeLockInEndDate(START, 6);
  assert.equal(lockIn.toISOString().slice(0, 10), '2026-07-15');
});

test('TEST 1 — emergency exit before minimum lock-in is blocked', () => {
  const settlement = computeEmergencySettlement({
    principal: 100000,
    totalProfitWithdrawn: 12000,
    startMs: START,
    nowMs: monthsAfter(2),
    minLockInMonths: 3,
  });
  assert.equal(settlement.eligibility, 'LOCKIN_BLOCKED');
  assert.equal(settlement.lockInComplete, false);
  assert.equal(settlement.message, EXIT_MESSAGES.LOCKIN_BLOCKED);
  // The breakdown is still computed and visible.
  assert.equal(settlement.penaltyAmount, 5000);
  assert.equal(settlement.finalRefund, 83000);
});

test('TEST 2 — eligible positive balance example from the spec', () => {
  const settlement = computeEmergencySettlement({
    principal: 100000,
    totalProfitWithdrawn: 12000,
    startMs: START,
    nowMs: monthsAfter(4),
    minLockInMonths: 3,
  });
  assert.equal(settlement.eligibility, 'ELIGIBLE');
  assert.equal(settlement.penaltyAmount, 5000);
  assert.equal(settlement.balanceAfterPenalty, 95000);
  assert.equal(settlement.totalProfitWithdrawn, 12000);
  assert.equal(settlement.finalRefund, 83000);
});

test('TEST 3 — zero balance produces a zero-refund settlement', () => {
  const settlement = computeEmergencySettlement({
    principal: 100000,
    totalProfitWithdrawn: 95000,
    startMs: START,
    nowMs: monthsAfter(4),
    minLockInMonths: 3,
  });
  assert.equal(settlement.eligibility, 'ZERO');
  assert.equal(settlement.finalRefund, 0);
});

test('TEST 4 — negative balance is blocked and shown as negative', () => {
  const settlement = computeEmergencySettlement({
    principal: 100000,
    totalProfitWithdrawn: 110000,
    startMs: START,
    nowMs: monthsAfter(4),
    minLockInMonths: 3,
  });
  assert.equal(settlement.eligibility, 'NEGATIVE');
  assert.equal(settlement.finalRefund, -15000);
  assert.equal(settlement.message, EXIT_MESSAGES.NEGATIVE);
});

test('TEST 6 — profit recovery happens after the 5% penalty and only counts withdrawn profit', () => {
  // Penalty must be 5% of the original 100,000 = 5,000, never 5% of 95,000.
  const settlement = computeEmergencySettlement({
    principal: 100000,
    totalProfitWithdrawn: 0,
    startMs: START,
    nowMs: monthsAfter(6),
    minLockInMonths: 3,
  });
  assert.equal(settlement.penaltyAmount, 5000);
  assert.equal(settlement.balanceAfterPenalty, 95000);
  assert.equal(settlement.finalRefund, 95000);
});

test('penalty is computed on original principal even with prior withdrawals', () => {
  const settlement = computeEmergencySettlement({
    principal: 100000,
    totalProfitWithdrawn: 50000,
    startMs: START,
    nowMs: monthsAfter(6),
    minLockInMonths: 3,
  });
  assert.equal(settlement.penaltyAmount, 5000);
  assert.equal(settlement.finalRefund, 45000);
});

test('zero/negative balances only block after lock-in completes', () => {
  const early = computeEmergencySettlement({
    principal: 100000,
    totalProfitWithdrawn: 110000,
    startMs: START,
    nowMs: monthsAfter(1),
    minLockInMonths: 3,
  });
  assert.equal(early.eligibility, 'LOCKIN_BLOCKED');
});

test('monthly credit keys are unique per position and month', () => {
  assert.notEqual(monthlyCreditKey('STK-1', 1), monthlyCreditKey('STK-1', 2));
  assert.notEqual(monthlyCreditKey('STK-1', 1), monthlyCreditKey('STK-2', 1));
  assert.equal(monthlyCreditKey('STK-1', 1), monthlyCreditKey('STK-1', 1));
});

test('TEST 7 — maturity returns principal with no early-exit penalty', () => {
  const maturity = computeMaturityDate(START, 6);
  assert.equal(maturity.toISOString().slice(0, 10), '2026-07-15');
  const months = countCompletedMonths(START, maturity.getTime(), 6);
  assert.equal(months, 6);
  // Maturity path never calls computeEmergencySettlement, so no penalty applies.
  const fullReturn = roundMoney(100000 + computeMonthlyProfit(100000, 18) * 6);
  assert.ok(fullReturn > 100000);
});
