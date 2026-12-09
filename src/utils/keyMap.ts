import { DRUM_SAMPLES, type DrumSample } from '../types'

/**
 * Build a lookup from keyboard keys to drum IDs.
 * Each drum is reachable by its top-row digit (`event.key` = '1') and by the
 * numpad key (`event.code` = 'Numpad1'). Derived from DRUM_SAMPLES so the
 * drum list has a single source of truth.
 */
export function buildKeyMap(drums: readonly DrumSample[]): Record<string, string> {
  const map: Record<string, string> = {}
  for (const drum of drums) {
    map[drum.keyCode] = drum.id
    map[`Numpad${drum.keyCode}`] = drum.id
  }
  return map
}

export const DRUM_KEY_MAP = buildKeyMap(DRUM_SAMPLES)
