import React, { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import {
  AlertTriangle,
  ArrowLeftRight,
  ArrowRight,
  ArrowUp,
  Check,
  CheckCircle2,
  ChevronDown,
  Download,
  Lock,
  Menu,
  Monitor,
  QrCode,
  Search,
  Send,
  ShieldCheck,
  Smartphone,
  TrendingDown,
  TrendingUp,
  X,
  Zap,
} from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { apiFetch, formatUsd, getPriceDecimals } from '../lib/api';
import { COUNTRIES } from '../lib/countries';
import { SUPPORTED_FIAT_CODES } from '../lib/currencies';
import type { MarketPair, PlatformSettings } from '../types';
import { CryptoIcon } from './CryptoIcon';
import { HeroMarketBoard } from './HeroMarketBoard';
import { LegalDocsModal, type LegalDocTab } from './LegalDocsModal';
import { NepefyLogo, NepefyMark } from './NepefyLogo';

interface HomePageProps {
  markets: MarketPair[];
  publicSettings: PlatformSettings | null;
  onOpenAuth: (mode: 'LOGIN' | 'SIGNUP') => void;
}

type MarketFilter = 'ALL' | 'GAINERS' | 'VOLUME';

const HERO_WORKSTATION_IMG = '/src/assets/images/crypto_global_desk_hero_1795978558377.jpg';
const MOBILE_APP_SHOWCASE_IMG = '/src/assets/images/crypto_mobile_app_mockup_1795978557531.jpg';

const STAKING_PLANS = [
  { id: '6M', months: 6, apr: 18, label: '6 Months' },
  { id: '12M', months: 12, apr: 20, label: '12 Months' },
  { id: '24M', months: 24, apr: 22, label: '24 Months' },
  { id: '36M', months: 36, apr: 25, label: '36 Months' },
] as const;

const TICKER_FALLBACK: MarketPair[] = [
  {
    symbol: 'BTC/USDT',
    base_asset: 'BTC',
    name: 'Bitcoin',
    current_price: 60441.72,
    bid: 60411.5,
    ask: 60471.94,
    spread_bps: 10,
    target_price: null,
    volatility_pct: 0.6,
    auto_drift: 1,
    change_24h_pct: 1.85,
    high_24h: 61000,
    low_24h: 58237,
    turnover_24h: 887_410_000,
    updated_at: new Date().toISOString(),
    history: [],
  },
  {
    symbol: 'ETH/USDT',
    base_asset: 'ETH',
    name: 'Ethereum',
    current_price: 1669.89,
    bid: 1669.05,
    ask: 1670.72,
    spread_bps: 10,
    target_price: null,
    volatility_pct: 0.65,
    auto_drift: 1,
    change_24h_pct: 1.5,
    high_24h: 1702,
    low_24h: 1618,
    turnover_24h: 412_800_000,
    updated_at: new Date().toISOString(),
    history: [],
  },
  {
    symbol: 'BNB/USDT',
    base_asset: 'BNB',
    name: 'BNB Chain',
    current_price: 558.65,
    bid: 558.37,
    ask: 558.93,
    spread_bps: 10,
    target_price: null,
    volatility_pct: 0.55,
    auto_drift: 1,
    change_24h_pct: 1.39,
    high_24h: 566.4,
    low_24h: 547.2,
    turnover_24h: 146_300_000,
    updated_at: new Date().toISOString(),
    history: [],
  },
  {
    symbol: 'SOL/USDT',
    base_asset: 'SOL',
    name: 'Solana',
    current_price: 72.28,
    bid: 72.23,
    ask: 72.32,
    spread_bps: 12,
    target_price: null,
    volatility_pct: 0.85,
    auto_drift: 1,
    change_24h_pct: 2.6,
    high_24h: 74.1,
    low_24h: 69.8,
    turnover_24h: 198_500_000,
    updated_at: new Date().toISOString(),
    history: [],
  },
  {
    symbol: 'XRP/USDT',
    base_asset: 'XRP',
    name: 'Ripple',
    current_price: 0.9475,
    bid: 0.9468,
    ask: 0.9482,
    spread_bps: 14,
    target_price: null,
    volatility_pct: 0.75,
    auto_drift: 1,
    change_24h_pct: 1.07,
    high_24h: 0.968,
    low_24h: 0.921,
    turnover_24h: 92_140_000,
    updated_at: new Date().toISOString(),
    history: [],
  },
];

const formatCompactTurnover = (value: number | undefined): string => {
  const num = Number(value || 0);
  if (num >= 1_000_000_000) return `$${(num / 1_000_000_000).toFixed(2)}B`;
  if (num >= 1_000_000) return `$${(num / 1_000_000).toFixed(2)}M`;
  if (num >= 1_000) return `$${(num / 1_000).toFixed(1)}K`;
  return `$${formatUsd(num)}`;
};

export const HomePage: React.FC<HomePageProps> = ({
  markets,
  publicSettings,
  onOpenAuth,
}) => {
  const [boardSymbol, setBoardSymbol] = useState<string>('BTC/USDT');
  const [marketFilter, setMarketFilter] = useState<MarketFilter>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [showAllPairs, setShowAllPairs] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [openFaqIdx, setOpenFaqIdx] = useState<number | null>(0);
  const [scrolled, setScrolled] = useState(false);

  const [convertUsdt, setConvertUsdt] = useState<string>('1000');
  const [convertSymbol, setConvertSymbol] = useState<string>('BTC/USDT');
  const [stakeAmount, setStakeAmount] = useState<string>('5000');
  const [stakePlanId, setStakePlanId] = useState<(typeof STAKING_PLANS)[number]['id']>('36M');

  const [legalOpen, setLegalOpen] = useState(false);
  const [legalTab, setLegalTab] = useState<LegalDocTab>('TERMS');

  const [deskImgFailed, setDeskImgFailed] = useState(false);
  const [mobileImgFailed, setMobileImgFailed] = useState(false);

  const [contactForm, setContactForm] = useState({
    firstName: '',
    lastName: '',
    email: '',
    message: '',
  });
  const [contactSent, setContactSent] = useState(false);
  const [contactRefId, setContactRefId] = useState<string | null>(null);
  const [contactSubmitting, setContactSubmitting] = useState(false);
  const [contactError, setContactError] = useState<string | null>(null);

  const handleContactSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (contactSubmitting) return;
    setContactError(null);

    const payload = {
      firstName: contactForm.firstName.trim(),
      lastName: contactForm.lastName.trim(),
      email: contactForm.email.trim(),
      message: contactForm.message.trim(),
    };

    if (!payload.firstName || !payload.lastName || !payload.email || payload.message.length < 5) {
      setContactError('Please complete all fields with a message of at least 5 characters.');
      return;
    }

    setContactSubmitting(true);
    try {
      const res = await apiFetch<{ inquiry?: { id: string } }>('/api/public/contact', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setContactRefId(res?.inquiry?.id || null);
      setContactSent(true);
      setContactForm({ firstName: '', lastName: '', email: '', message: '' });
    } catch (err: any) {
      setContactError(err?.message || 'Unable to submit inquiry right now. Please try again.');
    } finally {
      setContactSubmitting(false);
    }
  };

  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [downloadModalOpen, setDownloadModalOpen] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [installFeedback, setInstallFeedback] = useState<string | null>(null);

  const apkAvailable = Boolean(publicSettings?.androidApkAvailable);
  const apkVersion = publicSettings?.androidApkVersion || '2.4.0';

  useEffect(() => {
    const onScroll = () => {
      setScrolled(window.scrollY > 24);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('download') === 'apk') {
      setDownloadModalOpen(true);
    }
    const targetUrl = apkAvailable
      ? `${window.location.origin}/downloads/nepefy.apk`
      : `${window.location.origin}/?download=apk`;
    QRCode.toDataURL(targetUrl, {
      width: 220,
      margin: 1,
      color: { dark: '#080C15', light: '#ffffff' },
    })
      .then(setQrDataUrl)
      .catch(() => {});
  }, [apkAvailable]);

  const tickerPairs = useMemo(() => {
    return TICKER_FALLBACK.map((fallback) => {
      return markets.find((m) => m.symbol === fallback.symbol) || fallback;
    });
  }, [markets]);

  const activeConvertPair = useMemo(() => {
    return (
      markets.find((m) => m.symbol === convertSymbol) ||
      tickerPairs[0]
    );
  }, [markets, tickerPairs, convertSymbol]);

  const estimatedBaseOutput = useMemo(() => {
    const usdt = Number(convertUsdt);
    const price = Number(activeConvertPair.current_price || 0);
    if (!Number.isFinite(usdt) || usdt <= 0 || price <= 0) return 0;
    return usdt / price;
  }, [convertUsdt, activeConvertPair.current_price]);

  const selectedPlan = useMemo(
    () => STAKING_PLANS.find((p) => p.id === stakePlanId) || STAKING_PLANS[3],
    [stakePlanId]
  );

  const stakingPreview = useMemo(() => {
    const principal = Math.max(0, Number(stakeAmount) || 0);
    const monthlyPayout = (principal * (selectedPlan.apr / 100)) / 12;
    const totalYield = monthlyPayout * selectedPlan.months;
    return {
      monthlyPayout,
      totalYield,
      totalReturn: principal + totalYield,
    };
  }, [stakeAmount, selectedPlan]);

  const filteredMarkets = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    let list = markets.filter((pair) => {
      if (!q) return true;
      return (
        pair.symbol.toLowerCase().includes(q) ||
        pair.base_asset.toLowerCase().includes(q) ||
        pair.name.toLowerCase().includes(q)
      );
    });

    if (marketFilter === 'GAINERS') {
      list = [...list].sort((a, b) => Number(b.change_24h_pct || 0) - Number(a.change_24h_pct || 0));
    } else if (marketFilter === 'VOLUME') {
      list = [...list].sort((a, b) => Number(b.turnover_24h || 0) - Number(a.turnover_24h || 0));
    }

    return showAllPairs ? list : list.slice(0, 8);
  }, [markets, marketFilter, searchQuery, showAllPairs]);

  const openLegal = (tab: LegalDocTab) => {
    setLegalTab(tab);
    setLegalOpen(true);
  };

  const handleInstantAppInstall = async () => {
    setInstallFeedback(null);
    if (isInstallable) {
      const ok = await install();
      if (ok) {
        setInstallFeedback('Nepefy mobile app installed onto your device.');
        return;
      }
    }
    setDownloadModalOpen(true);
  };

  const navItems = [
    { href: '#markets', label: 'Markets' },
    { href: '#products', label: 'Products' },
    { href: '#earn', label: 'Earn' },
    { href: '#security', label: 'Security' },
    { href: '#mobile', label: 'Mobile' },
    { href: '#faq', label: 'FAQ' },
  ];

  const faqItems = [
    {
      q: '1. How does Nepefy dual-wallet custody separate trading capital and yield?',
      a: 'Your Main Balance stores active liquid USDT for Spot orders, 5x positions, P2P trades, and withdrawals. Automated Staking profits, Coin Presale refunds, Quarterly Jackpot prizes, and referral commissions settle separately into your Claimable Wallet for one-click sweep to Main.',
    },
    {
      q: '2. Which local fiat currencies are supported in P2P Escrow?',
      a: `Nepefy P2P Market supports ${SUPPORTED_FIAT_CODES.length} fiat currencies across ${COUNTRIES.length} countries with locked USDT escrow, 15-minute payment countdowns, proof uploads, and administrator dispute resolution.`,
    },
    {
      q: '3. How are Fixed-APR Staking Vault rewards calculated and paid?',
      a: 'Select 6M (18% APR), 12M (20% APR), 24M (22% APR), or 36M (25% APR) staking vaults. Rewards settle automatically every 30 days into your Claimable Wallet while principal returns cleanly upon vault completion.',
    },
    {
      q: '4. What makes Coin Presale lots principal-safe?',
      a: 'During monthly Coin Presale lot offerings, non-winning lots receive a full principal return automatically so participants never lose base USDT allocation on unallocated draws.',
    },
    {
      q: '5. What security controls protect withdrawals and account access?',
      a: 'Accounts are safeguarded by email OTP verification, strong password requirements, RFC 6238 TOTP 6-digit Authenticator 2FA on payouts and payment method edits, device session management, and 4-step document KYC.',
    },
  ];

  return (
    <div id="top" className="min-h-screen bg-[#070B14] text-slate-100 flex flex-col relative overflow-x-hidden">
      {/* Live Market Ticker Strip */}
      <div className="bg-[#050810] border-b border-white/[0.07]">
        <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 h-9 flex items-center justify-between gap-4 text-[11px] sm:text-xs">
          <div className="flex items-center gap-3 overflow-x-auto no-scrollbar min-w-0">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#10182B] border border-blue-500/30 text-[10px] font-semibold tracking-wider text-blue-400 shrink-0">
              <span className="w-1.5 h-1.5 rounded-full bg-blue-400" aria-hidden="true" />
              <span>LIVE</span>
            </span>

            <div className="flex items-center divide-x divide-white/10 min-w-0">
              {tickerPairs.map((pair, idx) => {
                const dec = getPriceDecimals(pair.current_price);
                const chg = Number(pair.change_24h_pct || 0);
                const up = chg >= 0;
                return (
                  <button
                    key={pair.symbol}
                    type="button"
                    onClick={() => setBoardSymbol(pair.symbol)}
                    className={`inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 hover:text-white transition-colors cursor-pointer ${
                      idx === 0 ? 'pr-3' : 'px-3'
                    }`}
                  >
                    {idx > 0 && <CryptoIcon symbol={pair.symbol} size="xs" />}
                    {idx > 0 && <span className="font-semibold text-slate-300">{pair.base_asset}</span>}
                    <span className="font-mono-tabular font-medium text-slate-100">
                      ${formatUsd(pair.current_price, dec)}
                    </span>
                    <span
                      className={`font-mono-tabular font-semibold ${
                        up ? 'text-emerald-400' : 'text-rose-400'
                      }`}
                    >
                      {up ? '+' : ''}
                      {chg.toFixed(2)}%
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="hidden xl:flex items-center gap-5 shrink-0 text-[11px] text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
              <span>Escrow protected</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Zap className="w-3.5 h-3.5 text-blue-400" />
              <span>24/7 settlement</span>
            </span>
          </div>
        </div>
      </div>

      {/* Main Sticky Navigation Header */}
      <header
        className={`sticky top-0 z-40 transition-colors duration-200 border-b ${
          scrolled
            ? 'bg-[#070B14]/95 backdrop-blur-md border-white/10'
            : 'bg-[#070B14]/90 backdrop-blur-sm border-white/[0.06]'
        }`}
      >
        <div className="max-w-[1360px] mx-auto h-16 px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-8">
          <a
            href="#top"
            className="inline-flex items-center whitespace-nowrap shrink-0 rounded focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-blue-500"
            aria-label="Nepefy Home"
          >
            <NepefyLogo size="sm" showTagline={false} darkMode accentVariant="blue" />
          </a>

          <nav
            aria-label="Primary navigation"
            className="hidden lg:flex items-center gap-7 text-sm font-medium text-slate-300"
          >
            {navItems.map((item) => (
              <a
                key={item.href}
                href={item.href}
                className="hover:text-white transition-colors whitespace-nowrap shrink-0"
              >
                {item.label}
              </a>
            ))}
          </nav>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => onOpenAuth('LOGIN')}
              className="hidden sm:inline-flex px-4 py-2 text-xs sm:text-sm font-medium text-slate-200 hover:text-white bg-[#0D131F] hover:bg-[#151D2F] border border-white/10 rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Log in
            </button>
            <button
              type="button"
              onClick={() => onOpenAuth('SIGNUP')}
              className="px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-[#2563EB] hover:bg-[#3B82F6] rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer shadow-[0_4px_18px_rgba(37,99,235,0.35)]"
            >
              Create account
            </button>
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
              aria-expanded={mobileMenuOpen}
              className="lg:hidden min-w-[42px] min-h-[42px] flex items-center justify-center rounded-xl border border-white/10 bg-[#0D131F] text-slate-100 hover:border-blue-500/60 cursor-pointer"
            >
              {mobileMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {/* Mobile Drawer */}
        {mobileMenuOpen && (
          <div className="lg:hidden border-t border-white/10 bg-[#0B101B] px-4 py-4 space-y-2">
            <div className="space-y-1">
              {navItems.map((item) => (
                <a
                  key={item.href}
                  href={item.href}
                  onClick={() => setMobileMenuOpen(false)}
                  className="block px-3 py-2.5 text-sm font-medium text-slate-200 hover:bg-white/[0.05] rounded-lg"
                >
                  {item.label}
                </a>
              ))}
            </div>
            <div className="pt-3 border-t border-white/10 grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onOpenAuth('LOGIN');
                }}
                className="min-h-[44px] px-4 py-2 text-xs font-semibold text-slate-100 bg-[#111827] border border-white/10 rounded-xl text-center cursor-pointer"
              >
                Log in
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onOpenAuth('SIGNUP');
                }}
                className="min-h-[44px] px-4 py-2 text-xs font-semibold text-white bg-[#2563EB] rounded-xl text-center cursor-pointer"
              >
                Create account
              </button>
            </div>
          </div>
        )}
      </header>

      {publicSettings?.maintenanceMode && (
        <div className="border-b border-blue-500/30 bg-blue-500/10 px-4 sm:px-6 py-2.5">
          <div className="max-w-[1360px] mx-auto flex items-center gap-2.5 text-xs text-blue-300">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>
              <strong className="font-semibold">Maintenance Notice:</strong>{' '}
              <span className="text-slate-100">{publicSettings.maintenanceMessage}</span>
            </span>
          </div>
        </div>
      )}

      <main className="flex-1">
        {/* SECTION 1: Hero Split */}
        <section
          className="relative border-b border-white/[0.08]"
          style={{
            background:
              'radial-gradient(ellipse 68% 60% at 14% 28%, rgba(37, 99, 235, 0.14), transparent 72%), radial-gradient(ellipse 50% 45% at 85% 22%, rgba(99, 102, 241, 0.08), transparent 70%), #070B14',
          }}
        >
          <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 pt-10 pb-14 lg:pt-16 lg:pb-20">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
              {/* Left 6 Cols */}
              <div className="lg:col-span-6 space-y-6">
                <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[#0D1322] border border-white/10 text-xs font-medium text-slate-300">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#6366F1]" aria-hidden="true" />
                  <span>Spot · P2P · Earn — one account, one ledger</span>
                </div>

                <h1 className="text-[40px] sm:text-[52px] lg:text-[58px] font-bold tracking-tight leading-[1.06] text-balance max-w-xl">
                  <span className="block text-white">Trade the market.</span>
                  <span className="block text-[#2962FF] sm:bg-gradient-to-r sm:from-[#2962FF] sm:to-[#4F46E5] sm:bg-clip-text sm:text-transparent">
                    Earn while it moves.
                  </span>
                </h1>

                <p className="text-sm sm:text-base lg:text-[17px] text-slate-400 leading-relaxed max-w-xl">
                  Deep spot order books, escrow-protected P2P in {SUPPORTED_FIAT_CODES.length} fiat currencies
                  and fixed-term staking vaults up to 25% APR. Engineered on a single auditable ledger, live 24/7.
                </p>

                <div className="flex flex-wrap items-center gap-3.5 pt-1">
                  <button
                    type="button"
                    onClick={() => onOpenAuth('SIGNUP')}
                    className="min-h-[46px] px-6 py-3 text-sm font-semibold text-white bg-[#2563EB] hover:bg-[#3B82F6] rounded-xl transition-colors inline-flex items-center gap-2 whitespace-nowrap cursor-pointer shadow-[0_8px_24px_rgba(37,99,235,0.35)]"
                  >
                    <span>Create free account</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>

                  <a
                    href="#markets"
                    className="min-h-[46px] px-5 py-3 text-sm font-semibold text-slate-100 bg-[#0D131F] hover:bg-[#151E30] border border-white/10 rounded-xl inline-flex items-center gap-2 whitespace-nowrap transition-colors"
                  >
                    <span>Explore markets</span>
                  </a>
                </div>

                <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-slate-400 pt-1">
                  <span className="inline-flex items-center gap-1.5">
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                    <span>No deposit fees</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                    <span>Email OTP + TOTP 2FA</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                    <span>Withdrawals 24/7</span>
                  </span>
                </div>

                {/* 4-Column Hairline KPI Card */}
                <div className="pt-2 max-w-xl">
                  <div className="rounded-xl border border-white/10 bg-[#0B101B]/90 grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-white/10">
                    <div className="px-4 py-3.5">
                      <div className="text-[10px] font-semibold tracking-wider text-slate-400 uppercase">PAIRS</div>
                      <div className="text-lg font-bold font-mono-tabular text-white mt-0.5">
                        {markets.length || 30}+
                      </div>
                    </div>
                    <div className="px-4 py-3.5">
                      <div className="text-[10px] font-semibold tracking-wider text-slate-400 uppercase">FIAT P2P</div>
                      <div className="text-lg font-bold font-mono-tabular text-white mt-0.5">
                        {SUPPORTED_FIAT_CODES.length}
                      </div>
                    </div>
                    <div className="px-4 py-3.5">
                      <div className="text-[10px] font-semibold tracking-wider text-slate-400 uppercase">MAX APR</div>
                      <div className="text-lg font-bold font-mono-tabular text-white mt-0.5">25%</div>
                    </div>
                    <div className="px-4 py-3.5">
                      <div className="text-[10px] font-semibold tracking-wider text-slate-400 uppercase">SUPPORT</div>
                      <div className="text-lg font-bold font-mono-tabular text-white mt-0.5">24/7</div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Right 6 Cols: Live Market Board */}
              <div className="lg:col-span-6">
                <HeroMarketBoard
                  markets={markets}
                  selectedSymbol={boardSymbol}
                  onSelectSymbol={setBoardSymbol}
                  onTradeClick={() => onOpenAuth('LOGIN')}
                />
              </div>
            </div>
          </div>
        </section>

        {/* SECTION 2: Live Markets Orderboard + Instant Spot Estimator */}
        <section id="markets" className="scroll-mt-20 py-14 lg:py-20 bg-[#070B14] border-b border-white/[0.08]">
          <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 space-y-6">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
              <div>
                <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">
                  Live Digital Asset Markets
                </h2>
                <p className="mt-1.5 text-sm text-slate-400">
                  Streaming WebSocket price feeds, 24-hour range telemetry, and instant execution access.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <div className="flex items-center gap-1 p-1 bg-[#0D131F] border border-white/10 rounded-xl">
                  {(
                    [
                      { key: 'ALL', label: 'All Assets' },
                      { key: 'GAINERS', label: 'Top Gainers' },
                      { key: 'VOLUME', label: 'Highest Volume' },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.key}
                      type="button"
                      onClick={() => setMarketFilter(tab.key)}
                      className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                        marketFilter === tab.key
                          ? 'bg-[#2563EB] text-white'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                <div className="relative flex-1 sm:flex-initial">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Filter symbol..."
                    aria-label="Filter cryptocurrency markets"
                    className="h-9 w-full sm:w-48 pl-9 pr-3 text-xs bg-[#0D131F] text-white placeholder-slate-500 border border-white/10 rounded-xl focus:outline-none focus:border-blue-500"
                  />
                </div>
              </div>
            </div>

            {/* Spot Conversion Estimator Strip */}
            <div className="rounded-2xl border border-white/10 bg-[#0D131F] p-4 sm:p-5 grid grid-cols-1 lg:grid-cols-12 gap-4 items-center">
              <div className="lg:col-span-3 flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-blue-500/10 border border-blue-500/20 flex items-center justify-center shrink-0">
                  <ArrowLeftRight className="w-4 h-4 text-blue-400" />
                </div>
                <div>
                  <div className="text-sm font-semibold text-white">Instant Spot Estimator</div>
                  <div className="text-xs text-slate-400">Live USDT quote preview</div>
                </div>
              </div>

              <div className="lg:col-span-6 grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="flex items-center justify-between gap-2 px-3.5 py-2 rounded-xl bg-[#080C15] border border-white/10">
                  <input
                    type="number"
                    min="1"
                    step="any"
                    value={convertUsdt}
                    onChange={(e) => setConvertUsdt(e.target.value)}
                    aria-label="USDT amount to estimate"
                    className="w-full bg-transparent text-sm font-bold font-mono-tabular text-white focus:outline-none"
                  />
                  <span className="text-xs font-semibold text-slate-300 shrink-0">USDT</span>
                </div>

                <div className="flex items-center justify-between gap-2 px-3.5 py-2 rounded-xl bg-[#080C15] border border-white/10">
                  <span className="text-sm font-bold font-mono-tabular text-emerald-400 truncate">
                    {estimatedBaseOutput > 0
                      ? estimatedBaseOutput.toFixed(estimatedBaseOutput >= 1 ? 4 : 6)
                      : '0.0000'}
                  </span>
                  <select
                    value={activeConvertPair.symbol}
                    onChange={(e) => setConvertSymbol(e.target.value)}
                    aria-label="Select cryptocurrency for quote"
                    className="bg-[#12192B] border border-white/10 rounded-lg px-2.5 py-1 text-xs font-semibold text-white focus:outline-none focus:border-blue-500 cursor-pointer"
                  >
                    {(markets.length > 0 ? markets : tickerPairs).map((m) => (
                      <option key={m.symbol} value={m.symbol}>
                        {m.base_asset}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="lg:col-span-3 flex items-center justify-end">
                <button
                  type="button"
                  onClick={() => onOpenAuth('SIGNUP')}
                  className="w-full lg:w-auto min-h-[40px] px-5 py-2 text-xs font-semibold text-white bg-[#2563EB] hover:bg-[#3B82F6] rounded-xl transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer"
                >
                  <span>Buy {activeConvertPair.base_asset}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <div className="rounded-2xl border border-white/10 bg-[#0D131F] overflow-hidden">
              {/* Desktop Table */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-white/10 bg-[#0A0F1A] text-xs font-semibold text-slate-400">
                      <th className="py-3.5 px-5">Asset</th>
                      <th className="py-3.5 px-4 text-right">Last Price</th>
                      <th className="py-3.5 px-4 text-right">24h Change</th>
                      <th className="py-3.5 px-4 text-right">24h High / Low</th>
                      <th className="py-3.5 px-4 text-right">24h Turnover</th>
                      <th className="py-3.5 px-5 text-right">Execution</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.06] text-sm">
                    {filteredMarkets.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-12 text-center text-sm text-slate-400">
                          {markets.length === 0
                            ? 'Connecting to live market stream...'
                            : `No markets match "${searchQuery}".`}
                        </td>
                      </tr>
                    ) : (
                      filteredMarkets.map((pair) => {
                        const dec = getPriceDecimals(pair.current_price);
                        const chg = Number(pair.change_24h_pct || 0);
                        const isUp = chg >= 0;
                        return (
                          <tr key={pair.symbol} className="hover:bg-white/[0.025] transition-colors">
                            <td className="py-3.5 px-5">
                              <div className="flex items-center gap-3">
                                <CryptoIcon symbol={pair.symbol} size="md" />
                                <div>
                                  <div className="font-semibold text-white whitespace-nowrap">
                                    {pair.name}{' '}
                                    <span className="text-xs font-normal text-slate-400">
                                      {pair.base_asset}
                                    </span>
                                  </div>
                                  <div className="text-xs text-slate-400">{pair.symbol}</div>
                                </div>
                              </div>
                            </td>
                            <td className="py-3.5 px-4 text-right font-mono-tabular font-semibold text-white whitespace-nowrap">
                              ${formatUsd(pair.current_price, dec)}
                            </td>
                            <td className="py-3.5 px-4 text-right whitespace-nowrap">
                              <span
                                className={`inline-flex items-center justify-end gap-1 font-mono-tabular text-xs font-semibold ${
                                  isUp ? 'text-emerald-400' : 'text-rose-400'
                                }`}
                              >
                                {isUp ? (
                                  <TrendingUp className="w-3.5 h-3.5" />
                                ) : (
                                  <TrendingDown className="w-3.5 h-3.5" />
                                )}
                                <span>
                                  {isUp ? '+' : ''}
                                  {chg.toFixed(2)}%
                                </span>
                              </span>
                            </td>
                            <td className="py-3.5 px-4 text-right font-mono-tabular text-xs text-slate-300 whitespace-nowrap">
                              ${formatUsd(pair.high_24h || pair.current_price, dec)} / $
                              {formatUsd(pair.low_24h || pair.current_price, dec)}
                            </td>
                            <td className="py-3.5 px-4 text-right font-mono-tabular text-xs text-slate-400 whitespace-nowrap">
                              {formatCompactTurnover(pair.turnover_24h)}
                            </td>
                            <td className="py-3.5 px-5 text-right whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() => onOpenAuth('LOGIN')}
                                className="px-3.5 py-1.5 text-xs font-semibold text-slate-100 hover:text-white bg-[#151D2F] hover:bg-[#2563EB] border border-white/10 hover:border-[#2563EB] rounded-lg transition-colors cursor-pointer"
                              >
                                Trade
                              </button>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>

              {/* Mobile Stacked Market List (<md) */}
              <div className="md:hidden divide-y divide-white/[0.06]">
                {filteredMarkets.length === 0 ? (
                  <div className="py-10 text-center text-sm text-slate-400">
                    {markets.length === 0
                      ? 'Connecting to live market stream...'
                      : `No markets match "${searchQuery}".`}
                  </div>
                ) : (
                  filteredMarkets.map((pair) => {
                    const dec = getPriceDecimals(pair.current_price);
                    const chg = Number(pair.change_24h_pct || 0);
                    const isUp = chg >= 0;
                    return (
                      <div key={pair.symbol} className="p-4 flex items-center justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <CryptoIcon symbol={pair.symbol} size="md" />
                          <div className="min-w-0">
                            <div className="font-semibold text-white text-sm truncate">
                              {pair.symbol}
                            </div>
                            <div className="text-xs text-slate-400 truncate">
                              {pair.name} · {formatCompactTurnover(pair.turnover_24h)}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-3 shrink-0">
                          <div className="text-right">
                            <div className="font-mono-tabular text-sm font-semibold text-white">
                              ${formatUsd(pair.current_price, dec)}
                            </div>
                            <div
                              className={`font-mono-tabular text-xs font-semibold ${
                                isUp ? 'text-emerald-400' : 'text-rose-400'
                              }`}
                            >
                              {isUp ? '+' : ''}
                              {chg.toFixed(2)}%
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => onOpenAuth('LOGIN')}
                            className="px-3 py-1.5 text-xs font-semibold text-white bg-[#2563EB] rounded-lg cursor-pointer"
                          >
                            Trade
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              {markets.length > 8 && !searchQuery.trim() && (
                <div className="px-5 py-3.5 border-t border-white/10 bg-[#0A0F1A] flex items-center justify-between text-xs text-slate-400">
                  <span className="font-mono-tabular">
                    Showing {filteredMarkets.length} of {markets.length} active pairs
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowAllPairs((v) => !v)}
                    className="font-semibold text-blue-400 hover:text-blue-300 transition-colors cursor-pointer"
                  >
                    {showAllPairs ? 'Show Top 8 Pairs' : `View All ${markets.length} Pairs`}
                  </button>
                </div>
              )}
            </div>
          </div>
        </section>

        {/* SECTION 3: Architectural Product Ecosystem */}
        <section id="products" className="scroll-mt-20 py-14 lg:py-20 border-b border-white/[0.08] bg-[#0A0E19]">
          <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
              <div className="max-w-2xl">
                <h2 className="text-2xl sm:text-4xl font-bold tracking-tight text-white leading-tight text-balance">
                  One Financial Architecture for Trading, P2P &amp; Passive Yield
                </h2>
                <p className="mt-2.5 text-sm text-slate-400 leading-relaxed">
                  Every module shares an auditable dual-wallet ledger separating active spot margin from earned rewards.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onOpenAuth('SIGNUP')}
                className="min-h-[44px] px-5 py-2.5 text-sm font-semibold text-white bg-[#2563EB] hover:bg-[#3B82F6] rounded-xl transition-colors inline-flex items-center gap-2 whitespace-nowrap self-start md:self-auto cursor-pointer"
              >
                <span>Open Account</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>

            {/* Tier 1: Asymmetric 7 / 5 Visual Showcase + Dual-Wallet Explanation */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
              <div className="lg:col-span-7 rounded-2xl border border-white/10 bg-[#0D131F] overflow-hidden flex flex-col">
                <div className="relative h-64 sm:h-80 lg:flex-1 bg-[#070B14] overflow-hidden">
                  {!deskImgFailed ? (
                    <img
                      src={HERO_WORKSTATION_IMG}
                      alt="Nepefy institutional spot and market depth workstation"
                      referrerPolicy="no-referrer"
                      onError={() => setDeskImgFailed(true)}
                      className="w-full h-full object-cover block"
                    />
                  ) : (
                    <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-[#0D131F] to-[#070B14] p-6 text-center">
                      <Monitor className="w-12 h-12 text-blue-400 mb-3" />
                      <div className="text-sm font-semibold text-white">Spot &amp; Margin Execution Workstation</div>
                    </div>
                  )}
                  <div
                    aria-hidden="true"
                    className="absolute inset-0 bg-gradient-to-t from-[#0D131F] via-[#0D131F]/35 to-transparent"
                  />
                </div>
                <div className="p-6 space-y-2">
                  <div className="text-xs font-medium text-blue-400">
                    Spot Markets · Orderbook Depth · 5x Isolated Positions
                  </div>
                  <h3 className="text-xl font-bold text-white">
                    Institutional Spot &amp; P2P Execution Desk
                  </h3>
                  <p className="text-sm text-slate-400 leading-relaxed">
                    Multi-interval candlestick charts, real-time orderbook liquidity, Take-Profit / Stop-Loss
                    risk controls, and integrated P2P fiat escrow across {COUNTRIES.length} countries.
                  </p>
                </div>
              </div>

              <div className="lg:col-span-5 rounded-2xl border border-white/10 bg-[#0D131F] p-6 sm:p-8 flex flex-col justify-between gap-6">
                <div className="space-y-4">
                  <div className="text-xs font-medium text-blue-400">Dual-Wallet Custody</div>
                  <h3 className="text-2xl font-bold text-white leading-snug">
                    Clean Separation Between Capital &amp; Yield
                  </h3>
                  <p className="text-sm text-slate-400 leading-relaxed">
                    Main Balance holds active USDT for spot execution, P2P offers, and withdrawals.
                    Earned yields never commingle blindly—every staking payout, presale refund, and
                    jackpot prize lands in your Claimable Wallet first.
                  </p>
                </div>

                <div className="divide-y divide-white/[0.08] border-t border-white/[0.08] text-sm">
                  <div className="py-3.5 flex items-center justify-between gap-4">
                    <span className="text-slate-100 font-medium">01. Main USDT Balance</span>
                    <span className="text-xs text-slate-400">Spot, P2P &amp; Payouts</span>
                  </div>
                  <div className="py-3.5 flex items-center justify-between gap-4">
                    <span className="text-slate-100 font-medium">02. Claimable Wallet</span>
                    <span className="text-xs text-emerald-400">Instant Sweep to Main</span>
                  </div>
                  <div className="py-3.5 flex items-center justify-between gap-4">
                    <span className="text-slate-100 font-medium">03. Escrow &amp; Withdrawal Hold</span>
                    <span className="text-xs text-blue-400">Isolated Protection</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Tier 2: Hairline Divided 3-Column Product Pillars */}
            <div className="rounded-2xl border border-white/10 bg-[#0D131F] grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-white/[0.08]">
              <div className="p-6 space-y-2.5">
                <div className="text-xs font-mono-tabular font-semibold text-blue-400">01. Spot &amp; 5x Margin</div>
                <h3 className="text-base font-bold text-white">Sub-Second Execution Desk</h3>
                <p className="text-sm text-slate-400 leading-relaxed">
                  Place limit or market orders across {markets.length || 30}+ live pairs with isolated 5x
                  position sizing and automatic TP/SL protection.
                </p>
              </div>
              <div className="p-6 space-y-2.5">
                <div className="text-xs font-mono-tabular font-semibold text-blue-400">02. Coin Presale &amp; Jackpot</div>
                <h3 className="text-base font-bold text-white">Principal-Safe Lot Offerings</h3>
                <p className="text-sm text-slate-400 leading-relaxed">
                  Join monthly Coin Presale token lots with full principal protection on unallocated draws,
                  plus transparent Quarterly Jackpots.
                </p>
              </div>
              <div className="p-6 space-y-2.5">
                <div className="text-xs font-mono-tabular font-semibold text-blue-400">03. P2P &amp; Partner Rewards</div>
                <h3 className="text-base font-bold text-white">Global Escrow &amp; 15 USDT Bonus</h3>
                <p className="text-sm text-slate-400 leading-relaxed">
                  Buy or sell USDT in {SUPPORTED_FIAT_CODES.length} fiat currencies with 15-minute dispute-backed
                  escrow and instant referral rewards.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* SECTION 4: Earn & Fixed-APR Staking Vaults */}
        <section id="earn" className="scroll-mt-20 py-14 lg:py-20 border-b border-white/[0.08] bg-[#070B14]">
          <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8">
            <div className="rounded-2xl border border-white/10 bg-[#0D131F] p-6 sm:p-8 lg:p-10 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
              <div className="lg:col-span-6 space-y-5">
                <div className="text-xs font-medium text-blue-400">Fixed-APR Staking Vaults</div>
                <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-white leading-tight">
                  Predictable 18% – 25% APR Paid Every 30 Days
                </h2>
                <p className="text-sm text-slate-400 leading-relaxed">
                  Lock idle USDT in fixed-term vaults backed by automated 30-day cycles. Earned yield credits
                  directly to your Claimable Wallet while full principal unlocks at term completion.
                </p>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-1">
                  {STAKING_PLANS.map((plan) => {
                    const active = plan.id === stakePlanId;
                    return (
                      <button
                        key={plan.id}
                        type="button"
                        onClick={() => setStakePlanId(plan.id)}
                        className={`p-3 rounded-xl border text-left transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#17233B] border-blue-500 text-white'
                            : 'bg-[#080C15] border-white/10 text-slate-300 hover:border-white/25'
                        }`}
                      >
                        <div className="text-xs text-slate-400">{plan.label}</div>
                        <div className="text-lg font-bold font-mono-tabular text-emerald-400 mt-0.5">
                          {plan.apr}%
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="lg:col-span-6 rounded-2xl border border-white/10 bg-[#080C15] p-5 sm:p-6 space-y-5">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold text-white">Staking Yield Calculator</span>
                  <span className="text-xs font-mono-tabular text-emerald-400">
                    {selectedPlan.label} · {selectedPlan.apr}% APR
                  </span>
                </div>

                <div>
                  <label htmlFor="stake-amount-input" className="block text-xs text-slate-400 mb-1.5">
                    Allocation Amount (USDT)
                  </label>
                  <div className="flex items-center justify-between gap-3 px-4 py-2.5 rounded-xl bg-[#0D131F] border border-white/10">
                    <input
                      id="stake-amount-input"
                      type="number"
                      min="10"
                      step="any"
                      value={stakeAmount}
                      onChange={(e) => setStakeAmount(e.target.value)}
                      className="w-full bg-transparent text-xl font-bold font-mono-tabular text-white focus:outline-none"
                    />
                    <span className="text-xs font-semibold text-slate-300 shrink-0">USDT</span>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-3 rounded-xl border border-white/10 bg-[#0D131F] p-3.5">
                  <div>
                    <div className="text-[11px] text-slate-400">30-Day Payout</div>
                    <div className="text-sm sm:text-base font-bold font-mono-tabular text-emerald-400 mt-0.5">
                      +${formatUsd(stakingPreview.monthlyPayout)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-400">Total Yield</div>
                    <div className="text-sm sm:text-base font-bold font-mono-tabular text-white mt-0.5">
                      +${formatUsd(stakingPreview.totalYield)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-400">Maturity Total</div>
                    <div className="text-sm sm:text-base font-bold font-mono-tabular text-blue-400 mt-0.5">
                      ${formatUsd(stakingPreview.totalReturn)}
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => onOpenAuth('SIGNUP')}
                  className="w-full min-h-[44px] py-2.5 text-sm font-semibold text-white bg-[#2563EB] hover:bg-[#3B82F6] rounded-xl transition-colors inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  <span>Start Earning {selectedPlan.apr}% APR</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* SECTION 5: Security Architecture & Mobile Application Showcase */}
        <section id="security" className="scroll-mt-20 py-14 lg:py-20 border-b border-white/[0.08] bg-[#0A0E19]">
          <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 space-y-12">
            {/* Security Matrix */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
              <div className="lg:col-span-5 space-y-4">
                <div className="text-xs font-medium text-blue-400">Custody &amp; Account Protection</div>
                <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-white leading-tight">
                  Multi-Layer Verification Built Around Every Transfer
                </h2>
                <p className="text-sm text-slate-400 leading-relaxed">
                  Every withdrawal, payout channel modification, and session action is guarded by cryptographic
                  authentication and clear audit logs.
                </p>
                <div className="pt-2">
                  <button
                    type="button"
                    onClick={() => onOpenAuth('SIGNUP')}
                    className="min-h-[44px] px-5 py-2.5 text-xs sm:text-sm font-semibold text-white bg-[#2563EB] hover:bg-[#3B82F6] rounded-xl transition-colors inline-flex items-center gap-2 cursor-pointer"
                  >
                    <ShieldCheck className="w-4 h-4" />
                    <span>Protect Your Account</span>
                  </button>
                </div>
              </div>

              <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-4">
                {[
                  {
                    step: '01',
                    title: 'RFC 6238 TOTP 2FA',
                    desc: 'Required 6-digit Authenticator verification for logins, withdrawals, and saved payout methods.',
                  },
                  {
                    step: '02',
                    title: '4-Step Identity KYC',
                    desc: 'Structured government ID document submission and verification progress tracking.',
                  },
                  {
                    step: '03',
                    title: 'Device Session Revocation',
                    desc: 'Inspect active browser and mobile sessions with IP records and terminate unknown devices instantly.',
                  },
                  {
                    step: '04',
                    title: 'Escrow Arbitration Ledger',
                    desc: 'Locked P2P funds cannot release without buyer payment confirmation or admin review.',
                  },
                ].map((item) => (
                  <div
                    key={item.step}
                    className="rounded-2xl border border-white/10 bg-[#0D131F] p-5 space-y-2"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-mono-tabular font-semibold text-blue-400">{item.step}</span>
                      <Lock className="w-4 h-4 text-slate-400" />
                    </div>
                    <h3 className="text-sm font-bold text-white">{item.title}</h3>
                    <p className="text-xs text-slate-400 leading-relaxed">{item.desc}</p>
                  </div>
                ))}
              </div>
            </div>

            {/* Mobile App & Android APK Showcase */}
            <div
              id="mobile"
              className="scroll-mt-24 rounded-2xl border border-white/10 bg-[#0D131F] overflow-hidden grid grid-cols-1 lg:grid-cols-12 items-stretch"
            >
              <div className="lg:col-span-5 relative min-h-[260px] bg-[#070B14]">
                {!mobileImgFailed ? (
                  <img
                    src={MOBILE_APP_SHOWCASE_IMG}
                    alt="Nepefy mobile cryptocurrency portfolio and candlestick interface"
                    referrerPolicy="no-referrer"
                    onError={() => setMobileImgFailed(true)}
                    className="w-full h-full object-cover block"
                  />
                ) : (
                  <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center bg-[#0D131F]">
                    <Smartphone className="w-12 h-12 text-blue-400 mb-3" />
                    <div className="text-sm font-semibold text-white">Nepefy Mobile Exchange</div>
                  </div>
                )}
              </div>

              <div className="lg:col-span-7 p-6 sm:p-10 flex flex-col justify-between gap-6">
                <div className="space-y-3">
                  <div className="text-xs font-medium text-slate-400">
                    Android APK v{apkVersion} <span aria-hidden="true">·</span> Installable Web App
                  </div>
                  <h2 className="text-2xl sm:text-3xl font-bold text-white">
                    Trade Across Desktop &amp; Mobile Without Friction
                  </h2>
                  <p className="text-sm text-slate-400 leading-relaxed max-w-xl">
                    Manage spot orders, live P2P trade chats, staking vaults, and support tickets from anywhere
                    with synced 2FA protection.
                  </p>
                </div>

                {installFeedback && (
                  <div className="border border-emerald-500/40 bg-emerald-500/15 text-emerald-400 text-xs px-3.5 py-2.5 rounded-xl inline-flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>{installFeedback}</span>
                  </div>
                )}

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-5 pt-2 border-t border-white/10">
                  <div className="flex flex-wrap items-center gap-3">
                    {apkAvailable ? (
                      <a
                        href="/downloads/nepefy.apk"
                        download="Nepefy-Exchange.apk"
                        className="min-h-[44px] px-5 py-2.5 text-xs sm:text-sm font-semibold text-white bg-[#2563EB] hover:bg-[#3B82F6] rounded-xl transition-colors inline-flex items-center gap-2 whitespace-nowrap"
                      >
                        <Download className="w-4 h-4" />
                        <span>Download Android APK (v{apkVersion})</span>
                      </a>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setDownloadModalOpen(true)}
                        className="min-h-[44px] px-5 py-2.5 text-xs sm:text-sm font-semibold text-white bg-[#2563EB] hover:bg-[#3B82F6] rounded-xl transition-colors inline-flex items-center gap-2 whitespace-nowrap cursor-pointer"
                      >
                        <Download className="w-4 h-4" />
                        <span>Download Android APK</span>
                      </button>
                    )}

                    {!isInstalled && (
                      <button
                        type="button"
                        onClick={handleInstantAppInstall}
                        className="min-h-[44px] px-4 py-2.5 text-xs sm:text-sm font-semibold text-slate-100 bg-[#151D2F] hover:bg-[#1E2940] border border-white/10 rounded-xl transition-colors inline-flex items-center gap-2 whitespace-nowrap cursor-pointer"
                      >
                        <Smartphone className="w-4 h-4 text-blue-400" />
                        <span>{isInstallable ? 'Install App Now' : 'Mobile Install Guide'}</span>
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    {qrDataUrl ? (
                      <img
                        src={qrDataUrl}
                        alt="Scan QR code to install Nepefy mobile app"
                        className="w-16 h-16 rounded-lg bg-white p-1 shrink-0"
                      />
                    ) : (
                      <div className="w-16 h-16 rounded-lg bg-[#080C15] border border-white/10 flex items-center justify-center shrink-0">
                        <QrCode className="w-6 h-6 text-slate-400" />
                      </div>
                    )}
                    <div className="text-xs text-slate-400">
                      <div className="font-semibold text-white">Scan QR</div>
                      <div>Open on mobile</div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* SECTION 6: FAQ & Direct Support Desk */}
        <section id="faq" className="scroll-mt-20 py-14 lg:py-20 bg-[#070B14]">
          <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
              {/* Left 7 Cols: FAQ Accordion */}
              <div className="lg:col-span-7 space-y-5">
                <div>
                  <h2 className="text-2xl sm:text-3xl font-bold text-white">
                    Frequently Asked Questions
                  </h2>
                  <p className="mt-1.5 text-sm text-slate-400">
                    Key operational details across custody, P2P escrow, fixed-APR vaults, and security.
                  </p>
                </div>

                <div className="divide-y divide-white/[0.08] rounded-2xl border border-white/10 bg-[#0D131F] overflow-hidden">
                  {faqItems.map((item, idx) => {
                    const isOpen = openFaqIdx === idx;
                    return (
                      <div key={item.q}>
                        <button
                          type="button"
                          onClick={() => setOpenFaqIdx(isOpen ? null : idx)}
                          aria-expanded={isOpen}
                          className="w-full px-5 py-4 flex items-center justify-between gap-4 text-left hover:bg-white/[0.03] transition-colors cursor-pointer"
                        >
                          <span className="text-sm font-semibold text-white">{item.q}</span>
                          <ChevronDown
                            className={`w-4 h-4 text-slate-400 shrink-0 transition-transform duration-200 ${
                              isOpen ? 'rotate-180 text-blue-400' : ''
                            }`}
                          />
                        </button>
                        {isOpen && (
                          <div className="px-5 pb-4 text-xs sm:text-sm text-slate-400 leading-relaxed">
                            {item.a}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Right 5 Cols: Inquiry Desk */}
              <div className="lg:col-span-5 rounded-2xl bg-[#0D131F] border border-white/10 p-6 sm:p-7">
                <div className="mb-5">
                  <h2 className="text-xl font-bold text-white">Direct Support Desk</h2>
                  <p className="mt-1.5 text-xs text-slate-400 leading-relaxed">
                    Have questions before creating an account? Send an inquiry or sign in for live 24/7
                    ticket chat.
                  </p>
                </div>

                {contactSent ? (
                  <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-5 text-center space-y-3">
                    <CheckCircle2 className="w-7 h-7 text-emerald-400 mx-auto" />
                    <div className="text-sm font-semibold text-white">Inquiry Received</div>
                    {contactRefId && (
                      <div className="inline-block px-2.5 py-1 rounded-md bg-[#0D131F] border border-white/10 text-[11px] font-mono-tabular text-slate-200">
                        Ref: {contactRefId}
                      </div>
                    )}
                    <p className="text-xs text-slate-400">
                      Our exchange administrators have received your message. For live ticket chat, sign in anytime.
                    </p>
                    <div className="flex items-center justify-center gap-2.5 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          setContactSent(false);
                          setContactRefId(null);
                          setContactError(null);
                        }}
                        className="px-3.5 py-2 text-xs font-semibold text-slate-300 border border-white/10 hover:text-white rounded-lg cursor-pointer"
                      >
                        Send Another
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenAuth('LOGIN')}
                        className="px-3.5 py-2 text-xs font-semibold text-white bg-[#2563EB] hover:bg-[#3B82F6] rounded-lg cursor-pointer"
                      >
                        Sign In to Support
                      </button>
                    </div>
                  </div>
                ) : (
                  <form onSubmit={handleContactSubmit} className="space-y-3.5">
                    {contactError && (
                      <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-400">
                        {contactError}
                      </div>
                    )}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <input
                        type="text"
                        value={contactForm.firstName}
                        onChange={(e) => setContactForm((p) => ({ ...p, firstName: e.target.value }))}
                        placeholder="First Name"
                        required
                        className="w-full h-10 px-3.5 text-xs bg-[#080C15] text-white placeholder-slate-500 border border-white/10 rounded-xl focus:outline-none focus:border-blue-500"
                      />
                      <input
                        type="text"
                        value={contactForm.lastName}
                        onChange={(e) => setContactForm((p) => ({ ...p, lastName: e.target.value }))}
                        placeholder="Last Name"
                        required
                        className="w-full h-10 px-3.5 text-xs bg-[#080C15] text-white placeholder-slate-500 border border-white/10 rounded-xl focus:outline-none focus:border-blue-500"
                      />
                    </div>
                    <input
                      type="email"
                      value={contactForm.email}
                      onChange={(e) => setContactForm((p) => ({ ...p, email: e.target.value }))}
                      placeholder="Email Address"
                      required
                      className="w-full h-10 px-3.5 text-xs bg-[#080C15] text-white placeholder-slate-500 border border-white/10 rounded-xl focus:outline-none focus:border-blue-500"
                    />
                    <textarea
                      rows={4}
                      value={contactForm.message}
                      onChange={(e) => setContactForm((p) => ({ ...p, message: e.target.value }))}
                      placeholder="How can our exchange desk help?"
                      required
                      minLength={5}
                      className="w-full p-3.5 text-xs bg-[#080C15] text-white placeholder-slate-500 border border-white/10 rounded-xl focus:outline-none focus:border-blue-500 resize-none"
                    />
                    <button
                      type="submit"
                      disabled={contactSubmitting}
                      className="w-full min-h-[44px] h-11 text-xs font-semibold text-white bg-[#2563EB] hover:bg-[#3B82F6] disabled:opacity-60 rounded-xl inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>{contactSubmitting ? 'Submitting...' : 'Submit Inquiry'}</span>
                    </button>
                  </form>
                )}
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* Quiet Global Exchange Footer */}
      <footer className="border-t border-white/[0.08] bg-[#050810]">
        <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 py-12 grid grid-cols-1 md:grid-cols-12 gap-8">
          <div className="md:col-span-5 space-y-3">
            <NepefyLogo size="sm" darkMode accentVariant="blue" />
            <p className="text-xs sm:text-sm text-slate-400 leading-relaxed max-w-sm">
              Global digital asset exchange supporting live USDT spot markets, {SUPPORTED_FIAT_CODES.length}-currency
              P2P escrow, fixed-APR staking vaults, and principal-safe presales.
            </p>
          </div>

          <div className="md:col-span-3 space-y-3">
            <h3 className="text-sm font-semibold text-white">Exchange</h3>
            <ul className="space-y-2 text-xs sm:text-sm text-slate-400">
              <li>
                <a href="#markets" className="hover:text-blue-400 transition-colors">
                  Live Markets
                </a>
              </li>
              <li>
                <a href="#products" className="hover:text-blue-400 transition-colors">
                  Spot, P2P &amp; Staking
                </a>
              </li>
              <li>
                <a href="#earn" className="hover:text-blue-400 transition-colors">
                  Fixed-APR Earn
                </a>
              </li>
              <li>
                <a href="#security" className="hover:text-blue-400 transition-colors">
                  Custody Security
                </a>
              </li>
              <li>
                <a href="#mobile" className="hover:text-blue-400 transition-colors">
                  Mobile &amp; APK
                </a>
              </li>
              <li>
                <a href="#faq" className="hover:text-blue-400 transition-colors">
                  FAQ &amp; Support
                </a>
              </li>
            </ul>
          </div>

          <div className="md:col-span-4 space-y-3">
            <h3 className="text-sm font-semibold text-white">Legal &amp; Compliance</h3>
            <div className="flex flex-col items-start gap-2 text-xs sm:text-sm text-slate-400">
              <button
                type="button"
                onClick={() => openLegal('TERMS')}
                className="hover:text-blue-400 cursor-pointer"
              >
                Terms of Service
              </button>
              <button
                type="button"
                onClick={() => openLegal('PRIVACY')}
                className="hover:text-blue-400 cursor-pointer"
              >
                Privacy Policy
              </button>
              <button
                type="button"
                onClick={() => openLegal('RISK')}
                className="hover:text-blue-400 cursor-pointer"
              >
                Risk Disclosure
              </button>
              <button
                type="button"
                onClick={() => openLegal('AML')}
                className="hover:text-blue-400 cursor-pointer"
              >
                AML &amp; KYC Policy
              </button>
            </div>
          </div>
        </div>

        <div className="border-t border-white/[0.08]">
          <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 py-5 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-400">
            <span>© {new Date().getFullYear()} Nepefy Exchange · All Rights Reserved</span>
            <a
              href="#top"
              className="inline-flex items-center gap-1.5 text-slate-400 hover:text-blue-400 transition-colors"
            >
              <span>Back to Top</span>
              <ArrowUp className="w-3.5 h-3.5" />
            </a>
          </div>
        </div>
      </footer>

      {/* Mobile App & Android APK Download Modal */}
      {downloadModalOpen && (
        <div
          onClick={() => setDownloadModalOpen(false)}
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-[#0D131F] border border-white/10 text-slate-100 rounded-2xl max-w-md w-full p-6 space-y-5 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3 border-b border-white/10 pb-3.5">
              <div className="flex items-center gap-2.5">
                <NepefyMark size={28} darkMode accentVariant="blue" />
                <div>
                  <h3 className="text-base font-bold text-white">Nepefy Mobile App</h3>
                  <p className="text-xs text-slate-400">
                    Android APK (v{apkVersion}) &amp; Mobile Install
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDownloadModalOpen(false)}
                aria-label="Close download modal"
                className="p-1 text-slate-400 hover:text-white rounded-md cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {apkAvailable ? (
              <div className="border border-blue-500/40 bg-[#080C15] rounded-xl p-4 space-y-3">
                <div className="text-xs font-semibold text-white">
                  Direct Android Package Ready (v{apkVersion})
                </div>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Download the signed Android APK installer directly to your phone and open it to
                  install Nepefy Exchange.
                </p>
                <a
                  href="/downloads/nepefy.apk"
                  download="Nepefy-Exchange.apk"
                  className="w-full h-10 bg-[#2563EB] hover:bg-[#3B82F6] text-white text-xs font-semibold rounded-xl inline-flex items-center justify-center gap-2"
                >
                  <Download className="w-4 h-4" />
                  <span>Download Nepefy-Exchange.apk</span>
                </a>
              </div>
            ) : (
              <div className="border border-white/10 bg-[#080C15] rounded-xl p-4 space-y-2.5">
                <div className="text-xs font-semibold text-white">
                  Instant Mobile App Install (Recommended)
                </div>
                <p className="text-xs text-slate-400 leading-relaxed">
                  {isIOS
                    ? 'On iPhone / iPad Safari: tap Share → "Add to Home Screen" to install Nepefy in full-screen app mode.'
                    : 'On Android Chrome: tap the browser menu (⋮) → "Install app" (or "Add to Home screen") to run Nepefy as a native full-screen mobile app with zero APK sideload warnings.'}
                </p>
                {isInstallable && (
                  <button
                    type="button"
                    onClick={async () => {
                      const ok = await install();
                      if (ok) {
                        setInstallFeedback('Nepefy mobile app installed onto your device.');
                        setDownloadModalOpen(false);
                      }
                    }}
                    className="w-full h-10 bg-[#2563EB] hover:bg-[#3B82F6] text-white text-xs font-semibold rounded-xl inline-flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Download className="w-4 h-4" />
                    <span>Install Nepefy App on This Device</span>
                  </button>
                )}
              </div>
            )}

            {qrDataUrl && (
              <div className="flex items-center gap-4 border border-white/10 bg-[#080C15] rounded-xl p-3.5">
                <img
                  src={qrDataUrl}
                  alt="Mobile download QR code"
                  className="w-20 h-20 rounded-lg bg-white p-1 shrink-0"
                />
                <div className="text-xs space-y-1">
                  <div className="font-semibold text-white">Scan from Android Phone</div>
                  <p className="text-slate-400 leading-relaxed">
                    Scan this QR code with your phone camera to open the Nepefy mobile download page directly.
                  </p>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      <LegalDocsModal open={legalOpen} initialTab={legalTab} onClose={() => setLegalOpen(false)} />
    </div>
  );
};
