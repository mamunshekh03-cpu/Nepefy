import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Download,
  Layers,
  ShieldCheck,
  Smartphone,
  Sparkles,
  TrendingUp,
  Wallet,
  Zap,
} from 'lucide-react';
import { resolveApkVersion, useApkRelease } from '../lib/apkRelease';
import type { PlatformSettings } from '../types';
import { NepefyLogo } from './NepefyLogo';

interface ApkLandingPageProps {
  publicSettings: PlatformSettings | null;
  onBackHome: () => void;
  onGoLogin: () => void;
  onGoSignup: () => void;
}

const FEATURES = [
  { icon: TrendingUp, title: 'Spot Trading', text: 'Live order books, real-time charts and 5x positions in one screen.' },
  { icon: Wallet, title: 'Wallet', text: 'Deposit, withdraw and send USDT with a dual-wallet ledger.' },
  { icon: Layers, title: 'Fixed Plan', text: 'Fixed-APR vaults with automated 30-day profit cycles.' },
  { icon: Sparkles, title: 'Token Launch', text: 'Subscribe to new offerings and follow every draw result.' },
  { icon: Zap, title: 'P2P Escrow', text: 'Fiat trades protected by locked USDT escrow and dispute support.' },
  { icon: ShieldCheck, title: 'Secured', text: '2FA, KYC and per-device session protection built in.' },
];

const INSTALL_STEPS = [
  'Download the Nepefy APK on your Android phone.',
  'If prompted, allow installs from this source (Settings → Install unknown apps).',
  'Open the downloaded file and tap Install.',
  'Sign in with your Nepefy account and start trading.',
];

export const ApkLandingPage: React.FC<ApkLandingPageProps> = ({
  publicSettings,
  onBackHome,
  onGoLogin,
  onGoSignup,
}) => {
  const apkRelease = useApkRelease();
  const apkVersion = resolveApkVersion(publicSettings?.androidApkVersion, apkRelease);
  const apkVersionLabel = apkVersion ? ` v${apkVersion}` : '';
  const apkUrl = (publicSettings?.androidApkUrl || '').trim();
  const downloadHref = apkUrl || '/downloads/nepefy.apk';
  const [qrDataUrl, setQrDataUrl] = useState('');

  useEffect(() => {
    if (qrDataUrl || typeof window === 'undefined') return;
    const target = apkUrl || `${window.location.origin}/downloads/nepefy.apk`;
    import('qrcode')
      .then(({ default: QRCode }) =>
        QRCode.toDataURL(target, { width: 240, margin: 1, color: { dark: '#0a0a0a', light: '#ffffff' } })
      )
      .then(setQrDataUrl)
      .catch(() => {});
  }, [apkUrl, qrDataUrl]);

  return (
    <div className="min-h-screen bg-[#000000] text-[#E2E2EA]">
      {/* Header */}
      <header className="sticky top-0 z-20 border-b border-white/[0.06] bg-black/80 backdrop-blur">
        <div className="mx-auto flex h-16 w-full max-w-5xl items-center justify-between gap-3 px-5">
          <button type="button" onClick={onBackHome} className="flex items-center gap-2.5" aria-label="Nepefy home">
            <NepefyLogo size="sm" darkMode />
          </button>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onGoLogin}
              className="rounded-full px-3.5 py-1.5 text-xs font-semibold text-[#E2E2EA] transition-colors hover:bg-white/[0.06]"
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={onGoSignup}
              className="rounded-full bg-[#F0B90B] px-3.5 py-1.5 text-xs font-bold text-[#1a1200] transition-colors hover:bg-[#FFD87F]"
            >
              Create Account
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-5xl px-5 pb-16">
        {/* Hero */}
        <section className="grid grid-cols-1 items-center gap-10 py-10 md:grid-cols-2 md:py-14">
          <div className="space-y-5">
            <button
              type="button"
              onClick={onBackHome}
              className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#9B8F79] transition-colors hover:text-[#E2E2EA]"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to home
            </button>
            <div className="inline-flex items-center gap-2 rounded-full border border-[#F0B90B]/25 bg-[#F0B90B]/10 px-3 py-1 text-[11px] font-semibold text-[#F0B90B]">
              <Smartphone className="h-3.5 w-3.5" />
              Android App{apkVersionLabel}
            </div>
            <h1 className="text-4xl font-bold leading-[1.1] tracking-tight text-white sm:text-5xl">
              Nepefy Exchange
              <span className="block text-[#F0B90B]">in your pocket.</span>
            </h1>
            <p className="max-w-md text-sm leading-relaxed text-[#9B8F79]">
              Spot trading, P2P escrow, Fixed Plan vaults and Token Launch offerings — all on the same
              auditable ledger as the web app. Install the APK and sign in with your existing account.
            </p>
            <div className="flex flex-wrap items-center gap-3">
              <a
                href={downloadHref}
                download="Nepefy-Exchange.apk"
                className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-full bg-[#F0B90B] px-6 text-sm font-bold text-[#1a1200] transition-colors hover:bg-[#FFD87F]"
              >
                <Download className="h-4 w-4" />
                Download APK{apkVersionLabel}
              </a>
              <button
                type="button"
                onClick={onGoLogin}
                className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-full border border-white/[0.1] px-6 text-sm font-semibold text-[#E2E2EA] transition-colors hover:bg-white/[0.05]"
              >
                Open Web App
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>
            <p className="text-[11px] text-[#9B8F79]">
              Android 6.0+ · ~0.3 MB · Free · No ads
            </p>
          </div>

          {/* Phone mock with QR */}
          <div className="flex justify-center">
            <div className="w-[250px] rounded-[2.5rem] border-[7px] border-[#262626] bg-[#0a0a0a] p-5 shadow-[0_30px_80px_-20px_rgba(240,185,11,0.25)]">
              <div className="mx-auto mb-4 h-1.5 w-16 rounded-full bg-[#262626]" />
              {qrDataUrl ? (
                <img src={qrDataUrl} alt="Scan to download the Nepefy APK" className="mx-auto w-full rounded-xl" />
              ) : (
                <div className="aspect-square w-full animate-pulse rounded-xl bg-[#171717]" />
              )}
              <div className="mt-4 space-y-1 text-center">
                <div className="text-[12px] font-semibold text-[#E2E2EA]">Scan to download</div>
                <div className="text-[10px] text-[#9B8F79]">Open with your phone camera</div>
              </div>
            </div>
          </div>
        </section>

        {/* Features */}
        <section className="space-y-5">
          <div>
            <h2 className="text-xl font-bold text-white">Everything the web app does</h2>
            <p className="mt-1 text-xs text-[#9B8F79]">One ledger, one account, on every device.</p>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map((f) => (
              <div key={f.title} className="rounded-2xl border border-white/[0.07] bg-[#0d0d0d] p-4">
                <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#F0B90B]/10 text-[#F0B90B]">
                  <f.icon className="h-4 w-4" />
                </span>
                <h3 className="mt-3 text-sm font-bold text-[#E2E2EA]">{f.title}</h3>
                <p className="mt-1 text-xs leading-relaxed text-[#9B8F79]">{f.text}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Install steps */}
        <section className="mt-12 grid grid-cols-1 gap-6 md:grid-cols-2">
          <div className="rounded-2xl border border-white/[0.07] bg-[#0d0d0d] p-5">
            <h2 className="text-sm font-bold text-white">How to install</h2>
            <ol className="mt-3 space-y-2.5">
              {INSTALL_STEPS.map((step, i) => (
                <li key={step} className="flex items-start gap-2.5 text-xs leading-relaxed text-[#9B8F79]">
                  <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#F0B90B]/10 text-[10px] font-bold text-[#F0B90B]">
                    {i + 1}
                  </span>
                  {step}
                </li>
              ))}
            </ol>
          </div>
          <div className="rounded-2xl border border-white/[0.07] bg-[#0d0d0d] p-5">
            <h2 className="text-sm font-bold text-white">Why it is safe</h2>
            <ul className="mt-3 space-y-2.5 text-xs leading-relaxed text-[#9B8F79]">
              {[
                'The APK is signed with the official Nepefy release key.',
                'It is a thin shell around the live site — every security fix ships instantly without reinstalling.',
                'Only the same-host pages load inside the app; external links open in your browser.',
                'Your session stays on your device; nothing is shared with third parties.',
              ].map((item) => (
                <li key={item} className="flex items-start gap-2">
                  <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#3FE397]" />
                  {item}
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* CTA */}
        <section className="mt-12 rounded-2xl border border-[#F0B90B]/20 bg-[#000000] p-6 text-center">
          <h2 className="text-lg font-bold text-white">Ready to trade on the go?</h2>
          <p className="mx-auto mt-1 max-w-md text-xs text-[#9B8F79]">
            Download the APK{apkVersionLabel}, sign in, and your wallet, positions and offerings are exactly where
            you left them.
          </p>
          <div className="mt-4 flex flex-wrap items-center justify-center gap-3">
            <a
              href={downloadHref}
              download="Nepefy-Exchange.apk"
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full bg-[#F0B90B] px-6 text-sm font-bold text-[#1a1200] transition-colors hover:bg-[#FFD87F]"
            >
              <Download className="h-4 w-4" />
              Download APK
            </a>
            <button
              type="button"
              onClick={onGoSignup}
              className="inline-flex min-h-[44px] items-center justify-center rounded-full border border-white/[0.1] px-6 text-sm font-semibold text-[#E2E2EA] transition-colors hover:bg-white/[0.05]"
            >
              Create Account
            </button>
          </div>
        </section>
      </main>

      <footer className="border-t border-white/[0.06] py-6">
        <div className="mx-auto flex w-full max-w-5xl flex-col items-center justify-between gap-3 px-5 text-[11px] text-[#9B8F79] sm:flex-row">
          <span>© {new Date().getFullYear()} Nepefy Exchange</span>
          <button type="button" onClick={onBackHome} className="transition-colors hover:text-[#E2E2EA]">
            nepefy exchange · web
          </button>
        </div>
      </footer>
    </div>
  );
};
