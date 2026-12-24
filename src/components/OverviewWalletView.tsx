import React, { useEffect, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  History,
  LayoutDashboard,
  Send,
  Wallet as WalletIcon,
} from 'lucide-react';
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

const SECTION_TABS: Array<{
  key: OverviewWalletSection;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { key: 'OVERVIEW', label: 'Overview', icon: LayoutDashboard },
  { key: 'WALLET', label: 'Wallet', icon: WalletIcon },
  { key: 'DEPOSIT', label: 'Deposit', icon: ArrowDownLeft },
  { key: 'WITHDRAW', label: 'Withdraw', icon: ArrowUpRight },
  { key: 'SEND', label: 'Send', icon: Send },
];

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
        selectSection(symbol);
      } else {
        selectSection('WALLET');
      }
      return;
    }
    onNavigate(tab, symbol);
  };

  const walletMode: 'DEPOSIT' | 'WITHDRAW' | 'SEND' | null =
    section === 'DEPOSIT' || section === 'WITHDRAW' || section === 'SEND' ? section : null;

  return (
    <div className="space-y-4">
      {/* Unified clean global-style workspace bar */}
      <div className="flex items-center justify-between gap-2 pb-2 border-b border-white/[0.08] overflow-x-auto no-scrollbar">
        <div
          role="tablist"
          aria-label="Overview and Wallet sections"
          className="inline-flex items-center gap-1 rounded-xl border border-[#262626] bg-[#0d0d0d] p-1 shrink-0"
        >
          {SECTION_TABS.map((tab) => {
            const Icon = tab.icon;
            const active = section === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => selectSection(tab.key)}
                className={`h-8 px-3 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-[#F0B90B] text-[#000000]'
                    : 'text-[#9B8F79] hover:text-[#E2E2EA] hover:bg-white/[0.04]'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => onNavigate('history')}
          className="h-8 px-3 rounded-lg border border-[#262626] bg-[#0d0d0d] text-xs font-semibold text-[#9B8F79] hover:text-[#F0B90B] hover:border-[#F0B90B]/40 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <History className="w-3.5 h-3.5 shrink-0" />
          <span>History</span>
        </button>
      </div>

      {section === 'OVERVIEW' ? (
        <OverviewView
          user={user}
          holdings={holdings}
          ledger={ledger}
          markets={markets}
          onRefresh={onRefresh}
          onNavigate={handleOverviewNavigate}
        />
      ) : (
        <WalletFundingView
          user={user}
          holdings={holdings}
          ledger={ledger}
          markets={markets}
          onRefresh={onRefresh}
          initialMode={walletMode}
          initialModeNonce={fundingNonce}
          onNavigateTab={(t) => onNavigate(t)}
        />
      )}
    </div>
  );
};
