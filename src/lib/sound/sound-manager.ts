/**
 * SoundManager — programmatic sound synthesis via Web Audio API.
 *
 * All sounds are generated on-demand with OscillatorNodes: no audio files,
 * no fetches, no decode latency. AudioContext is created lazily on the first
 * user gesture (autoplay policy) and shared for the lifetime of the page.
 */

import type { SoundConfig, SoundId } from './sound-types'

const STORAGE_KEY_MUTED = 'sound-muted'
const STORAGE_KEY_VOLUME = 'sound-volume'

const DEFAULT_CONFIGS: Record<SoundId, SoundConfig> = {
  click: { frequency: 660, type: 'triangle', duration: 0.2, gain: 0.35, attack: 0.005, release: 0.12 },
  hover: { frequency: 440, type: 'sine', duration: 0.12, gain: 0.08, attack: 0.01, release: 0.06 },
  start: {
    frequency: 392, type: 'triangle', duration: 0.6, gain: 0.3, attack: 0.01, release: 0.35,
    sweepTo: 784, harmony: { frequency: 523.25, type: 'sine', gain: 0.15 },
  },
  pause: { frequency: 440, type: 'sine', duration: 0.35, gain: 0.25, attack: 0.01, release: 0.2, sweepTo: 294 },
  score: { frequency: 880, type: 'triangle', duration: 0.25, gain: 0.3, attack: 0.005, release: 0.15, sweepTo: 1318 },
  gameOver: {
    frequency: 440, type: 'sawtooth', duration: 1.0, gain: 0.25, attack: 0.01, release: 0.6, sweepTo: 110,
    harmony: { frequency: 220, type: 'triangle', gain: 0.12 },
  },
  levelUp: {
    frequency: 523.25, type: 'triangle', duration: 0.8, gain: 0.3, attack: 0.01, release: 0.4, sweepTo: 1046.5,
    harmony: { frequency: 659.25, type: 'sine', gain: 0.18 },
  },
  combo: { frequency: 988, type: 'square', duration: 0.3, gain: 0.2, attack: 0.005, release: 0.15, sweepTo: 1568 },
  error: { frequency: 220, type: 'square', duration: 0.4, gain: 0.22, attack: 0.005, release: 0.25, sweepTo: 165 },
  shoot: { frequency: 600, type: 'square', duration: 0.1, gain: 0.15, attack: 0.001, release: 0.05, sweepTo: 400 },
  // Tone Drop musical notes (C4 to A4, sine wave, short and soft)
  note1: { frequency: 261.63, type: 'sine', duration: 0.3, gain: 0.25, attack: 0.01, release: 0.15 },
  note2: { frequency: 293.66, type: 'sine', duration: 0.3, gain: 0.25, attack: 0.01, release: 0.15 },
  note3: { frequency: 329.63, type: 'sine', duration: 0.3, gain: 0.25, attack: 0.01, release: 0.15 },
  note4: { frequency: 349.23, type: 'sine', duration: 0.3, gain: 0.25, attack: 0.01, release: 0.15 },
  note5: { frequency: 392.00, type: 'sine', duration: 0.3, gain: 0.25, attack: 0.01, release: 0.15 },
  note6: { frequency: 440.00, type: 'sine', duration: 0.3, gain: 0.25, attack: 0.01, release: 0.15 },
  // Tone Drop game event sounds
  toneDropStart: {
    frequency: 261.63, type: 'triangle', duration: 0.5, gain: 0.3, attack: 0.01, release: 0.3,
    harmony: { frequency: 392.00, type: 'sine', gain: 0.15 },
  },
  toneDropPause: { frequency: 440, type: 'sine', duration: 0.35, gain: 0.25, attack: 0.01, release: 0.2, sweepTo: 294 },
  toneDropGameOver: {
    frequency: 440, type: 'sawtooth', duration: 1.0, gain: 0.25, attack: 0.01, release: 0.6, sweepTo: 110,
    harmony: { frequency: 220, type: 'triangle', gain: 0.12 },
  },
  // Emergency landing new effects
  engineFire: {
    frequency: 220, type: 'square', duration: 0.4, gain: 0.15, attack: 0.005, release: 0.25,
  },
  touchdown: {
    frequency: 180, type: 'sine', duration: 0.15, gain: 0.2, attack: 0.001, release: 0.05,
  },
  crashExplosion: {
    frequency: 110, type: 'sawtooth', duration: 0.8, gain: 0.3, attack: 0.01, release: 0.5, sweepTo: 220,
  },
}

export class SoundManager {
  private audioContext: AudioContext | null = null
  private masterGain: GainNode | null = null
  private muted = false
  private volume = 1.0
  private disabled = false
  private reducedMotionQuery: MediaQueryList | null = null
  private configs: Record<SoundId, SoundConfig> = { ...DEFAULT_CONFIGS }
  private recentPlayTimes = new Map<SoundId, number>()

  constructor() {
    // Deliberately side-effect free: this runs during the provider's first
    // client render, and reading localStorage here would desync hydration
    // from the server HTML (stored prefs would change the rendered output).
    // Stored preferences load via refreshPrefs(), called post-hydration.
    this.initReducedMotionListener()
  }

  /** Read persisted mute/volume into state. Call after hydration, never during render. */
  refreshPrefs(): void {
    this.loadPreferences()
  }

  private initReducedMotionListener(): void {
    // Sound effects are not motion — they should not be disabled by
    // prefers-reduced-motion. This listener is kept for potential future
    // visual-only effects (e.g., screen shake), but does not disable audio.
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return
    try {
      this.reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)')
      // Intentionally NOT setting this.disabled = this.reducedMotionQuery.matches
      // Audio should play regardless of reduced-motion preference.
      const q = this.reducedMotionQuery as unknown as {
        addEventListener?: typeof MediaQueryList.prototype.addEventListener
        addListener?: (cb: (e: MediaQueryListEvent) => void) => void
      }
      if (q.addEventListener) {
        q.addEventListener('change', this.handleReducedMotionChange)
      } else if (q.addListener) {
        q.addListener(this.handleReducedMotionChange)
      }
    } catch {
      // matchMedia can throw in exotic embeds — reduced-motion then stays off
    }
  }

  private handleReducedMotionChange = (e: MediaQueryListEvent) => {
    // Sounds are not motion — do not disable on reduced-motion change
    // This could be used for visual-only effects in the future
    // this.disabled = e.matches
  }

  private loadPreferences(): void {
    if (typeof window === 'undefined' || !window.localStorage) return
    try {
      const m = window.localStorage.getItem(STORAGE_KEY_MUTED)
      if (m !== null) this.muted = m === 'true'
      const v = window.localStorage.getItem(STORAGE_KEY_VOLUME)
      if (v !== null) {
        const parsed = parseFloat(v)
        if (!Number.isNaN(parsed) && parsed >= 0 && parsed <= 1) this.volume = parsed
      }
    } catch {
      // localStorage unavailable (private mode, blocked) — defaults are fine
    }
  }

  private persist(key: string, value: string): void {
    if (typeof window === 'undefined' || !window.localStorage) return
    try {
      window.localStorage.setItem(key, value)
    } catch {
      // Non-fatal — preference just won't survive reload
    }
  }

  /**
   * Create/resume the AudioContext. Safe to call repeatedly; called lazily
   * from play() and explicitly from init() on first user interaction.
   */
  async init(): Promise<void> {
    this.ensureContext()
    if (this.audioContext && this.audioContext.state === 'suspended') {
      try {
        await this.audioContext.resume()
      } catch {
        // Resume can reject before a user gesture — play() will retry later.
      }
    }
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null
    if (!this.audioContext) {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      if (!Ctor) return null
      try {
        this.audioContext = new Ctor()
        this.masterGain = this.audioContext.createGain()
        this.masterGain.gain.value = this.muted ? 0 : this.volume
        this.masterGain.connect(this.audioContext.destination)
      } catch {
        return null
      }
    }
    return this.audioContext
  }

  play(soundId: SoundId): void {
    if (this.disabled || this.muted) return

    // Rate-limit identical sounds: max one per 40ms (button spam protection)
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now()
    const last = this.recentPlayTimes.get(soundId)
    if (last !== undefined && now - last < 40) return
    this.recentPlayTimes.set(soundId, now)

    const ctx = this.ensureContext()
    if (!ctx || !this.masterGain) return

    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {})
    }

    const config = this.configs[soundId]
    if (!config) return

    try {
      const t0 = ctx.currentTime
      const duration = config.duration
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()

      osc.type = config.type
      osc.frequency.setValueAtTime(config.frequency, t0)
      if (config.sweepTo !== undefined) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(1, config.sweepTo), t0 + duration)
      }

      // Attack/release envelope
      gain.gain.setValueAtTime(0.0001, t0)
      gain.gain.exponentialRampToValueAtTime(config.gain, t0 + config.attack)
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration - config.release >= config.attack
        ? t0 + duration
        : t0 + config.attack + config.release)

      osc.connect(gain)
      gain.connect(this.masterGain)
      osc.start(t0)
      osc.stop(t0 + duration + 0.05)

      if (config.harmony) {
        const osc2 = ctx.createOscillator()
        const gain2 = ctx.createGain()
        osc2.type = config.harmony.type
        osc2.frequency.setValueAtTime(config.harmony.frequency, t0)
        if (config.sweepTo !== undefined) {
          osc2.frequency.exponentialRampToValueAtTime(Math.max(1, config.sweepTo), t0 + duration)
        }
        gain2.gain.setValueAtTime(0.0001, t0)
        gain2.gain.exponentialRampToValueAtTime(config.harmony.gain, t0 + config.attack)
        gain2.gain.exponentialRampToValueAtTime(0.0001, t0 + duration)
        osc2.connect(gain2)
        gain2.connect(this.masterGain)
        osc2.start(t0)
        osc2.stop(t0 + duration + 0.05)
      }
    } catch {
      // Audio graph errors are non-fatal — silence is better than a crash
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted
    this.persist(STORAGE_KEY_MUTED, String(muted))
    if (this.masterGain) {
      this.masterGain.gain.value = muted ? 0 : this.volume
    }
  }

  setVolume(volume: number): void {
    this.volume = Math.min(1, Math.max(0, volume))
    this.persist(STORAGE_KEY_VOLUME, String(this.volume))
    if (this.masterGain) {
      this.masterGain.gain.value = this.muted ? 0 : this.volume
    }
  }

  isMuted(): boolean {
    return this.muted
  }

  getVolume(): number {
    return this.volume
  }

  dispose(): void {
    if (this.reducedMotionQuery) {
      const q = this.reducedMotionQuery as unknown as {
        removeEventListener?: typeof MediaQueryList.prototype.removeEventListener
        removeListener?: (cb: (e: MediaQueryListEvent) => void) => void
      }
      if (q.removeEventListener) {
        q.removeEventListener('change', this.handleReducedMotionChange)
      } else if (q.removeListener) {
        q.removeListener(this.handleReducedMotionChange)
      }
      this.reducedMotionQuery = null
    }
    if (this.audioContext) {
      this.audioContext.close().catch(() => {})
      this.audioContext = null
      this.masterGain = null
    }
  }
}
