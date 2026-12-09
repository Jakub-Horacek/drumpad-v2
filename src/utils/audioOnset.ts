/** A sample counts as "started" once it passes this fraction of its peak level. */
export const ONSET_THRESHOLD = 0.02
/** Keep a hair of lead-in so the attack transient isn't clipped. */
export const ONSET_PREROLL_SEC = 0.001

/** The subset of AudioBuffer we read, so this can be unit-tested without a browser. */
export interface SampleSource {
  numberOfChannels: number
  length: number
  sampleRate: number
  getChannelData(channel: number): Float32Array
}

/**
 * Find how many seconds of near-silence a decoded sample starts with.
 * Drum samples exported with leading silence (20-90 ms here) would otherwise
 * make every hit feel late.
 *
 * @param buffer - Decoded audio
 * @returns Seconds to skip at the start of playback (0 if none)
 */
export function findOnsetSeconds(buffer: SampleSource): number {
  const channels: Float32Array[] = []
  for (let c = 0; c < buffer.numberOfChannels; c++) channels.push(buffer.getChannelData(c))

  let peak = 0
  for (const data of channels) {
    for (let i = 0; i < data.length; i++) {
      const v = Math.abs(data[i])
      if (v > peak) peak = v
    }
  }
  if (peak === 0) return 0

  const threshold = peak * ONSET_THRESHOLD
  for (let i = 0; i < buffer.length; i++) {
    for (const data of channels) {
      if (Math.abs(data[i]) > threshold) {
        return Math.max(0, i / buffer.sampleRate - ONSET_PREROLL_SEC)
      }
    }
  }
  return 0
}
