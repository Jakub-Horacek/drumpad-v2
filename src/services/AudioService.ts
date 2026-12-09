import { SOUND_TYPES } from '../types'
import { findOnsetSeconds } from '../utils/audioOnset'

/**
 * Audio service for managing drum pad sound playback and audio context.
 * Handles audio initialization, sound preloading, volume control, and playback.
 *
 * @class AudioService
 */
class AudioService {
  private audioContext: AudioContext | null = null
  private buffers: Map<string, AudioBuffer[]> = new Map()
  private overallVolume: number = 0.7
  private metronomeVolume: number = 0.7
  private drumpadVolume: number = 0.7
  private isInitialized: boolean = false
  private isLoading: boolean = false
  private loadingProgress: number = 0
  private totalSounds: number = 0
  private loadedSounds: number = 0
  private loadingCallbacks: Array<(progress: number) => void> = []
  private activeSources: Set<AudioBufferSourceNode> = new Set()
  /** Per-voice gain + drum type, so one drum can choke another (closed hi-hat cuts open). */
  private voices: Map<AudioBufferSourceNode, { gain: GainNode; type: string }> = new Map()
  private masterGainNode: GainNode | null = null
  private readonly variantsPerSound = 3
  /** Seconds of leading silence to skip per decoded buffer (see findOnsetSeconds). */
  private onsetOffsets: WeakMap<AudioBuffer, number> = new WeakMap()
  /** `TYPE:variantIndex` keys of samples that failed to load. */
  private failedSounds: Set<string> = new Set()
  private failureListeners: Set<(failedCount: number) => void> = new Set()

  /**
   * Initialize the audio context and preload all drum sounds.
   * Creates an optimized AudioContext with low latency settings.
   *
   * @async
   * @returns {Promise<void>} Promise that resolves when initialization is complete
   */
  async initialize(): Promise<void> {
    if (this.isInitialized) return

    try {
      // Create optimized AudioContext with low latency
      this.audioContext = new (window.AudioContext ||
        (window as typeof window & { webkitAudioContext: typeof AudioContext }).webkitAudioContext)(
        // No forced sampleRate: use the device's native rate so the browser
        // doesn't have to resample the output.
        { latencyHint: 'interactive' },
      )
      this.resumeOnFirstGesture()

      // Create master gain node for better volume control
      this.masterGainNode = this.audioContext.createGain()
      this.masterGainNode.gain.setValueAtTime(this.overallVolume, this.audioContext.currentTime)
      this.masterGainNode.connect(this.audioContext.destination)

      await this.preloadSounds()
      this.isInitialized = true
    } catch (error) {
      console.error('Failed to initialize audio context:', error)
    }
  }

  /**
   * Load samples in two phases so the app is playable sooner:
   *   1. Variant 1 of every drum (11 files) -> pads become playable.
   *   2. Variants 2 and 3 load in the background; until they arrive `pickBuffer`
   *      falls back to variant 1, so nothing is silent.
   * Failed files are remembered so the UI can offer a retry.
   *
   * @private
   * @async
   * @returns {Promise<void>} Resolves when phase 1 is done
   */
  private async preloadSounds(): Promise<void> {
    this.isLoading = true
    this.loadingProgress = 0
    this.loadedSounds = 0
    this.totalSounds = SOUND_TYPES.length

    for (const drumType of SOUND_TYPES) this.buffers.set(drumType, [])

    // Phase 1: first variant of everything, tracked for the loading overlay
    await Promise.all(
      SOUND_TYPES.map((drumType) =>
        this.loadVariant(drumType, 0).finally(() => this.updateLoadingProgress()),
      ),
    )
    this.isLoading = false
    this.loadingProgress = 100
    this.notifyLoadingCallbacks(100)
    this.notifyFailureListeners()

    // Phase 2: remaining variants, not awaited
    const rest: Promise<void>[] = []
    for (const drumType of SOUND_TYPES) {
      for (let variant = 1; variant < this.variantsPerSound; variant++) {
        rest.push(this.loadVariant(drumType, variant))
      }
    }
    void Promise.all(rest).then(() => this.notifyFailureListeners())
  }

  /**
   * Load one sample file into the buffers table; failures are recorded, not thrown.
   *
   * @private
   * @param {string} drumType - Sound type (e.g. 'KICK')
   * @param {number} variant - Variant index (0-based; files are 1-based on disk)
   */
  private async loadVariant(drumType: string, variant: number): Promise<void> {
    const key = `${drumType}:${variant}`
    try {
      const buffer = await this.loadSound(`/sounds/${drumType}_${variant + 1}.mp3`)
      this.buffers.get(drumType)![variant] = buffer
      this.failedSounds.delete(key)
    } catch (error) {
      console.warn(`Failed to load ${drumType}_${variant + 1}.mp3:`, error)
      this.failedSounds.add(key)
    }
  }

  /**
   * Number of sample files that failed to load (and haven't been retried successfully).
   */
  get failedSoundCount(): number {
    return this.failedSounds.size
  }

  /**
   * Re-attempt every sample that failed to load.
   *
   * @returns {Promise<number>} How many are still failing afterwards
   */
  async retryFailedSounds(): Promise<number> {
    const keys = [...this.failedSounds]
    await Promise.all(
      keys.map((key) => {
        const [drumType, variant] = key.split(':')
        return this.loadVariant(drumType!, Number(variant))
      }),
    )
    this.notifyFailureListeners()
    return this.failedSounds.size
  }

  /**
   * Subscribe to changes in the number of failed samples.
   *
   * @returns {function(): void} Unsubscribe function
   */
  onFailuresChange(listener: (failedCount: number) => void): () => void {
    this.failureListeners.add(listener)
    return () => {
      this.failureListeners.delete(listener)
    }
  }

  private notifyFailureListeners(): void {
    this.failureListeners.forEach((listener) => listener(this.failedSounds.size))
  }

  /**
   * Update loading progress and notify all registered callbacks.
   *
   * @private
   */
  private updateLoadingProgress(): void {
    this.loadedSounds++
    this.loadingProgress = Math.round((this.loadedSounds / this.totalSounds) * 100)
    this.notifyLoadingCallbacks(this.loadingProgress)
  }

  /**
   * Notify all registered loading progress callbacks.
   *
   * @private
   * @param {number} progress - Current loading progress (0-100)
   */
  private notifyLoadingCallbacks(progress: number): void {
    this.loadingCallbacks.forEach((callback) => callback(progress))
  }

  /**
   * Load a single sound file and decode it to an AudioBuffer.
   * Uses cache-first strategy for optimal performance.
   *
   * @private
   * @async
   * @param {string} url - URL of the sound file to load
   * @returns {Promise<AudioBuffer>} Promise that resolves to the decoded audio buffer
   * @throws {Error} When the sound file cannot be loaded or decoded
   */
  private async loadSound(url: string): Promise<AudioBuffer> {
    try {
      // Use cache-first strategy with fetch
      // Caching is handled by the browser HTTP cache + the PWA service worker
      const response = await fetch(url, { cache: 'force-cache' })

      if (!response.ok) {
        throw new Error(`Failed to fetch ${url}: ${response.status}`)
      }

      const arrayBuffer = await response.arrayBuffer()
      const buffer = await this.audioContext!.decodeAudioData(arrayBuffer)
      this.onsetOffsets.set(buffer, findOnsetSeconds(buffer))
      return buffer
    } catch (error) {
      console.error(`Error loading sound ${url}:`, error)
      throw error
    }
  }

  /**
   * Autoplay policy: an AudioContext starts "suspended" until a user gesture.
   * Resume it on the first key/pointer press so the very first hit isn't delayed.
   *
   * @private
   */
  private resumeOnFirstGesture(): void {
    const resume = () => {
      void this.resumeContext()
      window.removeEventListener('pointerdown', resume)
      window.removeEventListener('keydown', resume)
    }
    window.addEventListener('pointerdown', resume)
    window.addEventListener('keydown', resume)
  }

  /**
   * Fade out and stop every playing voice of the given drum type.
   * A ~5 ms ramp avoids the click you get from cutting a waveform mid-cycle.
   *
   * @private
   * @param {string} type - Drum type to cut (e.g., 'HIHAT_O')
   */
  private choke(type: string): void {
    if (!this.audioContext) return
    const now = this.audioContext.currentTime
    for (const [source, voice] of this.voices) {
      if (voice.type !== type) continue
      try {
        voice.gain.gain.cancelScheduledValues(now)
        voice.gain.gain.setValueAtTime(voice.gain.gain.value, now)
        voice.gain.gain.linearRampToValueAtTime(0, now + 0.005)
        source.stop(now + 0.005)
      } catch {
        // Source might already be stopped
      }
    }
  }

  /**
   * Pick a loaded buffer for the variant, falling back to any loaded variant
   * of the same drum if that one failed to load.
   *
   * @private
   */
  private pickBuffer(drumType: string, variant: number): AudioBuffer | null {
    const buffers = this.buffers.get(drumType)
    if (!buffers) return null
    return buffers[variant] ?? buffers.find((b) => b) ?? null
  }

  /**
   * Play a drum sound with the specified type and variant.
   * Creates an AudioBufferSourceNode and connects it through the master gain node.
   *
   * @param {string} drumType - Type of drum sound to play (e.g., 'HIHAT', 'SNARE')
   * @param {number} [variant=0] - Sound variant index (0-2)
   * @param {number} [when] - AudioContext time (seconds) to start at; omit to play now.
   *   Used to schedule recorded playback on the sample-accurate audio clock.
   * @returns {AudioBufferSourceNode | null} The created source node or null if failed
   */
  playSound(drumType: string, variant: number = 0, when?: number): AudioBufferSourceNode | null {
    if (!this.isInitialized || !this.audioContext || !this.masterGainNode) {
      console.warn('Audio service not initialized')
      return null
    }

    if (this.isLoading) {
      console.warn('Audio still loading, please wait')
      return null
    }

    const buffer = this.pickBuffer(drumType, variant)
    if (!buffer) {
      console.warn(`Sound not found: ${drumType}_${variant + 1}`)
      return null
    }

    try {
      // Resume audio context if suspended (mobile browsers). Sounds started while
      // suspended are queued and play as soon as the context resumes.
      if (this.audioContext.state === 'suspended') {
        void this.audioContext.resume()
      }

      // A closed hi-hat cuts off a ringing open hi-hat
      if (drumType === 'HIHAT') this.choke('HIHAT_O')

      const source = this.audioContext.createBufferSource()
      const gainNode = this.audioContext.createGain()

      source.buffer = buffer
      gainNode.gain.setValueAtTime(this.drumpadVolume, this.audioContext.currentTime)

      // Connect through master gain node for better control
      source.connect(gainNode)
      gainNode.connect(this.masterGainNode)

      // Track active sources for cleanup
      this.activeSources.add(source)
      this.voices.set(source, { gain: gainNode, type: drumType })

      // Clean up when sound ends
      source.onended = () => {
        this.activeSources.delete(source)
        this.voices.delete(source)
        source.disconnect()
        gainNode.disconnect()
      }

      // Start at `when` (or now), skipping the silent lead-in baked into the sample
      source.start(when ?? 0, this.onsetOffsets.get(buffer) ?? 0)

      return source
    } catch (error) {
      console.error('Error playing sound:', error)
      return null
    }
  }

  /**
   * Set overall, metronome, and drum pad volume levels.
   *
   * @param {number} overall - Master output volume (0-1)
   * @param {number} metronome - Metronome click volume (0-1)
   * @param {number} drumpad - Drum sample volume (0-1)
   */
  setVolumes(overall: number, metronome: number, drumpad: number): void {
    this.overallVolume = clampVolume(overall)
    this.metronomeVolume = clampVolume(metronome)
    this.drumpadVolume = clampVolume(drumpad)
    if (this.masterGainNode && this.audioContext) {
      this.masterGainNode.gain.setValueAtTime(this.overallVolume, this.audioContext.currentTime)
    }
  }

  /**
   * Resume the audio context if the browser suspended it.
   *
   * @async
   * @returns {Promise<void>}
   */
  async resumeContext(): Promise<void> {
    if (this.audioContext?.state === 'suspended') {
      await this.audioContext.resume()
    }
  }

  /**
   * Number of loaded variants per drum sound (e.g. 3 → indices 0–2).
   */
  get audioVariantsCount(): number {
    return this.variantsPerSound
  }

  /**
   * Get the shared audio context used for playback.
   *
   * @returns {AudioContext | null}
   */
  getAudioContext(): AudioContext | null {
    return this.audioContext
  }

  /**
   * Schedule a short metronome click at the given audio context time.
   *
   * @param {number} time - AudioContext time in seconds
   * @param {boolean} [accent=false] - Downbeat (1/4) uses a higher pitch
   */
  playMetronomeClick(time: number, accent = false): void {
    if (!this.audioContext || !this.masterGainNode) return

    const ctx = this.audioContext
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()

    osc.type = 'square'
    osc.frequency.setValueAtTime(accent ? 1100 : 880, time)
    gain.gain.setValueAtTime(0.2 * this.metronomeVolume, time)
    gain.gain.exponentialRampToValueAtTime(0.001, time + 0.04)

    osc.connect(gain)
    gain.connect(this.masterGainNode)
    osc.start(time)
    osc.stop(time + 0.04)
  }

  /**
   * Render a sequence of hits to an AudioBuffer faster than real time (for WAV export).
   * Mirrors live playback: same onset trim, drumpad + overall volume, and a closed
   * hi-hat cutting off a ringing open hi-hat.
   *
   * @param {Array<{soundType: string, variant: number, offsetSec: number}>} hits - Hits, offsets from 0
   * @param {number} [tailSec=0.5] - Extra time after the last sample ends
   * @returns {Promise<AudioBuffer | null>} Rendered stereo audio, or null if nothing playable
   */
  async renderSequence(
    hits: Array<{ soundType: string; variant: number; offsetSec: number }>,
    tailSec = 0.5,
  ): Promise<AudioBuffer | null> {
    if (!this.audioContext) return null
    const sampleRate = this.audioContext.sampleRate

    const playable = hits
      .map((hit) => ({ hit, buffer: this.pickBuffer(hit.soundType, hit.variant) }))
      .filter((item): item is { hit: (typeof hits)[number]; buffer: AudioBuffer } => !!item.buffer)
    if (playable.length === 0) return null

    const durationSec = Math.max(
      ...playable.map(({ hit, buffer }) => hit.offsetSec + buffer.duration),
    )
    const offline = new OfflineAudioContext(
      2,
      Math.ceil((durationSec + tailSec) * sampleRate),
      sampleRate,
    )

    const master = offline.createGain()
    master.gain.value = this.overallVolume
    master.connect(offline.destination)

    const openHats: Array<{ source: AudioBufferSourceNode; startSec: number }> = []
    for (const { hit, buffer } of [...playable].sort((a, b) => a.hit.offsetSec - b.hit.offsetSec)) {
      const source = offline.createBufferSource()
      const gain = offline.createGain()
      gain.gain.value = this.drumpadVolume
      source.buffer = buffer
      source.connect(gain)
      gain.connect(master)

      if (hit.soundType === 'HIHAT') {
        for (const open of openHats) {
          if (open.startSec <= hit.offsetSec) open.source.stop(hit.offsetSec)
        }
      }
      source.start(hit.offsetSec, this.onsetOffsets.get(buffer) ?? 0)
      if (hit.soundType === 'HIHAT_O') openHats.push({ source, startSec: hit.offsetSec })
    }

    return offline.startRendering()
  }

  /**
   * Report the audio pipeline's latency, to diagnose "sounds feel delayed".
   * `baseLatency` is the browser's processing delay; `outputLatency` is the extra
   * delay of the output device (Bluetooth headphones are often 100-300 ms).
   *
   * @returns {{sampleRate: number, baseLatencyMs: number, outputLatencyMs: number | null, totalMs: number} | null}
   */
  getLatencyInfo(): {
    sampleRate: number
    baseLatencyMs: number
    outputLatencyMs: number | null
    totalMs: number
  } | null {
    const ctx = this.audioContext
    if (!ctx) return null
    const baseLatencyMs = (ctx.baseLatency ?? 0) * 1000
    // outputLatency isn't implemented in every browser (e.g. older Safari)
    const outputLatencyMs = typeof ctx.outputLatency === 'number' ? ctx.outputLatency * 1000 : null
    return {
      sampleRate: ctx.sampleRate,
      baseLatencyMs: Math.round(baseLatencyMs * 10) / 10,
      outputLatencyMs: outputLatencyMs === null ? null : Math.round(outputLatencyMs * 10) / 10,
      totalMs: Math.round((baseLatencyMs + (outputLatencyMs ?? 0)) * 10) / 10,
    }
  }

  /**
   * Get the current loading state and progress.
   *
   * @returns {{isLoading: boolean, progress: number}} Loading state object
   */
  getLoadingState(): { isLoading: boolean; progress: number } {
    return {
      isLoading: this.isLoading,
      progress: this.loadingProgress,
    }
  }

  /**
   * Subscribe to loading progress updates.
   *
   * @param {function(number): void} callback - Function to call with progress updates
   * @returns {function(): void} Unsubscribe function
   */
  onLoadingProgress(callback: (progress: number) => void): () => void {
    this.loadingCallbacks.push(callback)
    // Return unsubscribe function
    return () => {
      const index = this.loadingCallbacks.indexOf(callback)
      if (index > -1) {
        this.loadingCallbacks.splice(index, 1)
      }
    }
  }

  /**
   * Check if the audio service is ready for playback.
   *
   * @returns {boolean} True if initialized and not loading
   */
  isReady(): boolean {
    return this.isInitialized && !this.isLoading
  }

  /**
   * Preload sounds immediately when service is created.
   *
   * @async
   * @returns {Promise<void>} Promise that resolves when preloading is complete
   */
  async preload(): Promise<void> {
    if (!this.isInitialized) {
      await this.initialize()
    }
  }

  /**
   * Stop all currently playing sounds and clear the active sources set.
   */
  stopAllSounds(): void {
    this.activeSources.forEach((source) => {
      try {
        source.stop()
      } catch {
        // Source might already be stopped
      }
    })
    this.activeSources.clear()
    this.voices.clear()
  }

  /**
   * Get the count of currently playing sounds.
   *
   * @returns {number} Number of active audio sources
   */
  getActiveSoundCount(): number {
    return this.activeSources.size
  }
}

/**
 * Singleton instance of the AudioService.
 *
 * @type {AudioService}
 */
function clampVolume(volume: number): number {
  return Math.max(0, Math.min(1, volume))
}

export const audioService = new AudioService()

// Start preloading immediately when the service is created
audioService.preload().catch((error) => {
  console.error('Failed to preload audio:', error)
})
