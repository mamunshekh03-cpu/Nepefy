import React, { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Database, HardDrive, KeyRound, Mail, RefreshCw, Save, Server, Settings, ShieldCheck } from 'lucide-react';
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
  const [depositBonusMaxUsd, setDepositBonusMaxUsd] = useState(String(s.depositBonusMaxUsd ?? 0));
  const [directWithdrawEnabled, setDirectWithdrawEnabled] = useState(Boolean(s.directWithdrawEnabled));
  const [maintenanceMode, setMaintenanceMode] = useState(Boolean(s.maintenanceMode));
  const [maintenanceMessage, setMaintenanceMessage] = useState(s.maintenanceMessage);
  const [androidApkUrl, setAndroidApkUrl] = useState(s.androidApkUrl || '');
  const [androidApkVersion, setAndroidApkVersion] = useState(s.androidApkVersion || '2.9.11');
  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [checkingHealth, setCheckingHealth] = useState(false);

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
    setDepositBonusMaxUsd(String(initialSettings.depositBonusMaxUsd ?? 0));
    setDirectWithdrawEnabled(Boolean(initialSettings.directWithdrawEnabled));
    setMaintenanceMode(Boolean(initialSettings.maintenanceMode));
    setMaintenanceMessage(initialSettings.maintenanceMessage);
    setAndroidApkUrl(initialSettings.androidApkUrl || '');
    setAndroidApkVersion(initialSettings.androidApkVersion || '2.9.11');
  }, [initialSettings]);

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const rate = Math.max(0, Math.min(25, Number(penaltyPct) || 0)) / 100;
    runAction(async () => {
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
          depositBonusMaxUsd: Number(depositBonusMaxUsd),
          directWithdrawEnabled,
          maintenanceMode,
          maintenanceMessage: maintenanceMessage.trim(),
          androidApkUrl: androidApkUrl.trim(),
          androidApkVersion: androidApkVersion.trim() || '2.9.11',
        }),
      });
      return 'Platform gateway, fee, limit, mobile APK, and maintenance settings updated live.';
    });
  };

  return (
    <form onSubmit={handleSave} className="space-y-5">
      {/* Header Banner */}
      <div className="border border-[#262626] rounded-xl bg-[#0a0a0a] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <Settings className="w-5 h-5 text-[#F0B90B] shrink-0 mt-0.5" />
          <div>
            <h2 className="text-base font-semibold text-[#E2E2EA]">System Settings &amp; Treasury Gateways</h2>
            <p className="text-xs text-[#9B8F79] mt-0.5">
              Changes apply immediately across Wallet Deposit/Withdraw/Send, P2P Escrow, Fixed Plan Emergency Exit, and Token Launch Rounds.
            </p>
          </div>
        </div>

        <button
          type="submit"
          className="inline-flex items-center justify-center gap-2 h-9 px-4 text-xs font-bold bg-[#F0B90B] hover:bg-[#FFD87F] text-[#000000] rounded-lg transition-colors whitespace-nowrap shrink-0"
        >
          <Save className="w-3.5 h-3.5" />
          <span>Save Platform Settings</span>
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
        {/* Treasury Payment Gateway IDs */}
        <section className="border border-[#262626] rounded-xl bg-[#0a0a0a] overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#262626] bg-[#0d0d0d]">
            <h3 className="text-sm font-semibold text-[#E2E2EA]">Treasury Receiving Channels</h3>
            <p className="text-xs text-[#9B8F79] mt-0.5">
              Displayed to all users on the Wallet Deposit screen
            </p>
          </div>
          <div className="p-5 space-y-4">
            <div>
              <label className="block text-xs font-medium text-[#D3C5AC] mb-1.5">
                Official Binance Pay ID
              </label>
              <input
                type="text"
                required
                minLength={3}
                value={binancePayId}
                onChange={(e) => setBinancePayId(e.target.value)}
                className="w-full h-10 px-3 text-sm font-mono-tabular bg-[#171717] text-[#E2E2EA] border border-[#262626] rounded-lg focus:outline-none focus:border-[#F0B90B]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#D3C5AC] mb-1.5">
                Official Bybit UID
              </label>
              <input
                type="text"
                required
                minLength={3}
                value={bybitUid}
                onChange={(e) => setBybitUid(e.target.value)}
                className="w-full h-10 px-3 text-sm font-mono-tabular bg-[#171717] text-[#E2E2EA] border border-[#262626] rounded-lg focus:outline-none focus:border-[#F0B90B]"
              />
            </div>
          </div>
        </section>

        {/* Maintenance Mode Control */}
        <section className="border border-[#262626] rounded-xl bg-[#0a0a0a] overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#262626] bg-[#0d0d0d] flex items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-[#E2E2EA]">Exchange Maintenance Mode</h3>
              <p className="text-xs text-[#9B8F79] mt-0.5">
                Pauses non-admin financial writes and trading while showing a live notice
              </p>
            </div>
            <span
              className={`text-xs font-semibold ${
                maintenanceMode ? 'text-[#F0B90B]' : 'text-[#3FE397]'
              }`}
            >
              {maintenanceMode ? 'Maintenance ON' : 'Operational'}
            </span>
          </div>
          <div className="p-5 space-y-4">
            <label className="flex items-start gap-3 p-3 rounded-lg border border-[#262626] bg-[#0d0d0d] cursor-pointer">
              <input
                type="checkbox"
                checked={maintenanceMode}
                onChange={(e) => setMaintenanceMode(e.target.checked)}
                className="mt-0.5 w-4 h-4 rounded border-[#262626] bg-[#171717] text-[#F0B90B] focus:ring-[#F0B90B]"
              />
              <div className="text-xs">
                <div className="font-semibold text-[#E2E2EA] flex items-center gap-1.5">
                  {maintenanceMode ? (
                    <AlertTriangle className="w-3.5 h-3.5 text-[#F0B90B]" />
                  ) : (
                    <ShieldCheck className="w-3.5 h-3.5 text-[#3FE397]" />
                  )}
                  <span>Enable Platform-Wide Maintenance Lock</span>
                </div>
                <p className="text-[#9B8F79] mt-0.5">
                  Admin sessions stay unrestricted so you can settle queues and re-open the platform safely.
                </p>
              </div>
            </label>

            <div>
              <label className="block text-xs font-medium text-[#D3C5AC] mb-1.5">
                Public Maintenance Banner Message
              </label>
              <input
                type="text"
                maxLength={280}
                value={maintenanceMessage}
                onChange={(e) => setMaintenanceMessage(e.target.value)}
                className="w-full h-10 px-3 text-xs bg-[#171717] text-[#E2E2EA] border border-[#262626] rounded-lg focus:outline-none focus:border-[#F0B90B]"
              />
            </div>
          </div>
        </section>

        {/* Deposit & Withdrawal Limits */}
        <section className="border border-[#262626] rounded-xl bg-[#0a0a0a] overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#262626] bg-[#0d0d0d]">
            <h3 className="text-sm font-semibold text-[#E2E2EA]">Deposit &amp; Withdrawal Limits (USDT)</h3>
            <p className="text-xs text-[#9B8F79] mt-0.5">
              Enforced server-side on all user funding requests
            </p>
          </div>
          <div className="p-5 grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-[#D3C5AC] mb-1.5">Min Deposit (USDT)</label>
              <input
                type="number"
                min="1"
                step="0.01"
                required
                value={minDepositUsd}
                onChange={(e) => setMinDepositUsd(e.target.value)}
                className="w-full h-10 px-3 text-sm font-mono-tabular bg-[#171717] text-[#E2E2EA] border border-[#262626] rounded-lg focus:outline-none focus:border-[#F0B90B]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#D3C5AC] mb-1.5">Max Deposit (USDT)</label>
              <input
                type="number"
                min="10"
                step="0.01"
                required
                value={maxDepositUsd}
                onChange={(e) => setMaxDepositUsd(e.target.value)}
                className="w-full h-10 px-3 text-sm font-mono-tabular bg-[#171717] text-[#E2E2EA] border border-[#262626] rounded-lg focus:outline-none focus:border-[#F0B90B]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#D3C5AC] mb-1.5">Min Withdrawal (USDT)</label>
              <input
                type="number"
                min="1"
                step="0.01"
                required
                value={minWithdrawUsd}
                onChange={(e) => setMinWithdrawUsd(e.target.value)}
                className="w-full h-10 px-3 text-sm font-mono-tabular bg-[#171717] text-[#E2E2EA] border border-[#262626] rounded-lg focus:outline-none focus:border-[#F0B90B]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#D3C5AC] mb-1.5">Max Withdrawal (USDT)</label>
              <input
                type="number"
                min="10"
                step="0.01"
                required
                value={maxWithdrawUsd}
                onChange={(e) => setMaxWithdrawUsd(e.target.value)}
                className="w-full h-10 px-3 text-sm font-mono-tabular bg-[#171717] text-[#E2E2EA] border border-[#262626] rounded-lg focus:outline-none focus:border-[#F0B90B]"
              />
            </div>
          </div>
        </section>

        {/* Fee Schedule & Staking Penalty */}
        <section className="border border-[#262626] rounded-xl bg-[#0a0a0a] overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#262626] bg-[#0d0d0d]">
            <h3 className="text-sm font-semibold text-[#E2E2EA]">Platform Fee &amp; Fixed Plan Exit Policy</h3>
            <p className="text-xs text-[#9B8F79] mt-0.5">
              Flat service fees in USDT and early stake principal exit penalty percentage
            </p>
          </div>
          <div className="p-5 grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-[#D3C5AC] mb-1.5">Withdrawal Fee (USDT)</label>
              <input
                type="number"
                min="0"
                step="0.01"
                required
                value={withdrawFeeUsd}
                onChange={(e) => setWithdrawFeeUsd(e.target.value)}
                className="w-full h-10 px-3 text-sm font-mono-tabular bg-[#171717] text-[#E2E2EA] border border-[#262626] rounded-lg focus:outline-none focus:border-[#F0B90B]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#D3C5AC] mb-1.5">Send Transfer Fee (USDT)</label>
              <input
                type="number"
                min="0"
                step="0.01"
                required
                value={sendFeeUsd}
                onChange={(e) => setSendFeeUsd(e.target.value)}
                className="w-full h-10 px-3 text-sm font-mono-tabular bg-[#171717] text-[#E2E2EA] border border-[#262626] rounded-lg focus:outline-none focus:border-[#F0B90B]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#D3C5AC] mb-1.5">P2P Escrow Fee (USDT)</label>
              <input
                type="number"
                min="0"
                step="0.01"
                required
                value={p2pFeeUsd}
                onChange={(e) => setP2pFeeUsd(e.target.value)}
                className="w-full h-10 px-3 text-sm font-mono-tabular bg-[#171717] text-[#E2E2EA] border border-[#262626] rounded-lg focus:outline-none focus:border-[#F0B90B]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#D3C5AC] mb-1.5">Token Launch Network Fee (USDT)</label>
              <input
                type="number"
                min="0"
                step="0.01"
                required
                value={presaleNetworkFeeUsd}
                onChange={(e) => setPresaleNetworkFeeUsd(e.target.value)}
                className="w-full h-10 px-3 text-sm font-mono-tabular bg-[#171717] text-[#E2E2EA] border border-[#262626] rounded-lg focus:outline-none focus:border-[#F0B90B]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#D3C5AC] mb-1.5">Spot Maker Fee (%)</label>
              <input
                type="number"
                min="0"
                max="5"
                step="0.01"
                required
                value={spotMakerFeePct}
                onChange={(e) => setSpotMakerFeePct(e.target.value)}
                className="w-full h-10 px-3 text-sm font-mono-tabular bg-[#171717] text-[#E2E2EA] border border-[#262626] rounded-lg focus:outline-none focus:border-[#F0B90B]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#D3C5AC] mb-1.5">Spot Taker Fee (%)</label>
              <input
                type="number"
                min="0"
                max="5"
                step="0.01"
                required
                value={spotTakerFeePct}
                onChange={(e) => setSpotTakerFeePct(e.target.value)}
                className="w-full h-10 px-3 text-sm font-mono-tabular bg-[#171717] text-[#E2E2EA] border border-[#262626] rounded-lg focus:outline-none focus:border-[#F0B90B]"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-[#D3C5AC] mb-1.5">
                Fixed Plan Emergency Exit Penalty (%)
              </label>
              <input
                type="number"
                min="0"
                max="25"
                step="0.01"
                required
                value={penaltyPct}
                onChange={(e) => setPenaltyPct(e.target.value)}
                className="w-full h-10 px-3 text-sm font-mono-tabular bg-[#171717] text-[#E2E2EA] border border-[#262626] rounded-lg focus:outline-none focus:border-[#F0B90B]"
              />
              <p className="text-xs text-[#9B8F79] mt-1">
                Default is 0.50%. Applied to locked principal when a user triggers immediate Emergency Payout.
              </p>
            </div>
          </div>
        </section>

        {/* Mobile App & Android APK Distribution */}
        {/* P2P Deposit Bonus & Direct Withdrawal Policy */}
        <section className="lg:col-span-2 border border-[#262626] rounded-xl bg-[#0a0a0a] overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#262626] flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-[#E2E2EA]">P2P Deposit Bonus &amp; Withdrawal Policy</h3>
              <p className="text-xs text-[#9B8F79]">
                Configure the automatic deposit bonus credited upon admin approval and whether direct platform withdrawals are allowed.
              </p>
            </div>
            <span className="px-2.5 py-1 rounded-full text-[11px] font-semibold bg-[#F0B90B]/10 text-[#F0B90B] border border-[#F0B90B]/30">
              P2P Ecosystem
            </span>
          </div>
          <div className="p-5 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-4">
            <label className="flex items-center justify-between gap-2 rounded-lg border border-[#262626] bg-[#0d0d0d] px-3.5 py-2.5 cursor-pointer">
              <span className="text-xs font-semibold text-[#E2E2EA]">Auto Deposit Bonus</span>
              <input
                type="checkbox"
                checked={depositBonusEnabled}
                onChange={(e) => setDepositBonusEnabled(e.target.checked)}
                className="accent-[#F0B90B] w-4 h-4"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[11px] font-medium text-[#9B8F79]">Bonus Rate (%)</span>
              <input
                type="number"
                step="0.1"
                min="0"
                max="100"
                value={depositBonusPct}
                onChange={(e) => setDepositBonusPct(e.target.value)}
                className="w-full h-9 px-3 rounded-lg bg-[#0d0d0d] border border-[#262626] text-xs font-mono-tabular text-[#E2E2EA] focus:outline-none focus:border-[#F0B90B]"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[11px] font-medium text-[#9B8F79]">Min Deposit (USD)</span>
              <input
                type="number"
                step="1"
                min="0"
                value={depositBonusMinUsd}
                onChange={(e) => setDepositBonusMinUsd(e.target.value)}
                className="w-full h-9 px-3 rounded-lg bg-[#0d0d0d] border border-[#262626] text-xs font-mono-tabular text-[#E2E2EA] focus:outline-none focus:border-[#F0B90B]"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[11px] font-medium text-[#9B8F79]">Max Bonus (0 = unlimited)</span>
              <input
                type="number"
                step="1"
                min="0"
                value={depositBonusMaxUsd}
                onChange={(e) => setDepositBonusMaxUsd(e.target.value)}
                className="w-full h-9 px-3 rounded-lg bg-[#0d0d0d] border border-[#262626] text-xs font-mono-tabular text-[#E2E2EA] focus:outline-none focus:border-[#F0B90B]"
              />
            </label>
            <label className="flex items-center justify-between gap-2 rounded-lg border border-[#262626] bg-[#0d0d0d] px-3.5 py-2.5 cursor-pointer">
              <span className="text-xs font-semibold text-[#E2E2EA]">Allow Direct Withdraw</span>
              <input
                type="checkbox"
                checked={directWithdrawEnabled}
                onChange={(e) => setDirectWithdrawEnabled(e.target.checked)}
                className="accent-[#3FE397] w-4 h-4"
              />
            </label>
          </div>
        </section>

        <section className="lg:col-span-2 border border-[#262626] rounded-xl bg-[#0a0a0a] overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#262626] bg-[#0d0d0d]">
            <h3 className="text-sm font-semibold text-[#E2E2EA]">Mobile App &amp; Android APK Distribution</h3>
            <p className="text-xs text-[#9B8F79] mt-0.5">
              Optional direct .apk release link served via /downloads/nepefy.apk on the Home Page mobile download section
            </p>
          </div>
          <div className="p-5 grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-[#D3C5AC] mb-1.5">
                Android APK Download URL (https://...)
              </label>
              <input
                type="url"
                value={androidApkUrl}
                onChange={(e) => setAndroidApkUrl(e.target.value)}
                placeholder="https://your-cdn-or-supabase-storage/nepefy-v2.4.0.apk"
                className="w-full h-10 px-3 text-xs font-mono-tabular bg-[#171717] text-[#E2E2EA] placeholder-[#9B8F79] border border-[#262626] rounded-lg focus:outline-none focus:border-[#F0B90B]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#D3C5AC] mb-1.5">
                App Release Version
              </label>
              <input
                type="text"
                maxLength={24}
                value={androidApkVersion}
                onChange={(e) => setAndroidApkVersion(e.target.value)}
                placeholder="2.9.11"
                className="w-full h-10 px-3 text-xs font-mono-tabular bg-[#171717] text-[#E2E2EA] placeholder-[#9B8F79] border border-[#262626] rounded-lg focus:outline-none focus:border-[#F0B90B]"
              />
            </div>
          </div>
        </section>

        {/* Live Backend & Deployment Readiness */}
        <section className="lg:col-span-2 border border-[#262626] rounded-xl bg-[#0a0a0a] overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#262626] bg-[#0d0d0d] flex items-center justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <Server className="w-4 h-4 text-[#F0B90B] shrink-0 mt-0.5" />
              <div>
                <h3 className="text-sm font-semibold text-[#E2E2EA]">Live Backend &amp; Deployment Readiness</h3>
                <p className="text-xs text-[#9B8F79] mt-0.5">
                  Real-time server diagnostics from /api/health for production environment verification
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => loadHealth()}
              disabled={checkingHealth}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#D3C5AC] bg-[#171717] border border-[#262626] hover:bg-[#262626] hover:text-[#E2E2EA] rounded-lg transition-colors cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${checkingHealth ? 'animate-spin' : ''}`} />
              <span>Check Health</span>
            </button>
          </div>
          {health ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[#262626] text-xs">
              <div className="p-4 space-y-1">
                <div className="text-[#9B8F79] flex items-center gap-1.5">
                  <Database className="w-3.5 h-3.5" />
                  <span>Database Engine</span>
                </div>
                <div className="font-semibold text-[#E2E2EA] font-mono-tabular uppercase">
                  {health.database === 'postgres' ? 'PostgreSQL (Persistent)' : 'SQLite (Local File)'}
                </div>
                <div className="text-xs text-[#9B8F79]">
                  {health.database === 'postgres' ? 'Ready for horizontal deploy' : 'Set DATABASE_URL for cloud DB'}
                </div>
              </div>

              <div className="p-4 space-y-1">
                <div className="text-[#9B8F79] flex items-center gap-1.5">
                  <HardDrive className="w-3.5 h-3.5" />
                  <span>Asset Storage</span>
                </div>
                <div className="font-semibold text-[#E2E2EA] font-mono-tabular uppercase">
                  {health.storage === 'supabase' ? 'Supabase Bucket' : 'Database Inline'}
                </div>
                <div className="text-xs text-[#9B8F79]">
                  {health.storage === 'supabase' ? 'External CDN active' : 'Set SUPABASE_* for bucket storage'}
                </div>
              </div>

              <div className="p-4 space-y-1">
                <div className="text-[#9B8F79] flex items-center gap-1.5">
                  <Mail className="w-3.5 h-3.5" />
                  <span>Email OTP Delivery</span>
                </div>
                <div className={`font-semibold flex items-center gap-1 ${health.emailConfigured ? 'text-[#3FE397]' : 'text-[#F0B90B]'}`}>
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>{health.emailConfigured ? 'Configured' : 'Unconfigured'}</span>
                </div>
                <div className="text-xs text-[#9B8F79]">
                  {health.emailConfigured ? 'Resend / SMTP active' : 'Set RESEND_API_KEY or SMTP_*'}
                </div>
              </div>

              <div className="p-4 space-y-1">
                <div className="text-[#9B8F79] flex items-center gap-1.5">
                  <KeyRound className="w-3.5 h-3.5" />
                  <span>JWT &amp; Live Engine</span>
                </div>
                <div className={`font-semibold ${health.jwtConfigured ? 'text-[#3FE397]' : 'text-[#F0B90B]'}`}>
                  {health.jwtConfigured ? 'Env Secret Active' : 'Ephemeral Session Key'}
                </div>
                <div className="text-xs text-[#9B8F79] font-mono-tabular">
                  {health.marketsCount} pairs · {health.wsClients} WS · {health.environment}
                </div>
              </div>
            </div>
          ) : (
            <div className="p-5 text-xs text-[#9B8F79]">Loading server readiness diagnostics...</div>
          )}
        </section>
      </div>
    </form>
  );
};
