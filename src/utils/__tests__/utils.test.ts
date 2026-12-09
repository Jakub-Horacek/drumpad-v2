import { describe, expect, it } from 'vitest'
import { buildKeyMap, DRUM_KEY_MAP } from '../keyMap'
import { createVariantPicker } from '../variantPicker'
import { createTapTempo } from '../tapTempo'
import { encodeWav } from '../wavEncoder'
import { decodeRecording, encodeRecording, MAX_SHARE_EVENTS } from '../shareLink'

describe('keyMap', () => {
  it('maps digits and numpad keys to the same drum', () => {
    expect(DRUM_KEY_MAP['3']).toBe('kick')
    expect(DRUM_KEY_MAP['Numpad3']).toBe('kick')
    expect(DRUM_KEY_MAP['7']).toBe('crash')
  })

  it('covers all 9 drums on both key styles', () => {
    expect(Object.keys(DRUM_KEY_MAP)).toHaveLength(18)
    expect(buildKeyMap([])).toEqual({})
  })
})

describe('createVariantPicker', () => {
  it('never repeats the previous variant of the same drum', () => {
    const pick = createVariantPicker(3)
    let previous = pick('kick')
    for (let i = 0; i < 500; i++) {
      const next = pick('kick')
      expect(next).not.toBe(previous)
      expect(next).toBeGreaterThanOrEqual(0)
      expect(next).toBeLessThan(3)
      previous = next
    }
  })

  it('tracks drums independently and uses every variant', () => {
    const pick = createVariantPicker(3)
    const seen = new Set<number>()
    for (let i = 0; i < 200; i++) {
      seen.add(pick('snare'))
      pick('kick')
    }
    expect(seen).toEqual(new Set([0, 1, 2]))
  })

  it('handles a single variant', () => {
    const pick = createVariantPicker(1)
    expect(pick('kick')).toBe(0)
    expect(pick('kick')).toBe(0)
  })
})

describe('createTapTempo', () => {
  it('needs two taps, then reports BPM from the interval', () => {
    const tap = createTapTempo()
    expect(tap(0)).toBeNull()
    expect(tap(500)).toBeCloseTo(120, 5)
    expect(tap(1000)).toBeCloseTo(120, 5)
  })

  it('follows a tempo change using the recent taps', () => {
    const tap = createTapTempo({ maxTaps: 3 })
    tap(0)
    tap(1000)
    tap(2000)
    tap(2500) // window is now 1000, 2000, 2500 -> avg gap 750 ms
    expect(tap(3000)).toBeCloseTo(60000 / ((3000 - 2000) / 2), 5)
  })

  it('starts over after a long pause', () => {
    const tap = createTapTempo({ maxGapMs: 2000 })
    tap(0)
    tap(500)
    expect(tap(10_000)).toBeNull()
    expect(tap(10_250)).toBeCloseTo(240, 5)
  })
})

describe('encodeWav', () => {
  it('writes a valid 16-bit stereo PCM header and clamps samples', () => {
    const left = Float32Array.from([0, 1, -1, 2])
    const right = Float32Array.from([0, 0.5, -0.5, -2])
    const buffer = encodeWav([left, right], 44100)
    const view = new DataView(buffer)
    const text = (o: number) => String.fromCharCode(...new Uint8Array(buffer, o, 4))

    expect(text(0)).toBe('RIFF')
    expect(text(8)).toBe('WAVE')
    expect(view.getUint16(22, true)).toBe(2) // channels
    expect(view.getUint32(24, true)).toBe(44100)
    expect(view.getUint32(40, true)).toBe(4 * 2 * 2) // data bytes
    expect(buffer.byteLength).toBe(44 + 16)
    expect(view.getInt16(44 + 4, true)).toBe(0x7fff) // left[1] = 1 -> max
    expect(view.getInt16(44 + 12, true)).toBe(0x7fff) // left[3] = 2 clamped
    expect(view.getInt16(44 + 14, true)).toBe(-0x8000) // right[3] = -2 clamped
  })
})

describe('shareLink', () => {
  const drums = ['hihat', 'snare', 'kick']
  const events = [
    { drumId: 'kick', variant: 1, timestamp: 0 },
    { drumId: 'snare', variant: 2, timestamp: 250.4 },
  ]

  it('round-trips a recording (timestamps rounded to ms)', () => {
    const code = encodeRecording(events, 120, drums)!
    expect(code).toMatch(/^[A-Za-z0-9_-]+$/)
    expect(decodeRecording(code, drums)).toEqual({
      bpm: 120,
      events: [
        { drumId: 'kick', variant: 1, timestamp: 0 },
        { drumId: 'snare', variant: 2, timestamp: 250 },
      ],
    })
  })

  it('refuses empty, oversized and unknown-drum recordings', () => {
    expect(encodeRecording([], 120, drums)).toBeNull()
    expect(
      encodeRecording([{ drumId: 'cowbell', variant: 0, timestamp: 0 }], 120, drums),
    ).toBeNull()
    const many = Array.from({ length: MAX_SHARE_EVENTS + 1 }, () => events[0]!)
    expect(encodeRecording(many, 120, drums)).toBeNull()
  })

  it('rejects malformed or tampered codes without throwing', () => {
    expect(decodeRecording('not base64 !!', drums)).toBeNull()
    expect(decodeRecording('', drums)).toBeNull()
    const bad = btoa(JSON.stringify([1, 120, [[99, 0, 0]]]))
    expect(decodeRecording(bad, drums)).toBeNull()
    const wrongVersion = btoa(JSON.stringify([2, 120, [[0, 0, 0]]]))
    expect(decodeRecording(wrongVersion, drums)).toBeNull()
    const negative = btoa(JSON.stringify([1, 120, [[0, 0, -5]]]))
    expect(decodeRecording(negative, drums)).toBeNull()
  })
})
