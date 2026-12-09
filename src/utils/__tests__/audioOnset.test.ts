import { describe, expect, it } from 'vitest'
import { findOnsetSeconds, type SampleSource } from '../audioOnset'

function makeSample(channels: number[][], sampleRate = 1000): SampleSource {
  const data = channels.map((c) => Float32Array.from(c))
  return {
    numberOfChannels: data.length,
    length: data[0]!.length,
    sampleRate,
    getChannelData: (i) => data[i]!,
  }
}

describe('findOnsetSeconds', () => {
  it('returns 0 for a pure-silence sample', () => {
    expect(findOnsetSeconds(makeSample([[0, 0, 0, 0]]))).toBe(0)
  })

  it('returns 0 when the sample starts immediately', () => {
    expect(findOnsetSeconds(makeSample([[1, 0.5, 0.2]]))).toBe(0)
  })

  it('skips leading silence (minus the 1 ms pre-roll)', () => {
    // 50 silent samples at 1 kHz = 50 ms, then the hit
    const silence = new Array(50).fill(0)
    const onset = findOnsetSeconds(makeSample([[...silence, 1, 0.5]]))
    expect(onset).toBeCloseTo(0.05 - 0.001, 5)
  })

  it('ignores noise below 2% of peak', () => {
    const quiet = new Array(20).fill(0.01) // 1% of peak 1.0
    const onset = findOnsetSeconds(makeSample([[...quiet, 1]]))
    expect(onset).toBeCloseTo(0.02 - 0.001, 5)
  })

  it('uses the earliest onset across channels', () => {
    const left = [0, 0, 0, 0, 1]
    const right = [0, 0, 1, 0, 0]
    expect(findOnsetSeconds(makeSample([left, right]))).toBeCloseTo(0.002 - 0.001, 5)
  })
})
