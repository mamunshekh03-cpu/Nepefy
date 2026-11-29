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
        className="h-9 px-3 bg-[#F7A600] hover:bg-[#FFB82E] text-[#0B0E11] text-xs font-bold rounded-lg transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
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
          className="h-9 px-2.5 border border-[#2B3139] bg-[#1E2329] hover:bg-[#252A32] text-[#EAECEF] text-xs font-medium rounded-lg transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
          title="Install on iPhone / iPad"
        >
          <Smartphone className="w-3.5 h-3.5 text-[#F7A600] shrink-0" />
          <span className="hidden sm:inline">Install App</span>
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
            <div className="w-full max-w-sm rounded-xl bg-[#161A1E] border border-[#2B3139] p-6 shadow-2xl">
              <div className="flex items-center justify-between border-b border-[#2B3139] pb-3">
                <div className="flex items-center gap-2.5">
                  <NepefyMark size={24} />
                  <h3 className="text-sm font-semibold text-[#EAECEF]">Install Nepefy on iPhone / iPad</h3>
                </div>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  className="p-1 text-[#848E9C] hover:text-[#EAECEF] rounded"
                  aria-label="Close instructions"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <ol className="mt-4 space-y-2 text-xs text-[#848E9C] leading-relaxed list-decimal list-inside">
                <li>
                  Tap the <strong className="text-[#EAECEF]">Share</strong> button in the Safari toolbar.
                </li>
                <li>
                  Scroll down and tap <strong className="text-[#EAECEF]">Add to Home Screen</strong>.
                </li>
                <li>
                  Tap <strong className="text-[#EAECEF]">Add</strong> to launch Nepefy in full-screen app mode.
                </li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-5 w-full h-9 rounded-lg bg-[#F7A600] hover:bg-[#FFB82E] text-[#0B0E11] text-xs font-bold transition-colors"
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
