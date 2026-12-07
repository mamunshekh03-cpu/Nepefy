import { useEffect, useRef } from 'react';

/**
 * Syncs an in-view mobile overlay/sub-screen with browser history so pressing
 * the Android/iOS hardware Back button closes the overlay instead of leaving
 * the current tab.
 */
export function useHistoryOverlay(isOpen: boolean, onClose: () => void, key: string): void {
  const pushedRef = useRef(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (typeof window === 'undefined') return;

    if (isOpen && !pushedRef.current) {
      const currentState =
        window.history.state && typeof window.history.state === 'object' ? window.history.state : {};
      if (currentState.nepefyOverlay !== key) {
        window.history.pushState({ ...currentState, nepefyOverlay: key }, '', window.location.href);
      }
      pushedRef.current = true;
    } else if (!isOpen && pushedRef.current) {
      pushedRef.current = false;
      const currentState =
        window.history.state && typeof window.history.state === 'object' ? window.history.state : {};
      if (currentState.nepefyOverlay === key) {
        window.history.back();
      }
    }
  }, [isOpen, key]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handlePopState = (event: PopStateEvent) => {
      if (!pushedRef.current) return;
      const state = event.state && typeof event.state === 'object' ? event.state : {};
      if (state.nepefyOverlay !== key) {
        pushedRef.current = false;
        onCloseRef.current();
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [key]);
}
