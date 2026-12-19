import React from 'react';

interface TabLoadingProps {
  label?: string;
  className?: string;
}

/**
 * Binance-style tab switch skeleton: a gold bar with an animated equalizer.
 * Shown briefly while the next main-navigation tab renders.
 */
export const TabLoading: React.FC<TabLoadingProps> = ({ label = 'Loading', className = '' }) => (
  <div
    className={`flex min-h-[45vh] w-full items-center justify-center px-4 py-12 ${className}`}
    role="status"
    aria-live="polite"
    aria-label={label}
  >
    <div className="relative flex h-16 w-full max-w-2xl items-center justify-center overflow-hidden rounded-xl bg-[#F0B90B] shadow-[inset_0_1px_0_rgba(255,255,255,0.25)]">
      <div className="flex items-end gap-1.5">
        {[10, 18, 26, 16, 22].map((height, i) => (
          <span
            key={i}
            className="tab-loader-bar w-1.5 rounded-sm bg-[#1a1200]"
            style={{ height, animationDelay: `${i * 0.11}s` }}
          />
        ))}
      </div>
    </div>
  </div>
);
