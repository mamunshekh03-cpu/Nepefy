/**
 * Tracks P2P popups that were just shown so the matching notification event
 * does not play a second sound a moment later (or earlier).
 *
 * A popup and the notification for the same order arrive through different
 * channels (WebSocket order/message frame vs. NOTIFICATION_NEW), so both sides
 * mark the order here and check before playing a tone.
 */
const RECENT_POPUP_TTL_MS = 15_000;
const recentPopups = new Map<string, number>();

export function markP2pPopup(orderId?: string | null): void {
  if (!orderId) return;
  const now = Date.now();
  recentPopups.set(orderId, now);
  for (const [id, at] of recentPopups) {
    if (now - at > RECENT_POPUP_TTL_MS) recentPopups.delete(id);
  }
}

export function wasP2pPopupRecent(orderId?: string | null): boolean {
  if (!orderId) return false;
  const at = recentPopups.get(orderId);
  return Boolean(at && Date.now() - at < RECENT_POPUP_TTL_MS);
}

/**
 * Orders whose completion (success screen / receipt released) was already shown
 * inside the order room. The top-level banner checks this so the buyer is not
 * told "USDT Released" twice for the same order.
 */
const COMPLETION_SEEN_TTL_MS = 10 * 60_000;
const completionSeen = new Map<string, number>();

export function markP2pCompletionHandled(orderId?: string | null): void {
  if (!orderId) return;
  const now = Date.now();
  completionSeen.set(orderId, now);
  for (const [id, at] of completionSeen) {
    if (now - at > COMPLETION_SEEN_TTL_MS) completionSeen.delete(id);
  }
}

export function wasP2pCompletionHandled(orderId?: string | null): boolean {
  if (!orderId) return false;
  const at = completionSeen.get(orderId);
  return Boolean(at && Date.now() - at < COMPLETION_SEEN_TTL_MS);
}
