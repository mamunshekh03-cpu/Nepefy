import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ErrorPopupModal } from './ErrorPopup';
import {
  Award,
  Check,
  CheckCircle2,
  Copy,
  Gift,
  Link2,
  Lock,
  ShieldCheck,
  Sparkles,
  Unlock,
  Users,
  Wallet,
} from 'lucide-react';
import { apiFetch, formatDateTime, formatUsd } from '../lib/api';
import type { ReferralItem, ReferralMilestone, ReferralOverviewStats, UserProfile } from '../types';

interface ReferralRewardsViewProps {
  user: UserProfile;
  onRefreshUser?: () => Promise<void>;
}

type InviteFilter = 'ALL' | 'CREDITED' | 'PENDING_BALANCE' | 'VERIFIED';

export const ReferralRewardsView: React.FC<ReferralRewardsViewProps> = ({ user, onRefreshUser }) => {
  const [referralCode, setReferralCode] = useState(user.referral_code);
  const [referrals, setReferrals] = useState<ReferralItem[]>([]);
  const [stats, setStats] = useState<ReferralOverviewStats>({
    perReferralUsdt: 15,
    balanceThresholdUsdt: 500,
    requiredVerifiedSignups: 10,
    verifiedSignupsCount: 0,
    incomeActive: false,
    totalInvitedCount: 0,
    balanceQualifiedCount: 0,
    creditedCount: 0,
    queuedCount: 0,
    queuedUsd: 0,
    totalReferralEarnedUsd: 0,
    totalMilestoneEarnedUsd: 0,
  });
  const [milestones, setMilestones] = useState<ReferralMilestone[]>([]);
  const [loading, setLoading] = useState(true);
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [inviteFilter, setInviteFilter] = useState<InviteFilter>('ALL');
  const [claimingTier, setClaimingTier] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const loadReferrals = useCallback(async () => {
    try {
      const res = await apiFetch<{
        referralCode: string;
        referrals: ReferralItem[];
        referralStats?: ReferralOverviewStats;
        milestones?: ReferralMilestone[];
      }>('/api/rewards/overview');
      setReferralCode(res.referralCode);
      setReferrals(Array.isArray(res.referrals) ? res.referrals : []);
      if (res.referralStats) setStats(res.referralStats);
      if (Array.isArray(res.milestones)) setMilestones(res.milestones);
    } catch {
      // ignore transient fetch errors
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadReferrals();
  }, [loadReferrals]);

  const referralLink =
    typeof window !== 'undefined'
      ? `${window.location.origin}/?ref=${encodeURIComponent(referralCode)}`
      : `/?ref=${referralCode}`;

  const copyCode = () => {
    navigator.clipboard?.writeText(referralCode).catch(() => {});
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 1800);
  };

  const copyLink = () => {
    navigator.clipboard?.writeText(referralLink).catch(() => {});
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 1800);
  };

  const handleClaimMilestone = async (tier: ReferralMilestone) => {
    setNotice(null);
    setClaimingTier(tier.tierCode);
    try {
      const res = await apiFetch<{
        bonusUsd: number;
        referrals?: ReferralItem[];
        referralStats?: ReferralOverviewStats;
        milestones?: ReferralMilestone[];
      }>('/api/rewards/milestones/claim', {
        method: 'POST',
        body: JSON.stringify({ tier_code: tier.tierCode }),
      });
      if (Array.isArray(res.referrals)) setReferrals(res.referrals);
      if (res.referralStats) setStats(res.referralStats);
      if (Array.isArray(res.milestones)) setMilestones(res.milestones);
      setNotice({
        type: 'ok',
        text: `${tier.title} milestone bonus (+$${formatUsd(tier.bonusUsd)} USDT) credited to your Claimable Wallet.`,
      });
      await onRefreshUser?.();
    } catch (err: any) {
      setNotice({ type: 'err', text: err?.message || 'Unable to claim milestone bonus.' });
    } finally {
      setClaimingTier(null);
    }
  };

  const filteredReferrals = useMemo(() => {
    return referrals.filter((r) => {
      if (inviteFilter === 'CREDITED') return r.status === 'CREDITED_CLAIMABLE' || r.balance_qualified;
      if (inviteFilter === 'PENDING_BALANCE') return r.status !== 'CREDITED_CLAIMABLE' && !r.balance_qualified;
      if (inviteFilter === 'VERIFIED') return r.referred_kyc_status === 'VERIFIED';
      return true;
    });
  }, [referrals, inviteFilter]);

  const activationPct = Math.min(
    100,
    Math.round((stats.verifiedSignupsCount / Math.max(1, stats.requiredVerifiedSignups)) * 100)
  );
  const remainingVerified = Math.max(0, stats.requiredVerifiedSignups - stats.verifiedSignupsCount);
  const totalCombinedEarned = Number((stats.totalReferralEarnedUsd + stats.totalMilestoneEarnedUsd).toFixed(2));

  if (loading && referrals.length === 0) {
    return (
      <div className="space-y-6">
        <div className="h-8 w-56 bg-[#0a0a0a] border border-[#262626] rounded-lg" />
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 h-60 border border-[#262626] rounded-xl bg-[#0a0a0a]" />
          <div className="lg:col-span-5 h-60 border border-[#262626] rounded-xl bg-[#0a0a0a]" />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[#262626]">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-[#E2E2EA]">Referral Program &amp; Milestone Bonuses</h1>
          <p className="text-xs text-[#9B8F79] mt-0.5">
            Receive <strong className="text-[#E2E2EA]">$15.00 USDT</strong> for each qualified friend whose balance reaches{' '}
            <strong className="text-[#E2E2EA]">$500.00</strong> — unlocked once{' '}
            <strong className="text-[#E2E2EA]">10 verified users</strong> sign up with your code.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#D3C5AC] border border-[#262626] rounded-lg bg-[#0a0a0a] whitespace-nowrap">
            <Gift className="w-3.5 h-3.5 text-[#F0B90B]" />
            <span>$15.00 USDT / Referral</span>
          </div>
          <div
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border whitespace-nowrap ${
              stats.incomeActive
                ? 'bg-[#3FE397]/10 border-[#3FE397]/30 text-[#3FE397]'
                : 'bg-[#F0B90B]/10 border-[#F0B90B]/30 text-[#F0B90B]'
            }`}
          >
            {stats.incomeActive ? <Unlock className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
            <span>{stats.incomeActive ? 'Referral Income Active' : `Locked (${stats.verifiedSignupsCount}/10 Verified)`}</span>
          </div>
        </div>
      </div>

      {/* Error popup (project-wide): wrong message উপরে banner নয়, popup box-এ */}
      <ErrorPopupModal
        open={notice?.type === 'err'}
        message={notice?.text || ''}
        onClose={() => setNotice(null)}
      />
      {notice && notice.type === 'ok' && (
        <div
          className={`border text-xs px-4 py-3 rounded-lg flex items-center justify-between gap-3 ${
            notice.type === 'ok'
              ? 'border-[#3FE397]/30 bg-[#3FE397]/10 text-[#3FE397]'
              : 'border-[#ff3b3b]/30 bg-[#ff3b3b]/10 text-[#ff3b3b]'
          }`}
        >
          <span>{notice.text}</span>
          <button type="button" onClick={() => setNotice(null)} className="font-semibold hover:underline shrink-0">
            Dismiss
          </button>
        </div>
      )}

      {/* Top Row: Partner Invite Card + Activation Gate & Earnings */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Left: Referral Share & 3-Step Rules */}
        <div className="lg:col-span-7 border border-[#262626] rounded-xl bg-[#0a0a0a] p-6 flex flex-col justify-between space-y-5">
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-xs font-semibold text-[#F0B90B]">Partner Rewards Program</div>
                <h2 className="mt-0.5 text-xl font-bold text-[#E2E2EA]">
                  Invite Friends · Get $15.00 USDT Each + Milestones
                </h2>
              </div>
              <span className="text-xs font-mono-tabular font-semibold px-2.5 py-1 rounded-md bg-[#F0B90B]/10 text-[#F0B90B] border border-[#F0B90B]/30">
                Threshold: $500.00 Balance
              </span>
            </div>

            {/* 3-Step Rule Breakdown */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="border border-[#262626] rounded-lg bg-[#171717] p-3 space-y-1">
                <div className="text-xs font-semibold text-[#F0B90B]">Step 1 · Share &amp; Sign Up</div>
                <div className="text-xs font-semibold text-[#E2E2EA]">10 Verified Signups</div>
                <p className="text-xs text-[#9B8F79] leading-relaxed">
                  Reach 10 KYC-verified referrals to permanently activate referral payouts.
                </p>
              </div>
              <div className="border border-[#262626] rounded-lg bg-[#171717] p-3 space-y-1">
                <div className="text-xs font-semibold text-[#3FE397]">Step 2 · Balance Reach</div>
                <div className="text-xs font-semibold text-[#E2E2EA]">$500.00 Account Balance</div>
                <p className="text-xs text-[#9B8F79] leading-relaxed">
                  Each friend qualifies for $15.00 USDT once their balance reaches $500.00.
                </p>
              </div>
              <div className="border border-[#262626] rounded-lg bg-[#171717] p-3 space-y-1">
                <div className="text-xs font-semibold text-[#F0B90B]">Step 3 · Extra Tiers</div>
                <div className="text-xs font-semibold text-[#E2E2EA]">Up to $1,100 Milestones</div>
                <p className="text-xs text-[#9B8F79] leading-relaxed">
                  Unlock $100, $200, $300, and $500 extra tier rewards as your network scales.
                </p>
              </div>
            </div>
          </div>

          {/* Code & Shareable Link Box */}
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 pt-1">
            <div className="sm:col-span-5 bg-[#171717] border border-[#262626] rounded-lg p-3.5 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-xs text-[#9B8F79]">Referral Code</div>
                <div className="mt-0.5 text-base font-bold font-mono-tabular text-[#E2E2EA] truncate">
                  {referralCode}
                </div>
              </div>
              <button
                type="button"
                onClick={copyCode}
                className="min-h-[44px] px-3.5 py-2.5 text-xs font-bold bg-[#F0B90B] hover:bg-[#FFD87F] text-[#000000] rounded-lg transition-colors inline-flex items-center gap-1.5 shrink-0"
              >
                {copiedCode ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedCode ? 'Copied' : 'Copy'}</span>
              </button>
            </div>

            <div className="sm:col-span-7 bg-[#171717] border border-[#262626] rounded-lg p-3.5 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-xs text-[#9B8F79] flex items-center gap-1">
                  <Link2 className="w-3 h-3" />
                  <span>Invite Signup Link</span>
                </div>
                <div className="mt-0.5 text-xs font-mono-tabular text-[#D3C5AC] truncate">{referralLink}</div>
              </div>
              <button
                type="button"
                onClick={copyLink}
                className="min-h-[44px] px-3.5 py-2.5 text-xs font-medium bg-[#0d0d0d] hover:bg-[#262626] text-[#E2E2EA] border border-[#262626] rounded-lg transition-colors inline-flex items-center gap-1.5 shrink-0"
              >
                {copiedLink ? <Check className="w-3.5 h-3.5 text-[#3FE397]" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedLink ? 'Copied' : 'Copy Link'}</span>
              </button>
            </div>
          </div>
        </div>

        {/* Right: 10 Verified Signups Activation Gate & Earnings KPIs */}
        <div className="lg:col-span-5 border border-[#262626] rounded-xl bg-[#0a0a0a] p-6 flex flex-col justify-between space-y-5">
          {/* Activation Gate Meter */}
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShieldCheck className={`w-4 h-4 ${stats.incomeActive ? 'text-[#3FE397]' : 'text-[#F0B90B]'}`} />
                <span className="text-sm font-semibold text-[#E2E2EA]">Referral Income Activation</span>
              </div>
              <span className="text-xs font-bold font-mono-tabular text-[#E2E2EA]">
                {stats.verifiedSignupsCount} / {stats.requiredVerifiedSignups} Verified
              </span>
            </div>

            <div className="h-2.5 w-full bg-[#171717] rounded-full overflow-hidden border border-[#262626]">
              <div
                className={`h-full rounded-full transition-all duration-300 ${
                  stats.incomeActive ? 'bg-[#3FE397]' : 'bg-[#F0B90B]'
                }`}
                style={{ width: `${activationPct}%` }}
              />
            </div>

            <p className="text-xs text-[#9B8F79]">
              {stats.incomeActive ? (
                <span className="text-[#3FE397] font-medium">
                  Referral income is active! Every referral reaching $500.00 balance credits $15.00 USDT automatically.
                </span>
              ) : (
                <span>
                  <strong className="text-[#E2E2EA]">{remainingVerified} more verified signup{remainingVerified === 1 ? '' : 's'}</strong>{' '}
                  needed to activate referral income payouts.
                  {stats.queuedCount > 0 && (
                    <span className="text-[#F0B90B] font-medium">
                      {' '}
                      (${formatUsd(stats.queuedUsd)} queued from {stats.queuedCount} user
                      {stats.queuedCount === 1 ? '' : 's'} at $500+)
                    </span>
                  )}
                </span>
              )}
            </p>
          </div>

          {/* 3 Stat Tiles */}
          <div className="grid grid-cols-3 gap-3 pt-2 border-t border-[#262626]">
            <div className="bg-[#171717] border border-[#262626] rounded-lg p-3">
              <div className="text-xs text-[#9B8F79]">Total Invited</div>
              <div className="mt-1 text-lg font-bold font-mono-tabular text-[#E2E2EA]">
                {stats.totalInvitedCount}
              </div>
              <div className="text-xs text-[#9B8F79] font-mono-tabular mt-0.5">
                {stats.verifiedSignupsCount} verified
              </div>
            </div>
            <div className="bg-[#171717] border border-[#262626] rounded-lg p-3">
              <div className="text-xs text-[#9B8F79]">Reached $500</div>
              <div className="mt-1 text-lg font-bold font-mono-tabular text-[#F0B90B]">
                {stats.balanceQualifiedCount}
              </div>
              <div className="text-xs text-[#9B8F79] font-mono-tabular mt-0.5">
                {stats.creditedCount} paid
              </div>
            </div>
            <div className="bg-[#171717] border border-[#262626] rounded-lg p-3">
              <div className="text-xs text-[#9B8F79]">Total Rewards</div>
              <div className="mt-1 text-lg font-bold font-mono-tabular text-[#3FE397]">
                ${formatUsd(totalCombinedEarned)}
              </div>
              <div className="text-xs text-[#9B8F79] font-mono-tabular mt-0.5">
                +${formatUsd(stats.totalMilestoneEarnedUsd)} tier
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Main Split Below: Left 4-Col Vertical Milestone Stack | Right 8-Col Invited Users Progress */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Milestone Bonuses Left Vertical Stack */}
        <section className="lg:col-span-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-[#E2E2EA] flex items-center gap-2">
                <Award className="w-4 h-4 text-[#F0B90B]" />
                <span>Milestone Bonuses</span>
              </h2>
              <p className="text-xs text-[#9B8F79] mt-0.5">
                Cumulative cash tiers ($500+ referrals)
              </p>
            </div>
            <span className="text-xs font-mono-tabular text-[#9B8F79]">
              <strong className="text-[#3FE397] font-semibold">${formatUsd(stats.totalMilestoneEarnedUsd)}</strong>
            </span>
          </div>

          <div className="grid grid-cols-1 gap-3">
          {milestones.map((tier) => {
            const pct = Math.min(100, Math.round((tier.currentCount / Math.max(1, tier.targetCount)) * 100));
            const remainingRefs = Math.max(0, tier.targetCount - tier.currentCount);
            const canClaim = tier.unlocked && !tier.claimed;

            const tierThemeMap: Record<
              string,
              {
                card: string;
                title: string;
                dot: string;
                countBadge: string;
                bar: string;
                track: string;
                gapText: string;
                bonusText: string;
              }
            > = {
              TIER_10: {
                card: 'border-orange-500/30 bg-[#0a0a0a]',
                title: 'text-orange-400',
                dot: 'bg-orange-400',
                countBadge: 'bg-orange-500/10 text-orange-400 border-orange-500/30',
                bar: 'bg-orange-400',
                track: 'bg-[#171717]',
                gapText: 'text-orange-400',
                bonusText: 'text-orange-400',
              },
              TIER_25: {
                card: 'border-sky-500/30 bg-[#0a0a0a]',
                title: 'text-sky-400',
                dot: 'bg-sky-400',
                countBadge: 'bg-sky-500/10 text-sky-400 border-sky-500/30',
                bar: 'bg-sky-400',
                track: 'bg-[#171717]',
                gapText: 'text-sky-400',
                bonusText: 'text-sky-400',
              },
              TIER_50: {
                card: 'border-[#F0B90B]/40 bg-[#0a0a0a]',
                title: 'text-[#F0B90B]',
                dot: 'bg-[#F0B90B]',
                countBadge: 'bg-[#F0B90B]/10 text-[#F0B90B] border-[#F0B90B]/30',
                bar: 'bg-[#F0B90B]',
                track: 'bg-[#171717]',
                gapText: 'text-[#F0B90B]',
                bonusText: 'text-[#F0B90B]',
              },
              TIER_100: {
                card: 'border-emerald-500/30 bg-[#0a0a0a]',
                title: 'text-[#3FE397]',
                dot: 'bg-[#3FE397]',
                countBadge: 'bg-[#3FE397]/10 text-[#3FE397] border-[#3FE397]/30',
                bar: 'bg-[#3FE397]',
                track: 'bg-[#171717]',
                gapText: 'text-[#3FE397]',
                bonusText: 'text-[#3FE397]',
              },
            };

            const theme = tierThemeMap[tier.tierCode] || tierThemeMap.TIER_10;

            return (
              <div
                key={tier.tierCode}
                className={`border rounded-xl p-5 flex flex-col justify-between space-y-4 transition-colors ${
                  tier.claimed
                    ? 'border-[#3FE397]/30 bg-[#0a0a0a]'
                    : canClaim
                    ? 'border-[#F0B90B] bg-[#0a0a0a]'
                    : theme.card
                }`}
              >
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className={`inline-flex items-center gap-1.5 text-xs font-bold ${tier.claimed ? 'text-[#3FE397]' : theme.title}`}>
                      <span className={`w-2 h-2 rounded-full ${tier.claimed ? 'bg-[#3FE397]' : theme.dot}`} />
                      {tier.title}
                    </span>
                    {tier.claimed ? (
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#3FE397] bg-[#3FE397]/10 border border-[#3FE397]/30 px-2 py-0.5 rounded-md">
                        <CheckCircle2 className="w-3 h-3" />
                        Claimed
                      </span>
                    ) : canClaim ? (
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#F0B90B] bg-[#F0B90B]/10 border border-[#F0B90B]/30 px-2 py-0.5 rounded-md">
                        <Sparkles className="w-3 h-3" />
                        Ready
                      </span>
                    ) : (
                      <span className={`inline-flex items-center text-xs font-bold font-mono-tabular px-2 py-0.5 rounded-md border ${theme.countBadge}`}>
                        {tier.currentCount} / {tier.targetCount}
                      </span>
                    )}
                  </div>

                  <div className="flex items-baseline justify-between gap-2">
                    <div className={`text-2xl font-bold font-mono-tabular ${tier.claimed ? 'text-[#3FE397]' : theme.bonusText}`}>
                      +${formatUsd(tier.bonusUsd)}
                    </div>
                    <div className="text-xs font-medium text-[#9B8F79]">USDT Bonus</div>
                  </div>

                  <div className="text-xs text-[#9B8F79]">
                    Target: <strong className="font-mono-tabular text-[#E2E2EA]">{tier.targetCount}</strong> qualified referrals ($500+)
                  </div>

                  <div className={`h-2 w-full rounded-full overflow-hidden ${tier.claimed ? 'bg-[#171717]' : canClaim ? 'bg-[#171717]' : theme.track}`}>
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${
                        tier.claimed ? 'bg-[#3FE397]' : canClaim ? 'bg-[#F0B90B]' : theme.bar
                      }`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>

                {tier.claimed ? (
                  <div className="text-xs text-[#3FE397] font-mono-tabular pt-1">
                    Credited {tier.claimedAt ? formatDateTime(tier.claimedAt) : ''}
                  </div>
                ) : canClaim ? (
                  <button
                    type="button"
                    disabled={claimingTier === tier.tierCode}
                    onClick={() => handleClaimMilestone(tier)}
                    className="w-full py-2 text-xs font-bold bg-[#F0B90B] hover:bg-[#FFD87F] disabled:opacity-60 text-[#000000] rounded-lg transition-colors"
                  >
                    {claimingTier === tier.tierCode ? 'Claiming...' : `Claim +$${formatUsd(tier.bonusUsd)} USDT`}
                  </button>
                ) : (
                  <div className="flex items-center justify-between gap-2 text-xs pt-1">
                    <span className={`font-medium ${theme.gapText}`}>
                      {!stats.incomeActive && remainingRefs === 0
                        ? `Activate income (10 verified signups) to claim`
                        : `${remainingRefs} more $500+ referral${remainingRefs === 1 ? '' : 's'} needed`}
                    </span>
                    <span className="font-mono-tabular font-semibold text-[#9B8F79]">{pct}%</span>
                  </div>
                )}
              </div>
            );
          })}
          </div>
        </section>

        {/* Right 8 Cols: Invited Users & $500 Balance Progress Table */}
        <section className="lg:col-span-8 space-y-3 min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 text-[#9B8F79]" />
            <h2 className="text-base font-semibold text-[#E2E2EA]">Invited Users Progress</h2>
            <span className="text-xs text-[#9B8F79] font-mono-tabular">({referrals.length})</span>
          </div>

          <div className="flex flex-wrap items-center gap-1 p-1 bg-[#171717] border border-[#262626] rounded-lg">
            {(
              [
                ['ALL', 'All Invites'],
                ['CREDITED', 'Balance ≥ $500'],
                ['PENDING_BALANCE', 'Awaiting $500'],
                ['VERIFIED', 'Verified Only'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setInviteFilter(key)}
                className={`inline-flex min-h-[44px] items-center px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  inviteFilter === key ? 'bg-[#F0B90B] text-[#000000] font-bold' : 'text-[#9B8F79] hover:text-[#E2E2EA]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="border border-[#262626] rounded-xl bg-[#0a0a0a] overflow-hidden">
          {/* Mobile Card List (< 768px) */}
          <div className="md:hidden divide-y divide-[#1f1f1f]">
            {filteredReferrals.length === 0 ? (
              <div className="py-10 px-4 text-center text-xs text-[#9B8F79]">
                {referrals.length === 0 ? (
                  <>
                    No referred users yet. Share your code{' '}
                    <span className="font-mono-tabular font-semibold text-[#E2E2EA]">{referralCode}</span> to start
                    to qualify for $15.00 bonuses.
                  </>
                ) : (
                  'No invited users match this filter.'
                )}
              </div>
            ) : (
              filteredReferrals.map((r) => {
                const bal = Number(r.referred_balance ?? 0);
                const balPct = Math.min(100, Math.round((bal / 500) * 100));
                const isVerified = r.referred_kyc_status === 'VERIFIED';
                const isCredited = r.status === 'CREDITED_CLAIMABLE';
                const isQueued = !isCredited && Boolean(r.balance_qualified);
                return (
                  <div key={`mob-${r.id}`} className="p-4 space-y-2.5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-[#E2E2EA] truncate">{r.referred_name}</div>
                        <div className="text-xs text-[#9B8F79] truncate">{r.referred_email}</div>
                      </div>
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 text-xs font-semibold rounded-md border shrink-0 ${
                          isVerified
                            ? 'bg-[#3FE397]/10 border-[#3FE397]/30 text-[#3FE397]'
                            : 'bg-[#171717] border-[#262626] text-[#9B8F79]'
                        }`}
                      >
                        {isVerified ? <CheckCircle2 className="w-3 h-3" /> : null}
                        <span>{isVerified ? 'Verified' : 'Unverified'}</span>
                      </span>
                    </div>

                    <div className="bg-[#0d0d0d] rounded-xl p-2.5 space-y-1.5">
                      <div className="flex items-center justify-between text-xs font-mono-tabular">
                        <span className="font-semibold text-[#E2E2EA] flex items-center gap-1">
                          <Wallet className="w-3 h-3 text-[#9B8F79]" />${formatUsd(bal)}
                        </span>
                        <span className="text-[#9B8F79]">/ $500.00</span>
                      </div>
                      <div className="h-1.5 w-full bg-[#171717] rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full ${
                            bal >= 500 || isCredited ? 'bg-[#3FE397]' : 'bg-[#F0B90B]'
                          }`}
                          style={{ width: `${isCredited ? 100 : balPct}%` }}
                        />
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-mono-tabular text-[#9B8F79]">{formatDateTime(r.created_at)}</span>
                      <div className="text-right font-mono-tabular">
                        <span className="font-bold text-[#E2E2EA]">${formatUsd(r.bonus_amount)} USDT · </span>
                        {isCredited ? (
                          <span className="text-[#3FE397] font-semibold">Credited</span>
                        ) : isQueued ? (
                          <span className="text-[#F0B90B] font-semibold">Queued</span>
                        ) : (
                          <span className="text-[#9B8F79]">Pending</span>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#262626] text-xs font-medium text-[#9B8F79] bg-[#171717]">
                <th className="py-3 px-4">Referred User</th>
                <th className="py-3 px-4">Verification</th>
                <th className="py-3 px-4">Balance Toward $500.00</th>
                <th className="py-3 px-4">Joined</th>
                <th className="py-3 px-4 text-right">Reward</th>
                <th className="py-3 px-4 text-right">Payout Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#262626] text-xs">
              {filteredReferrals.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 px-4 text-center text-[#9B8F79]">
                    {referrals.length === 0 ? (
                      <>
                        No referred users yet. Share your code{' '}
                        <span className="font-mono-tabular font-semibold text-[#E2E2EA]">{referralCode}</span> to start
                        to qualify for $15.00 bonuses.
                      </>
                    ) : (
                      'No invited users match this filter.'
                    )}
                  </td>
                </tr>
              ) : (
                filteredReferrals.map((r) => {
                  const bal = Number(r.referred_balance ?? 0);
                  const balPct = Math.min(100, Math.round((bal / 500) * 100));
                  const isVerified = r.referred_kyc_status === 'VERIFIED';
                  const isCredited = r.status === 'CREDITED_CLAIMABLE';
                  const isQueued = !isCredited && Boolean(r.balance_qualified);
                  return (
                    <tr key={r.id} className="hover:bg-[#171717]">
                      <td className="py-3.5 px-4">
                        <div className="font-semibold text-[#E2E2EA]">{r.referred_name}</div>
                        <div className="text-[#9B8F79]">{r.referred_email}</div>
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 text-xs font-semibold rounded-md border ${
                            isVerified
                              ? 'bg-[#3FE397]/10 border-[#3FE397]/30 text-[#3FE397]'
                              : 'bg-[#171717] border-[#262626] text-[#9B8F79]'
                          }`}
                        >
                          {isVerified ? <CheckCircle2 className="w-3 h-3" /> : null}
                          <span>{isVerified ? 'Verified' : 'Unverified'}</span>
                        </span>
                      </td>
                      <td className="py-3.5 px-4 min-w-[190px]">
                        <div className="flex items-center justify-between text-xs font-mono-tabular mb-1">
                          <span className="font-semibold text-[#E2E2EA] flex items-center gap-1">
                            <Wallet className="w-3 h-3 text-[#9B8F79]" />${formatUsd(bal)}
                          </span>
                          <span className="text-[#9B8F79]">/ $500.00</span>
                        </div>
                        <div className="h-1.5 w-full bg-[#171717] rounded-full overflow-hidden">
                          <div
                            className={`h-full rounded-full ${
                              bal >= 500 || isCredited ? 'bg-[#3FE397]' : 'bg-[#F0B90B]'
                            }`}
                            style={{ width: `${isCredited ? 100 : balPct}%` }}
                          />
                        </div>
                      </td>
                      <td className="py-3.5 px-4 font-mono-tabular text-[#9B8F79] whitespace-nowrap">
                        {formatDateTime(r.created_at)}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono-tabular font-semibold text-[#E2E2EA] whitespace-nowrap">
                        ${formatUsd(r.bonus_amount)} USDT
                      </td>
                      <td className="py-3.5 px-4 text-right font-medium whitespace-nowrap">
                        {isCredited ? (
                          <span className="text-[#3FE397] font-semibold">Credited to Claimable</span>
                        ) : isQueued ? (
                          <span className="text-[#F0B90B] font-semibold">Queued · Needs 10 Verified</span>
                        ) : (
                          <span className="text-[#9B8F79]">Awaiting $500.00 Balance</span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
          </div>
        </div>
        </section>
      </div>
    </div>
  );
};
