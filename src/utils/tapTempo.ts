export interface TapTempoOptions {
  /** A pause longer than this starts a fresh tap sequence. */
  maxGapMs?: number
  /** Only the most recent taps are averaged, so tempo changes are followed. */
  maxTaps?: number
}

/**
 * Create a tap-tempo detector. Call `tap(now)` on every tap; it returns the
 * estimated BPM once at least two taps are in the current sequence, else null.
 */
export function createTapTempo(options: TapTempoOptions = {}): (nowMs: number) => number | null {
  const maxGapMs = options.maxGapMs ?? 2000
  const maxTaps = options.maxTaps ?? 6
  let taps: number[] = []

  return (nowMs: number): number | null => {
    const last = taps[taps.length - 1]
    if (last !== undefined && nowMs - last > maxGapMs) taps = []

    taps.push(nowMs)
    if (taps.length > maxTaps) taps.shift()
    if (taps.length < 2) return null

    const averageGapMs = (taps[taps.length - 1]! - taps[0]!) / (taps.length - 1)
    return averageGapMs > 0 ? 60000 / averageGapMs : null
  }
}
