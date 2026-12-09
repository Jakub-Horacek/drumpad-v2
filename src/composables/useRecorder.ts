import { ref } from 'vue'
import { audioService } from '../services/AudioService'
import { BEATS_PER_MEASURE } from '../services/MetronomeService'
import { DRUM_SAMPLES, type RecordedEvent } from '../types'
import { downloadBlob } from '../utils/download'
import { decodeRecording, encodeRecording } from '../utils/shareLink'
import { encodeWav } from '../utils/wavEncoder'

const DRUM_IDS = DRUM_SAMPLES.map((drum) => drum.id)
/** How far ahead of "now" (seconds) the loop scheduler queues hits on the audio clock. */
const SCHEDULE_AHEAD_SEC = 0.2
const SCHEDULER_INTERVAL_MS = 25

export interface RecorderDeps {
  /** Play (or schedule at audio-clock time `when`) one drum hit. */
  playDrum(drumId: string, variant: number, when: number): AudioBufferSourceNode | null
  /** Which sample file a drum currently maps to (hi-hat open/closed, snare/rimshot). */
  resolveSoundType(drumId: string): string
  getBpm(): number
  setBpm(bpm: number): void
  isMetronomeRunning(): boolean
  isCountInEnabled(): boolean
  /** Called on each count-in beat (1-based) so the UI can pulse. */
  onCountInBeat(beat: number): void
  onCountInEnd(): void
}

export type ShareResult = 'copied' | 'empty' | 'too-long' | 'unavailable'

/**
 * Recording, playback (optionally looped), count-in, WAV export and share links.
 * All playback is scheduled on the audio clock for sample-accurate timing.
 */
export function useRecorder(deps: RecorderDeps) {
  const isRecording = ref(false)
  const isCountingIn = ref(false)
  const isPlaying = ref(false)
  const isLooping = ref(false)
  const recordedEvents = ref<RecordedEvent[]>([])
  const recordingStartTime = ref(0)

  let countInTimers: ReturnType<typeof setTimeout>[] = []
  let scheduledPlayback: AudioBufferSourceNode[] = []
  let playbackTimer: ReturnType<typeof setInterval> | null = null
  /** Incremented per run so a stale timer can't affect a newer playback. */
  let playbackRun = 0

  /** Called for every live hit; stores it if recording. */
  function captureHit(drumId: string, variant: number): void {
    if (!isRecording.value) return
    recordedEvents.value.push({
      timestamp: performance.now() - recordingStartTime.value,
      drumId,
      variant,
    })
  }

  // --- Recording -----------------------------------------------------------

  function startRecordingNow(): void {
    recordedEvents.value = []
    recordingStartTime.value = performance.now()
    isRecording.value = true
  }

  function cancelCountIn(): void {
    countInTimers.forEach(clearTimeout)
    countInTimers = []
    if (isCountingIn.value) {
      isCountingIn.value = false
      deps.onCountInEnd()
    }
  }

  /** One bar of clicks at the current BPM, then recording starts on the next downbeat. */
  function startWithCountIn(): void {
    const ctx = audioService.getAudioContext()
    if (!ctx) {
      startRecordingNow()
      return
    }

    const beatSec = 60 / deps.getBpm()
    const firstClick = ctx.currentTime + 0.05
    isCountingIn.value = true

    for (let beat = 0; beat < BEATS_PER_MEASURE; beat++) {
      const clickTime = firstClick + beat * beatSec
      audioService.playMetronomeClick(clickTime, beat === 0)
      countInTimers.push(
        setTimeout(
          () => deps.onCountInBeat(beat + 1),
          Math.max(0, (clickTime - ctx.currentTime) * 1000),
        ),
      )
    }

    const endTime = firstClick + BEATS_PER_MEASURE * beatSec
    countInTimers.push(
      setTimeout(
        () => {
          countInTimers = []
          isCountingIn.value = false
          deps.onCountInEnd()
          startRecordingNow()
        },
        Math.max(0, (endTime - ctx.currentTime) * 1000),
      ),
    )
  }

  function startRecording(): void {
    // If the metronome is already ticking, you already have a beat to follow
    if (deps.isCountInEnabled() && !deps.isMetronomeRunning()) {
      startWithCountIn()
    } else {
      startRecordingNow()
    }
  }

  /** Shift timestamps so the first hit is at 0 ms (removes leading silence). */
  function trimRecordingLeadingSilence(): void {
    if (recordedEvents.value.length === 0) return
    const first = Math.min(...recordedEvents.value.map((e) => e.timestamp))
    if (first === 0) return
    recordedEvents.value = recordedEvents.value.map((e) => ({
      ...e,
      timestamp: e.timestamp - first,
    }))
  }

  function stopRecording(): void {
    isRecording.value = false
    trimRecordingLeadingSilence()
  }

  function toggleRecording(): void {
    if (isCountingIn.value) cancelCountIn()
    else if (isRecording.value) stopRecording()
    else startRecording()
  }

  // --- Playback ------------------------------------------------------------

  function stopPlaying(): void {
    playbackRun++
    if (playbackTimer !== null) {
      clearInterval(playbackTimer)
      playbackTimer = null
    }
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

  /**
   * Schedule the recording on the audio clock. With Loop on, passes keep being queued
   * a little ahead of time (same lookahead idea as the metronome) until Loop is turned
   * off or Stop is pressed; turning Loop off lets the current pass finish.
   */
  function playRecording(): void {
    const ctx = audioService.getAudioContext()
    if (!ctx || isPlaying.value || recordedEvents.value.length === 0) return

    const events = [...recordedEvents.value]
    const firstMs = Math.min(...events.map((e) => e.timestamp))
    const lengthSec = (Math.max(...events.map((e) => e.timestamp)) - firstMs) / 1000
    // Loop period = pattern + one beat of breathing room before it repeats
    const periodSec = lengthSec + 60 / deps.getBpm()

    const run = ++playbackRun
    isPlaying.value = true
    scheduledPlayback = []

    let nextPassStart = ctx.currentTime + 0.05
    let lastPassStart = nextPassStart
    let passes = 0

    const schedulePass = (passStart: number): void => {
      for (const event of events) {
        const when = passStart + (event.timestamp - firstMs) / 1000
        const source = deps.playDrum(event.drumId, event.variant, when)
        if (!source) continue
        scheduledPlayback.push(source)
        source.addEventListener('ended', () => {
          scheduledPlayback = scheduledPlayback.filter((s) => s !== source)
        })
      }
    }

    const finishAfterLastPass = (): void => {
      if (playbackTimer !== null) {
        clearInterval(playbackTimer)
        playbackTimer = null
      }
      const remainingSec = Math.max(0, lastPassStart + lengthSec + 0.5 - ctx.currentTime)
      setTimeout(() => {
        if (run === playbackRun) isPlaying.value = false
      }, remainingSec * 1000)
    }

    const tick = (): void => {
      if (run !== playbackRun) return
      while (nextPassStart < ctx.currentTime + SCHEDULE_AHEAD_SEC) {
        if (passes > 0 && !isLooping.value) {
          finishAfterLastPass()
          return
        }
        schedulePass(nextPassStart)
        passes++
        lastPassStart = nextPassStart
        nextPassStart += periodSec
        if (!isLooping.value) {
          finishAfterLastPass()
          return
        }
      }
    }

    playbackTimer = setInterval(tick, SCHEDULER_INTERVAL_MS)
    tick()
  }

  function togglePlaying(): void {
    if (isPlaying.value) stopPlaying()
    else playRecording()
  }

  function toggleLooping(): void {
    isLooping.value = !isLooping.value
  }

  function clearRecording(): void {
    cancelCountIn()
    isRecording.value = false
    recordedEvents.value = []
    stopPlaying()
  }

  // --- Export & share ------------------------------------------------------

  /** Render the recording offline and download it as a stereo 16-bit WAV. */
  async function exportWav(): Promise<boolean> {
    if (recordedEvents.value.length === 0) return false
    const firstMs = Math.min(...recordedEvents.value.map((e) => e.timestamp))
    const rendered = await audioService.renderSequence(
      recordedEvents.value.map((event) => ({
        soundType: deps.resolveSoundType(event.drumId),
        variant: event.variant,
        offsetSec: (event.timestamp - firstMs) / 1000,
      })),
    )
    if (!rendered) return false

    const wav = encodeWav(
      [rendered.getChannelData(0), rendered.getChannelData(1)],
      rendered.sampleRate,
    )
    downloadBlob(new Blob([wav], { type: 'audio/wav' }), 'drumpad-recording.wav')
    return true
  }

  function buildShareUrl(): string | null {
    const code = encodeRecording(recordedEvents.value, deps.getBpm(), DRUM_IDS)
    if (!code) return null
    return `${location.origin}${location.pathname}#r=${code}`
  }

  /** Copy a link that recreates this recording (events + tempo) to the clipboard. */
  async function shareRecording(): Promise<ShareResult> {
    if (recordedEvents.value.length === 0) return 'empty'
    const url = buildShareUrl()
    if (!url) return 'too-long'
    try {
      await navigator.clipboard.writeText(url)
      return 'copied'
    } catch {
      return 'unavailable'
    }
  }

  /** Load a recording from a `#r=<code>` URL hash. Returns whether one was loaded. */
  function importFromHash(hash: string): boolean {
    const match = /^#r=([A-Za-z0-9_-]+)$/.exec(hash)
    if (!match) return false
    const shared = decodeRecording(match[1]!, DRUM_IDS)
    if (!shared) return false
    stopPlaying()
    recordedEvents.value = shared.events
    deps.setBpm(shared.bpm)
    return true
  }

  return {
    isRecording,
    isCountingIn,
    isPlaying,
    isLooping,
    recordedEvents,
    captureHit,
    toggleRecording,
    togglePlaying,
    toggleLooping,
    stopPlaying,
    clearRecording,
    exportWav,
    shareRecording,
    importFromHash,
  }
}
