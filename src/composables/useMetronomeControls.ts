import { ref, type Ref } from 'vue'
import { metronomeService } from '../services/MetronomeService'
import { createTapTempo } from '../utils/tapTempo'
import type { useConfigStore } from '../stores/configStore'

const BEAT_FLASH_MS = 280

/**
 * Metronome state and controls: running flag, beat visuals, BPM changes, tap tempo.
 * Pulls persisted BPM from the config store and pushes it into MetronomeService.
 */
export function useMetronomeControls(
  configStore: ReturnType<typeof useConfigStore>,
  isAudioReady: Ref<boolean>,
) {
  const isMetronomeRunning = ref(false)
  const metronomeBeatFlash = ref(false)
  const metronomeBeatNumber = ref(0)
  let beatFlashTimer: ReturnType<typeof setTimeout> | null = null
  const registerTap = createTapTempo()

  metronomeService.setBpm(configStore.config.metronomeBpm)

  function clearMetronomeBeatVisuals(): void {
    metronomeBeatNumber.value = 0
    metronomeBeatFlash.value = false
    if (beatFlashTimer !== null) {
      clearTimeout(beatFlashTimer)
      beatFlashTimer = null
    }
  }

  function pulseMetronomeBeatVisual(beatInMeasure: number): void {
    metronomeBeatNumber.value = beatInMeasure
    metronomeBeatFlash.value = true
    if (beatFlashTimer !== null) clearTimeout(beatFlashTimer)
    beatFlashTimer = setTimeout(() => {
      metronomeBeatFlash.value = false
      beatFlashTimer = null
    }, BEAT_FLASH_MS)
  }

  metronomeService.onBeat(pulseMetronomeBeatVisual)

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

  /** Set the tempo from the spacing of repeated taps (needs two or more taps). */
  function tapTempo(): void {
    const bpm = registerTap(performance.now())
    if (bpm !== null) setMetronomeBpm(bpm)
  }

  async function toggleMetronome(): Promise<void> {
    if (!isAudioReady.value) return
    await metronomeService.toggle()
    syncMetronomeRunning()
    if (!metronomeService.running) clearMetronomeBeatVisuals()
  }

  async function stopMetronome(): Promise<void> {
    metronomeService.stop()
    clearMetronomeBeatVisuals()
    syncMetronomeRunning()
  }

  return {
    isMetronomeRunning,
    metronomeBeatFlash,
    metronomeBeatNumber,
    pulseMetronomeBeatVisual,
    clearMetronomeBeatVisuals,
    setMetronomeBpm,
    decreaseMetronomeBpm,
    increaseMetronomeBpm,
    tapTempo,
    toggleMetronome,
    stopMetronome,
  }
}
