import React, { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Database, HardDrive, KeyRound, Loader2, Mail, RefreshCw, Save, Server, Settings, ShieldCheck } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import type { PlatformSettings } from '../../types';
import type { RunActionFn } from './adminTypes';

interface HealthStatus {
  status: string;
  database: string;
  storage: string;
  emailConfigured: boolean;
  jwtConfigured: boolean;
  adminConfigured: boolean;
  marketsCount: number;
  wsClients: number;
  environment: string;
  uptime: number;
}

interface AdminSettingsTabProps {
  initialSettings?: PlatformSettings;
  runAction: RunActionFn;
}

const DEFAULT_SETTINGS: PlatformSettings = {
  binancePayId: '904182775',
  bybitUid: '55109283',
  minDepositUsd: 10,
  maxDepositUsd: 100000,
  minWithdrawUsd: 10,
  maxWithdrawUsd: 50000,
  withdrawFeeUsd: 1.0,
  p2pFeeUsd: 0.1,
  sendFeeUsd: 0.2,
  presaleNetworkFeeUsd: 0.5,
  spotMakerFeePct: 0.02,
  spotTakerFeePct: 0.03,
  stakingEmergencyPenaltyRate: 0.005,
  maintenanceMode: false,
  maintenanceMessage: 'Scheduled exchange maintenance is in progress. Please check back shortly.',
};

export const AdminSettingsTab: React.FC<AdminSettingsTabProps> = ({ initialSettings, runAction }) => {
  const s = initialSettings || DEFAULT_SETTINGS;
  const [binancePayId, setBinancePayId] = useState(s.binancePayId);
  const [bybitUid, setBybitUid] = useState(s.bybitUid);
  const [minDepositUsd, setMinDepositUsd] = useState(String(s.minDepositUsd));
  const [maxDepositUsd, setMaxDepositUsd] = useState(String(s.maxDepositUsd));
  const [minWithdrawUsd, setMinWithdrawUsd] = useState(String(s.minWithdrawUsd));
  const [maxWithdrawUsd, setMaxWithdrawUsd] = useState(String(s.maxWithdrawUsd));
  const [withdrawFeeUsd, setWithdrawFeeUsd] = useState(String(s.withdrawFeeUsd));
  const [p2pFeeUsd, setP2pFeeUsd] = useState(String(s.p2pFeeUsd));
  const [sendFeeUsd, setSendFeeUsd] = useState(String(s.sendFeeUsd));
  const [presaleNetworkFeeUsd, setPresaleNetworkFeeUsd] = useState(String(s.presaleNetworkFeeUsd));
  const [spotMakerFeePct, setSpotMakerFeePct] = useState(String(s.spotMakerFeePct ?? 0.02));
  const [spotTakerFeePct, setSpotTakerFeePct] = useState(String(s.spotTakerFeePct ?? 0.03));
  const [penaltyPct, setPenaltyPct] = useState(String((s.stakingEmergencyPenaltyRate * 100).toFixed(2)));
  const [depositBonusEnabled, setDepositBonusEnabled] = useState(s.depositBonusEnabled !== false);
  const [depositBonusPct, setDepositBonusPct] = useState(String(s.depositBonusPct ?? 5));
  const [depositBonusMinUsd, setDepositBonusMinUsd] = useState(String(s.depositBonusMinUsd ?? 10));
  const [directWithdrawEnabled, setDirectWithdrawEnabled] = useState(Boolean(s.directWithdrawEnabled));
  const [maintenanceMode, setMaintenanceMode] = useState(Boolean(s.maintenanceMode));
  const [maintenanceMessage, setMaintenanceMessage] = useState(s.maintenanceMessage);
  const [androidApkUrl, setAndroidApkUrl] = useState(s.androidApkUrl || '');
  const [androidApkVersion, setAndroidApkVersion] = useState(s.androidApkVersion || '2.9.11');
  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [checkingHealth, setCheckingHealth] = useState(false);
  const [saving, setSaving] = useState(false);

  const loadHealth = async () => {
    setCheckingHealth(true);
    try {
      const res = await apiFetch<HealthStatus>('/api/health');
      setHealth(res);
    } catch {
      // keep existing state if transient error
    } finally {
      setCheckingHealth(false);
    }
  };

  useEffect(() => {
    loadHealth().catch(() => {});
  }, []);

  useEffect(() => {
    if (!initialSettings) return;
    setBinancePayId(initialSettings.binancePayId);
    setBybitUid(initialSettings.bybitUid);
    setMinDepositUsd(String(initialSettings.minDepositUsd));
    setMaxDepositUsd(String(initialSettings.maxDepositUsd));
    setMinWithdrawUsd(String(initialSettings.minWithdrawUsd));
    setMaxWithdrawUsd(String(initialSettings.maxWithdrawUsd));
    setWithdrawFeeUsd(String(initialSettings.withdrawFeeUsd));
    setP2pFeeUsd(String(initialSettings.p2pFeeUsd));
    setSendFeeUsd(String(initialSettings.sendFeeUsd));
    setPresaleNetworkFeeUsd(String(initialSettings.presaleNetworkFeeUsd));
    setSpotMakerFeePct(String(initialSettings.spotMakerFeePct ?? 0.02));
    setSpotTakerFeePct(String(initialSettings.spotTakerFeePct ?? 0.03));
    setPenaltyPct(String((initialSettings.stakingEmergencyPenaltyRate * 100).toFixed(2)));
    setDepositBonusEnabled(initialSettings.depositBonusEnabled !== false);
    setDepositBonusPct(String(initialSettings.depositBonusPct ?? 5));
    setDepositBonusMinUsd(String(initialSettings.depositBonusMinUsd ?? 10));
    setDirectWithdrawEnabled(Boolean(initialSettings.directWithdrawEnabled));
    setMaintenanceMode(Boolean(initialSettings.maintenanceMode));
    setMaintenanceMessage(initialSettings.maintenanceMessage);
    setAndroidApkUrl(initialSettings.androidApkUrl || '');
    setAndroidApkVersion(initialSettings.androidApkVersion || '2.9.11');
  }, [initialSettings]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    const rate = Math.max(0, Math.min(25, Number(penaltyPct) || 0)) / 100;
    try {
      await runAction(async () => {
        await apiFetch('/api/admin/settings', {
          method: 'PUT',
          body: JSON.stringify({
            binancePayId: binancePayId.trim(),
            bybitUid: bybitUid.trim(),
            minDepositUsd: Number(minDepositUsd),
            maxDepositUsd: Number(maxDepositUsd),
            minWithdrawUsd: Number(minWithdrawUsd),
            maxWithdrawUsd: Number(maxWithdrawUsd),
            withdrawFeeUsd: Number(withdrawFeeUsd),
            p2pFeeUsd: Number(p2pFeeUsd),
            sendFeeUsd: Number(sendFeeUsd),
            presaleNetworkFeeUsd: Number(presaleNetworkFeeUsd),
            spotMakerFeePct: Number(spotMakerFeePct),
            spotTakerFeePct: Number(spotTakerFeePct),
            stakingEmergencyPenaltyRate: Number(rate.toFixed(4)),
            depositBonusEnabled,
            depositBonusPct: Number(depositBonusPct),
            depositBonusMinUsd: Number(depositBonusMinUsd),
            depositBonusMaxUsd: 0,
            directWithdrawEnabled,
            maintenanceMode,
            maintenanceMessage: maintenanceMessage.trim(),
            androidApkUrl: androidApkUrl.trim(),
            androidApkVersion: androidApkVersion.trim() || '2.9.11',
          }),
        });
        return 'Platform gateway, fee, limit, mobile APK, and maintenance settings updated live.';
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSave} className="space-y-3">
      {/* Compact Header Bar */}
      <div className="border border-[#262626] rounded-lg bg-[#0a0a0a] px-4 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="flex items-center gap-2.5 min-w-0">
          <Settings className="w-4 h-4 text-[#F0B90B] shrink-0" />
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-[#E2E2EA] leading-tight">
              System Settings &amp; Treasury Gateways
            </h2>
            <p className="text-[11px] text-[#9B8F79] truncate">
              Deposits via Binance Pay / Bybit UID · Withdrawals via P2P Escrow
            </p>
          </div>
        </div>

        <button
          type="submit"
          disabled={saving}
          className="inline-flex items-center justify-center gap-1.5 h-8 px-3.5 text-xs font-bold bg-[#F0B90B] hover:bg-[#FFD87F] disabled:opacity-75 disabled:cursor-wait text-[#000000] rounded-md transition-colors whitespace-nowrap shrink-0"
        >
          {saving ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <Save className="w-3.5 h-3.5" />
          )}
          <span>{saving ? 'Saving...' : 'Save Settings'}</span>
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 items-stretch">
        {/* 1. Deposit Gateways & Limits (Binance Pay / Bybit UID) */}
        <section className="border border-[#262626] rounded-lg bg-[#0a0a0a] overflow-hidden flex flex-col">
          <div className="px-3.5 py-2 border-b border-[#262626] bg-[#0d0d0d] flex items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-semibold text-[#E2E2EA]">Deposit Gateways &amp; Limits</h3>
              <p className="text-[10px] text-[#9B8F79]">Official Binance Pay &amp; Bybit UID receiving channels</p>
            </div>
            <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-[#3FE397]/10 text-[#3FE397] border border-[#3FE397]/25 shrink-0">
              Binance / Bybit
            </span>
          </div>
          <div className="p-3.5 grid grid-cols-2 gap-2.5 flex-1">
            <div>
              <label className="block text-[11px] font-medium text-[#D3C5AC] mb-1">
                Binance Pay ID
              </label>
              <input
                type="text"
                required
                minLength={3}
                value={binancePayId}
                onChange={(e) => setBinancePayId(e.target.value)}
                className="w-full h-8 px-2.5 text-xs font-mono-tabular bg-[#171717] text-[#E2E2EA] border border-[#262626] rounded-md focus:outline-none focus:border-[#F0B90B]"
              />
            </div>

            <div>
              <label className="block text-[11px] font-medium text-[#D3C5AC] mb-1">
                Bybit UID
              </label>
              <input
                type="text"
                required
                minLength={3}
                value={bybitUid}
                onChange={(e) => setBybitUid(e.target.value)}
                className="w-full h-8 px-2.5 text-xs font-mono-tabular bg-[#171717] text-[#E2E2EA] border border-[#262626] rounded-md focus:outline-none focus:border-[#F0B90B]"
              />
            </div>

            <div>
              <label className="block text-[11px] font-medium text-[#D3C5AC] mb-1">Min Deposit (USDT)</label>
              <input
                type="number"
                min="1"
                step="0.01"
                required
                value={minDepositUsd}
                onChange={(e) => setMinDepositUsd(e.target.value)}
                className="w-full h-8 px-2.5 text-xs font-mono-tabular bg-[#171717] text-[#E2E2EA] border border-[#262626] rounded-md focus:outline-none focus:border-[#F0B90B]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-[#D3C5AC] mb-1">Max Deposit (USDT)</label>
              <input
                type="number"
                min="10"
                step="0.01"
                required
                value={maxDepositUsd}
                onChange={(e) => setMaxDepositUsd(e.target.value)}
                className="w-full h-8 px-2.5 text-xs font-mono-tabular bg-[#171717] text-[#E2E2EA] border border-[#262626] rounded-md focus:outline-none focus:border-[#F0B90B]"
              />
            </div>
          </div>
        </section>

        {/* 2. P2P Withdrawal Policy & Transfer Fees */}
        <section className="border border-[#262626] rounded-lg bg-[#0a0a0a] overflow-hidden flex flex-col">
          <div className="px-3.5 py-2 border-b border-[#262626] bg-[#0d0d0d] flex items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-semibold text-[#E2E2EA]">P2P Withdrawal &amp; Transfer Policy</h3>
              <p className="text-[10px] text-[#9B8F79]">
                Users withdraw via P2P Marketplace; direct frontend withdrawal is off
              </p>
            </div>
            <span
              className={`px-2 py-0.5 rounded text-[10px] font-semibold border shrink-0 ${
                directWithdrawEnabled
                  ? 'bg-[#3FE397]/10 text-[#3FE397] border-[#3FE397]/25'
                  : 'bg-[#F0B90B]/10 text-[#F0B90B] border-[#F0B90B]/25'
              }`}
            >
              {directWithdrawEnabled ? 'Direct ON' : 'P2P Only'}
            </span>
          </div>
          <div className="p-3.5 space-y-2.5 flex-1">
            <div className="flex items-center justify-between gap-3 rounded-md border border-[#262626] bg-[#0d0d0d] px-3 py-2">
              <div className="min-w-0">
                <div className="text-[11px] font-semibold text-[#E2E2EA]">Allow Direct USDT Withdrawal</div>
                <div className="text-[10px] text-[#9B8F79]">
                  {directWithdrawEnabled
                    ? 'Direct withdrawal form is enabled on user Wallet.'
                    : 'Disabled — users are routed to P2P Escrow to cash out.'}
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={directWithdrawEnabled}
                aria-label="Allow Direct USDT Withdrawal"
                onClick={() => setDirectWithdrawEnabled((v) => !v)}
                className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors ${
                  directWithdrawEnabled
                    ? 'border-[#3FE397]/60 bg-[#3FE397]/25'
                    : 'border-[#3f3f46] bg-[#171717]'
                }`}
              >
                <span
                  className={`inline-block h-3.5 w-3.5 rounded-full transition-transform ${
                    directWithdrawEnabled
                      ? 'translate-x-[18px] bg-[#3FE397]'
                      : 'translate-x-[2px] bg-[#71717a]'
                  }`}
                />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] font-medium text-[#D3C5AC] mb-1">P2P Escrow Fee (USDT)</label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  required
                  value={p2pFeeUsd}
                  onChange={(e) => setP2pFeeUsd(e.target.value)}
                  className="w-full h-8 px-2.5 text-xs font-mono-tabular bg-[#171717] text-[#E2E2EA] border border-[#262626] rounded-md focus:outline-none focus:border-[#F0B90B]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-[#D3C5AC] mb-1">Internal Send Fee (USDT)</label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  required
                  value={sendFeeUsd}
                  onChange={(e) => setSendFeeUsd(e.target.value)}
                  className="w-full h-8 px-2.5 text-xs font-mono-tabular bg-[#171717] text-[#E2E2EA] border border-[#262626] rounded-md focus:outline-none focus:border-[#F0B90B]"
                />
              </div>
            </div>

            {directWithdrawEnabled && (
              <div className="grid grid-cols-3 gap-2 pt-2 border-t border-[#262626]">
                <div>
                  <label className="block text-[10px] font-medium text-[#9B8F79] mb-1">Min Wdr (USDT)</label>
                  <input
                    type="number"
                    min="1"
                    step="0.01"
                    required
                    value={minWithdrawUsd}
                    onChange={(e) => setMinWithdrawUsd(e.target.value)}
                    className="w-full h-8 px-2 text-xs font-mono-tabular bg-[#171717] text-[#E2E2EA] border border-[#262626] rounded-md focus:outline-none focus:border-[#F0B90B]"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-medium text-[#9B8F79] mb-1">Max Wdr (USDT)</label>
                  <input
                    type="number"
                    min="10"
                    step="0.01"
                    required
                    value={maxWithdrawUsd}
                    onChange={(e) => setMaxWithdrawUsd(e.target.value)}
                    className="w-full h-8 px-2 text-xs font-mono-tabular bg-[#171717] text-[#E2E2EA] border border-[#262626] rounded-md focus:outline-none focus:border-[#F0B90B]"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-medium text-[#9B8F79] mb-1">Wdr Fee (USDT)</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    required
                    value={withdrawFeeUsd}
                    onChange={(e) => setWithdrawFeeUsd(e.target.value)}
                    className="w-full h-8 px-2 text-xs font-mono-tabular bg-[#171717] text-[#E2E2EA] border border-[#262626] rounded-md focus:outline-none focus:border-[#F0B90B]"
                  />
                </div>
              </div>
            )}
          </div>
        </section>

        {/* 3. Deposit Bonus Policy */}
        <section className="border border-[#262626] rounded-lg bg-[#0a0a0a] overflow-hidden flex flex-col">
          <div className="px-3.5 py-2 border-b border-[#262626] bg-[#0d0d0d] flex items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-semibold text-[#E2E2EA]">Deposit Bonus Engine</h3>
              <p className="text-[10px] text-[#9B8F79]">Auto-credited to Bonus Wallet on approved deposit</p>
            </div>
            <div className="inline-flex items-center gap-2 text-[11px] font-semibold shrink-0">
              <span className={depositBonusEnabled ? 'text-[#3FE397]' : 'text-[#9B8F79]'}>
                {depositBonusEnabled ? 'ON' : 'OFF'}
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={depositBonusEnabled}
                aria-label="Toggle Deposit Bonus Engine"
                onClick={() => setDepositBonusEnabled((v) => !v)}
                className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors ${
                  depositBonusEnabled
                    ? 'border-[#F0B90B]/60 bg-[#F0B90B]/25'
                    : 'border-[#3f3f46] bg-[#171717]'
                }`}
              >
                <span
                  className={`inline-block h-3.5 w-3.5 rounded-full transition-transform ${
                    depositBonusEnabled
                      ? 'translate-x-[18px] bg-[#F0B90B]'
                      : 'translate-x-[2px] bg-[#71717a]'
                  }`}
                />
              </button>
            </div>
          </div>
          <div className="p-3.5 grid grid-cols-2 gap-2.5 flex-1 items-end">
            <div>
              <label className="block text-[11px] font-medium text-[#D3C5AC] mb-1">Bonus Rate (%)</label>
              <input
                type="number"
                step="0.1"
                min="0"
                max="100"
                value={depositBonusPct}
                onChange={(e) => setDepositBonusPct(e.target.value)}
                className="w-full h-8 px-2.5 text-xs font-mono-tabular bg-[#171717] text-[#E2E2EA] border border-[#262626] rounded-md focus:outline-none focus:border-[#F0B90B]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-[#D3C5AC] mb-1">Min Deposit ($)</label>
              <input
                type="number"
                step="1"
                min="0"
                value={depositBonusMinUsd}
                onChange={(e) => setDepositBonusMinUsd(e.target.value)}
                className="w-full h-8 px-2.5 text-xs font-mono-tabular bg-[#171717] text-[#E2E2EA] border border-[#262626] rounded-md focus:outline-none focus:border-[#F0B90B]"
              />
            </div>
          </div>
        </section>

        {/* 4. Trading, Launch & Fixed Plan Fees */}
        <section className="border border-[#262626] rounded-lg bg-[#0a0a0a] overflow-hidden flex flex-col">
          <div className="px-3.5 py-2 border-b border-[#262626] bg-[#0d0d0d]">
            <h3 className="text-xs font-semibold text-[#E2E2EA]">Trading &amp; Fixed Plan Fees</h3>
            <p className="text-[10px] text-[#9B8F79]">Spot fees, Token Launch fee &amp; early exit penalty</p>
          </div>
          <div className="p-3.5 grid grid-cols-2 sm:grid-cols-4 gap-2.5 flex-1 items-end">
            <div>
              <label className="block text-[11px] font-medium text-[#D3C5AC] mb-1">Spot Maker (%)</label>
              <input
                type="number"
                min="0"
                max="5"
                step="0.01"
                required
                value={spotMakerFeePct}
                onChange={(e) => setSpotMakerFeePct(e.target.value)}
                className="w-full h-8 px-2 text-xs font-mono-tabular bg-[#171717] text-[#E2E2EA] border border-[#262626] rounded-md focus:outline-none focus:border-[#F0B90B]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-[#D3C5AC] mb-1">Spot Taker (%)</label>
              <input
                type="number"
                min="0"
                max="5"
                step="0.01"
                required
                value={spotTakerFeePct}
                onChange={(e) => setSpotTakerFeePct(e.target.value)}
                className="w-full h-8 px-2 text-xs font-mono-tabular bg-[#171717] text-[#E2E2EA] border border-[#262626] rounded-md focus:outline-none focus:border-[#F0B90B]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-[#D3C5AC] mb-1">Launch Fee ($)</label>
              <input
                type="number"
                min="0"
                step="0.01"
                required
                value={presaleNetworkFeeUsd}
                onChange={(e) => setPresaleNetworkFeeUsd(e.target.value)}
                className="w-full h-8 px-2 text-xs font-mono-tabular bg-[#171717] text-[#E2E2EA] border border-[#262626] rounded-md focus:outline-none focus:border-[#F0B90B]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-[#D3C5AC] mb-1">Exit Penalty (%)</label>
              <input
                type="number"
                min="0"
                max="25"
                step="0.01"
                required
                value={penaltyPct}
                onChange={(e) => setPenaltyPct(e.target.value)}
                className="w-full h-8 px-2 text-xs font-mono-tabular bg-[#171717] text-[#E2E2EA] border border-[#262626] rounded-md focus:outline-none focus:border-[#F0B90B]"
              />
            </div>
          </div>
        </section>

        {/* 5. Maintenance Mode Control */}
        <section className="border border-[#262626] rounded-lg bg-[#0a0a0a] overflow-hidden flex flex-col">
          <div className="px-3.5 py-2 border-b border-[#262626] bg-[#0d0d0d] flex items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-semibold text-[#E2E2EA]">Maintenance Mode</h3>
              <p className="text-[10px] text-[#9B8F79]">Pauses non-admin financial writes &amp; trading</p>
            </div>
            <div className="inline-flex items-center gap-2 text-[11px] font-semibold shrink-0">
              {maintenanceMode ? (
                <AlertTriangle className="w-3.5 h-3.5 text-[#F0B90B]" />
              ) : (
                <ShieldCheck className="w-3.5 h-3.5 text-[#3FE397]" />
              )}
              <span className={maintenanceMode ? 'text-[#F0B90B]' : 'text-[#3FE397]'}>
                {maintenanceMode ? 'ON' : 'Live'}
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={maintenanceMode}
                aria-label="Toggle Maintenance Mode"
                onClick={() => setMaintenanceMode((v) => !v)}
                className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors ${
                  maintenanceMode
                    ? 'border-[#F0B90B]/60 bg-[#F0B90B]/25'
                    : 'border-[#3FE397]/50 bg-[#3FE397]/15'
                }`}
              >
                <span
                  className={`inline-block h-3.5 w-3.5 rounded-full transition-transform ${
                    maintenanceMode
                      ? 'translate-x-[18px] bg-[#F0B90B]'
                      : 'translate-x-[2px] bg-[#3FE397]'
                  }`}
                />
              </button>
            </div>
          </div>
          <div className="p-3.5">
            <label className="block text-[11px] font-medium text-[#D3C5AC] mb-1">
              Public Banner Message
            </label>
            <input
              type="text"
              maxLength={280}
              value={maintenanceMessage}
              onChange={(e) => setMaintenanceMessage(e.target.value)}
              className="w-full h-8 px-2.5 text-xs bg-[#171717] text-[#E2E2EA] border border-[#262626] rounded-md focus:outline-none focus:border-[#F0B90B]"
            />
          </div>
        </section>

        {/* 6. Android APK Distribution */}
        <section className="border border-[#262626] rounded-lg bg-[#0a0a0a] overflow-hidden flex flex-col">
          <div className="px-3.5 py-2 border-b border-[#262626] bg-[#0d0d0d]">
            <h3 className="text-xs font-semibold text-[#E2E2EA]">Android APK Distribution</h3>
            <p className="text-[10px] text-[#9B8F79]">Direct .apk link served via /downloads/nepefy.apk</p>
          </div>
          <div className="p-3.5 grid grid-cols-3 gap-2.5">
            <div className="col-span-2">
              <label className="block text-[11px] font-medium text-[#D3C5AC] mb-1">
                Download URL
              </label>
              <input
                type="url"
                value={androidApkUrl}
                onChange={(e) => setAndroidApkUrl(e.target.value)}
                placeholder="https://.../nepefy.apk"
                className="w-full h-8 px-2.5 text-xs font-mono-tabular bg-[#171717] text-[#E2E2EA] placeholder-[#9B8F79] border border-[#262626] rounded-md focus:outline-none focus:border-[#F0B90B]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-[#D3C5AC] mb-1">
                Version
              </label>
              <input
                type="text"
                maxLength={24}
                value={androidApkVersion}
                onChange={(e) => setAndroidApkVersion(e.target.value)}
                placeholder="2.9.11"
                className="w-full h-8 px-2.5 text-xs font-mono-tabular bg-[#171717] text-[#E2E2EA] placeholder-[#9B8F79] border border-[#262626] rounded-md focus:outline-none focus:border-[#F0B90B]"
              />
            </div>
          </div>
        </section>

        {/* 7. Live Backend & Deployment Readiness */}
        <section className="lg:col-span-2 border border-[#262626] rounded-lg bg-[#0a0a0a] overflow-hidden">
          <div className="px-3.5 py-2 border-b border-[#262626] bg-[#0d0d0d] flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Server className="w-3.5 h-3.5 text-[#F0B90B] shrink-0" />
              <h3 className="text-xs font-semibold text-[#E2E2EA]">Backend Health &amp; Readiness</h3>
            </div>
            <button
              type="button"
              onClick={() => loadHealth()}
              disabled={checkingHealth}
              className="inline-flex items-center gap-1.5 h-7 px-2.5 text-[11px] font-medium text-[#D3C5AC] bg-[#171717] border border-[#262626] hover:bg-[#262626] hover:text-[#E2E2EA] rounded-md transition-colors cursor-pointer"
            >
              <RefreshCw className={`w-3 h-3 ${checkingHealth ? 'animate-spin' : ''}`} />
              <span>Check</span>
            </button>
          </div>
          {health ? (
            <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 sm:divide-x divide-[#262626] text-[11px]">
              <div className="px-3.5 py-2.5 space-y-0.5">
                <div className="text-[#9B8F79] flex items-center gap-1.5">
                  <Database className="w-3 h-3" />
                  <span>Database</span>
                </div>
                <div className="font-semibold text-[#E2E2EA] font-mono-tabular uppercase truncate">
                  {health.database === 'postgres' ? 'PostgreSQL' : 'SQLite'}
                </div>
              </div>

              <div className="px-3.5 py-2.5 space-y-0.5">
                <div className="text-[#9B8F79] flex items-center gap-1.5">
                  <HardDrive className="w-3 h-3" />
                  <span>Storage</span>
                </div>
                <div className="font-semibold text-[#E2E2EA] font-mono-tabular uppercase truncate">
                  {health.storage === 'supabase' ? 'Supabase' : 'Inline DB'}
                </div>
              </div>

              <div className="px-3.5 py-2.5 space-y-0.5">
                <div className="text-[#9B8F79] flex items-center gap-1.5">
                  <Mail className="w-3 h-3" />
                  <span>Email OTP</span>
                </div>
                <div className={`font-semibold flex items-center gap-1 ${health.emailConfigured ? 'text-[#3FE397]' : 'text-[#F0B90B]'}`}>
                  <CheckCircle2 className="w-3 h-3" />
                  <span>{health.emailConfigured ? 'Configured' : 'Missing'}</span>
                </div>
              </div>

              <div className="px-3.5 py-2.5 space-y-0.5">
                <div className="text-[#9B8F79] flex items-center gap-1.5">
                  <KeyRound className="w-3 h-3" />
                  <span>JWT &amp; Markets</span>
                </div>
                <div className={`font-semibold font-mono-tabular ${health.jwtConfigured ? 'text-[#3FE397]' : 'text-[#F0B90B]'}`}>
                  {health.marketsCount} pairs · {health.wsClients} WS
                </div>
              </div>
            </div>
          ) : (
            <div className="px-3.5 py-3 text-[11px] text-[#9B8F79]">Loading diagnostics...</div>
          )}
        </section>
      </div>
    </form>
  );
};
