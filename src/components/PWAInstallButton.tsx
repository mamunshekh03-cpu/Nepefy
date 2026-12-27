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
        className="min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 sm:h-9 px-3 bg-[#ffb732] hover:bg-[#ffb732] text-[#000000] text-xs font-bold rounded-lg transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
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
          className="min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 sm:h-9 px-2.5 border border-[#16181f] bg-[#030304] hover:bg-[#030304] text-[#f4f5f7] text-xs font-medium rounded-lg transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
          title="Install on iPhone / iPad"
        >
          <Smartphone className="w-3.5 h-3.5 text-[#ffb732] shrink-0" />
          <span className="hidden sm:inline">Install App</span>
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
            <div className="w-full max-w-sm max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-xl bg-[#000000] border border-[#16181f] p-6 shadow-2xl">
              <div className="flex items-center justify-between border-b border-[#16181f] pb-3">
                <div className="flex items-center gap-2.5">
                  <NepefyMark size={24} />
                  <h3 className="text-sm font-semibold text-[#f4f5f7]">Install Nepefy on iPhone / iPad</h3>
                </div>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  className="-mr-2 inline-flex h-11 w-11 shrink-0 items-center justify-center text-[#a1a5b4] hover:text-[#f4f5f7] rounded"
                  aria-label="Close instructions"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <ol className="mt-4 space-y-2 text-xs text-[#a1a5b4] leading-relaxed list-decimal list-inside">
                <li>
                  Tap the <strong className="text-[#f4f5f7]">Share</strong> button in the Safari toolbar.
                </li>
                <li>
                  Scroll down and tap <strong className="text-[#f4f5f7]">Add to Home Screen</strong>.
                </li>
                <li>
                  Tap <strong className="text-[#f4f5f7]">Add</strong> to launch Nepefy in full-screen app mode.
                </li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-5 w-full min-h-[44px] sm:min-h-0 sm:h-9 rounded-lg bg-[#ffb732] hover:bg-[#ffb732] text-[#000000] text-xs font-bold transition-colors"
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
