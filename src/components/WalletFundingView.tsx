import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Check,
  Copy,
  Eye,
  EyeOff,
  Send,
  ShieldCheck,
  Upload,
  X,
} from 'lucide-react';
import { apiFetch, formatDateTime, formatUsd } from '../lib/api';
import { getCountryShortCode } from '../lib/countries';
import {
  formatFiatAmount,
  getCurrencyMeta,
} from '../lib/currencies';
import type {
  CoinHolding,
  DepositRequest,
  LedgerEntry,
  MarketPair,
  PlatformSettings,
  PresaleTicket,
  StakingPosition,
  UserProfile,
  WithdrawRequest,
} from '../types';
import { CryptoIcon, GatewayLogo } from './CryptoIcon';
import { SelectDropdown } from './SelectDropdown';
import { SecurityConfirmModal, type SensitiveActionAuthPayload } from './SecurityConfirmModal';
import { TransactionHistoryTable } from './TransactionHistoryTable';
import {
  MAppHeader,
  MButton,
  MCard,
  MCoinAvatar,
  MInfoRow,
  MSectionHeader,
  MSegmentedTabs,
  MStatusPill,
} from './mobile/MobileUI';

interface WalletFundingViewProps {
  user: UserProfile;
  holdings: CoinHolding[];
  ledger: LedgerEntry[];
  markets: MarketPair[];
  onRefresh: () => Promise<void>;
}

const DEPOSIT_PRESETS = [100, 500, 1000, 5000];
const WITHDRAW_PRESETS = [50, 100, 500];
const SEND_PRESETS = [10, 50, 100, 500];

const GATEWAY_INFO: Record<
  'Binance' | 'Bybit',
  {
    depositChannelLabel: string;
    officeLabel: string;
    officeId: string;
    trxLabel: string;
    trxPlaceholder: string;
    destinationLabel: string;
    withdrawPlaceholder: string;
    eta: string;
  }
> = {
  Binance: {
    depositChannelLabel: 'Binance Pay · Zero Fee',
    officeLabel: 'Official Binance Pay ID',
    officeId: '904182775',
    trxLabel: 'Binance TrxID',
    trxPlaceholder: 'BN9948201190X',
    destinationLabel: 'Binance Pay ID / UID or TRC20',
    withdrawPlaceholder: 'e.g. BINANCE-UID-449102 or TRC20 address',
    eta: '5–15 min review',
  },
  Bybit: {
    depositChannelLabel: 'Bybit Internal · Zero Fee',
    officeLabel: 'Official Bybit UID',
    officeId: '55109283',
    trxLabel: 'Bybit TrxID',
    trxPlaceholder: 'BYB883920145',
    destinationLabel: 'Bybit UID or TRC20',
    withdrawPlaceholder: 'e.g. BYBIT-UID-882104 or TRC20 address',
    eta: '5–15 min review',
  },
};

// Mobile-only presentation class tokens (reference Obsidian wallet styling).
const M_INPUT_CLASS =
  'w-full h-11 px-3 text-sm font-mono-tabular text-[#f8fafc] placeholder:text-[#64748b] bg-[#161922] border border-[#2b303c] rounded-md focus:outline-none focus:border-[#f0b90b]';
const M_AMOUNT_CLASS =
  'w-full h-11 pl-7 pr-16 text-lg font-bold font-mono-tabular text-[#f8fafc] bg-[#161922] border border-[#2b303c] rounded-md focus:outline-none focus:border-[#f0b90b]';
const M_FORM_CARD_CLASS = 'rounded-lg border border-[#1f232d] bg-[#1d1f26] p-3.5 space-y-3';
const M_LABEL_CLASS = 'block text-xs font-semibold text-[#94a3b8]';

const mChipClass = (active: boolean) =>
  `flex-1 min-h-[40px] rounded-md border text-xs font-mono-tabular font-semibold transition-colors ${
    active
      ? 'border-[#f0b90b] bg-[#f0b90b]/15 text-[#f0b90b]'
      : 'border-[#1f232d] bg-[#181a20] text-[#94a3b8]'
  }`;

function mobileTxTitle(txType: string): string {
  const upper = txType.toUpperCase();
  if (upper === 'WITHDRAW_HOLD') return 'Withdraw';
  if (upper === 'SEND_OUT') return 'Send';
  if (upper === 'SEND_IN') return 'Receive';
  return txType
    .split('_')
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(' ');
}

type UnifiedQueueItem = {
  kind: 'DEPOSIT' | 'WITHDRAW';
  id: string;
  created_at: string;
  gateway: 'Binance' | 'Bybit';
  ref: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  amount: number;
  fee_usd: number;
  screenshot_data?: string;
};

export const WalletFundingView: React.FC<WalletFundingViewProps> = ({
  user,
  holdings,
  ledger,
  markets,
  onRefresh,
}) => {
  const [deposits, setDeposits] = useState<DepositRequest[]>([]);
  const [withdrawals, setWithdrawals] = useState<WithdrawRequest[]>([]);
  const [activeTab, setActiveTab] = useState<'DEPOSIT' | 'WITHDRAW' | 'SEND'>('DEPOSIT');
  const [hideBalance, setHideBalance] = useState(false);
  const [mobileWalletTab, setMobileWalletTab] = useState<
    'HOME' | 'DEPOSIT' | 'WITHDRAW' | 'SEND'
  >('HOME');

  // Deposit state
  const [depAmount, setDepAmount] = useState('500');
  const [depGateway, setDepGateway] = useState<'Binance' | 'Bybit'>('Binance');
  const [depTrxId, setDepTrxId] = useState('');
  const [depScreenshot, setDepScreenshot] = useState('');
  const [depBusy, setDepBusy] = useState(false);

  // Withdraw state
  const [wdrAmount, setWdrAmount] = useState('100');
  const [wdrGateway, setWdrGateway] = useState<'Binance' | 'Bybit'>('Binance');
  const [wdrDest, setWdrDest] = useState('');
  const [wdrNote, setWdrNote] = useState('');
  const [wdrBusy, setWdrBusy] = useState(false);

  // Send state
  const [sendRecipient, setSendRecipient] = useState('');
  const [sendAmount, setSendAmount] = useState('50');
  const [sendNote, setSendNote] = useState('');
  const [sendBusy, setSendBusy] = useState(false);

  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [previewImage, setPreviewImage] = useState<string | null>(null);
  const [copiedOfficeId, setCopiedOfficeId] = useState(false);
  const [pendingAction, setPendingAction] = useState<'DEPOSIT' | 'WITHDRAW' | 'SEND' | null>(null);
  const [platformSettings, setPlatformSettings] = useState<PlatformSettings | null>(null);
  const [presalePrincipal, setPresalePrincipal] = useState(0);
  const [activeStakePrincipal, setActiveStakePrincipal] = useState(0);
  const displayCurrency = getCountryShortCode(user.country) || 'USD';
  const displayMeta = getCurrencyMeta(displayCurrency);
  const livePriceByAsset = useMemo(
    () => new Map(markets.map((market) => [market.base_asset, market.current_price])),
    [markets],
  );
  const tradeAssetBalance = useMemo(
    () =>
      holdings.reduce((total, holding) => {
        const livePrice = livePriceByAsset.get(holding.asset) ?? holding.avg_entry_price;
        return total + Number(holding.quantity || 0) * Number(livePrice || 0);
      }, 0),
    [holdings, livePriceByAsset],
  );
  const spotTradingBalance = Number(tradeAssetBalance.toFixed(2));

  const handleCopyOfficeId = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedOfficeId(true);
      setTimeout(() => setCopiedOfficeId(false), 1800);
    } catch {
      // ignore clipboard restrictions
    }
  };

  const loadFundingData = async () => {
    const [dRes, wRes, sRes] = await Promise.all([
      apiFetch<{ deposits: DepositRequest[] }>('/api/deposits'),
      apiFetch<{ withdrawals: WithdrawRequest[] }>('/api/withdrawals'),
      apiFetch<{ settings: PlatformSettings }>('/api/public/settings').catch(() => ({ settings: null as any })),
    ]);
    setDeposits(dRes.deposits);
    setWithdrawals(wRes.withdrawals);
    if (sRes?.settings) setPlatformSettings(sRes.settings);
  };

  useEffect(() => {
    loadFundingData().catch(() => {});
  }, []);

  useEffect(() => {
    let cancelled = false;
    const loadAssetBalances = async () => {
      const [presaleData, stakingData] = await Promise.all([
        apiFetch<{ tickets: PresaleTicket[] }>('/api/presale/rounds'),
        apiFetch<{ positions: StakingPosition[] }>('/api/staking/positions'),
      ]);
      if (cancelled) return;

      const pendingPrincipal = presaleData.tickets
        .filter((ticket) => ticket.result === 'PENDING')
        .reduce((sum, ticket) => sum + Number(ticket.principal_paid || 0), 0);
      const activePrincipal = stakingData.positions
        .filter((position) => position.status === 'ACTIVE')
        .reduce((sum, position) => sum + Number(position.principal_amount || 0), 0);

      setPresalePrincipal(Number(pendingPrincipal.toFixed(2)));
      setActiveStakePrincipal(Number(activePrincipal.toFixed(2)));
    };

    loadAssetBalances().catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [user.id]);

  const switchMode = (tab: 'DEPOSIT' | 'WITHDRAW' | 'SEND') => {
    setActiveTab(tab);
    setNotice(null);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/jpg', 'image/webp', 'image/gif'].includes(file.type)) {
      setNotice({ type: 'err', text: 'Screenshot must be a PNG, JPG, GIF, or WebP image.' });
      return;
    }
    if (file.size > 2_000_000) {
      setNotice({ type: 'err', text: 'Payment screenshot must be smaller than 2 MB.' });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setNotice(null);
        setDepScreenshot(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const minDepositUsd = platformSettings?.minDepositUsd ?? 10;
  const maxDepositUsd = platformSettings?.maxDepositUsd ?? 100000;
  const minWithdrawUsd = platformSettings?.minWithdrawUsd ?? 10;
  const maxWithdrawUsd = platformSettings?.maxWithdrawUsd ?? 50000;
  const withdrawFeeUsd = platformSettings?.withdrawFeeUsd ?? 1.0;
  const sendFeeUsd = platformSettings?.sendFeeUsd ?? 0.2;

  const submitDeposit = (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    const val = Number(depAmount);
    if (!val || val < minDepositUsd) {
      setNotice({ type: 'err', text: `Minimum deposit is $${formatUsd(minDepositUsd)} USDT` });
      return;
    }
    if (val > maxDepositUsd) {
      setNotice({ type: 'err', text: `Maximum deposit per request is $${formatUsd(maxDepositUsd)} USDT` });
      return;
    }
    if (!depTrxId || depTrxId.trim().length < 5) {
      setNotice({ type: 'err', text: 'Valid Transaction ID (TrxID) is required' });
      return;
    }
    if (!depScreenshot) {
      setNotice({ type: 'err', text: 'Payment screenshot proof is required' });
      return;
    }
    setPendingAction('DEPOSIT');
  };

  const executeDeposit = async (auth: SensitiveActionAuthPayload) => {
    setDepBusy(true);
    try {
      await apiFetch('/api/deposits', {
        method: 'POST',
        body: JSON.stringify({
          amount: Number(depAmount),
          gateway: depGateway,
          trx_id: depTrxId,
          screenshot_data: depScreenshot,
          ...auth,
        }),
      });
      setPendingAction(null);
      setDepTrxId('');
      setDepScreenshot('');
      setNotice({
        type: 'ok',
        text: 'Deposit submitted for verification. Main Balance credits automatically once confirmed.',
      });
      await Promise.all([loadFundingData(), onRefresh()]);
    } finally {
      setDepBusy(false);
    }
  };

  const submitWithdraw = (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    const amountVal = Number(wdrAmount);
    if (!amountVal || amountVal < minWithdrawUsd) {
      setNotice({ type: 'err', text: `Minimum withdrawal is $${formatUsd(minWithdrawUsd)} USDT` });
      return;
    }
    if (amountVal > maxWithdrawUsd) {
      setNotice({ type: 'err', text: `Maximum withdrawal per request is $${formatUsd(maxWithdrawUsd)} USDT` });
      return;
    }
    if (amountVal + withdrawFeeUsd > user.main_balance) {
      setNotice({
        type: 'err',
        text: `Insufficient Main Balance to cover withdrawal amount plus $${formatUsd(withdrawFeeUsd)} network fee`,
      });
      return;
    }
    if (!wdrDest || wdrDest.trim().length < 4) {
      setNotice({ type: 'err', text: 'Destination Binance/Bybit UID or address is required' });
      return;
    }
    setPendingAction('WITHDRAW');
  };

  const executeWithdraw = async (auth: SensitiveActionAuthPayload) => {
    setWdrBusy(true);
    try {
      await apiFetch('/api/withdrawals', {
        method: 'POST',
        body: JSON.stringify({
          amount: Number(wdrAmount),
          gateway: wdrGateway,
          destination_address: wdrDest,
          proof_note: wdrNote,
          ...auth,
        }),
      });
      setPendingAction(null);
      setWdrDest('');
      setWdrNote('');
      setNotice({
        type: 'ok',
        text: 'Withdrawal submitted. Funds have been placed on hold pending settlement.',
      });
      await Promise.all([loadFundingData(), onRefresh()]);
    } finally {
      setWdrBusy(false);
    }
  };

  const submitSend = (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    const amountVal = Number(sendAmount);
    if (!sendRecipient.trim()) {
      setNotice({ type: 'err', text: 'Valid recipient Email or User ID is required' });
      return;
    }
    if (!amountVal || amountVal <= 0) {
      setNotice({ type: 'err', text: 'Send amount must be greater than $0.00' });
      return;
    }
    if (amountVal + sendFeeUsd > user.main_balance) {
      setNotice({
        type: 'err',
        text: `Insufficient Main Balance to cover send amount plus $${formatUsd(sendFeeUsd)} fee`,
      });
      return;
    }
    setPendingAction('SEND');
  };

  const executeSend = async (auth: SensitiveActionAuthPayload) => {
    setSendBusy(true);
    try {
      const res = await apiFetch<{ referenceId: string; recipient: UserProfile; amount: number }>(
        '/api/transfers/send',
        {
          method: 'POST',
          body: JSON.stringify({
            recipient: sendRecipient,
            amount: Number(sendAmount),
            note: sendNote,
            ...auth,
          }),
        }
      );
      setPendingAction(null);
      setSendNote('');
      setNotice({
        type: 'ok',
        text: `Sent $${formatUsd(res.amount)} (+ $${formatUsd(sendFeeUsd)} fee) to ${res.recipient.full_name} (${res.recipient.id}). Ref: ${res.referenceId}`,
      });
      await onRefresh();
    } finally {
      setSendBusy(false);
    }
  };

  const activeDepBase = GATEWAY_INFO[depGateway];
  const activeDepInfo = {
    ...activeDepBase,
    officeId:
      depGateway === 'Binance'
        ? platformSettings?.binancePayId || activeDepBase.officeId
        : platformSettings?.bybitUid || activeDepBase.officeId,
  };
  const parsedDepAmount = Math.max(0, Number(depAmount) || 0);
  const parsedWdrAmount = Math.max(0, Number(wdrAmount) || 0);
  const parsedSendAmount = Math.max(0, Number(sendAmount) || 0);
  const totalWithdrawDebit = parsedWdrAmount > 0 ? parsedWdrAmount + withdrawFeeUsd : 0;
  const totalSendDebit = parsedSendAmount > 0 ? parsedSendAmount + sendFeeUsd : 0;
  const projectedBalanceAfterWithdraw = Math.max(0, user.main_balance - totalWithdrawDebit);
  const projectedBalanceAfterSend = Math.max(0, user.main_balance - totalSendDebit);
  const maxWithdrawable = Math.max(0, Math.min(maxWithdrawUsd, Number((user.main_balance - withdrawFeeUsd).toFixed(2))));
  const maxSendable = Math.max(0, Number((user.main_balance - sendFeeUsd).toFixed(2)));
  const mobileAssetRows: Array<{ bucket: string; value: number }> = [
    { bucket: 'Spot Trading', value: spotTradingBalance },
    { bucket: 'Coin Presale', value: presalePrincipal },
    { bucket: 'Stake', value: activeStakePrincipal + Number(user.profit_balance || 0) },
    { bucket: 'Locked Funds', value: user.locked_balance },
    { bucket: 'Claimable', value: user.claimable_balance },
  ];
  const unifiedQueue: UnifiedQueueItem[] = [
    ...deposits.map((d) => ({
      kind: 'DEPOSIT' as const,
      id: `dep-${d.id}`,
      created_at: d.created_at,
      gateway: d.gateway,
      ref: d.trx_id,
      status: d.status,
      amount: d.amount,
      fee_usd: 0,
      screenshot_data: d.screenshot_data,
    })),
    ...withdrawals.map((w) => ({
      kind: 'WITHDRAW' as const,
      id: `wdr-${w.id}`,
      created_at: w.created_at,
      gateway: w.gateway,
      ref: w.destination_address,
      status: w.status,
      amount: w.amount,
      fee_usd: w.fee_usd ?? 0,
    })),
  ].sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());

  const authorizeAction =
    pendingAction === 'DEPOSIT'
      ? executeDeposit
      : pendingAction === 'WITHDRAW'
      ? executeWithdraw
      : executeSend;

  return (
    <div className="space-y-4">
      <h1 className="sr-only">Wallet</h1>

      {/* ============================ MOBILE (< 1024px) ============================ */}
      <div className="lg:hidden space-y-4">
        {mobileWalletTab === 'HOME' ? (
          <div className="space-y-4">
            {/* Highlighted spot wallet balance card */}
            <MCard highlighted className="!p-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <span className="text-[13px] font-medium text-[#94a3b8]">Main Balance</span>
                  <button
                    type="button"
                    onClick={() => setHideBalance((v) => !v)}
                    aria-label={hideBalance ? 'Show balance' : 'Hide balance'}
                    className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-md text-[#94a3b8] active:opacity-80"
                  >
                    {hideBalance ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
                <MStatusPill
                  label={user.kyc_status === 'VERIFIED' ? 'KYC Verified' : 'KYC Required'}
                  tone={user.kyc_status === 'VERIFIED' ? 'green' : 'gold'}
                  icon={<ShieldCheck className="h-3 w-3" />}
                />
              </div>

              <div className="mt-1 font-mono-tabular text-3xl font-bold leading-none tracking-tight text-[#f8fafc]">
                {hideBalance ? '••••••' : `$${formatUsd(user.main_balance)}`}
                <span className="ml-1.5 text-sm font-semibold text-[#94a3b8]">USDT</span>
              </div>

              {!hideBalance && displayCurrency !== 'USD' && (
                <div className="mt-0.5 font-mono-tabular text-xs text-[#64748b]">
                  ≈ {formatFiatAmount(user.main_balance * displayMeta.referenceRatePerUsdt, displayCurrency)} {displayCurrency}
                </div>
              )}

              <div className="mt-3 grid grid-cols-3 gap-2 border-t border-[#2b303c] pt-2">
                <button
                  type="button"
                  onClick={() => {
                    switchMode('DEPOSIT');
                    setMobileWalletTab('DEPOSIT');
                  }}
                  className="flex min-h-[40px] items-center justify-center rounded-md bg-[#f0b90b] text-[13px] font-bold text-[#0b0e11] active:opacity-85"
                >
                  Deposit
                </button>
                <button
                  type="button"
                  onClick={() => {
                    switchMode('WITHDRAW');
                    setMobileWalletTab('WITHDRAW');
                  }}
                  className="flex min-h-[40px] items-center justify-center rounded-md border border-[#33353b] bg-[#20232a] text-[13px] font-bold text-[#f8fafc] active:opacity-85"
                >
                  Withdraw
                </button>
                <button
                  type="button"
                  onClick={() => {
                    switchMode('SEND');
                    setMobileWalletTab('SEND');
                  }}
                  className="flex min-h-[40px] items-center justify-center rounded-md border border-[#33353b] bg-[#20232a] text-[13px] font-bold text-[#f8fafc] active:opacity-85"
                >
                  Send
                </button>
              </div>
            </MCard>

            {notice && (
              <div
                className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs ${
                  notice.type === 'ok'
                    ? 'border-[#3fe397]/30 bg-[#3fe397]/12 text-[#3fe397]'
                    : 'border-[#f6465d]/30 bg-[#f6465d]/12 text-[#f6465d]'
                }`}
              >
                <span>{notice.text}</span>
                <button
                  type="button"
                  onClick={() => setNotice(null)}
                  className="shrink-0 text-xs font-semibold text-[#e2e2ea] active:opacity-80"
                >
                  Dismiss
                </button>
              </div>
            )}

            {/* Asset Holdings */}
            <div>
              <div className="mb-2 flex items-end justify-between gap-2">
                <div>
                  <h3 className="text-[17px] font-bold text-[#f8fafc]">Asset Holdings</h3>
                  <p className="mt-0.5 text-xs text-[#94a3b8]">USDT balance breakdown</p>
                </div>
                <span className="shrink-0 rounded border border-[#2b303c] bg-[#1d1f26] px-2 py-1 text-[10px] font-medium text-[#94a3b8]">
                  {mobileAssetRows.length} categories
                </span>
              </div>
              <div className="overflow-hidden rounded-lg border border-[#1f232d] bg-[#1d1f26]">
                <div className="flex items-center gap-2.5 border-b border-[#2b303c] bg-[#20232a] px-3.5 py-2">
                  <MCoinAvatar symbolText="U" color="#26a17b" size={30} />
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-[#f8fafc]">USDT</div>
                    <div className="text-[10px] text-[#94a3b8]">Tether balance breakdown</div>
                  </div>
                </div>
                <div className="divide-y divide-[#1f232d]">
                  {mobileAssetRows.map((asset) => (
                    <div key={asset.bucket} className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                      <div className="min-w-0">
                        <div className="truncate text-[13px] font-medium text-[#e2e2ea]">
                          {asset.bucket}
                        </div>
                        {asset.bucket === 'Spot Trading' && (
                          <div className="mt-0.5 text-[10px] text-[#3FE397]">
                            Live market value
                          </div>
                        )}
                      </div>
                      <div className="shrink-0 text-right">
                        <div className="font-mono-tabular text-[15px] font-bold text-[#f8fafc]">
                          {hideBalance ? '••••' : `$${formatUsd(asset.value)}`}
                        </div>
                        <div className="font-mono-tabular text-[11px] text-[#94a3b8]">
                          {hideBalance
                            ? '••••'
                            : displayCurrency === 'USD'
                              ? `≈ $${formatUsd(asset.value)}`
                              : `≈ ${formatFiatAmount(asset.value * displayMeta.referenceRatePerUsdt, displayCurrency)} ${displayCurrency}`}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Recent Transactions */}
            <div className="overflow-hidden rounded-lg border border-[#1f232d] bg-[#1d1f26]">
              <div className="flex items-center justify-between gap-3 border-b border-[#1f232d] px-3.5 py-2.5">
                <div>
                  <h3 className="text-sm font-semibold text-[#f8fafc]">Recent activity</h3>
                  <p className="mt-0.5 text-[10px] text-[#94a3b8]">Deposits, withdrawals and transfers</p>
                </div>
                {ledger.length > 0 && (
                  <span className="shrink-0 text-[10px] font-medium text-[#64748b]">Latest {Math.min(ledger.length, 6)}</span>
                )}
              </div>
                {ledger.length === 0 ? (
                  <div className="px-4 py-8 text-center text-xs text-[#64748b]">
                    No transactions yet. Your activity will appear here.
                  </div>
                ) : (
                  ledger.slice(0, 6).map((entry, index) => {
                    const status = entry.status || 'SUCCESS';
                    const isPending = status === 'PENDING';
                    const isNegative = status === 'REJECTED' || status === 'FAILED';
                    const isInflow = entry.amount >= 0 && !isNegative;
                    const amountText =
                      entry.amount > 0
                        ? isNegative
                          ? `$${formatUsd(entry.amount)}`
                          : `+$${formatUsd(entry.amount)}`
                        : entry.amount < 0
                          ? `-$${formatUsd(Math.abs(entry.amount))}`
                          : `$${formatUsd(0)}`;
                    const amountColor = isNegative
                      ? 'text-[#f6465d]'
                      : entry.amount > 0
                        ? 'text-[#3fe397]'
                        : entry.amount < 0
                          ? 'text-[#f6465d]'
                          : 'text-[#e2e2ea]';
                    return (
                      <div
                        key={entry.id}
                        className={`flex items-center justify-between gap-3 px-4 py-3.5 ${
                          index === 0 ? '' : 'border-t border-[#1f232d]'
                        }`}
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          <span
                            className={`flex h-[32px] w-[32px] shrink-0 items-center justify-center rounded-md ${
                              isNegative ? 'bg-[#f6465d]/12 text-[#f6465d]' : 'bg-[#f0b90b]/12 text-[#f0b90b]'
                            }`}
                          >
                            {isInflow ? (
                              <ArrowDownLeft className="h-4 w-4" />
                            ) : (
                              <ArrowUpRight className="h-4 w-4" />
                            )}
                          </span>
                          <div className="min-w-0">
                            <div className="truncate text-[13px] font-semibold text-[#f8fafc]">
                              {mobileTxTitle(entry.tx_type)}
                            </div>
                            <div className="truncate text-[11px] text-[#94a3b8]">
                              {formatDateTime(entry.created_at)}
                            </div>
                          </div>
                        </div>
                        <div className="flex shrink-0 flex-col items-end gap-1">
                          <span className={`font-mono-tabular text-[13px] font-bold ${amountColor}`}>
                            {amountText}
                          </span>
                          <MStatusPill
                            label={
                              isPending
                                ? 'Under Review'
                                : status === 'REJECTED'
                                  ? 'Rejected'
                                  : status === 'FAILED'
                                    ? 'Failed'
                                    : 'Completed'
                            }
                            tone={isPending ? 'gold' : isNegative ? 'red' : 'green'}
                          />
                        </div>
                      </div>
                    );
                  })
                )}
            </div>
          </div>
        ) : (
          /* ===================== Sub-flows: Deposit / Withdraw / Send ===================== */
          <div className="space-y-4">
            <MAppHeader
              title={
                mobileWalletTab === 'DEPOSIT'
                  ? 'Deposit USDT'
                  : mobileWalletTab === 'WITHDRAW'
                    ? 'Withdraw USDT'
                    : 'Send USDT'
              }
              subtitle={`Main Balance $${formatUsd(user.main_balance)}`}
              onBack={() => setMobileWalletTab('HOME')}
            />

            {notice && (
              <div
                className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs ${
                  notice.type === 'ok'
                    ? 'border-[#3fe397]/30 bg-[#3fe397]/12 text-[#3fe397]'
                    : 'border-[#f6465d]/30 bg-[#f6465d]/12 text-[#f6465d]'
                }`}
              >
                <span>{notice.text}</span>
                <button
                  type="button"
                  onClick={() => setNotice(null)}
                  className="shrink-0 text-xs font-semibold text-[#e2e2ea] active:opacity-80"
                >
                  Dismiss
                </button>
              </div>
            )}

            {mobileWalletTab === 'DEPOSIT' && (
              <form onSubmit={submitDeposit} className="space-y-4">
                <div>
                  <MSectionHeader title="Transfer Channel" subtitle={`Zero fee · ${activeDepInfo.eta}`} />
                  <MSegmentedTabs
                    options={[
                      { key: 'Binance', label: 'Binance' },
                      { key: 'Bybit', label: 'Bybit' },
                    ]}
                    selectedKey={depGateway}
                    onSelect={(key) => {
                      setDepGateway(key as 'Binance' | 'Bybit');
                      setCopiedOfficeId(false);
                    }}
                  />
                </div>

                <MCard className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#94a3b8]">{activeDepInfo.officeLabel}</span>
                    <span className="text-[11px] text-[#64748b]">{activeDepInfo.eta}</span>
                  </div>
                  <div className="flex items-center justify-between gap-2 rounded-xl border border-[#1f232d] bg-[#181a20] px-3.5 py-2.5">
                    <span className="truncate font-mono-tabular text-sm font-bold tracking-wide text-[#f8fafc]">
                      {activeDepInfo.officeId}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleCopyOfficeId(activeDepInfo.officeId)}
                      className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-md border border-[#2b303c] bg-[#1d1f26] px-2.5 text-xs font-semibold text-[#f0b90b] active:opacity-80"
                    >
                      {copiedOfficeId ? (
                        <>
                          <Check className="h-3.5 w-3.5 text-[#3fe397]" />
                          <span className="text-[#3fe397]">Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" />
                          <span>Copy ID</span>
                        </>
                      )}
                    </button>
                  </div>
                </MCard>

                <div className={M_FORM_CARD_CLASS}>
                  <label className={M_LABEL_CLASS}>Amount</label>
                  <div className="relative flex items-center">
                    <span className="pointer-events-none absolute left-3 text-sm font-bold font-mono-tabular text-[#64748b]">$</span>
                    <input
                      type="number"
                      min={minDepositUsd}
                      max={maxDepositUsd}
                      step="0.01"
                      required
                      value={depAmount}
                      onChange={(e) => setDepAmount(e.target.value)}
                      className={M_AMOUNT_CLASS}
                    />
                    <span className="pointer-events-none absolute right-3 text-xs font-semibold text-[#ffd87f]">USDT</span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {DEPOSIT_PRESETS.map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setDepAmount(String(preset))}
                        className={mChipClass(Number(depAmount) === preset)}
                      >
                        ${preset}
                      </button>
                    ))}
                  </div>
                  <div className="flex items-center justify-between text-[11px] font-mono-tabular text-[#64748b]">
                    <span>Min ${formatUsd(minDepositUsd)}</span>
                    <span>Max ${formatUsd(maxDepositUsd)}</span>
                  </div>
                </div>

                <div className={M_FORM_CARD_CLASS}>
                  <div>
                    <label className={M_LABEL_CLASS}>{activeDepInfo.trxLabel}</label>
                    <input
                      type="text"
                      required
                      value={depTrxId}
                      onChange={(e) => setDepTrxId(e.target.value)}
                      placeholder={activeDepInfo.trxPlaceholder}
                      className={`${M_INPUT_CLASS} mt-1.5`}
                    />
                  </div>
                  <div>
                    <label className={M_LABEL_CLASS}>Receipt Proof</label>
                    <label className="mt-1.5 flex h-12 cursor-pointer items-center justify-between rounded-xl border border-dashed border-[#2b303c] bg-[#161922] px-3 active:opacity-80">
                      <span className="truncate text-sm text-[#94a3b8]">
                        {depScreenshot ? 'Attached' : 'Upload PNG / JPG (max 2 MB)'}
                      </span>
                      <Upload className="ml-1.5 h-4 w-4 shrink-0 text-[#64748b]" />
                      <input type="file" accept="image/*" onChange={handleFileChange} className="hidden" />
                    </label>
                  </div>
                  {depScreenshot && (
                    <div className="flex items-center justify-between gap-2 rounded-xl border border-[#2b303c] bg-[#181a20] px-3 py-2">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <img
                          src={depScreenshot}
                          alt="Uploaded deposit receipt"
                          className="h-8 w-12 shrink-0 rounded border border-[#2b303c] bg-[#111319] object-cover"
                        />
                        <button
                          type="button"
                          onClick={() => setPreviewImage(depScreenshot)}
                          className="truncate text-xs font-medium text-[#f0b90b]"
                        >
                          Preview Receipt
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={() => setDepScreenshot('')}
                        className="shrink-0 text-xs font-medium text-[#64748b]"
                      >
                        Remove
                      </button>
                    </div>
                  )}
                </div>

                <MButton
                  type="submit"
                  variant="gold"
                  className="w-full"
                  disabled={depBusy}
                  label={depBusy ? 'Submitting Request…' : `Submit $${formatUsd(parsedDepAmount)} USDT Deposit`}
                />
                <div className="flex items-center justify-center gap-1.5 text-[11px] text-[#64748b]">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  <span>Authorized via {user.two_fa_enabled ? 'Authenticator 2FA' : 'Account Password'}</span>
                </div>
              </form>
            )}

            {mobileWalletTab === 'WITHDRAW' && (
              <form onSubmit={submitWithdraw} className="space-y-4">
                <div>
                  <MSectionHeader title="Payout Channel" subtitle={`Flat $${formatUsd(withdrawFeeUsd)} network fee`} />
                  <MSegmentedTabs
                    options={[
                      { key: 'Binance', label: 'Binance' },
                      { key: 'Bybit', label: 'Bybit' },
                    ]}
                    selectedKey={wdrGateway}
                    onSelect={(key) => setWdrGateway(key as 'Binance' | 'Bybit')}
                  />
                </div>

                <div className={M_FORM_CARD_CLASS}>
                  <label className={M_LABEL_CLASS}>Withdrawal Amount</label>
                  <div className="relative flex items-center">
                    <span className="pointer-events-none absolute left-3 text-sm font-bold font-mono-tabular text-[#64748b]">$</span>
                    <input
                      type="number"
                      min={minWithdrawUsd}
                      max={maxWithdrawUsd}
                      step="0.01"
                      required
                      value={wdrAmount}
                      onChange={(e) => setWdrAmount(e.target.value)}
                      className={M_AMOUNT_CLASS}
                    />
                    <span className="pointer-events-none absolute right-3 text-xs font-semibold text-[#ffd87f]">USDT</span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {WITHDRAW_PRESETS.map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setWdrAmount(String(preset))}
                        className={mChipClass(Number(wdrAmount) === preset)}
                      >
                        ${preset}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => setWdrAmount(String(maxWithdrawable))}
                      className={mChipClass(Number(wdrAmount) === maxWithdrawable)}
                    >
                      Max
                    </button>
                  </div>
                  <div className="flex items-center justify-between text-[11px] font-mono-tabular text-[#64748b]">
                    <span>Min ${formatUsd(minWithdrawUsd)}</span>
                    <span>Max ${formatUsd(maxWithdrawable)}</span>
                  </div>
                </div>

                <div className={M_FORM_CARD_CLASS}>
                  <div>
                    <label className={M_LABEL_CLASS}>{GATEWAY_INFO[wdrGateway].destinationLabel}</label>
                    <input
                      type="text"
                      required
                      value={wdrDest}
                      onChange={(e) => setWdrDest(e.target.value)}
                      placeholder={GATEWAY_INFO[wdrGateway].withdrawPlaceholder}
                      className={`${M_INPUT_CLASS} mt-1.5`}
                    />
                  </div>
                  <div>
                    <label className={M_LABEL_CLASS}>Settlement Note (Optional)</label>
                    <input
                      type="text"
                      value={wdrNote}
                      onChange={(e) => setWdrNote(e.target.value)}
                      placeholder="Optional network or verification note"
                      className={`${M_INPUT_CLASS} mt-1.5`}
                    />
                  </div>
                </div>

                <MCard className="space-y-1">
                  <MInfoRow label="Net Payout Sent" value={`$${formatUsd(parsedWdrAmount)} USDT`} />
                  <MInfoRow label="Network Fee" value={`$${formatUsd(withdrawFeeUsd)} USDT`} />
                  <MInfoRow label="Projected Balance" value={`$${formatUsd(projectedBalanceAfterWithdraw)}`} />
                  <div className="border-t border-[#1f232d] pt-2">
                    <MInfoRow
                      label="Total Deducted"
                      value={`-$${formatUsd(totalWithdrawDebit)} USDT`}
                      valueColor="#f6465d"
                    />
                  </div>
                </MCard>

                <MButton
                  type="submit"
                  variant="gold"
                  className="w-full"
                  disabled={wdrBusy}
                  label={wdrBusy ? 'Holding Funds…' : `Submit $${formatUsd(parsedWdrAmount)} USDT Withdrawal`}
                />
                <div className="flex items-center justify-center gap-1.5 text-[11px] text-[#64748b]">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  <span>Authorized via {user.two_fa_enabled ? 'Authenticator 2FA' : 'Account Password'}</span>
                </div>
              </form>
            )}

            {mobileWalletTab === 'SEND' && (
              <form onSubmit={submitSend} className="space-y-4">
                <MCard highlighted>
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <MCoinAvatar symbolText="U" color="#26a17b" size={40} />
                      <div>
                        <div className="text-[15px] font-bold text-[#f8fafc]">Tether USDT</div>
                        <div className="text-[11px] text-[#94a3b8]">Internal instant transfer</div>
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="font-mono-tabular text-[15px] font-bold text-[#f8fafc]">
                        ${formatUsd(user.main_balance)}
                      </div>
                      <div className="text-[11px] text-[#94a3b8]">Available</div>
                    </div>
                  </div>
                </MCard>

                <div className={M_FORM_CARD_CLASS}>
                  <label className={M_LABEL_CLASS}>Recipient Email or ID</label>
                  <input
                    type="text"
                    required
                    value={sendRecipient}
                    onChange={(e) => setSendRecipient(e.target.value)}
                    placeholder="Enter recipient email or User ID"
                    className={M_INPUT_CLASS}
                  />
                </div>

                <div className={M_FORM_CARD_CLASS}>
                  <label className={M_LABEL_CLASS}>Send Amount</label>
                  <div className="relative flex items-center">
                    <span className="pointer-events-none absolute left-3 text-sm font-bold font-mono-tabular text-[#64748b]">$</span>
                    <input
                      type="number"
                      min="0.01"
                      step="0.01"
                      required
                      value={sendAmount}
                      onChange={(e) => setSendAmount(e.target.value)}
                      className={M_AMOUNT_CLASS}
                    />
                    <span className="pointer-events-none absolute right-3 text-xs font-semibold text-[#ffd87f]">USDT</span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {SEND_PRESETS.map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setSendAmount(String(preset))}
                        className={mChipClass(Number(sendAmount) === preset)}
                      >
                        ${preset}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => setSendAmount(String(maxSendable))}
                      className={mChipClass(Number(sendAmount) === maxSendable)}
                    >
                      Max
                    </button>
                  </div>
                  <div className="flex items-center justify-between text-[11px] font-mono-tabular text-[#64748b]">
                    <span>Flat fee ${formatUsd(sendFeeUsd)}</span>
                    <span>Max ${formatUsd(maxSendable)}</span>
                  </div>
                </div>

                <div className={M_FORM_CARD_CLASS}>
                  <label className={M_LABEL_CLASS}>Reference Note (Optional)</label>
                  <input
                    type="text"
                    value={sendNote}
                    onChange={(e) => setSendNote(e.target.value)}
                    placeholder="Invoice or desk settlement"
                    className={M_INPUT_CLASS}
                  />
                </div>

                <MCard className="space-y-1">
                  <MInfoRow label="Recipient Receives" value={`$${formatUsd(parsedSendAmount)} USDT`} />
                  <MInfoRow label="Send Fee" value={`$${formatUsd(sendFeeUsd)} USDT`} />
                  <MInfoRow label="Projected Balance" value={`$${formatUsd(projectedBalanceAfterSend)}`} />
                  <div className="border-t border-[#1f232d] pt-2">
                    <MInfoRow
                      label="Total Deducted"
                      value={`-$${formatUsd(totalSendDebit)} USDT`}
                      valueColor="#f6465d"
                    />
                  </div>
                </MCard>

                <MButton
                  type="submit"
                  variant="gold"
                  className="w-full"
                  disabled={sendBusy}
                  label={sendBusy ? 'Sending USDT…' : `Send $${formatUsd(parsedSendAmount)} USDT`}
                />
                <div className="flex items-center justify-center gap-1.5 text-[11px] text-[#64748b]">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  <span>Authorized via {user.two_fa_enabled ? 'Authenticator 2FA' : 'Account Password'}</span>
                </div>
              </form>
            )}
          </div>
        )}
      </div>

      <div className="hidden lg:flex items-end justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-[#E2E2EA]">Wallet</h2>
          <p className="mt-1 text-xs text-[#9B8F79]">Manage your balances, funding and recent activity.</p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => switchMode('DEPOSIT')}
            className="inline-flex h-9 items-center gap-2 rounded-md bg-[#F0B90B] px-3.5 text-xs font-bold text-[#111319] hover:bg-[#FFD87F]"
          >
            <ArrowDownLeft className="h-4 w-4" />
            Deposit
          </button>
          <button
            type="button"
            onClick={() => switchMode('WITHDRAW')}
            className="inline-flex h-9 items-center gap-2 rounded-md border border-[#33353B] bg-[#1D1F26] px-3.5 text-xs font-semibold text-[#E2E2EA] hover:border-[#F0B90B]/50"
          >
            <ArrowUpRight className="h-4 w-4 text-[#F6465D]" />
            Withdraw
          </button>
          <button
            type="button"
            onClick={() => switchMode('SEND')}
            className="inline-flex h-9 items-center gap-2 rounded-md border border-[#33353B] bg-[#1D1F26] px-3.5 text-xs font-semibold text-[#E2E2EA] hover:border-[#F0B90B]/50"
          >
            <Send className="h-4 w-4 text-[#F0B90B]" />
            Send
          </button>
        </div>
      </div>

      {/* Wallet balance categories (Desktop >= 1024px) */}
      <div className="hidden lg:grid grid-cols-5 border border-[#33353B] rounded-lg bg-[#191B21] divide-x divide-[#33353B]">
        <div className="px-4 py-3 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-xs font-medium text-[#9B8F79]">
              <CryptoIcon symbol="USDT" className="w-4 h-4 shrink-0" />
              <span className="truncate">Spot Trading</span>
            </div>
            <div className="mt-1 text-lg font-bold font-mono-tabular text-[#E2E2EA]">
              ${formatUsd(spotTradingBalance)}
            </div>
            <div className="mt-0.5 text-[10px] font-mono-tabular text-[#3FE397]">
              Live market value
            </div>
          </div>
          {displayCurrency !== 'USD' && (
            <div className="text-xs font-mono-tabular text-[#9B8F79] text-right shrink-0">
              ≈ {formatFiatAmount(spotTradingBalance * displayMeta.referenceRatePerUsdt, displayCurrency)} {displayCurrency}
            </div>
          )}
        </div>

        <div className="px-4 py-3">
          <div className="text-xs font-medium text-[#9B8F79]">Coin Presale</div>
          <div className="mt-1 text-lg font-bold font-mono-tabular text-[#E2E2EA]">
            ${formatUsd(presalePrincipal)}
          </div>
        </div>

        <div className="px-4 py-3 bg-[#3FE397]/5">
          <div className="text-xs font-medium text-[#D3C5AC]">Stake</div>
          <div className="mt-1 text-lg font-bold font-mono-tabular text-[#3FE397]">
            ${formatUsd(activeStakePrincipal + Number(user.profit_balance || 0))}
          </div>
        </div>

        <div className="px-4 py-3 bg-[#1D1F26]">
          <div className="text-xs font-medium text-[#9B8F79]">Locked Funds</div>
          <div className="mt-1 text-lg font-bold font-mono-tabular text-[#E2E2EA]">
            ${formatUsd(user.locked_balance)}
          </div>
        </div>

        <div className="px-4 py-3">
          <div className="text-xs font-medium text-[#9B8F79]">Claimable</div>
          <div className="mt-1 text-lg font-bold font-mono-tabular text-[#F0B90B]">
            ${formatUsd(user.claimable_balance)}
          </div>
        </div>
      </div>

      {notice && (
        <div
          className={`hidden lg:flex border text-xs px-4 py-3 rounded-lg items-center justify-between gap-3 ${
            notice.type === 'ok'
              ? 'border-[#3FE397]/30 bg-[#3FE397]/12 text-[#3FE397]'
              : 'border-[#F6465D]/30 bg-[#F6465D]/12 text-[#F6465D]'
          }`}
        >
          <span>{notice.text}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-xs font-semibold text-[#E2E2EA] hover:underline shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Two-column wallet terminal and settlement overview */}
      <div className="hidden lg:grid lg:grid-cols-12 gap-4 items-start">
        {/* Funding terminal */}
        <section className="lg:col-span-7 border border-[#33353B] rounded-lg bg-[#191B21] overflow-hidden">
          <div className="flex items-center justify-between px-5 py-3.5 border-b border-[#33353B] bg-[#1D1F26] gap-3">
            <div className="hidden lg:flex items-center gap-2 text-sm font-bold text-[#E2E2EA]">
              <span>
                {activeTab === 'DEPOSIT'
                  ? 'Deposit USDT'
                  : activeTab === 'WITHDRAW'
                  ? 'Withdraw USDT'
                  : 'Internal Send USDT'}
              </span>
            </div>

            <div
              className="inline-flex items-center gap-1 p-1 bg-[#111319] border border-[#33353B] rounded-md"
              role="tablist"
              aria-label="Funding Operation"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'DEPOSIT'}
                onClick={() => switchMode('DEPOSIT')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
                  activeTab === 'DEPOSIT'
                    ? 'bg-[#282A30] text-[#E2E2EA] border border-[#33353B]'
                    : 'text-[#9B8F79] hover:text-[#E2E2EA] border border-transparent'
                }`}
              >
                <ArrowDownLeft
                  className={`w-3.5 h-3.5 ${
                    activeTab === 'DEPOSIT' ? 'text-[#3FE397]' : 'text-[#9B8F79]'
                  }`}
                />
                <span>Deposit</span>
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'WITHDRAW'}
                onClick={() => switchMode('WITHDRAW')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
                  activeTab === 'WITHDRAW'
                    ? 'bg-[#282A30] text-[#E2E2EA] border border-[#33353B]'
                    : 'text-[#9B8F79] hover:text-[#E2E2EA] border border-transparent'
                }`}
              >
                <ArrowUpRight
                  className={`w-3.5 h-3.5 ${
                    activeTab === 'WITHDRAW' ? 'text-[#F6465D]' : 'text-[#9B8F79]'
                  }`}
                />
                <span>Withdraw</span>
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'SEND'}
                onClick={() => switchMode('SEND')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
                  activeTab === 'SEND'
                    ? 'bg-[#282A30] text-[#E2E2EA] border border-[#33353B]'
                    : 'text-[#9B8F79] hover:text-[#E2E2EA] border border-transparent'
                }`}
              >
                <Send
                  className={`w-3.5 h-3.5 ${
                    activeTab === 'SEND' ? 'text-[#F0B90B]' : 'text-[#9B8F79]'
                  }`}
                />
                <span>Send</span>
              </button>
            </div>

            <div className="hidden sm:flex items-center gap-1.5 text-xs font-semibold text-[#D3C5AC] shrink-0">
              <CryptoIcon symbol="USDT" size="sm" />
              <span>USDT</span>
            </div>
          </div>

          {activeTab === 'DEPOSIT' ? (
            <form onSubmit={submitDeposit} className="divide-y divide-[#33353B]">
              {/* 1. Channel */}
              <div className="p-5 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold text-[#E2E2EA]">1. Transfer Channel</span>
                  <span className="text-xs text-[#3FE397]">Zero fee</span>
                </div>
                <SelectDropdown
                  value={depGateway}
                  onChange={(gw) => {
                    setDepGateway(gw);
                    setCopiedOfficeId(false);
                  }}
                  options={(['Binance', 'Bybit'] as const).map((gw) => ({
                    value: gw,
                    label: gw,
                    icon: <GatewayLogo gateway={gw} size="sm" showText={false} />,
                  }))}
                  buttonClassName="w-full h-10 px-3 text-sm font-semibold bg-[#282A30] border border-[#33353B] rounded-lg hover:border-[#4A4D55] focus:outline-none focus:border-[#F0B90B] text-[#E2E2EA]"
                  menuClassName="w-full"
                />
              </div>

              {/* 2. Treasury ID */}
              <div className="p-5 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold text-[#E2E2EA]">
                    2. {activeDepInfo.officeLabel}
                  </span>
                  <span className="text-xs text-[#9B8F79]">{activeDepInfo.eta}</span>
                </div>
                <div className="flex items-center justify-between gap-2 bg-[#282A30] border border-[#33353B] rounded-lg px-3.5 py-2.5">
                  <span className="font-mono-tabular text-sm font-bold text-[#E2E2EA] tracking-wide truncate">
                    {activeDepInfo.officeId}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleCopyOfficeId(activeDepInfo.officeId)}
                    className="h-7 px-2.5 rounded-md border border-[#33353B] bg-[#191B21] hover:bg-[#33353B] inline-flex items-center gap-1.5 text-xs font-semibold text-[#F0B90B] transition-colors whitespace-nowrap shrink-0"
                  >
                    {copiedOfficeId ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-[#3FE397]" />
                        <span className="text-[#3FE397]">Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>Copy ID</span>
                      </>
                    )}
                  </button>
                </div>
              </div>

              {/* 3. Amount & Proof */}
              <div className="p-5 space-y-4">
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                    <label className="text-sm font-semibold text-[#E2E2EA]">
                      3. Amount &amp; Proof
                    </label>
                    <div className="flex items-center gap-1.5">
                      {DEPOSIT_PRESETS.map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => setDepAmount(String(preset))}
                          className={`px-2 py-1 text-xs font-mono-tabular font-semibold rounded-md border transition-colors ${
                            Number(depAmount) === preset
                              ? 'border-[#F0B90B] bg-[#F0B90B]/15 text-[#F0B90B]'
                              : 'border-[#33353B] bg-[#282A30] text-[#D3C5AC] hover:text-[#E2E2EA]'
                          }`}
                        >
                          ${preset}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="relative flex items-center">
                    <span className="absolute left-3 text-sm font-bold font-mono-tabular text-[#9B8F79] pointer-events-none">
                      $
                    </span>
                    <input
                      type="number"
                      min={minDepositUsd}
                      max={maxDepositUsd}
                      step="0.01"
                      required
                      value={depAmount}
                      onChange={(e) => setDepAmount(e.target.value)}
                      className="w-full h-11 pl-7 pr-14 text-base font-bold font-mono-tabular text-[#E2E2EA] bg-[#282A30] border border-[#33353B] rounded-lg focus:outline-none focus:border-[#F0B90B]"
                    />
                    <span className="absolute right-3 text-xs font-semibold text-[#9B8F79] pointer-events-none">
                      USDT
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#9B8F79] mt-1.5 font-mono-tabular">
                    <span>Min: ${formatUsd(minDepositUsd)} USDT</span>
                    {displayCurrency !== 'USD' && parsedDepAmount > 0 && (
                      <span className="text-[#D3C5AC] font-medium">
                        ≈ {formatFiatAmount(parsedDepAmount * displayMeta.referenceRatePerUsdt, displayCurrency)} {displayCurrency}
                      </span>
                    )}
                    <span>Max: ${formatUsd(maxDepositUsd)} USDT</span>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-[#D3C5AC] mb-1.5">
                      {activeDepInfo.trxLabel}
                    </label>
                    <input
                      type="text"
                      required
                      value={depTrxId}
                      onChange={(e) => setDepTrxId(e.target.value)}
                      placeholder={activeDepInfo.trxPlaceholder}
                      className="w-full h-10 px-3 text-sm font-mono-tabular text-[#E2E2EA] placeholder:text-[#9B8F79] bg-[#282A30] border border-[#33353B] rounded-lg focus:outline-none focus:border-[#F0B90B]"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[#D3C5AC] mb-1.5">
                      Receipt Proof
                    </label>
                    <label className="h-10 px-3 flex items-center justify-between border border-dashed border-[#4A4D55] bg-[#282A30] rounded-lg cursor-pointer hover:border-[#F0B90B] transition-colors">
                      <span className="text-xs text-[#D3C5AC] truncate">
                        {depScreenshot ? 'Attached' : 'Upload PNG/JPG'}
                      </span>
                      <Upload className="w-3.5 h-3.5 text-[#9B8F79] shrink-0 ml-1.5" />
                      <input
                        type="file"
                        accept="image/*"
                        onChange={handleFileChange}
                        className="hidden"
                      />
                    </label>
                  </div>
                </div>

                {depScreenshot && (
                  <div className="flex items-center justify-between gap-2 border border-[#33353B] rounded-lg px-3 py-2 bg-[#282A30]">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <img
                        src={depScreenshot}
                        alt="Uploaded deposit receipt"
                        className="h-8 w-12 object-cover rounded border border-[#33353B] bg-[#111319] shrink-0"
                      />
                      <button
                        type="button"
                        onClick={() => setPreviewImage(depScreenshot)}
                        className="text-xs font-medium text-[#F0B90B] hover:underline truncate"
                      >
                        Preview Receipt
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => setDepScreenshot('')}
                      className="text-xs font-medium text-[#9B8F79] hover:text-[#F6465D]"
                    >
                      Remove
                    </button>
                  </div>
                )}
              </div>

              {/* Action Footer */}
              <div className="p-5 bg-[#1D1F26] space-y-2">
                <button
                  type="submit"
                  disabled={depBusy}
                  className="w-full h-10 bg-[#F0B90B] hover:bg-[#FFD87F] disabled:opacity-60 text-[#111319] text-sm font-bold rounded-lg transition-colors"
                >
                  {depBusy
                    ? 'Submitting Request...'
                    : `Submit $${formatUsd(parsedDepAmount)} USDT Deposit`}
                </button>
                <div className="flex items-center justify-center gap-1.5 text-xs text-[#9B8F79]">
                  <ShieldCheck className="w-3.5 h-3.5 text-[#9B8F79]" />
                  <span>
                    Authorized via{' '}
                    {user.two_fa_enabled ? 'Authenticator 2FA' : 'Account Password'}
                  </span>
                </div>
              </div>
            </form>
          ) : activeTab === 'WITHDRAW' ? (
            <form onSubmit={submitWithdraw} className="divide-y divide-[#33353B]">
              {/* 1. Payout Channel */}
              <div className="p-5 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold text-[#E2E2EA]">1. Payout Channel</span>
                  <span className="text-xs text-[#9B8F79] font-mono-tabular">Flat ${formatUsd(withdrawFeeUsd)} fee</span>
                </div>
                <SelectDropdown
                  value={wdrGateway}
                  onChange={(gw) => setWdrGateway(gw)}
                  options={(['Binance', 'Bybit'] as const).map((gw) => ({
                    value: gw,
                    label: gw,
                    icon: <GatewayLogo gateway={gw} size="sm" showText={false} />,
                  }))}
                  buttonClassName="w-full h-10 px-3 text-sm font-semibold bg-[#282A30] border border-[#33353B] rounded-lg hover:border-[#4A4D55] focus:outline-none focus:border-[#F0B90B] text-[#E2E2EA]"
                  menuClassName="w-full"
                />
              </div>

              {/* 2. Amount */}
              <div className="p-5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-sm font-semibold text-[#E2E2EA]">
                    2. Withdrawal Amount
                  </label>
                  <div className="flex items-center gap-1.5">
                    {WITHDRAW_PRESETS.map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setWdrAmount(String(preset))}
                        className={`px-2 py-1 text-xs font-mono-tabular font-semibold rounded-md border transition-colors ${
                          Number(wdrAmount) === preset
                            ? 'border-[#F0B90B] bg-[#F0B90B]/15 text-[#F0B90B]'
                            : 'border-[#33353B] bg-[#282A30] text-[#D3C5AC] hover:text-[#E2E2EA]'
                        }`}
                      >
                        ${preset}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => setWdrAmount(String(maxWithdrawable))}
                      className="px-2 py-1 text-xs font-semibold text-[#F0B90B] bg-[#F0B90B]/12 hover:bg-[#F0B90B]/20 rounded-md transition-colors"
                    >
                      Max
                    </button>
                  </div>
                </div>

                <div className="relative flex items-center">
                  <span className="absolute left-3 text-sm font-bold font-mono-tabular text-[#9B8F79] pointer-events-none">
                    $
                  </span>
                  <input
                    type="number"
                    min={minWithdrawUsd}
                    max={maxWithdrawUsd}
                    step="0.01"
                    required
                    value={wdrAmount}
                    onChange={(e) => setWdrAmount(e.target.value)}
                    className="w-full h-11 pl-7 pr-14 text-base font-bold font-mono-tabular text-[#E2E2EA] bg-[#282A30] border border-[#33353B] rounded-lg focus:outline-none focus:border-[#F0B90B]"
                  />
                  <span className="absolute right-3 text-xs font-semibold text-[#9B8F79] pointer-events-none">
                    USDT
                  </span>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#9B8F79]">
                  <span className="font-mono-tabular">Min: ${formatUsd(minWithdrawUsd)} USDT</span>
                  {displayCurrency !== 'USD' && parsedWdrAmount > 0 && (
                    <span className="font-mono-tabular text-[#D3C5AC] font-medium">
                      ≈ {formatFiatAmount(parsedWdrAmount * displayMeta.referenceRatePerUsdt, displayCurrency)} {displayCurrency}
                    </span>
                  )}
                  <span className="font-mono-tabular">Max: ${formatUsd(maxWithdrawable)}</span>
                </div>
              </div>

              {/* 3. Destination & Note */}
              <div className="p-5 space-y-3.5">
                <div>
                  <label className="block text-sm font-semibold text-[#E2E2EA] mb-1.5">
                    3. {GATEWAY_INFO[wdrGateway].destinationLabel}
                  </label>
                  <input
                    type="text"
                    required
                    value={wdrDest}
                    onChange={(e) => setWdrDest(e.target.value)}
                    placeholder={GATEWAY_INFO[wdrGateway].withdrawPlaceholder}
                    className="w-full h-10 px-3 text-sm font-mono-tabular text-[#E2E2EA] placeholder:text-[#9B8F79] bg-[#282A30] border border-[#33353B] rounded-lg focus:outline-none focus:border-[#F0B90B]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#D3C5AC] mb-1.5">
                    Settlement Note (Optional)
                  </label>
                  <input
                    type="text"
                    value={wdrNote}
                    onChange={(e) => setWdrNote(e.target.value)}
                    placeholder="Optional network or verification note"
                    className="w-full h-10 px-3 text-sm text-[#E2E2EA] placeholder:text-[#9B8F79] bg-[#282A30] border border-[#33353B] rounded-lg focus:outline-none focus:border-[#F0B90B]"
                  />
                </div>
              </div>

              {/* Action Footer */}
              <div className="p-5 bg-[#1D1F26] space-y-2">
                <button
                  type="submit"
                  disabled={wdrBusy}
                  className="w-full h-10 bg-[#F0B90B] hover:bg-[#FFD87F] disabled:opacity-60 text-[#111319] text-sm font-bold rounded-lg transition-colors"
                >
                  {wdrBusy
                    ? 'Holding Funds...'
                    : `Submit $${formatUsd(parsedWdrAmount)} USDT Withdrawal`}
                </button>
                <div className="flex items-center justify-center gap-1.5 text-xs text-[#9B8F79]">
                  <ShieldCheck className="w-3.5 h-3.5 text-[#9B8F79]" />
                  <span>
                    Authorized via{' '}
                    {user.two_fa_enabled ? 'Authenticator 2FA' : 'Account Password'}
                  </span>
                </div>
              </div>
            </form>
          ) : (
            <form onSubmit={submitSend} className="divide-y divide-[#33353B]">
              {/* 1. Recipient */}
              <div className="p-5 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold text-[#E2E2EA]">1. Recipient Email or ID</span>
                  <span className="text-xs text-[#3FE397]">Instant internal</span>
                </div>
                <input
                  type="text"
                  required
                  value={sendRecipient}
                  onChange={(e) => setSendRecipient(e.target.value)}
                  placeholder="Enter recipient email or User ID"
                  className="w-full h-10 px-3 text-sm font-mono-tabular text-[#E2E2EA] placeholder:text-[#9B8F79] bg-[#282A30] border border-[#33353B] rounded-lg focus:outline-none focus:border-[#F0B90B]"
                />
              </div>

              {/* 2. Amount */}
              <div className="p-5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-sm font-semibold text-[#E2E2EA]">
                    2. Send Amount
                  </label>
                  <div className="flex items-center gap-1.5">
                    {SEND_PRESETS.map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setSendAmount(String(preset))}
                        className={`px-2 py-1 text-xs font-mono-tabular font-semibold rounded-md border transition-colors ${
                          Number(sendAmount) === preset
                            ? 'border-[#F0B90B] bg-[#F0B90B]/15 text-[#F0B90B]'
                            : 'border-[#33353B] bg-[#282A30] text-[#D3C5AC] hover:text-[#E2E2EA]'
                        }`}
                      >
                        ${preset}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => setSendAmount(String(maxSendable))}
                      className="px-2 py-1 text-xs font-semibold text-[#F0B90B] bg-[#F0B90B]/12 hover:bg-[#F0B90B]/20 rounded-md transition-colors"
                    >
                      Max
                    </button>
                  </div>
                </div>

                <div className="relative flex items-center">
                  <span className="absolute left-3 text-sm font-bold font-mono-tabular text-[#9B8F79] pointer-events-none">
                    $
                  </span>
                  <input
                    type="number"
                    min="0.01"
                    step="0.01"
                    required
                    value={sendAmount}
                    onChange={(e) => setSendAmount(e.target.value)}
                    className="w-full h-11 pl-7 pr-14 text-base font-bold font-mono-tabular text-[#E2E2EA] bg-[#282A30] border border-[#33353B] rounded-lg focus:outline-none focus:border-[#F0B90B]"
                  />
                  <span className="absolute right-3 text-xs font-semibold text-[#9B8F79] pointer-events-none">
                    USDT
                  </span>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#9B8F79]">
                  <span className="font-mono-tabular">Flat fee: ${formatUsd(sendFeeUsd)} USDT</span>
                  {displayCurrency !== 'USD' && parsedSendAmount > 0 && (
                    <span className="font-mono-tabular text-[#D3C5AC] font-medium">
                      ≈ {formatFiatAmount(parsedSendAmount * displayMeta.referenceRatePerUsdt, displayCurrency)} {displayCurrency}
                    </span>
                  )}
                  <span className="font-mono-tabular">Max: ${formatUsd(maxSendable)}</span>
                </div>
              </div>

              {/* 3. Note */}
              <div className="p-5 space-y-2">
                <label className="block text-sm font-semibold text-[#E2E2EA]">
                  3. Reference Note (Optional)
                </label>
                <input
                  type="text"
                  value={sendNote}
                  onChange={(e) => setSendNote(e.target.value)}
                  placeholder="Invoice or desk settlement"
                  className="w-full h-10 px-3 text-sm text-[#E2E2EA] placeholder:text-[#9B8F79] bg-[#282A30] border border-[#33353B] rounded-lg focus:outline-none focus:border-[#F0B90B]"
                />
              </div>

              {/* Action Footer */}
              <div className="p-5 bg-[#1D1F26] space-y-2">
                <button
                  type="submit"
                  disabled={sendBusy}
                  className="w-full h-10 bg-[#F0B90B] hover:bg-[#FFD87F] disabled:opacity-60 text-[#111319] text-sm font-bold rounded-lg transition-colors"
                >
                  {sendBusy ? 'Sending USDT...' : `Send $${formatUsd(parsedSendAmount)} USDT`}
                </button>
                <div className="flex items-center justify-center gap-1.5 text-xs text-[#9B8F79]">
                  <ShieldCheck className="w-3.5 h-3.5 text-[#9B8F79]" />
                  <span>
                    Authorized via{' '}
                    {user.two_fa_enabled ? 'Authenticator 2FA' : 'Account Password'}
                  </span>
                </div>
              </div>
            </form>
          )}
        </section>

        {/* Right 5-Col: Live Settlement Summary + Unified Deposit & Withdrawal Queue */}
        <aside className="lg:col-span-5 space-y-4">
          <div className="border border-[#33353B] rounded-lg bg-[#191B21] p-4 space-y-4">
            <div className="flex items-center justify-between border-b border-[#33353B] pb-3">
              <h2 className="text-sm font-bold text-[#E2E2EA]">Settlement Summary</h2>
              <span className="text-xs font-medium text-[#9B8F79]">
                {activeTab === 'DEPOSIT'
                  ? `${depGateway} Rail`
                  : activeTab === 'WITHDRAW'
                  ? `${wdrGateway} Rail`
                  : 'Internal Instant Transfer'}
              </span>
            </div>

            {activeTab === 'DEPOSIT' ? (
              <div className="space-y-3 text-sm">
                <div className="flex items-center justify-between">
                  <span className="text-[#9B8F79]">Deposit Amount</span>
                  <span className="font-mono-tabular font-medium text-[#E2E2EA]">
                    ${formatUsd(parsedDepAmount)} USDT
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[#9B8F79]">Treasury Fee</span>
                  <span className="font-mono-tabular font-semibold text-[#3FE397]">
                    $0.00 USDT
                  </span>
                </div>
                <div className="pt-3 border-t border-[#33353B] flex items-center justify-between">
                  <span className="font-semibold text-[#E2E2EA]">Net Credit to Main Balance</span>
                  <span className="text-base font-bold font-mono-tabular text-[#3FE397]">
                    +${formatUsd(parsedDepAmount)} USDT
                  </span>
                </div>
              </div>
            ) : activeTab === 'WITHDRAW' ? (
              <div className="space-y-3 text-sm">
                <div className="flex items-center justify-between">
                  <span className="text-[#9B8F79]">Net Payout Sent</span>
                  <span className="font-mono-tabular font-medium text-[#E2E2EA]">
                    ${formatUsd(parsedWdrAmount)} USDT
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[#9B8F79]">Network Fee · Projected Balance</span>
                  <span className="font-mono-tabular font-medium text-[#D3C5AC]">
                    ${formatUsd(withdrawFeeUsd)} · ${formatUsd(projectedBalanceAfterWithdraw)}
                  </span>
                </div>
                <div className="pt-3 border-t border-[#33353B] flex items-center justify-between">
                  <span className="font-semibold text-[#E2E2EA]">Total Deducted</span>
                  <span className="text-base font-bold font-mono-tabular text-[#F6465D]">
                    -${formatUsd(totalWithdrawDebit)} USDT
                  </span>
                </div>
              </div>
            ) : (
              <div className="space-y-3 text-sm">
                <div className="flex items-center justify-between">
                  <span className="text-[#9B8F79]">Recipient Receives</span>
                  <span className="font-mono-tabular font-medium text-[#E2E2EA]">
                    ${formatUsd(parsedSendAmount)} USDT
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[#9B8F79]">Send Fee · Projected Balance</span>
                  <span className="font-mono-tabular font-medium text-[#D3C5AC]">
                    ${formatUsd(sendFeeUsd)} · ${formatUsd(projectedBalanceAfterSend)}
                  </span>
                </div>
                <div className="pt-3 border-t border-[#33353B] flex items-center justify-between">
                  <span className="font-semibold text-[#E2E2EA]">Total Deducted</span>
                  <span className="text-base font-bold font-mono-tabular text-[#F6465D]">
                    -${formatUsd(totalSendDebit)} USDT
                  </span>
                </div>
              </div>
            )}
          </div>

          {/* Unified Deposit & Withdrawal Queue */}
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-[#E2E2EA]">
                Deposit &amp; Withdrawal Queue
              </h2>
              <span className="text-xs text-[#9B8F79] font-mono-tabular">
                {unifiedQueue.length} request{unifiedQueue.length === 1 ? '' : 's'}
              </span>
            </div>

            {/* Mobile Queue Cards (< md) */}
            <div className="md:hidden border border-[#33353B] rounded-lg bg-[#191B21] divide-y divide-[#33353B] overflow-hidden">
              {unifiedQueue.length === 0 ? (
                <div className="py-8 px-4 text-center text-xs text-[#9B8F79]">
                  No deposit or withdrawal requests submitted yet.
                </div>
              ) : (
                unifiedQueue.map((item) => {
                  const isDeposit = item.kind === 'DEPOSIT';
                  const statusColor =
                    item.status === 'APPROVED'
                      ? 'text-[#3FE397]'
                      : item.status === 'REJECTED'
                      ? 'text-[#F6465D]'
                      : 'text-[#F0B90B]';
                  const statusLabel =
                    item.status === 'APPROVED'
                      ? 'Success'
                      : item.status === 'REJECTED'
                      ? 'Rejected'
                      : 'Pending';
                  const amtColor =
                    item.status === 'REJECTED'
                      ? 'text-[#F6465D]'
                      : isDeposit
                      ? 'text-[#3FE397]'
                      : 'text-[#F6465D]';

                  return (
                    <div key={`m-q-${item.id}`} className="px-4 py-3.5 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <GatewayLogo gateway={item.gateway} size="md" showText={false} />
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-[#E2E2EA]">
                            {isDeposit ? 'Deposit' : 'Withdraw'} · {item.gateway}
                          </div>
                          <div className="text-xs font-mono-tabular text-[#9B8F79] truncate mt-0.5">
                            {item.ref}
                          </div>
                          <div className="text-xs font-mono-tabular text-[#9B8F79] mt-0.5">
                            {formatDateTime(item.created_at)} ·{' '}
                            <span className={`font-semibold ${statusColor}`}>{statusLabel}</span>
                          </div>
                        </div>
                      </div>
                      <div className="text-right font-mono-tabular shrink-0">
                        <div className={`text-sm font-bold ${amtColor}`}>
                          {isDeposit
                            ? item.status === 'REJECTED'
                              ? `$${formatUsd(item.amount)}`
                              : `+$${formatUsd(item.amount)}`
                            : `-$${formatUsd(item.amount)}`}
                        </div>
                        {isDeposit && item.screenshot_data ? (
                          <button
                            type="button"
                            onClick={() => setPreviewImage(item.screenshot_data!)}
                            className="inline-flex items-center gap-1 text-xs text-[#F0B90B] font-medium mt-1"
                          >
                            <Eye className="w-3 h-3" />
                            <span>Proof</span>
                          </button>
                        ) : !isDeposit ? (
                          <div className="text-xs text-[#9B8F79] mt-0.5">Fee ${formatUsd(item.fee_usd)}</div>
                        ) : null}
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            <div className="hidden md:block border border-[#33353B] rounded-lg bg-[#191B21] overflow-x-auto max-h-[340px] overflow-y-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#33353B] text-xs font-medium text-[#9B8F79] bg-[#282A30]">
                    <th className="py-3 px-4">Type</th>
                    <th className="py-3 px-4">Channel · Ref</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Amount</th>
                    <th className="py-3 px-4 text-right">Proof</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#33353B] text-sm">
                  {unifiedQueue.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-8 px-4 text-center text-xs text-[#9B8F79]">
                        No deposit or withdrawal requests submitted yet.
                      </td>
                    </tr>
                  ) : (
                    unifiedQueue.map((item) => {
                      const statusColor =
                        item.status === 'APPROVED'
                          ? 'text-[#3FE397]'
                          : item.status === 'REJECTED'
                          ? 'text-[#F6465D]'
                          : 'text-[#F0B90B]';
                      const statusLabel =
                        item.status === 'APPROVED'
                          ? 'Success'
                          : item.status === 'REJECTED'
                          ? 'Rejected'
                          : 'Pending';

                      const isDeposit = item.kind === 'DEPOSIT';
                      const typeColor = isDeposit ? 'text-[#3FE397]' : 'text-[#F6465D]';
                      const amtColor =
                        item.status === 'REJECTED'
                          ? 'text-[#F6465D]'
                          : isDeposit
                          ? 'text-[#3FE397]'
                          : 'text-[#F6465D]';

                      return (
                        <tr key={item.id} className="hover:bg-[#282A30]/70 transition-colors">
                          <td className={`py-3 px-4 font-semibold whitespace-nowrap ${typeColor}`}>
                            {isDeposit ? 'Deposit' : 'Withdraw'}
                          </td>
                          <td className="py-3 px-4">
                            <div className="flex items-center gap-1.5">
                              <GatewayLogo gateway={item.gateway} size="sm" />
                            </div>
                            <div className="font-mono-tabular text-xs text-[#D3C5AC] truncate max-w-[160px] mt-0.5">
                              {item.ref}
                            </div>
                            <div className="font-mono-tabular text-xs text-[#9B8F79]">
                              {formatDateTime(item.created_at)}
                            </div>
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap">
                            <span className={`font-semibold ${statusColor}`}>{statusLabel}</span>
                          </td>
                          <td
                            className={`py-3 px-4 text-right font-mono-tabular whitespace-nowrap ${amtColor}`}
                          >
                            <div className="font-semibold">
                              {isDeposit
                                ? item.status === 'REJECTED'
                                  ? `$${formatUsd(item.amount)}`
                                  : `+$${formatUsd(item.amount)}`
                                : `-$${formatUsd(item.amount)}`}
                            </div>
                            {!isDeposit && (
                              <div className="text-xs text-[#9B8F79]">
                                Fee ${formatUsd(item.fee_usd)}
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            {isDeposit && item.screenshot_data ? (
                              <button
                                type="button"
                                onClick={() => setPreviewImage(item.screenshot_data!)}
                                className="inline-flex items-center gap-1 text-xs text-[#F0B90B] hover:underline font-medium"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                <span>View</span>
                              </button>
                            ) : (
                              <span className="text-[#9B8F79]">—</span>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </aside>
      </div>

      {/* Full-Width Transaction History at Bottom (desktop; mobile uses the Recent Transactions list above) */}
      <div className="hidden lg:block">
        <TransactionHistoryTable ledger={ledger} />
      </div>

      {previewImage && (
        <div
          onClick={() => setPreviewImage(null)}
          className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-[#191B21] border border-[#33353B] rounded-xl max-w-lg w-full p-5 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-[#33353B] pb-3">
              <h3 className="text-sm font-semibold text-[#E2E2EA]">Deposit Screenshot Proof</h3>
              <button
                type="button"
                onClick={() => setPreviewImage(null)}
                className="p-1 text-[#9B8F79] hover:text-[#E2E2EA] rounded-md"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <img
              src={previewImage}
              alt="Deposit proof"
              className="w-full max-h-96 object-contain rounded-lg border border-[#33353B]"
            />
          </div>
        </div>
      )}

      <SecurityConfirmModal
        open={pendingAction !== null}
        title={
          pendingAction === 'DEPOSIT'
            ? 'Authorize Deposit Request'
            : pendingAction === 'WITHDRAW'
            ? 'Authorize Withdrawal Request'
            : 'Authorize Send USDT Transfer'
        }
        description={
          pendingAction === 'DEPOSIT'
            ? `Verify with your ${
                user.two_fa_enabled ? '6-digit Authenticator code' : 'Account Password'
              } to submit $${formatUsd(Number(depAmount) || 0)} USDT via ${depGateway}.`
            : pendingAction === 'WITHDRAW'
            ? `Verify with your ${
                user.two_fa_enabled ? '6-digit Authenticator code' : 'Account Password'
              } to withdraw $${formatUsd(Number(wdrAmount) || 0)} USDT (+ $${formatUsd(withdrawFeeUsd)} fee) via ${wdrGateway}.`
            : `Verify with your ${
                user.two_fa_enabled ? '6-digit Authenticator code' : 'Account Password'
              } to send $${formatUsd(Number(sendAmount) || 0)} USDT (+ $${formatUsd(sendFeeUsd)} fee) to ${sendRecipient}.`
        }
        authenticatorEnabled={Boolean(user.two_fa_enabled)}
        onClose={() => setPendingAction(null)}
        onAuthorize={authorizeAction}
      />
    </div>
  );
};
