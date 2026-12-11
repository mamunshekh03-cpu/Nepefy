import assert from 'node:assert/strict';
import test from 'node:test';
import {
  calculatePositionPnl,
  computeBidAsk,
  computeJackpotTicketMetrics,
  computeP2PEscrowTotals,
  computePresalePurchaseCost,
  computePresaleSettlement,
  computeSpotPositionCloseSettlement,
  computeStakingRates,
  getPriceDecimals,
  isPositionLiquidationTriggered,
} from './financialMath.ts';

test('getPriceDecimals scales precision cleanly by asset price tier', () => {
  assert.equal(getPriceDecimals(68500), 2);
  assert.equal(getPriceDecimals(12.45), 3);
  assert.equal(getPriceDecimals(1.25), 4);
  assert.equal(getPriceDecimals(0.054), 5);
  assert.equal(getPriceDecimals(0.0021), 6);
  assert.equal(getPriceDecimals(0.00001234), 8);
});

test('computeBidAsk applies symmetric spread around mark price', () => {
  const { bid, ask } = computeBidAsk(100, 20); // 20 bps => +-0.10%
  assert.equal(bid, 99.9);
  assert.equal(ask, 100.1);
  assert.ok(ask > bid);
});

test('5x spot position PnL computes LONG and SHORT directionality with loss capped at collateral', () => {
  // +2% price move on 5x LONG with $100 collateral => +$10.00
  const longWin = calculatePositionPnl(
    { side: 'LONG', amount_usd: 100, entry_price: 50000, admin_override: 'NONE' },
    51000
  );
  assert.equal(longWin, 10);

  // -2% price move on 5x SHORT with $100 collateral => +$10.00
  const shortWin = calculatePositionPnl(
    { side: 'SHORT', amount_usd: 100, entry_price: 50000, admin_override: 'NONE' },
    49000
  );
  assert.equal(shortWin, 10);

  // -25% adverse price move on 5x LONG => raw -$125 capped cleanly at -$100 collateral
  const cappedLoss = calculatePositionPnl(
    { side: 'LONG', amount_usd: 100, entry_price: 50000, admin_override: 'NONE' },
    37500
  );
  assert.equal(cappedLoss, -100);

  // Admin overrides still obey exact deterministic payout ratios
  assert.equal(
    calculatePositionPnl({ side: 'LONG', amount_usd: 200, entry_price: 100, admin_override: 'FORCE_WIN' }, 90),
    70
  );
  assert.equal(
    calculatePositionPnl({ side: 'LONG', amount_usd: 200, entry_price: 100, admin_override: 'FORCE_LOSS' }, 110),
    -90
  );
});

test('5x spot liquidation threshold triggers at >= 90% collateral drawdown unless FORCE_WIN override is active', () => {
  // 18% drop on 5x LONG = 90% drawdown -> triggers liquidation
  assert.equal(
    isPositionLiquidationTriggered({
      side: 'LONG',
      amount_usd: 100,
      entry_price: 100,
      marketPrice: 82,
      admin_override: 'NONE',
    }),
    true
  );

  // 10% drop on 5x LONG = 50% drawdown -> stays open
  assert.equal(
    isPositionLiquidationTriggered({
      side: 'LONG',
      amount_usd: 100,
      entry_price: 100,
      marketPrice: 90,
      admin_override: 'NONE',
    }),
    false
  );

  // FORCE_WIN prevents auto-liquidation
  assert.equal(
    isPositionLiquidationTriggered({
      side: 'LONG',
      amount_usd: 100,
      entry_price: 100,
      marketPrice: 70,
      admin_override: 'FORCE_WIN',
    }),
    false
  );

  // FORCE_LOSS is pinned to its fixed -45% payout, so liquidation must not
  // pre-empt it with a -90% drawdown settlement either.
  assert.equal(
    isPositionLiquidationTriggered({
      side: 'LONG',
      amount_usd: 100,
      entry_price: 100,
      marketPrice: 70,
      admin_override: 'FORCE_LOSS',
    }),
    false
  );

  // At the exact liquidation trigger the position has lost 90% of collateral,
  // so the remaining 10% equity is returned (no close fee on liquidation).
  const liquidatedResidual = computeSpotPositionCloseSettlement({
    collateralUsd: 100,
    pnlUsd: -90,
    takerFeeRate: 0,
  });
  assert.equal(liquidatedResidual.payoutUsd, 10);
  assert.equal(liquidatedResidual.realizedPnlUsd, -90);
});

test('spot position close settlement deducts taker fee without negative payout', () => {
  const profitable = computeSpotPositionCloseSettlement({
    collateralUsd: 1000,
    pnlUsd: 150,
    takerFeeRate: 0.0003,
  });
  assert.equal(profitable.closeFeeUsd, 0.3);
  assert.equal(profitable.payoutUsd, 1149.7);
  assert.equal(profitable.realizedPnlUsd, 149.7);

  const wiped = computeSpotPositionCloseSettlement({
    collateralUsd: 100,
    pnlUsd: -100,
    takerFeeRate: 0.0003,
  });
  assert.equal(wiped.payoutUsd, 0);
  assert.equal(wiped.realizedPnlUsd, -100);
});

test('fixed-APR staking math computes exact 30-day and daily yields across vault plans', () => {
  // 12M 20% APR on $1,200 => $20/month, $0.6667/day
  const vault12M = computeStakingRates(1200, 20);
  assert.equal(vault12M.monthlyProfit, 20);
  assert.equal(vault12M.dailyProfit, 0.6667);

  // 36M 25% APR on $2,400 => $50/month
  const vault36M = computeStakingRates(2400, 25);
  assert.equal(vault36M.monthlyProfit, 50);
});

test('coin presale purchase and principal-safe LOSS settlement preserve principal invariant', () => {
  const buy = computePresalePurchaseCost(5, 20, 0.5);
  assert.equal(buy.principalPaid, 100);
  assert.equal(buy.feePaid, 0.5);
  assert.equal(buy.totalCost, 100.5);

  const lossDraw = computePresaleSettlement({
    result: 'LOSS',
    lotsCount: 5,
    principalPaid: buy.principalPaid,
    projectedWinPayoutPerLot: 45,
  });
  assert.equal(lossDraw.payoutAmount, 100);
  assert.equal(lossDraw.bonusCostUsd, 0);

  const winDraw = computePresaleSettlement({
    result: 'WIN',
    lotsCount: 5,
    principalPaid: buy.principalPaid,
    projectedWinPayoutPerLot: 45,
  });
  assert.equal(winDraw.payoutAmount, 225);
  assert.equal(winDraw.bonusCostUsd, 125);
});

test('jackpot ticket purchase split and P2P escrow totals maintain balance invariants', () => {
  const jkt = computeJackpotTicketMetrics({
    ticketCount: 10,
    ticketPriceUsd: 2.5,
    myEntries: 11, // 10 tickets + 1 bonus entry
    totalEntries: 110,
  });
  assert.equal(jkt.totalCost, 25);
  assert.equal(jkt.poolAddition, 20); // 80% goes to pool
  assert.equal(jkt.treasuryFee, 5); // 20% treasury fee
  assert.equal(jkt.poolAddition + jkt.treasuryFee, jkt.totalCost);
  assert.equal(jkt.winChancePct, 10);

  const p2p = computeP2PEscrowTotals({ amountUsd: 250, feeUsd: 0.1 });
  assert.equal(p2p.totalSellerDebit, 250.1);
  assert.equal(p2p.buyerCredit, 250);
});
