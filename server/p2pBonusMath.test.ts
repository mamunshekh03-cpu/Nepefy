import test from 'node:test';
import assert from 'node:assert/strict';
import {
  allocateP2PFunds,
  computeDepositBonus,
  isLedgerBalanced,
} from './p2pBonusMath.ts';

test('5% deposit bonus computes exact examples from spec', () => {
  for (const [deposit, expected] of [
    [100, 5],
    [200, 10],
    [500, 25],
    [1000, 50],
  ]) {
    const res = computeDepositBonus({
      depositAmountUsd: deposit,
      enabled: true,
      bonusPct: 5,
    });
    assert.equal(res.eligible, true);
    assert.equal(res.bonusAmount, expected);
  }
});

test('deposit bonus respects disabled, alreadyClaimed, minDeposit, and maxBonus guards', () => {
  assert.equal(
    computeDepositBonus({ depositAmountUsd: 100, enabled: false, bonusPct: 5 }).eligible,
    false
  );
  assert.equal(
    computeDepositBonus({
      depositAmountUsd: 100,
      enabled: true,
      bonusPct: 5,
      alreadyClaimed: true,
    }).eligible,
    false
  );
  assert.equal(
    computeDepositBonus({
      depositAmountUsd: 50,
      enabled: true,
      bonusPct: 5,
      minDepositUsd: 100,
    }).reason,
    'BELOW_MIN_DEPOSIT'
  );
  assert.equal(
    computeDepositBonus({
      depositAmountUsd: 1000,
      enabled: true,
      bonusPct: 5,
      maxBonusUsd: 25,
    }).bonusAmount,
    25
  );
});

test('source-aware P2P fund allocation never produces negative balances', () => {
  const split = allocateP2PFunds({
    mainBalance: 100,
    bonusBalance: 25,
    requiredAmountUsd: 115,
  });
  assert.equal(split.ok, true);
  assert.equal(split.fromMain, 100);
  assert.equal(split.fromBonus, 15);
  assert.equal(split.remainingMain, 0);
  assert.equal(split.remainingBonus, 10);

  const insufficient = allocateP2PFunds({
    mainBalance: 50,
    bonusBalance: 10,
    requiredAmountUsd: 65,
  });
  assert.equal(insufficient.ok, false);
  assert.equal(insufficient.remainingMain, 50);
  assert.equal(insufficient.remainingBonus, 10);
});

test('double-entry ledger balance check rejects imbalanced or non-positive entries', () => {
  assert.equal(
    isLedgerBalanced([
      { account: 'PLATFORM_TREASURY', direction: 'DEBIT', amountUsd: 100 },
      { account: 'USER_MAIN', direction: 'CREDIT', amountUsd: 100 },
    ]),
    true
  );
  assert.equal(
    isLedgerBalanced([
      { account: 'PLATFORM_BONUS_RESERVE', direction: 'DEBIT', amountUsd: 5 },
      { account: 'USER_BONUS', direction: 'CREDIT', amountUsd: 4.99 },
    ]),
    false
  );
  assert.equal(
    isLedgerBalanced([
      { account: 'A', direction: 'DEBIT', amountUsd: 0 },
      { account: 'B', direction: 'CREDIT', amountUsd: 0 },
    ]),
    false
  );
});
