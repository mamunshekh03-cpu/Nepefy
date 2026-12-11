export function getPriceDecimals(price: number): number {
  const p = Number(price || 0);
  if (p <= 0) return 2;
  if (p < 0.0001) return 8;
  if (p < 0.01) return 6;
  if (p < 0.1) return 5;
  if (p < 2) return 4;
  if (p < 50) return 3;
  return 2;
}

export function computeBidAsk(price: number, spreadBps: number): { bid: number; ask: number } {
  const halfSpread = spreadBps / 20000;
  const decimals = getPriceDecimals(price);
  return {
    bid: Number((price * (1 - halfSpread)).toFixed(decimals)),
    ask: Number((price * (1 + halfSpread)).toFixed(decimals)),
  };
}

export const POSITION_LEVERAGE = 5;

export function calculatePositionPnl(
  trade: {
    side: string;
    amount_usd: number;
    entry_price: number;
    admin_override: string;
  },
  marketPrice: number
): number {
  if (trade.admin_override === 'FORCE_WIN') {
    return Number((trade.amount_usd * 0.35).toFixed(2));
  }
  if (trade.admin_override === 'FORCE_LOSS') {
    return Number((-trade.amount_usd * 0.45).toFixed(2));
  }
  if (!trade.entry_price || trade.entry_price <= 0 || !Number.isFinite(marketPrice) || marketPrice <= 0) {
    return 0;
  }
  const priceMovePct = (marketPrice - trade.entry_price) / trade.entry_price;
  const directional = trade.side === 'LONG' ? priceMovePct : -priceMovePct;
  const rawPnl = trade.amount_usd * directional * POSITION_LEVERAGE;
  return Number(Math.max(-trade.amount_usd, rawPnl).toFixed(2));
}

export function isPositionLiquidationTriggered(params: {
  side: string;
  amount_usd: number;
  entry_price: number;
  marketPrice: number;
  admin_override?: string;
}): boolean {
  // Any admin override (FORCE_WIN / FORCE_LOSS) pins the outcome to its fixed
  // payout ratio, so price-based auto-liquidation must never pre-empt it.
  if (params.admin_override && params.admin_override !== 'NONE') return false;
  if (!params.entry_price || params.entry_price <= 0 || !Number.isFinite(params.marketPrice) || params.marketPrice <= 0) {
    return false;
  }
  const movePct = (params.marketPrice - params.entry_price) / params.entry_price;
  const directional = params.side === 'LONG' ? movePct : -movePct;
  const rawPnl = params.amount_usd * directional * POSITION_LEVERAGE;
  return rawPnl <= -(params.amount_usd * 0.9);
}

export function computeSpotPositionCloseSettlement(params: {
  collateralUsd: number;
  pnlUsd: number;
  takerFeeRate: number;
}): {
  closeFeeUsd: number;
  payoutUsd: number;
  realizedPnlUsd: number;
} {
  const closeFeeUsd = Number((params.collateralUsd * params.takerFeeRate).toFixed(2));
  const payoutUsd = Math.max(0, Number((params.collateralUsd + params.pnlUsd - closeFeeUsd).toFixed(2)));
  const realizedPnlUsd = Number((payoutUsd - params.collateralUsd).toFixed(2));
  return { closeFeeUsd, payoutUsd, realizedPnlUsd };
}

export function computeStakingRates(
  principalUsd: number,
  annualRoiPct: number
): {
  monthlyProfitExact: number;
  monthlyProfit: number;
  dailyProfitExact: number;
  dailyProfit: number;
} {
  const safePrincipal = Math.max(0, Number(principalUsd) || 0);
  const safeApr = Math.max(0, Number(annualRoiPct) || 0);
  const monthlyProfitExact = (safePrincipal * (safeApr / 100)) / 12;
  const monthlyProfit = Number(monthlyProfitExact.toFixed(2));
  const dailyProfitExact = monthlyProfitExact / 30;
  const dailyProfit = Number(dailyProfitExact.toFixed(4));
  return { monthlyProfitExact, monthlyProfit, dailyProfitExact, dailyProfit };
}

export function computePresalePurchaseCost(
  lotsCount: number,
  lotPriceUsd: number,
  networkFeeUsd: number
): {
  principalPaid: number;
  feePaid: number;
  totalCost: number;
} {
  const lots = Math.max(0, Math.floor(Number(lotsCount) || 0));
  const principalPaid = Number((lots * Math.max(0, Number(lotPriceUsd) || 0)).toFixed(2));
  const feePaid = Number(Math.max(0, Number(networkFeeUsd) || 0).toFixed(2));
  const totalCost = Number((principalPaid + feePaid).toFixed(2));
  return { principalPaid, feePaid, totalCost };
}

export function computePresaleSettlement(params: {
  result: 'WIN' | 'LOSS';
  lotsCount: number;
  principalPaid: number;
  projectedWinPayoutPerLot: number;
}): {
  payoutAmount: number;
  bonusCostUsd: number;
} {
  if (params.result === 'WIN') {
    const payoutAmount = Number((Math.max(0, params.lotsCount) * Math.max(0, params.projectedWinPayoutPerLot)).toFixed(2));
    const bonusCostUsd = Number(Math.max(0, payoutAmount - params.principalPaid).toFixed(2));
    return { payoutAmount, bonusCostUsd };
  }
  // Principal-safe refund on LOSS
  const payoutAmount = Number(Math.max(0, params.principalPaid).toFixed(2));
  return { payoutAmount, bonusCostUsd: 0 };
}

export function computeJackpotTicketMetrics(params: {
  ticketCount: number;
  ticketPriceUsd: number;
  myEntries: number;
  totalEntries: number;
}): {
  totalCost: number;
  poolAddition: number;
  treasuryFee: number;
  winChancePct: number;
} {
  const count = Math.max(0, Math.floor(Number(params.ticketCount) || 0));
  const price = Math.max(0, Number(params.ticketPriceUsd) || 0);
  const totalCost = Number((count * price).toFixed(2));
  const poolAddition = Number((totalCost * 0.8).toFixed(2));
  const treasuryFee = Number((totalCost - poolAddition).toFixed(2));
  const winChancePct =
    params.totalEntries > 0 && params.myEntries > 0
      ? Number(Math.min(100, (params.myEntries / params.totalEntries) * 100).toFixed(2))
      : 0;
  return { totalCost, poolAddition, treasuryFee, winChancePct };
}

export function computeP2PEscrowTotals(params: {
  amountUsd: number;
  feeUsd: number;
}): {
  feeUsd: number;
  totalSellerDebit: number;
  buyerCredit: number;
} {
  const amount = Math.max(0, Number(params.amountUsd) || 0);
  const feeUsd = Number(Math.max(0, Number(params.feeUsd) || 0).toFixed(2));
  const totalSellerDebit = Number((amount + feeUsd).toFixed(2));
  const buyerCredit = Number(amount.toFixed(2));
  return { feeUsd, totalSellerDebit, buyerCredit };
}
