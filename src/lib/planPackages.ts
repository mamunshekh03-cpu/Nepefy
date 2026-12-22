export type PlanCode = '6M' | '12M' | '24M' | '36M';

export interface PlanPackage {
  code: PlanCode;
  label: string;
  badge: string;
  roi: number;
  months: number;
  minUsd: number;
}

/**
 * Fixed Plan product catalogue. Kept in one place so the Fixed Plan page and
 * the Overview dashboard always advertise the same durations, APYs and
 * minimums.
 */
export const PLAN_PACKAGES: ReadonlyArray<PlanPackage> = [
  { code: '6M', label: '6 Months Vault', badge: 'Starter', roi: 18, months: 6, minUsd: 100 },
  { code: '12M', label: '12 Months Vault', badge: 'Most Popular', roi: 20, months: 12, minUsd: 100 },
  { code: '24M', label: '24 Months Vault', badge: 'High Growth', roi: 22, months: 24, minUsd: 500 },
  { code: '36M', label: '36 Months Vault', badge: 'Max Profit', roi: 25, months: 36, minUsd: 1000 },
];
