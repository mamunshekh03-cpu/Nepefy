const SOUND_PREF_KEY = 'nepefy_sound_enabled';

/** Bundled default notification tone (played the moment a notification arrives). */
export const DEFAULT_NOTIFICATION_SOUND_URL = '/sounds/notification.wav';

let audioCtx: AudioContext | null = null;
let audioEl: HTMLAudioElement | null = null;
let unlockRegistered = false;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!audioCtx) {
    audioCtx = new Ctx();
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function getAudioElement(): HTMLAudioElement | null {
  if (typeof window === 'undefined') return null;
  if (!audioEl) {
    audioEl = new Audio(DEFAULT_NOTIFICATION_SOUND_URL);
    audioEl.preload = 'auto';
    audioEl.volume = 0.9;
  }
  return audioEl;
}

export function isNotificationSoundEnabled(): boolean {
  if (typeof window === 'undefined') return true;
  const stored = window.localStorage.getItem(SOUND_PREF_KEY);
  return stored === null ? true : stored === '1';
}

export function setNotificationSoundEnabled(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem(SOUND_PREF_KEY, enabled ? '1' : '0');
}

/**
 * Mobile browsers block audio until the user has interacted with the page.
 * Prime both the WebAudio context and the <audio> element on the first tap /
 * keypress so a later notification can play its sound immediately.
 */
export function unlockNotificationAudio(): void {
  if (typeof window === 'undefined') return;
  getAudioContext();
  const audio = getAudioElement();
  if (!audio) return;
  try {
    audio.muted = true;
    const started = audio.play();
    if (started) {
      started
        .then(() => {
          audio.pause();
          audio.currentTime = 0;
          audio.muted = false;
        })
        .catch(() => {
          audio.muted = false;
        });
    }
  } catch {
    audio.muted = false;
  }
}

/** Register one-time gesture listeners that unlock notification audio. */
export function initNotificationAudioUnlock(): void {
  if (typeof window === 'undefined' || unlockRegistered) return;
  unlockRegistered = true;
  const events: Array<keyof WindowEventMap> = ['pointerdown', 'keydown', 'touchend'];
  events.forEach((event) => {
    window.addEventListener(event, unlockNotificationAudio, { once: true, passive: true });
  });
}

function playOscillatorTone(tone: 'info' | 'success' | 'alert'): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  try {
    const now = ctx.currentTime;
    const notes =
      tone === 'success'
        ? [587.33, 880.0] // D5 -> A5
        : tone === 'alert'
          ? [523.25, 440.0, 523.25] // C5 -> A4 -> C5
          : [659.25, 987.77]; // E5 -> B5

    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const start = now + idx * 0.085;
      const duration = 0.14;

      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);

      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.08, start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + duration + 0.02);
    });
  } catch {
    // Browser autoplay policy may block until user interaction
  }
}

export function playNotificationSound(tone: 'info' | 'success' | 'alert' = 'info'): void {
  if (!isNotificationSoundEnabled()) return;
  const audio = getAudioElement();
  if (audio) {
    try {
      audio.currentTime = 0;
      const started = audio.play();
      if (started) {
        started.catch(() => playOscillatorTone(tone));
        return;
      }
      return;
    } catch {
      // Fall through to the synthesized tone below.
    }
  }
  playOscillatorTone(tone);
}
