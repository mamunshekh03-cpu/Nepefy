import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { NepefyLogo } from './NepefyLogo';
import { isStaleChunkError, reloadOnceForStaleChunk } from '../lib/staleChunk';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
  staleChunk: boolean;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '', staleChunk: false };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    const message = error?.message || 'An unexpected rendering error occurred.';
    return {
      hasError: true,
      message,
      staleChunk: isStaleChunkError(message),
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('[App ErrorBoundary]', error, info.componentStack);
    // A deploy replaced this build's hashed chunks. Recover automatically once;
    // if that already happened recently, show the reload prompt below instead.
    if (isStaleChunkError(error?.message)) {
      reloadOnceForStaleChunk();
    }
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#000000] flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-[#0a0a0a] border border-[#262626] rounded-2xl p-7 text-center space-y-4">
            <div className="flex justify-center pb-1">
              <NepefyLogo size="sm" />
            </div>
            <div className="w-11 h-11 rounded-xl bg-[#ff3b3b]/12 text-[#ff3b3b] flex items-center justify-center mx-auto">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div className="space-y-1.5">
              <h1 className="text-base font-bold text-[#E2E2EA]">
                {this.state.staleChunk ? 'Update available' : 'Something went wrong'}
              </h1>
              <p className="text-xs text-[#9B8F79] leading-relaxed">
                {this.state.staleChunk
                  ? 'A newer version of Nepefy is available. Reload to load the latest build — your balances and open orders are safe.'
                  : 'The interface encountered an unexpected error. Your balances and open orders remain safely stored on the server.'}
              </p>
              {this.state.message && !this.state.staleChunk && (
                <p className="text-xs font-mono text-[#9B8F79] pt-1 break-words">
                  {this.state.message}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex items-center justify-center gap-2 px-4 h-9 bg-[#F0B90B] hover:bg-[#FFD87F] text-[#000000] text-xs font-bold rounded-lg transition-colors cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Reload Exchange</span>
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
