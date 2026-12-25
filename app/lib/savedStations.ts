/** Stations a visitor has saved, kept in their own browser (localStorage). */

export interface SavedStation {
  slug: string
  name: string
}

const KEY = 'savedStations'
const EVENT = 'saved-stations-change'
const MAX_SAVED = 12

export function readSavedStations(): SavedStation[] {
  if (typeof window === 'undefined') return []
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(KEY) ?? '[]')
    if (!Array.isArray(parsed)) return []
    return parsed.filter(
      (s): s is SavedStation => typeof s?.slug === 'string' && typeof s?.name === 'string',
    )
  } catch {
    return []
  }
}

function write(stations: SavedStation[]) {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(stations))
  } catch {
    // Storage can be unavailable (private mode, quota); saving is best-effort.
  }
  window.dispatchEvent(new Event(EVENT))
}

/** Adds or removes the station. Returns true if it is saved afterwards. */
export function toggleSavedStation(station: SavedStation): boolean {
  const current = readSavedStations()
  if (current.some((s) => s.slug === station.slug)) {
    write(current.filter((s) => s.slug !== station.slug))
    return false
  }
  write([station, ...current].slice(0, MAX_SAVED))
  return true
}

export function subscribeSavedStations(listener: () => void): () => void {
  window.addEventListener(EVENT, listener)
  window.addEventListener('storage', listener)
  return () => {
    window.removeEventListener(EVENT, listener)
    window.removeEventListener('storage', listener)
  }
}
