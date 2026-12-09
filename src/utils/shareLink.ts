import type { RecordedEvent } from '../types'

const VERSION = 1
/** Keep share URLs a sane length (many chat apps truncate very long links). */
export const MAX_SHARE_EVENTS = 400

export interface SharedRecording {
  bpm: number
  events: RecordedEvent[]
}

function toBase64Url(text: string): string {
  return btoa(text).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function fromBase64Url(text: string): string {
  const padded = text.replace(/-/g, '+').replace(/_/g, '/')
  return atob(padded + '='.repeat((4 - (padded.length % 4)) % 4))
}

/**
 * Encode a recording into a compact URL-safe string: `[version, bpm, [[drumIndex, variant, ms], ...]]`
 * as JSON, base64url-encoded. Drums are referenced by index into `drumIds`.
 *
 * @returns The code, or null if there is nothing to share or it is too long
 */
export function encodeRecording(
  events: RecordedEvent[],
  bpm: number,
  drumIds: readonly string[],
): string | null {
  if (events.length === 0 || events.length > MAX_SHARE_EVENTS) return null

  const rows: number[][] = []
  for (const event of events) {
    const drumIndex = drumIds.indexOf(event.drumId)
    if (drumIndex === -1) return null
    rows.push([drumIndex, event.variant, Math.round(event.timestamp)])
  }
  return toBase64Url(JSON.stringify([VERSION, Math.round(bpm), rows]))
}

/**
 * Decode and validate a share code. Never throws: anything malformed returns null,
 * because the input comes from a URL that anyone can edit.
 */
export function decodeRecording(code: string, drumIds: readonly string[]): SharedRecording | null {
  try {
    const parsed: unknown = JSON.parse(fromBase64Url(code))
    if (!Array.isArray(parsed) || parsed[0] !== VERSION) return null

    const [, bpm, rows] = parsed as [number, unknown, unknown]
    if (typeof bpm !== 'number' || !Number.isFinite(bpm)) return null
    if (!Array.isArray(rows) || rows.length === 0 || rows.length > MAX_SHARE_EVENTS) return null

    const events: RecordedEvent[] = []
    for (const row of rows) {
      if (!Array.isArray(row) || row.length !== 3) return null
      const [drumIndex, variant, timestamp] = row as unknown[]
      if (
        !Number.isInteger(drumIndex) ||
        !Number.isInteger(variant) ||
        typeof timestamp !== 'number' ||
        !Number.isFinite(timestamp) ||
        timestamp < 0
      ) {
        return null
      }
      const drumId = drumIds[drumIndex as number]
      if (drumId === undefined || (variant as number) < 0 || (variant as number) > 9) return null
      events.push({ drumId, variant: variant as number, timestamp })
    }
    return { bpm, events }
  } catch {
    return null
  }
}
