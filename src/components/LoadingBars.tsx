import React from 'react';

interface LoadingBarsProps {
  /** Extra classes for the wrapper (colour comes from the parent's text colour). */
  className?: string;
  size?: 'sm' | 'md';
}

/**
 * Small animated equalizer used inside buttons while an async action runs.
 * The bars inherit `currentColor`, so they stay readable on gold, green or red CTAs.
 */
export const LoadingBars: React.FC<LoadingBarsProps> = ({ className = '', size = 'md' }) => {
  const heights = size === 'sm' ? [4, 8, 11, 6, 9] : [7, 12, 18, 10, 15];
  const width = size === 'sm' ? 'w-[2px]' : 'w-1.5';
  const gap = size === 'sm' ? 'gap-1.5' : 'gap-2';
  return (
    <span className={`inline-flex items-end ${gap} ${className}`} aria-hidden="true">
      {heights.map((height, i) => (
        <span
          key={i}
          className={`loading-bar ${width} rounded-sm bg-current`}
          style={{ height, animationDelay: `${i * 0.11}s` }}
        />
      ))}
    </span>
  );
};
