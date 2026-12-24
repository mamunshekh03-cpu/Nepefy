import React, { useEffect, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import type { CoinHolding, LedgerEntry, MarketPair, UserProfile } from '../types';
import { OverviewView } from './OverviewView';
import { WalletFundingView } from './WalletFundingView';

export type OverviewWalletSection = 'OVERVIEW' | 'WALLET' | 'DEPOSIT' | 'WITHDRAW' | 'SEND';

interface OverviewWalletViewProps {
  user: UserProfile;
  holdings: CoinHolding[];
  ledger: LedgerEntry[];
  markets: MarketPair[];
  onRefresh: () => Promise<void>;
  onNavigate: (tab: string, symbol?: string) => void;
  initialSection?: OverviewWalletSection;
  initialSectionNonce?: number;
}

export const OverviewWalletView: React.FC<OverviewWalletViewProps> = ({
  user,
  holdings,
  ledger,
  markets,
  onRefresh,
  onNavigate,
  initialSection = 'OVERVIEW',
  initialSectionNonce = 0,
}) => {
  const [section, setSection] = useState<OverviewWalletSection>(initialSection);
  const [fundingNonce, setFundingNonce] = useState(0);

  useEffect(() => {
    setSection(initialSection);
    if (initialSection === 'DEPOSIT' || initialSection === 'WITHDRAW' || initialSection === 'SEND') {
      setFundingNonce((n) => n + 1);
    }
  }, [initialSection, initialSectionNonce]);

  const selectSection = (next: OverviewWalletSection) => {
    setSection(next);
    if (next === 'DEPOSIT' || next === 'WITHDRAW' || next === 'SEND') {
      setFundingNonce((n) => n + 1);
    }
  };

  const handleOverviewNavigate = (tab: string, symbol?: string) => {
    if (tab === 'funding') {
      if (symbol === 'DEPOSIT' || symbol === 'WITHDRAW' || symbol === 'SEND') {
        onNavigate('payout', symbol);
      } else {
        selectSection('WALLET');
      }
      return;
    }
    onNavigate(tab, symbol);
  };

  const walletMode: 'DEPOSIT' | 'WITHDRAW' | 'SEND' | null =
    section === 'DEPOSIT' || section === 'WITHDRAW' || section === 'SEND' ? section : null;

  if (section === 'OVERVIEW') {
    return (
      <OverviewView
        user={user}
        holdings={holdings}
        ledger={ledger}
        markets={markets}
        onRefresh={onRefresh}
        onNavigate={handleOverviewNavigate}
      />
    );
  }

  return (
    <div className="space-y-4">
      <div>
        <button
          type="button"
          onClick={() => selectSection('OVERVIEW')}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#262626] bg-[#0d0d0d] px-3 text-xs font-semibold text-[#9B8F79] hover:border-[#F0B90B]/40 hover:text-[#F0B90B] transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
          <span>Back to Overview</span>
        </button>
      </div>

      <WalletFundingView
        user={user}
        holdings={holdings}
        ledger={ledger}
        markets={markets}
        onRefresh={onRefresh}
        view="WALLET"
        initialMode={walletMode}
        initialModeNonce={fundingNonce}
        onNavigateTab={(t) => onNavigate(t)}
        onOpenPayout={(mode) => onNavigate('payout', mode)}
      />
    </div>
  );
};
