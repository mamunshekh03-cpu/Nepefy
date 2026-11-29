import React, { useCallback, useEffect, useMemo, useState } from 'react';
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
        <div className="h-8 w-56 bg-[#161A1E] border border-[#2B3139] rounded-lg" />
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 h-60 border border-[#2B3139] rounded-xl bg-[#161A1E]" />
          <div className="lg:col-span-5 h-60 border border-[#2B3139] rounded-xl bg-[#161A1E]" />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[#2B3139]">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-[#EAECEF]">Referral Program &amp; Milestone Bonuses</h1>
          <p className="text-xs text-[#848E9C] mt-0.5">
            Earn <strong className="text-[#EAECEF]">$15.00 USDT</strong> per qualified friend whose balance reaches{' '}
            <strong className="text-[#EAECEF]">$500.00</strong> — unlocked once{' '}
            <strong className="text-[#EAECEF]">10 verified users</strong> sign up with your code.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#B7BDC6] border border-[#2B3139] rounded-lg bg-[#161A1E] whitespace-nowrap">
            <Gift className="w-3.5 h-3.5 text-[#F7A600]" />
            <span>$15.00 USDT / Referral</span>
          </div>
          <div
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border whitespace-nowrap ${
              stats.incomeActive
                ? 'bg-[#0ECB81]/10 border-[#0ECB81]/30 text-[#0ECB81]'
                : 'bg-[#F7A600]/10 border-[#F7A600]/30 text-[#F7A600]'
            }`}
          >
            {stats.incomeActive ? <Unlock className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
            <span>{stats.incomeActive ? 'Referral Income Active' : `Locked (${stats.verifiedSignupsCount}/10 Verified)`}</span>
          </div>
        </div>
      </div>

      {notice && (
        <div
          className={`border text-xs px-4 py-3 rounded-lg flex items-center justify-between gap-3 ${
            notice.type === 'ok'
              ? 'border-[#0ECB81]/30 bg-[#0ECB81]/10 text-[#0ECB81]'
              : 'border-[#F6465D]/30 bg-[#F6465D]/10 text-[#F6465D]'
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
        <div className="lg:col-span-7 border border-[#2B3139] rounded-xl bg-[#161A1E] p-6 flex flex-col justify-between space-y-5">
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-xs font-semibold text-[#F7A600]">Partner Rewards Program</div>
                <h2 className="mt-0.5 text-xl font-bold text-[#EAECEF]">
                  Invite Friends · Earn $15.00 USDT Each + Milestones
                </h2>
              </div>
              <span className="text-xs font-mono-tabular font-semibold px-2.5 py-1 rounded-md bg-[#F7A600]/10 text-[#F7A600] border border-[#F7A600]/30">
                Threshold: $500.00 Balance
              </span>
            </div>

            {/* 3-Step Rule Breakdown */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="border border-[#2B3139] rounded-lg bg-[#1E2329] p-3 space-y-1">
                <div className="text-[11px] font-semibold text-[#F7A600]">Step 1 · Share &amp; Sign Up</div>
                <div className="text-xs font-semibold text-[#EAECEF]">10 Verified Signups</div>
                <p className="text-[11px] text-[#848E9C] leading-relaxed">
                  Reach 10 KYC-verified referrals to permanently activate referral payouts.
                </p>
              </div>
              <div className="border border-[#2B3139] rounded-lg bg-[#1E2329] p-3 space-y-1">
                <div className="text-[11px] font-semibold text-[#0ECB81]">Step 2 · Balance Reach</div>
                <div className="text-xs font-semibold text-[#EAECEF]">$500.00 Account Balance</div>
                <p className="text-[11px] text-[#848E9C] leading-relaxed">
                  Each friend qualifies for $15.00 USDT once their balance reaches $500.00.
                </p>
              </div>
              <div className="border border-[#2B3139] rounded-lg bg-[#1E2329] p-3 space-y-1">
                <div className="text-[11px] font-semibold text-[#F7A600]">Step 3 · Extra Tiers</div>
                <div className="text-xs font-semibold text-[#EAECEF]">Up to $1,100 Milestones</div>
                <p className="text-[11px] text-[#848E9C] leading-relaxed">
                  Unlock $100, $200, $300, and $500 extra tier rewards as your network scales.
                </p>
              </div>
            </div>
          </div>

          {/* Code & Shareable Link Box */}
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 pt-1">
            <div className="sm:col-span-5 bg-[#1E2329] border border-[#2B3139] rounded-lg p-3.5 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-[11px] text-[#848E9C]">Referral Code</div>
                <div className="mt-0.5 text-base font-bold font-mono-tabular text-[#EAECEF] truncate">
                  {referralCode}
                </div>
              </div>
              <button
                type="button"
                onClick={copyCode}
                className="px-3 py-1.5 text-xs font-bold bg-[#F7A600] hover:bg-[#FFB82E] text-[#0B0E11] rounded-lg transition-colors inline-flex items-center gap-1.5 shrink-0"
              >
                {copiedCode ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedCode ? 'Copied' : 'Copy'}</span>
              </button>
            </div>

            <div className="sm:col-span-7 bg-[#1E2329] border border-[#2B3139] rounded-lg p-3.5 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-[11px] text-[#848E9C] flex items-center gap-1">
                  <Link2 className="w-3 h-3" />
                  <span>Invite Signup Link</span>
                </div>
                <div className="mt-0.5 text-xs font-mono-tabular text-[#B7BDC6] truncate">{referralLink}</div>
              </div>
              <button
                type="button"
                onClick={copyLink}
                className="px-3 py-1.5 text-xs font-medium bg-[#12161C] hover:bg-[#252A32] text-[#EAECEF] border border-[#2B3139] rounded-lg transition-colors inline-flex items-center gap-1.5 shrink-0"
              >
                {copiedLink ? <Check className="w-3.5 h-3.5 text-[#0ECB81]" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedLink ? 'Copied' : 'Copy Link'}</span>
              </button>
            </div>
          </div>
        </div>

        {/* Right: 10 Verified Signups Activation Gate & Earnings KPIs */}
        <div className="lg:col-span-5 border border-[#2B3139] rounded-xl bg-[#161A1E] p-6 flex flex-col justify-between space-y-5">
          {/* Activation Gate Meter */}
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShieldCheck className={`w-4 h-4 ${stats.incomeActive ? 'text-[#0ECB81]' : 'text-[#F7A600]'}`} />
                <span className="text-sm font-semibold text-[#EAECEF]">Referral Income Activation</span>
              </div>
              <span className="text-xs font-bold font-mono-tabular text-[#EAECEF]">
                {stats.verifiedSignupsCount} / {stats.requiredVerifiedSignups} Verified
              </span>
            </div>

            <div className="h-2.5 w-full bg-[#1E2329] rounded-full overflow-hidden border border-[#2B3139]">
              <div
                className={`h-full rounded-full transition-all duration-300 ${
                  stats.incomeActive ? 'bg-[#0ECB81]' : 'bg-[#F7A600]'
                }`}
                style={{ width: `${activationPct}%` }}
              />
            </div>

            <p className="text-xs text-[#848E9C]">
              {stats.incomeActive ? (
                <span className="text-[#0ECB81] font-medium">
                  Referral income is active! Every referral reaching $500.00 balance credits $15.00 USDT automatically.
                </span>
              ) : (
                <span>
                  <strong className="text-[#EAECEF]">{remainingVerified} more verified signup{remainingVerified === 1 ? '' : 's'}</strong>{' '}
                  needed to activate referral income payouts.
                  {stats.queuedCount > 0 && (
                    <span className="text-[#F7A600] font-medium">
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
          <div className="grid grid-cols-3 gap-3 pt-2 border-t border-[#2B3139]">
            <div className="bg-[#1E2329] border border-[#2B3139] rounded-lg p-3">
              <div className="text-[11px] text-[#848E9C]">Total Invited</div>
              <div className="mt-1 text-lg font-bold font-mono-tabular text-[#EAECEF]">
                {stats.totalInvitedCount}
              </div>
              <div className="text-[10px] text-[#707A8A] font-mono-tabular mt-0.5">
                {stats.verifiedSignupsCount} verified
              </div>
            </div>
            <div className="bg-[#1E2329] border border-[#2B3139] rounded-lg p-3">
              <div className="text-[11px] text-[#848E9C]">Reached $500</div>
              <div className="mt-1 text-lg font-bold font-mono-tabular text-[#F7A600]">
                {stats.balanceQualifiedCount}
              </div>
              <div className="text-[10px] text-[#707A8A] font-mono-tabular mt-0.5">
                {stats.creditedCount} paid
              </div>
            </div>
            <div className="bg-[#1E2329] border border-[#2B3139] rounded-lg p-3">
              <div className="text-[11px] text-[#848E9C]">Total Earned</div>
              <div className="mt-1 text-lg font-bold font-mono-tabular text-[#0ECB81]">
                ${formatUsd(totalCombinedEarned)}
              </div>
              <div className="text-[10px] text-[#707A8A] font-mono-tabular mt-0.5">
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
              <h2 className="text-sm font-bold text-[#EAECEF] flex items-center gap-2">
                <Award className="w-4 h-4 text-[#F7A600]" />
                <span>Milestone Bonuses</span>
              </h2>
              <p className="text-[11px] text-[#848E9C] mt-0.5">
                Cumulative cash tiers ($500+ referrals)
              </p>
            </div>
            <span className="text-xs font-mono-tabular text-[#848E9C]">
              <strong className="text-[#0ECB81] font-semibold">${formatUsd(stats.totalMilestoneEarnedUsd)}</strong>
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
                card: 'border-orange-500/30 bg-[#161A1E]',
                title: 'text-orange-400',
                dot: 'bg-orange-400',
                countBadge: 'bg-orange-500/10 text-orange-400 border-orange-500/30',
                bar: 'bg-orange-400',
                track: 'bg-[#1E2329]',
                gapText: 'text-orange-400',
                bonusText: 'text-orange-400',
              },
              TIER_25: {
                card: 'border-sky-500/30 bg-[#161A1E]',
                title: 'text-sky-400',
                dot: 'bg-sky-400',
                countBadge: 'bg-sky-500/10 text-sky-400 border-sky-500/30',
                bar: 'bg-sky-400',
                track: 'bg-[#1E2329]',
                gapText: 'text-sky-400',
                bonusText: 'text-sky-400',
              },
              TIER_50: {
                card: 'border-[#F7A600]/40 bg-[#161A1E]',
                title: 'text-[#F7A600]',
                dot: 'bg-[#F7A600]',
                countBadge: 'bg-[#F7A600]/10 text-[#F7A600] border-[#F7A600]/30',
                bar: 'bg-[#F7A600]',
                track: 'bg-[#1E2329]',
                gapText: 'text-[#F7A600]',
                bonusText: 'text-[#F7A600]',
              },
              TIER_100: {
                card: 'border-emerald-500/30 bg-[#161A1E]',
                title: 'text-[#0ECB81]',
                dot: 'bg-[#0ECB81]',
                countBadge: 'bg-[#0ECB81]/10 text-[#0ECB81] border-[#0ECB81]/30',
                bar: 'bg-[#0ECB81]',
                track: 'bg-[#1E2329]',
                gapText: 'text-[#0ECB81]',
                bonusText: 'text-[#0ECB81]',
              },
            };

            const theme = tierThemeMap[tier.tierCode] || tierThemeMap.TIER_10;

            return (
              <div
                key={tier.tierCode}
                className={`border rounded-xl p-5 flex flex-col justify-between space-y-4 transition-colors ${
                  tier.claimed
                    ? 'border-[#0ECB81]/30 bg-[#161A1E]'
                    : canClaim
                    ? 'border-[#F7A600] bg-[#161A1E]'
                    : theme.card
                }`}
              >
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className={`inline-flex items-center gap-1.5 text-xs font-bold ${tier.claimed ? 'text-[#0ECB81]' : theme.title}`}>
                      <span className={`w-2 h-2 rounded-full ${tier.claimed ? 'bg-[#0ECB81]' : theme.dot}`} />
                      {tier.title}
                    </span>
                    {tier.claimed ? (
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0ECB81] bg-[#0ECB81]/10 border border-[#0ECB81]/30 px-2 py-0.5 rounded-md">
                        <CheckCircle2 className="w-3 h-3" />
                        Claimed
                      </span>
                    ) : canClaim ? (
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#F7A600] bg-[#F7A600]/10 border border-[#F7A600]/30 px-2 py-0.5 rounded-md">
                        <Sparkles className="w-3 h-3" />
                        Ready
                      </span>
                    ) : (
                      <span className={`inline-flex items-center text-[11px] font-bold font-mono-tabular px-2 py-0.5 rounded-md border ${theme.countBadge}`}>
                        {tier.currentCount} / {tier.targetCount}
                      </span>
                    )}
                  </div>

                  <div className="flex items-baseline justify-between gap-2">
                    <div className={`text-2xl font-bold font-mono-tabular ${tier.claimed ? 'text-[#0ECB81]' : theme.bonusText}`}>
                      +${formatUsd(tier.bonusUsd)}
                    </div>
                    <div className="text-xs font-medium text-[#848E9C]">USDT Bonus</div>
                  </div>

                  <div className="text-xs text-[#848E9C]">
                    Target: <strong className="font-mono-tabular text-[#EAECEF]">{tier.targetCount}</strong> qualified referrals ($500+)
                  </div>

                  <div className={`h-2 w-full rounded-full overflow-hidden ${tier.claimed ? 'bg-[#1E2329]' : canClaim ? 'bg-[#1E2329]' : theme.track}`}>
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${
                        tier.claimed ? 'bg-[#0ECB81]' : canClaim ? 'bg-[#F7A600]' : theme.bar
                      }`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>

                {tier.claimed ? (
                  <div className="text-[11px] text-[#0ECB81] font-mono-tabular pt-1">
                    Credited {tier.claimedAt ? formatDateTime(tier.claimedAt) : ''}
                  </div>
                ) : canClaim ? (
                  <button
                    type="button"
                    disabled={claimingTier === tier.tierCode}
                    onClick={() => handleClaimMilestone(tier)}
                    className="w-full py-2 text-xs font-bold bg-[#F7A600] hover:bg-[#FFB82E] disabled:opacity-60 text-[#0B0E11] rounded-lg transition-colors"
                  >
                    {claimingTier === tier.tierCode ? 'Claiming...' : `Claim +$${formatUsd(tier.bonusUsd)} USDT`}
                  </button>
                ) : (
                  <div className="flex items-center justify-between gap-2 text-[11px] pt-1">
                    <span className={`font-medium ${theme.gapText}`}>
                      {!stats.incomeActive && remainingRefs === 0
                        ? `Activate income (10 verified signups) to claim`
                        : `${remainingRefs} more $500+ referral${remainingRefs === 1 ? '' : 's'} needed`}
                    </span>
                    <span className="font-mono-tabular font-semibold text-[#848E9C]">{pct}%</span>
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
            <Users className="w-4 h-4 text-[#848E9C]" />
            <h2 className="text-base font-semibold text-[#EAECEF]">Invited Users Progress</h2>
            <span className="text-xs text-[#848E9C] font-mono-tabular">({referrals.length})</span>
          </div>

          <div className="flex flex-wrap items-center gap-1 p-1 bg-[#1E2329] border border-[#2B3139] rounded-lg">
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
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  inviteFilter === key ? 'bg-[#F7A600] text-[#0B0E11] font-bold' : 'text-[#848E9C] hover:text-[#EAECEF]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="border border-[#2B3139] rounded-xl bg-[#161A1E] overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#2B3139] text-xs font-medium text-[#848E9C] bg-[#1E2329]">
                <th className="py-3 px-4">Referred User</th>
                <th className="py-3 px-4">Verification</th>
                <th className="py-3 px-4">Balance Toward $500.00</th>
                <th className="py-3 px-4">Joined</th>
                <th className="py-3 px-4 text-right">Reward</th>
                <th className="py-3 px-4 text-right">Payout Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#2B3139] text-xs">
              {filteredReferrals.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 px-4 text-center text-[#848E9C]">
                    {referrals.length === 0 ? (
                      <>
                        No referred users yet. Share your code{' '}
                        <span className="font-mono-tabular font-semibold text-[#EAECEF]">{referralCode}</span> to start
                        earning $15.00 bonuses.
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
                    <tr key={r.id} className="hover:bg-[#1E2329]">
                      <td className="py-3.5 px-4">
                        <div className="font-semibold text-[#EAECEF]">{r.referred_name}</div>
                        <div className="text-[#848E9C]">{r.referred_email}</div>
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold rounded-md border ${
                            isVerified
                              ? 'bg-[#0ECB81]/10 border-[#0ECB81]/30 text-[#0ECB81]'
                              : 'bg-[#1E2329] border-[#2B3139] text-[#848E9C]'
                          }`}
                        >
                          {isVerified ? <CheckCircle2 className="w-3 h-3" /> : null}
                          <span>{isVerified ? 'Verified' : 'Unverified'}</span>
                        </span>
                      </td>
                      <td className="py-3.5 px-4 min-w-[190px]">
                        <div className="flex items-center justify-between text-[11px] font-mono-tabular mb-1">
                          <span className="font-semibold text-[#EAECEF] flex items-center gap-1">
                            <Wallet className="w-3 h-3 text-[#848E9C]" />${formatUsd(bal)}
                          </span>
                          <span className="text-[#707A8A]">/ $500.00</span>
                        </div>
                        <div className="h-1.5 w-full bg-[#1E2329] rounded-full overflow-hidden">
                          <div
                            className={`h-full rounded-full ${
                              bal >= 500 || isCredited ? 'bg-[#0ECB81]' : 'bg-[#F7A600]'
                            }`}
                            style={{ width: `${isCredited ? 100 : balPct}%` }}
                          />
                        </div>
                      </td>
                      <td className="py-3.5 px-4 font-mono-tabular text-[#848E9C] whitespace-nowrap">
                        {formatDateTime(r.created_at)}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono-tabular font-semibold text-[#EAECEF] whitespace-nowrap">
                        ${formatUsd(r.bonus_amount)} USDT
                      </td>
                      <td className="py-3.5 px-4 text-right font-medium whitespace-nowrap">
                        {isCredited ? (
                          <span className="text-[#0ECB81] font-semibold">Credited to Claimable</span>
                        ) : isQueued ? (
                          <span className="text-[#F7A600] font-semibold">Queued · Needs 10 Verified</span>
                        ) : (
                          <span className="text-[#848E9C]">Awaiting $500.00 Balance</span>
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
      </div>
    </div>
  );
};
