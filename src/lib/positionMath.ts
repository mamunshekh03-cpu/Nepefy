/**
 * Margin-position math shared by the Trade terminal and the Overview screen.
 * Keep these in sync with server/financialMath.ts.
 */
export const POSITION_LEVERAGE = 5;

/** Auto-liquidation fires at 90% collateral drawdown (see isPositionLiquidationTriggered). */
export const LIQUIDATION_DRAWDOWN = 0.9;

/**
 * Price at which a 5x position is auto-liquidated.
 * LONG: entry × (1 − 0.9/5) = entry × 0.82 · SHORT: entry × (1 + 0.9/5) = entry × 1.18
 */
export function positionLiquidationPrice(entryPrice: number, side: string): number {
  const entry = Number(entryPrice) || 0;
  if (entry <= 0) return 0;
  const move = LIQUIDATION_DRAWDOWN / POSITION_LEVERAGE;
  return entry * (side === 'SHORT' ? 1 + move : 1 - move);
}
