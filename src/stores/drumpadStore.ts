import { defineStore } from 'pinia'
import { ref, computed, watch } from 'vue'
import { audioService } from '../services/AudioService'
import { debugService } from '../services/DebugService'
import { useConfigStore } from './configStore'
import type { ViewMode, TipItem } from '../types'
import { DRUM_SAMPLES, TIPS_POINTER, TIPS_TOUCH } from '../types'
import { useTouchPrimaryDevice } from '../composables/useTouchPrimaryDevice'
import { useMetronomeControls } from '../composables/useMetronomeControls'
import { useRecorder } from '../composables/useRecorder'
import { DRUM_KEY_MAP } from '../utils/keyMap'
import { createVariantPicker } from '../utils/variantPicker'

/**
 * Numpad control keys are matched by `event.code`: with NumLock off, `event.key` is
 * 'Insert' / 'Delete' / etc. instead of '0' / '.', so `key` alone misses them.
 */
const NUMPAD_CONTROL_CODES = new Set([
  'NumpadSubtract',
  'NumpadAdd',
  'Numpad0',
  'NumpadDecimal',
  'NumpadDivide',
  'NumpadMultiply',
])

/** How long a pad stays lit after a hit (it also stays lit while held). */
const PAD_FLASH_MS = 150

/**
 * Main Pinia store for drum pad functionality.
 * A facade over the audio engine, recorder and metronome composables: components talk
 * to this store, and the logic lives in `composables/` and `services/`.
 *
 * @returns {Object} Store object with state, computed properties, and actions
 */
export const useDrumpadStore = defineStore('drumpad', () => {
  const configStore = useConfigStore()
  const { isTouchPrimary } = useTouchPrimaryDevice()

  // Pad visuals
  const activePads = ref<Set<string>>(new Set())
  /** Pads whose key/pointer is currently held down (stay lit until released). */
  const heldPads = ref<Set<string>>(new Set())

  // Audio loading state
  const isAudioLoading = ref(true)
  const audioLoadingProgress = ref(0)
  const isAudioReady = ref(false)
  const failedSoundCount = ref(0)
  let audioInitPromise: Promise<void> | null = null

  // Debug mode state
  const isDebugMode = ref(false)

  const currentTipIndex = ref(0)

  const metronome = useMetronomeControls(configStore, isAudioReady)

  const recorder = useRecorder({
    // Hoisted function declaration below, so the circular reference is safe
    playDrum: (drumId, variant, when) => playDrum(drumId, variant, when),
    resolveSoundType,
    getBpm: () => configStore.config.metronomeBpm,
    setBpm: metronome.setMetronomeBpm,
    isMetronomeRunning: () => metronome.isMetronomeRunning.value,
    isCountInEnabled: () => configStore.config.countInEnabled,
    onCountInBeat: metronome.pulseMetronomeBeatVisual,
    onCountInEnd: () => {
      if (!metronome.isMetronomeRunning.value) metronome.clearMetronomeBeatVisuals()
    },
  })

  // Computed
  const tips = computed((): TipItem[] => (isTouchPrimary.value ? TIPS_TOUCH : TIPS_POINTER))

  const currentTip = computed((): TipItem => {
    const list = tips.value
    return list[currentTipIndex.value % list.length]
  })

  watch(isTouchPrimary, () => {
    currentTipIndex.value = 0
  })

  /** Picks a sample variant per drum without repeating the previous one. */
  const pickVariant = createVariantPicker(audioService.audioVariantsCount)

  // Actions
  /**
   * Initialize the audio service and set up loading progress tracking.
   * Safe to call repeatedly: only the first call does the work.
   *
   * @returns {Promise<void>} Resolves when pads are playable
   */
  function initializeAudio(): Promise<void> {
    audioInitPromise ??= startAudio()
    return audioInitPromise
  }

  async function startAudio(): Promise<void> {
    try {
      audioService.onFailuresChange((count) => {
        failedSoundCount.value = count
      })

      const unsubscribe = audioService.onLoadingProgress((progress) => {
        audioLoadingProgress.value = progress
        if (progress === 100) {
          isAudioLoading.value = false
          isAudioReady.value = true
          syncVolumesToAudio()
          unsubscribe()
        }
      })

      await audioService.preload()

      // Preload may have finished before we subscribed
      if (!audioService.getLoadingState().isLoading) {
        isAudioLoading.value = false
        isAudioReady.value = true
        audioLoadingProgress.value = 100
        failedSoundCount.value = audioService.failedSoundCount
        syncVolumesToAudio()
      }

      initializeDebugService()
      syncVolumesToAudio()

      // Opened from a shared link (#r=...)? Load that recording, then tidy the URL
      if (recorder.importFromHash(location.hash)) {
        history.replaceState(null, '', location.pathname + location.search)
      }
    } catch (error) {
      console.error('Failed to initialize audio:', error)
      isAudioLoading.value = false
      isAudioReady.value = false
      audioInitPromise = null
    }
  }

  /** Re-attempt loading any sample files that failed. */
  async function retryFailedSounds(): Promise<void> {
    failedSoundCount.value = await audioService.retryFailedSounds()
  }

  /**
   * Initialize the debug service and inject store functions for global access.
   */
  function initializeDebugService(): void {
    debugService.onDebugModeChange((isDebug) => {
      isDebugMode.value = isDebug
    })

    debugService.setPlayAllSoundsFunction(playAllSounds)
    debugService.setStopAllSoundsFunction(stopAllSounds)
    debugService.setGetActiveSoundCountFunction(getActiveSoundCount)
    debugService.setLatencyFunction(() => audioService.getLatencyInfo())
  }

  /**
   * Which sample a drum plays right now (hi-hat open/closed, snare/rimshot modes).
   */
  function resolveSoundType(drumId: string): string {
    if (drumId === 'hihat') return configStore.config.hihatClosed !== false ? 'HIHAT' : 'HIHAT_O'
    if (drumId === 'snare') return configStore.config.useRimshot ? 'RIMSHOT' : 'SNARE'
    return drumId.toUpperCase()
  }

  function flashPad(drumId: string): void {
    activePads.value.add(drumId)
    setTimeout(() => activePads.value.delete(drumId), PAD_FLASH_MS)
  }

  /**
   * Play a drum sound. Live hits (no `when`) are also captured if recording.
   *
   * @param {string} drumId - ID of the drum to play
   * @param {number} [forceVariant] - Specific variant (0-2); random (no immediate repeat) if omitted
   * @param {number} [when] - AudioContext time to schedule at (recorded playback); omit to play now
   * @returns The source node, or null if nothing played
   */
  function playDrum(
    drumId: string,
    forceVariant?: number,
    when?: number,
  ): AudioBufferSourceNode | null {
    if (!isAudioReady.value) {
      console.warn('Audio not ready yet, please wait')
      return null
    }

    const variant = forceVariant ?? pickVariant(drumId)
    const source = audioService.playSound(resolveSoundType(drumId), variant, when)
    if (!source) return null

    if (when === undefined) {
      flashPad(drumId)
      recorder.captureHit(drumId, variant)
    } else {
      // Scheduled hit: light the pad when the sound actually starts
      const ctxNow = audioService.getAudioContext()?.currentTime ?? 0
      setTimeout(() => flashPad(drumId), Math.max(0, (when - ctxNow) * 1000))
    }
    return source
  }

  function toggleHihat(): void {
    configStore.toggleHihat()
  }

  function toggleRimshot(): void {
    configStore.toggleRimshot()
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

  function setCountInEnabled(enabled: boolean): void {
    configStore.setCountInEnabled(enabled)
  }

  function setHapticsEnabled(enabled: boolean): void {
    configStore.setHapticsEnabled(enabled)
  }

  /** Short vibration on pad taps where supported (Android; not iOS Safari). */
  function triggerHaptic(): void {
    if (configStore.config.hapticsEnabled && typeof navigator.vibrate === 'function') {
      navigator.vibrate(8)
    }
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

    const drumId = DRUM_KEY_MAP[event.code] || DRUM_KEY_MAP[event.key]

    if (drumId) {
      event.preventDefault()
      // Holding a key makes the OS fire repeated keydowns; a drum hit is one-shot
      if (!event.repeat) {
        playDrum(drumId)
        setPadHeld(drumId, true)
        triggerHaptic()
      }
      return
    }

    if (event.code === 'NumpadEnter') {
      event.preventDefault()
      recorder.clearRecording()
      return
    }

    // Special keys
    switch (NUMPAD_CONTROL_CODES.has(event.code) ? event.code : event.key) {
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
        if (!event.repeat) recorder.toggleRecording()
        break
      case '.':
      case 'NumpadDecimal':
        event.preventDefault()
        if (!event.repeat) recorder.togglePlaying()
        break
      case '/':
      case 'NumpadDivide':
        event.preventDefault()
        metronome.decreaseMetronomeBpm()
        break
      case '*':
      case 'NumpadMultiply':
        event.preventDefault()
        metronome.increaseMetronomeBpm()
        break
      case 't':
      case 'T':
        event.preventDefault()
        if (!event.repeat) metronome.tapTempo()
        break
      case ' ':
        event.preventDefault()
        if (!event.repeat) void metronome.toggleMetronome()
        break
    }
  }

  /**
   * Handle key release: un-light the pad that was held.
   *
   * @param {KeyboardEvent} event - The keyboard event to handle
   */
  function handleKeyUp(event: KeyboardEvent): void {
    const drumId = DRUM_KEY_MAP[event.code] || DRUM_KEY_MAP[event.key]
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
    DRUM_SAMPLES.forEach((drum) => playDrum(drum.id))
  }

  return {
    // State
    config: configStore.config,
    isRecording: recorder.isRecording,
    isCountingIn: recorder.isCountingIn,
    isPlaying: recorder.isPlaying,
    isLooping: recorder.isLooping,
    recordedEvents: recorder.recordedEvents,
    isAudioLoading,
    audioLoadingProgress,
    isAudioReady,
    failedSoundCount,
    isDebugMode,
    isMetronomeRunning: metronome.isMetronomeRunning,
    metronomeBeatFlash: metronome.metronomeBeatFlash,
    metronomeBeatNumber: metronome.metronomeBeatNumber,
    // Computed
    currentTip,

    // Actions
    initializeAudio,
    retryFailedSounds,
    playDrum,
    toggleHihat,
    toggleRimshot,
    toggleRecording: recorder.toggleRecording,
    togglePlaying: recorder.togglePlaying,
    toggleLooping: recorder.toggleLooping,
    clearRecording: recorder.clearRecording,
    exportRecordingWav: recorder.exportWav,
    shareRecording: recorder.shareRecording,
    setOverallVolume,
    setMetronomeVolume,
    setDrumpadVolume,
    resetVolumes,
    setTheme,
    setView,
    setCountInEnabled,
    setHapticsEnabled,
    triggerHaptic,
    nextTip,
    isPadActive,
    handleKeyDown,
    handleKeyUp,
    setPadHeld,
    releaseAllPads,
    setMetronomeBpm: metronome.setMetronomeBpm,
    decreaseMetronomeBpm: metronome.decreaseMetronomeBpm,
    increaseMetronomeBpm: metronome.increaseMetronomeBpm,
    tapTempo: metronome.tapTempo,
    toggleMetronome: metronome.toggleMetronome,
    stopMetronome: metronome.stopMetronome,
    stopAllSounds,
    getActiveSoundCount,
    playAllSounds,
  }
})
