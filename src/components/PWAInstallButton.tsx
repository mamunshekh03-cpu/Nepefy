import React, { useState } from 'react';
import { Download, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { NepefyMark } from './NepefyLogo';

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        className="min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 sm:h-9 px-3 bg-[#F0B90B] hover:bg-[#FFD87F] text-[#000000] text-xs font-bold rounded-lg transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
        title="Install Nepefy App"
      >
        <Download className="w-3.5 h-3.5 shrink-0" />
        <span className="hidden sm:inline">Install App</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 sm:h-9 px-2.5 border border-[#262626] bg-[#171717] hover:bg-[#262626] text-[#E2E2EA] text-xs font-medium rounded-lg transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
          title="Install on iPhone / iPad"
        >
          <Smartphone className="w-3.5 h-3.5 text-[#F0B90B] shrink-0" />
          <span className="hidden sm:inline">Install App</span>
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
            <div className="w-full max-w-sm max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-xl bg-[#0a0a0a] border border-[#262626] p-6 shadow-2xl">
              <div className="flex items-center justify-between border-b border-[#262626] pb-3">
                <div className="flex items-center gap-2.5">
                  <NepefyMark size={24} />
                  <h3 className="text-sm font-semibold text-[#E2E2EA]">Install Nepefy on iPhone / iPad</h3>
                </div>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  className="-mr-2 inline-flex h-11 w-11 shrink-0 items-center justify-center text-[#9B8F79] hover:text-[#E2E2EA] rounded"
                  aria-label="Close instructions"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <ol className="mt-4 space-y-2 text-xs text-[#9B8F79] leading-relaxed list-decimal list-inside">
                <li>
                  Tap the <strong className="text-[#E2E2EA]">Share</strong> button in the Safari toolbar.
                </li>
                <li>
                  Scroll down and tap <strong className="text-[#E2E2EA]">Add to Home Screen</strong>.
                </li>
                <li>
                  Tap <strong className="text-[#E2E2EA]">Add</strong> to launch Nepefy in full-screen app mode.
                </li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-5 w-full min-h-[44px] sm:min-h-0 sm:h-9 rounded-lg bg-[#F0B90B] hover:bg-[#FFD87F] text-[#000000] text-xs font-bold transition-colors"
              >
                Got it
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};
