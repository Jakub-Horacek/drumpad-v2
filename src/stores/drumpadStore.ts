import { defineStore } from 'pinia'
import { ref, computed, watch } from 'vue'
import { audioService } from '../services/AudioService'
import { debugService } from '../services/DebugService'
import { metronomeService } from '../services/MetronomeService'
import { useConfigStore } from './configStore'
import type { RecordedEvent, ViewMode, TipItem } from '../types'
import { TIPS_POINTER, TIPS_TOUCH } from '../types'
import { useTouchPrimaryDevice } from '../composables/useTouchPrimaryDevice'

/**
 * Main Pinia store for drum pad functionality.
 * Manages audio playback, recording, keyboard handling, and UI state.
 * Integrates with AudioService and DebugService for core functionality.
 *
 * @returns {Object} Store object with state, computed properties, and actions
 */
export const useDrumpadStore = defineStore('drumpad', () => {
  // Use the config store for persistent settings
  const configStore = useConfigStore()
  const isRecording = ref(false)
  const isPlaying = ref(false)
  const recordedEvents = ref<RecordedEvent[]>([])
  const recordingStartTime = ref<number>(0)

  const activePads = ref<Set<string>>(new Set())
  /** Pads whose key/pointer is currently held down (stay lit until released). */
  const heldPads = ref<Set<string>>(new Set())
  /** Voices scheduled by recording playback, so Stop can cancel them. */
  let scheduledPlayback: AudioBufferSourceNode[] = []
  /** Incremented per playback run so a stale end-timer can't stop a newer run. */
  let playbackRun = 0
  const currentTipIndex = ref(0)

  const { isTouchPrimary } = useTouchPrimaryDevice()

  // Audio loading state
  const isAudioLoading = ref(true)
  const audioLoadingProgress = ref(0)
  const isAudioReady = ref(false)

  // Debug mode state
  const isDebugMode = ref(false)
  const isMetronomeRunning = ref(false)

  const metronomeBeatFlash = ref(false)
  const metronomeBeatNumber = ref(0)
  let metronomeBeatFlashTimer: ReturnType<typeof setTimeout> | null = null

  metronomeService.setBpm(configStore.config.metronomeBpm)

  function clearMetronomeBeatVisuals(): void {
    metronomeBeatNumber.value = 0
    metronomeBeatFlash.value = false
    if (metronomeBeatFlashTimer !== null) {
      clearTimeout(metronomeBeatFlashTimer)
      metronomeBeatFlashTimer = null
    }
  }

  function pulseMetronomeBeatVisual(beatInMeasure: number): void {
    metronomeBeatNumber.value = beatInMeasure
    metronomeBeatFlash.value = true

    if (metronomeBeatFlashTimer !== null) {
      clearTimeout(metronomeBeatFlashTimer)
    }
    metronomeBeatFlashTimer = setTimeout(() => {
      metronomeBeatFlash.value = false
      metronomeBeatFlashTimer = null
    }, 280)
  }

  metronomeService.onBeat(pulseMetronomeBeatVisual)

  // Computed
  const tips = computed((): TipItem[] => (isTouchPrimary.value ? TIPS_TOUCH : TIPS_POINTER))

  const currentTip = computed((): TipItem => {
    const list = tips.value
    return list[currentTipIndex.value % list.length]
  })

  watch(isTouchPrimary, () => {
    currentTipIndex.value = 0
  })

  // Generator for random variants
  const variantGenerator = createVariantGenerator()

  /**
   * Create a generator that yields random drum sound variants (0–2).
   *
   * Uses 0-based indices (not 1–3) so values map directly to preloaded
   * `AudioBuffer[]` slots in AudioService (`buffers[variant]`) without
   * off-by-one conversion. Sound files on disk are 1-indexed (_1, _2, _3).
   *
   * @generator
   * @yields {number} Random variant index (0–2)
   */
  function* createVariantGenerator(): Generator<number, never, unknown> {
    while (true) {
      yield Math.floor(Math.random() * audioService.audioVariantsCount)
    }
  }

  function nextRandomVariant(): number {
    return variantGenerator.next().value ?? 0
  }

  // Actions
  /**
   * Initialize the audio service and set up loading progress tracking.
   * Also initializes the debug service for development tools.
   *
   * @async
   * @returns {Promise<void>} Promise that resolves when initialization is complete
   */
  async function initializeAudio(): Promise<void> {
    try {
      // Start preloading immediately
      await audioService.preload()

      // Set up loading progress tracking
      const unsubscribe = audioService.onLoadingProgress((progress) => {
        audioLoadingProgress.value = progress
        if (progress === 100) {
          isAudioLoading.value = false
          isAudioReady.value = true
          syncVolumesToAudio()
          unsubscribe() // Clean up callback
        }
      })

      // Check if already loaded
      const loadingState = audioService.getLoadingState()
      if (!loadingState.isLoading) {
        isAudioLoading.value = false
        isAudioReady.value = true
        audioLoadingProgress.value = 100
        syncVolumesToAudio()
      }

      // Initialize debug service
      initializeDebugService()
      syncVolumesToAudio()
    } catch (error) {
      console.error('Failed to initialize audio:', error)
      isAudioLoading.value = false
      isAudioReady.value = false
    }
  }

  /**
   * Initialize the debug service and inject store functions for global access.
   * Sets up debug mode change listener and connects debug functions.
   */
  function initializeDebugService(): void {
    // Set up debug mode change listener
    debugService.onDebugModeChange((isDebug) => {
      isDebugMode.value = isDebug
    })

    // Inject debug functions
    debugService.setPlayAllSoundsFunction(playAllSounds)
    debugService.setStopAllSoundsFunction(stopAllSounds)
    debugService.setGetActiveSoundCountFunction(getActiveSoundCount)
    window.__DRUMPAD_DEBUG__.latency = () => audioService.getLatencyInfo()
  }

  /**
   * Play a drum sound with the specified ID and optional variant.
   * Handles special cases for hi-hat and snare/rimshot modes.
   * Records the event if recording is active and provides visual feedback.
   *
   * @param {string} drumId - ID of the drum to play
   * @param {number} [forceVariant] - Optional specific variant to use (0-2)
   * @param {number} [when] - AudioContext time to schedule at (recorded playback); omit to play now
   */
  function playDrum(
    drumId: string,
    forceVariant?: number,
    when?: number,
  ): AudioBufferSourceNode | null {
    // Don't play if audio is still loading
    if (!isAudioReady.value) {
      console.warn('Audio not ready yet, please wait')
      return null
    }

    let soundType = drumId.toUpperCase()
    const variant = forceVariant ?? nextRandomVariant()

    // Handle special cases
    if (drumId === 'hihat') {
      soundType = configStore.config.hihatClosed !== false ? 'HIHAT' : 'HIHAT_O'
    } else if (drumId === 'snare') {
      soundType = configStore.config.useRimshot ? 'RIMSHOT' : 'SNARE'
    }

    // Play the sound (returns source node for potential future use)
    const source = audioService.playSound(soundType, variant, when)

    if (source) {
      // Visual feedback (for scheduled hits, flash when the sound actually starts)
      const flash = () => {
        activePads.value.add(drumId)
        setTimeout(() => activePads.value.delete(drumId), 150)
      }
      if (when === undefined) {
        flash()
      } else {
        const ctxNow = audioService.getAudioContext()?.currentTime ?? 0
        setTimeout(flash, Math.max(0, (when - ctxNow) * 1000))
      }

      // Record if recording is active
      if (isRecording.value) {
        recordedEvents.value.push({
          timestamp: performance.now() - recordingStartTime.value,
          drumId,
          variant,
        })
      }
    }

    return source
  }

  /**
   * Toggle between closed and open hi-hat mode.
   */
  function toggleHihat(): void {
    configStore.toggleHihat()
  }

  /**
   * Toggle between snare and rimshot mode.
   */
  function toggleRimshot(): void {
    configStore.toggleRimshot()
  }

  /**
   * Start recording drum events.
   * Clears previous events and sets the start timestamp.
   */
  function startRecording(): void {
    recordedEvents.value = []
    recordingStartTime.value = performance.now()
    isRecording.value = true
  }

  /**
   * Shift event timestamps so the first hit is at 0 ms (removes leading silence).
   */
  function trimRecordingLeadingSilence(): void {
    if (recordedEvents.value.length === 0) return

    const firstTimestamp = Math.min(...recordedEvents.value.map((e) => e.timestamp))
    if (firstTimestamp === 0) return

    recordedEvents.value = recordedEvents.value.map((event) => ({
      ...event,
      timestamp: event.timestamp - firstTimestamp,
    }))
  }

  function stopRecording(): void {
    isRecording.value = false
    trimRecordingLeadingSilence()
  }

  function toggleRecording(): void {
    if (isRecording.value) {
      stopRecording()
    } else {
      startRecording()
    }
  }

  function playRecording(): void {
    const ctx = audioService.getAudioContext()
    if (recordedEvents.value.length === 0 || isPlaying.value || !ctx) return

    const events = recordedEvents.value
    const playbackOffset = Math.min(...events.map((e) => e.timestamp))
    // Small head start so every hit is scheduled before its start time arrives
    const startTime = ctx.currentTime + 0.05

    isPlaying.value = true
    scheduledPlayback = []
    const run = ++playbackRun

    for (const event of events) {
      const when = startTime + (event.timestamp - playbackOffset) / 1000
      const source = playDrum(event.drumId, event.variant, when)
      if (source) scheduledPlayback.push(source)
    }

    const lastEventTime = Math.max(...events.map((e) => e.timestamp)) - playbackOffset
    setTimeout(() => {
      if (run === playbackRun) isPlaying.value = false
    }, lastEventTime + 550)
  }

  function stopPlaying(): void {
    playbackRun++
    isPlaying.value = false
    for (const source of scheduledPlayback) {
      try {
        source.stop()
      } catch {
        // Already finished
      }
    }
    scheduledPlayback = []
  }

  function togglePlaying(): void {
    if (isPlaying.value) {
      stopPlaying()
    } else {
      playRecording()
    }
  }

  function clearRecording(): void {
    recordedEvents.value = []
    stopPlaying()
  }

  function syncVolumesToAudio(): void {
    configStore.normalizeVolumes()
    const { overallVolume, metronomeVolume, drumpadVolume } = configStore.config
    audioService.setVolumes(overallVolume, metronomeVolume, drumpadVolume)
  }

  function setOverallVolume(volume: number): void {
    configStore.setOverallVolume(volume)
    syncVolumesToAudio()
  }

  function setMetronomeVolume(volume: number): void {
    configStore.setMetronomeVolume(volume)
    syncVolumesToAudio()
  }

  function setDrumpadVolume(volume: number): void {
    configStore.setDrumpadVolume(volume)
    syncVolumesToAudio()
  }

  function resetVolumes(): void {
    configStore.resetVolumes()
    syncVolumesToAudio()
  }

  function setTheme(theme: string): void {
    configStore.setTheme(theme)
  }

  function setView(view: ViewMode): void {
    configStore.setView(view)
  }

  function nextTip(): void {
    currentTipIndex.value = (currentTipIndex.value + 1) % tips.value.length
  }

  function setPadHeld(drumId: string, held: boolean): void {
    if (held) heldPads.value.add(drumId)
    else heldPads.value.delete(drumId)
  }

  function releaseAllPads(): void {
    heldPads.value.clear()
  }

  function isPadActive(drumId: string): boolean {
    return activePads.value.has(drumId) || heldPads.value.has(drumId)
  }

  // Keyboard handling
  /**
   * Mapping of keyboard keys to drum IDs.
   * Supports both regular number keys and numpad keys.
   *
   * @type {Record<string, string>}
   */
  const keyMap: Record<string, string> = {
    '1': 'hihat',
    '2': 'snare',
    '3': 'kick',
    '4': 'tom1',
    '5': 'tom2',
    '6': 'floor',
    '7': 'crash',
    '8': 'splash',
    '9': 'ride',
    Numpad1: 'hihat',
    Numpad2: 'snare',
    Numpad3: 'kick',
    Numpad4: 'tom1',
    Numpad5: 'tom2',
    Numpad6: 'floor',
    Numpad7: 'crash',
    Numpad8: 'splash',
    Numpad9: 'ride',
  }

  function syncMetronomeRunning(): void {
    isMetronomeRunning.value = metronomeService.running
  }

  function setMetronomeBpm(bpm: number): void {
    configStore.setMetronomeBpm(bpm)
    metronomeService.setBpm(configStore.config.metronomeBpm)
  }

  function decreaseMetronomeBpm(): void {
    setMetronomeBpm(configStore.config.metronomeBpm - 1)
  }

  function increaseMetronomeBpm(): void {
    setMetronomeBpm(configStore.config.metronomeBpm + 1)
  }

  async function toggleMetronome(): Promise<void> {
    if (!isAudioReady.value) return
    await metronomeService.toggle()
    syncMetronomeRunning()
    if (!metronomeService.running) {
      clearMetronomeBeatVisuals()
    }
  }

  async function stopMetronome(): Promise<void> {
    metronomeService.stop()
    clearMetronomeBeatVisuals()
    syncMetronomeRunning()
  }

  /**
   * Handle keyboard input for drum pad controls.
   * Maps number keys to drums and special keys to functions.
   *
   * @param {KeyboardEvent} event - The keyboard event to handle
   */
  function handleKeyDown(event: KeyboardEvent): void {
    const target = event.target as HTMLElement
    if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA') {
      return
    }

    const drumId = keyMap[event.code] || keyMap[event.key]

    if (drumId) {
      event.preventDefault()
      // Holding a key makes the OS fire repeated keydowns; a drum hit is one-shot
      if (!event.repeat) {
        playDrum(drumId)
        setPadHeld(drumId, true)
      }
      return
    }

    if (event.code === 'NumpadEnter') {
      event.preventDefault()
      clearRecording()
      return
    }

    // Special keys
    switch (event.key) {
      case '-':
      case 'NumpadSubtract':
        event.preventDefault()
        toggleHihat()
        break
      case '+':
      case 'NumpadAdd':
        event.preventDefault()
        toggleRimshot()
        break
      case '0':
      case 'Numpad0':
        event.preventDefault()
        toggleRecording()
        break
      case '.':
      case 'NumpadDecimal':
        event.preventDefault()
        togglePlaying()
        break
      case '/':
      case 'NumpadDivide':
        event.preventDefault()
        decreaseMetronomeBpm()
        break
      case '*':
      case 'NumpadMultiply':
        event.preventDefault()
        increaseMetronomeBpm()
        break
      case ' ':
        event.preventDefault()
        void toggleMetronome()
        break
    }
  }

  /**
   * Handle key release: un-light the pad that was held.
   *
   * @param {KeyboardEvent} event - The keyboard event to handle
   */
  function handleKeyUp(event: KeyboardEvent): void {
    const drumId = keyMap[event.code] || keyMap[event.key]
    if (drumId) setPadHeld(drumId, false)
  }

  // Multi-sound management functions
  function stopAllSounds(): void {
    audioService.stopAllSounds()
  }

  function getActiveSoundCount(): number {
    return audioService.getActiveSoundCount()
  }

  // Debug function to play all sounds
  function playAllSounds(): void {
    if (!isAudioReady.value) {
      console.warn('Audio not ready yet, please wait')
      return
    }

    const allDrums = ['hihat', 'snare', 'kick', 'tom1', 'tom2', 'floor', 'crash', 'splash', 'ride']
    allDrums.forEach((drum) => playDrum(drum))
  }

  return {
    // State
    config: configStore.config,
    isRecording,
    isPlaying,
    recordedEvents,
    isAudioLoading,
    audioLoadingProgress,
    isAudioReady,
    isDebugMode,
    isMetronomeRunning,
    metronomeBeatFlash,
    metronomeBeatNumber,
    // Computed
    currentTip,

    // Actions
    initializeAudio,
    playDrum,
    toggleHihat,
    toggleRimshot,
    toggleRecording,
    togglePlaying,
    clearRecording,
    setOverallVolume,
    setMetronomeVolume,
    setDrumpadVolume,
    resetVolumes,
    setTheme,
    setView,
    nextTip,
    isPadActive,
    handleKeyDown,
    handleKeyUp,
    setPadHeld,
    releaseAllPads,
    setMetronomeBpm,
    decreaseMetronomeBpm,
    increaseMetronomeBpm,
    toggleMetronome,
    stopMetronome,
    stopAllSounds,
    getActiveSoundCount,
    playAllSounds,
  }
})
