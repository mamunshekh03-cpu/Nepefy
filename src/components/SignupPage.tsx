import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  Gift,
  KeyRound,
  Mail,
  RefreshCw,
  User,
} from 'lucide-react';
import { apiFetch, setStoredToken } from '../lib/api';
import type { PlatformSettings, UserProfile } from '../types';
import { NepefyLogo, NepefyMark } from './NepefyLogo';
import { LegalDocsModal, type LegalDocTab } from './LegalDocsModal';

interface SignupPageProps {
  onAuthenticated: (user: UserProfile) => void;
  onBackHome: () => void;
  onGoLogin: () => void;
}

export const SignupPage: React.FC<SignupPageProps> = ({
  onAuthenticated,
  onBackHome,
  onGoLogin,
}) => {
  const initialRef =
    typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('ref')?.trim() || '' : '';

  const [step, setStep] = useState<1 | 2>(1);

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [referralCode, setReferralCode] = useState(initialRef);

  const [signupOtp, setSignupOtp] = useState('');
  const [signupOtpPreview, setSignupOtpPreview] = useState<string | null>(null);
  const [otpSentEmail, setOtpSentEmail] = useState<string | null>(null);
  const [otpBlocked, setOtpBlocked] = useState(false);
  const [sendingOtp, setSendingOtp] = useState(false);
  const [otpCooldown, setOtpCooldown] = useState(0);

  const [publicSettings, setPublicSettings] = useState<PlatformSettings | null>(null);
  const [legalOpen, setLegalOpen] = useState(false);
  const [legalTab, setLegalTab] = useState<LegalDocTab>('TERMS');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [infoNotice, setInfoNotice] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<{ settings: PlatformSettings }>('/api/public/settings')
      .then((res) => setPublicSettings(res.settings))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (otpCooldown <= 0) return;
    const t = setTimeout(() => setOtpCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => clearTimeout(t);
  }, [otpCooldown]);

  const requestSignupOtp = async (targetEmail: string): Promise<boolean> => {
    setSendingOtp(true);
    setError(null);
    setInfoNotice(null);
    try {
      const res = await apiFetch<{ message: string; verificationCodePreview?: string }>('/api/auth/send-signup-otp', {
        method: 'POST',
        body: JSON.stringify({ email: targetEmail }),
      });
      setOtpCooldown(60);
      setOtpSentEmail(targetEmail);
      setOtpBlocked(false);
      setSignupOtpPreview(res.verificationCodePreview || null);
      setSignupOtp('');
      setInfoNotice(res.message);
      return true;
    } catch (err: any) {
      setError(err.message || 'Could not send verification code');
      return false;
    } finally {
      setSendingOtp(false);
    }
  };

  const handleStepOneSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfoNotice(null);

    const cleanName = fullName.trim();
    const cleanEmail = email.trim().toLowerCase();

    if (cleanName.length < 2 || cleanName.length > 80) {
      setError('Full name must be between 2 and 80 characters.');
      return;
    }
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setError('Please enter a valid email address.');
      return;
    }
    if (password.length < 6 || password.length > 72) {
      setError('Password must be between 6 and 72 characters.');
      return;
    }

    if (otpSentEmail === cleanEmail && !otpBlocked) {
      setStep(2);
      return;
    }

    const sent = await requestSignupOtp(cleanEmail);
    if (sent) {
      setStep(2);
    }
  };

  const handleResendOtp = async () => {
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || sendingOtp || (!otpBlocked && otpCooldown > 0)) return;
    await requestSignupOtp(cleanEmail);
  };

  const handleStepTwoSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const otpClean = signupOtp.trim();
    if (!/^\d{6}$/.test(otpClean)) {
      setError('Please enter the 6-digit verification code sent to your email.');
      return;
    }

    setLoading(true);
    try {
      const res = await apiFetch<{ token?: string; user?: UserProfile }>('/api/auth/signup', {
        method: 'POST',
        body: JSON.stringify({
          email: email.trim().toLowerCase(),
          full_name: fullName.trim(),
          password,
          otp_code: otpClean,
          referral_code: referralCode.trim() || undefined,
        }),
      });
      if (res.token && res.user) {
        setStoredToken(res.token);
        onAuthenticated(res.user);
      }
    } catch (err: any) {
      const msg = err.message || 'Account creation failed';
      if (msg.toLowerCase().includes('blocked') || msg.toLowerCase().includes('inactive')) {
        setOtpBlocked(true);
        setSignupOtp('');
      }
      setError(msg);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#0B0E11] text-[#EAECEF] flex flex-col lg:grid lg:grid-cols-12">
      {/* Left Institutional Onboarding Panel (Desktop) */}
      <aside className="hidden lg:flex lg:col-span-5 bg-[#12161C] border-r border-[#2B3139] p-10 xl:p-14 flex-col justify-between relative overflow-hidden">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-24 -left-24 w-72 h-72 rounded-full bg-[#F7A600]/10 blur-[110px]"
        />
        <div className="relative z-10">
          <button
            type="button"
            onClick={onBackHome}
            className="text-left focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#F7A600] rounded cursor-pointer"
            aria-label="Back to Nepefy Home"
          >
            <NepefyLogo size="md" />
          </button>
        </div>

        <div className="relative z-10 space-y-6 my-auto py-8">
          <div className="space-y-3">
            <h2 className="text-3xl font-bold tracking-tight text-[#EAECEF] leading-tight">
              Open Your Multi-Currency Exchange Account
            </h2>
            <p className="text-sm text-[#848E9C] leading-relaxed">
              Verify your email once to unlock instant Spot markets, escrow P2P liquidity, fixed-APR
              staking vaults, and principal-safe presale allocations.
            </p>
          </div>

          <div className="space-y-3 rounded-xl border border-[#2B3139] bg-[#161A1E] p-5 text-xs text-[#B7BDC6]">
            <div className="flex items-start gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-[#0ECB81] shrink-0 mt-0.5" />
              <span>Email OTP verification &amp; encrypted session security</span>
            </div>
            <div className="flex items-start gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-[#0ECB81] shrink-0 mt-0.5" />
              <span>Instant Claimable Yield sweep into Main Balance</span>
            </div>
            <div className="flex items-start gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-[#0ECB81] shrink-0 mt-0.5" />
              <span>Milestone USDT referral rewards &amp; 24/7 Support Chat</span>
            </div>
          </div>
        </div>

        <div className="relative z-10 text-xs text-[#848E9C]">
          © {new Date().getFullYear()} Nepefy Exchange · Built for Global Traders
        </div>
      </aside>

      {/* Right Focused Registration Workspace */}
      <div className="lg:col-span-7 flex-1 flex flex-col justify-between">
        <header className="border-b border-[#2B3139] bg-[#161A1E] lg:bg-transparent lg:border-b-0 px-6 lg:px-10 h-16 flex items-center justify-between lg:justify-end gap-6">
          <button
            type="button"
            onClick={onBackHome}
            className="lg:hidden text-left focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#F7A600] rounded cursor-pointer"
            aria-label="Back to Nepefy Home"
          >
            <NepefyLogo size="sm" showTagline={false} />
          </button>

          <button
            type="button"
            onClick={onBackHome}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#848E9C] hover:text-[#EAECEF] bg-[#1E2329] border border-[#2B3139] hover:bg-[#252A32] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Home</span>
          </button>
        </header>

        <main className="flex-1 flex items-center justify-center px-4 py-8 lg:py-10">
          <div className="w-full max-w-[440px]">
            <div className="bg-[#161A1E] border border-[#2B3139] rounded-2xl p-7 sm:p-8 shadow-2xl">
              <div className="mb-6">
                <div className="lg:hidden flex justify-center mb-4">
                  <NepefyMark size={38} />
                </div>

                <div className="flex items-center justify-between gap-2 mb-3">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-[#F7A600]">
                    Step {step} of 2 · {step === 1 ? 'Account details' : 'Verify email'}
                  </span>
                  <div className="grid grid-cols-2 gap-1.5 w-20">
                    <div className="h-1 rounded-full bg-[#F7A600] transition-colors" />
                    <div className={`h-1 rounded-full transition-colors ${step === 2 ? 'bg-[#F7A600]' : 'bg-[#2B3139]'}`} />
                  </div>
                </div>

                <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[#EAECEF]">
                  {step === 1 ? 'Create your account' : 'Verify your email'}
                </h1>
              <p className="text-xs text-[#848E9C] mt-1.5">
                {step === 1
                  ? 'Enter your details to continue.'
                  : `Enter the 6-digit code sent to ${email.trim().toLowerCase()}`}
              </p>
            </div>

            {publicSettings?.maintenanceMode && (
              <div className="mb-5 border border-[#F7A600]/30 bg-[#F7A600]/10 text-[#EAECEF] text-xs px-3.5 py-2.5 rounded-lg flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 text-[#F7A600] mt-0.5" />
                <div>
                  <div className="font-semibold text-[#F7A600]">Maintenance Notice</div>
                  <p className="mt-0.5 text-[#B7BDC6]">{publicSettings.maintenanceMessage}</p>
                </div>
              </div>
            )}

            {error && (
              <div className="mb-5 border border-[#F6465D]/40 bg-[#F6465D]/12 text-[#F6465D] text-xs px-3.5 py-2.5 rounded-lg">
                {error}
              </div>
            )}

            {step === 2 && infoNotice && !otpBlocked && (
              <div className="mb-5 border border-[#0ECB81]/40 bg-[#0ECB81]/12 text-[#0ECB81] text-xs px-3.5 py-2.5 rounded-lg space-y-1.5">
                <div className="flex items-start gap-2 font-medium">
                  <CheckCircle2 className="w-4 h-4 shrink-0 text-[#0ECB81] mt-0.5" />
                  <span>{infoNotice}</span>
                </div>
                {signupOtpPreview && (
                  <div className="font-mono-tabular text-xs bg-[#0B0E11] border border-[#0ECB81]/30 rounded px-2.5 py-1 inline-block text-[#EAECEF]">
                    Verification OTP:{' '}
                    <strong className="tracking-widest text-[#F7A600]">{signupOtpPreview}</strong>
                  </div>
                )}
              </div>
            )}

            {step === 1 ? (
              <form onSubmit={handleStepOneSubmit} className="space-y-4">
                <div>
                  <label className="block text-xs font-medium text-[#B7BDC6] mb-1.5">Full Name</label>
                  <div className="relative">
                    <User className="w-4 h-4 text-[#707A8A] absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      required
                      minLength={2}
                      maxLength={80}
                      autoComplete="name"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="Enter your full name"
                      className="w-full h-10 pl-9 pr-3 text-sm bg-[#1E2329] text-[#EAECEF] placeholder-[#707A8A] border border-[#2B3139] rounded-lg focus:outline-none focus:border-[#F7A600]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#B7BDC6] mb-1.5">Email Address</label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-[#707A8A] absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="email"
                      required
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="name@domain.com"
                      className="w-full h-10 pl-9 pr-3 text-sm bg-[#1E2329] text-[#EAECEF] placeholder-[#707A8A] border border-[#2B3139] rounded-lg focus:outline-none focus:border-[#F7A600]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#B7BDC6] mb-1.5">
                    Password <span className="text-[#707A8A] font-normal">(Min 6 characters)</span>
                  </label>
                  <div className="relative">
                    <KeyRound className="w-4 h-4 text-[#707A8A] absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      minLength={6}
                      maxLength={72}
                      required
                      autoComplete="new-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Create a password"
                      className="w-full h-10 pl-9 pr-10 text-sm bg-[#1E2329] text-[#EAECEF] placeholder-[#707A8A] border border-[#2B3139] rounded-lg focus:outline-none focus:border-[#F7A600]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#848E9C] hover:text-[#EAECEF] cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#B7BDC6] mb-1.5">
                    Referral Code <span className="text-[#707A8A] font-normal">(Optional)</span>
                  </label>
                  <div className="relative">
                    <Gift className="w-4 h-4 text-[#707A8A] absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={referralCode}
                      onChange={(e) => setReferralCode(e.target.value.toUpperCase())}
                      placeholder="Optional referral code"
                      className="w-full h-10 pl-9 pr-3 text-sm font-mono-tabular bg-[#1E2329] text-[#EAECEF] placeholder-[#707A8A] border border-[#2B3139] rounded-lg focus:outline-none focus:border-[#F7A600]"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={sendingOtp}
                  className="w-full h-10.5 bg-[#F7A600] hover:bg-[#FFB82E] disabled:opacity-60 text-[#0B0E11] text-sm font-bold rounded-lg transition-colors flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer"
                >
                  <span>{sendingOtp ? 'Sending Verification Code...' : 'Continue'}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </form>
            ) : (
              <form onSubmit={handleStepTwoSubmit} className="space-y-4">
                <div>
                  <label className="block text-xs font-medium text-[#B7BDC6] mb-1.5">
                    6-Digit Verification Code
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    pattern="\d{6}"
                    maxLength={6}
                    required
                    autoFocus
                    value={signupOtp}
                    onChange={(e) => setSignupOtp(e.target.value.replace(/\D/g, ''))}
                    placeholder="000000"
                    className="w-full h-11 px-3 text-base font-mono-tabular tracking-[0.28em] text-center bg-[#1E2329] text-[#EAECEF] placeholder-[#707A8A] border border-[#2B3139] rounded-lg focus:outline-none focus:border-[#F7A600]"
                  />
                  <div className="mt-2.5 flex items-center justify-between text-xs">
                    <button
                      type="button"
                      onClick={() => {
                        setError(null);
                        setStep(1);
                      }}
                      className="inline-flex items-center gap-1 text-[#848E9C] hover:text-[#EAECEF] font-medium cursor-pointer"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                      <span>Edit details</span>
                    </button>

                    <button
                      type="button"
                      disabled={sendingOtp || (!otpBlocked && otpCooldown > 0)}
                      onClick={handleResendOtp}
                      className="inline-flex items-center gap-1 text-[#F7A600] hover:text-[#FFB82E] disabled:text-[#707A8A] font-semibold cursor-pointer disabled:cursor-not-allowed"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${sendingOtp ? 'animate-spin' : ''}`} />
                      <span>
                        {sendingOtp
                          ? 'Sending...'
                          : !otpBlocked && otpCooldown > 0
                            ? `Resend in ${otpCooldown}s`
                            : 'Resend code'}
                      </span>
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loading || signupOtp.trim().length !== 6}
                  className="w-full h-10.5 bg-[#F7A600] hover:bg-[#FFB82E] disabled:opacity-60 text-[#0B0E11] text-sm font-bold rounded-lg transition-colors flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer"
                >
                  <span>{loading ? 'Creating Account...' : 'Verify & Create Account'}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </form>
            )}

            <div className="mt-6 pt-5 border-t border-[#2B3139] text-center text-xs text-[#848E9C]">
              Already have an account?{' '}
              <button
                type="button"
                onClick={onGoLogin}
                className="font-semibold text-[#F7A600] hover:underline cursor-pointer"
              >
                Sign in
              </button>
            </div>
          </div>

          <div className="mt-6 flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 text-[11px] text-[#848E9C]">
            <button
              type="button"
              onClick={() => {
                setLegalTab('TERMS');
                setLegalOpen(true);
              }}
              className="hover:text-[#F7A600] hover:underline cursor-pointer"
            >
              Terms
            </button>
            <button
              type="button"
              onClick={() => {
                setLegalTab('PRIVACY');
                setLegalOpen(true);
              }}
              className="hover:text-[#F7A600] hover:underline cursor-pointer"
            >
              Privacy
            </button>
            <button
              type="button"
              onClick={() => {
                setLegalTab('RISK');
                setLegalOpen(true);
              }}
              className="hover:text-[#F7A600] hover:underline cursor-pointer"
            >
              Risk Disclosure
            </button>
            <button
              type="button"
              onClick={() => {
                setLegalTab('AML');
                setLegalOpen(true);
              }}
              className="hover:text-[#F7A600] hover:underline cursor-pointer"
            >
              AML &amp; KYC
            </button>
          </div>
        </div>
        </main>

        <LegalDocsModal open={legalOpen} initialTab={legalTab} onClose={() => setLegalOpen(false)} />
      </div>
    </div>
  );
};
