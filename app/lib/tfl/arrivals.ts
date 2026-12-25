/** Live departures for one station from the TfL Unified API (browser-side). */

export interface Departure {
  id: string
  lineCode: string
  lineName: string
  destination: string
  platform: string
  /** Seconds until the train reaches the station. */
  seconds: number
}

interface TflArrival {
  id?: string
  lineId?: string
  lineName?: string
  destinationName?: string
  towards?: string
  platformName?: string
  timeToStation?: number
}

interface TflStopPoint {
  children?: Array<{ id?: string; stopType?: string }>
}

const API = 'https://api.tfl.gov.uk/StopPoint'
const RAIL_STOP_TYPES = new Set(['NaptanMetroStation', 'NaptanRailStation', 'NaptanOnstreetTram'])

function cleanDestination(value: string): string {
  return value
    .replace(/\s+(Underground|Rail|DLR)\s+Station$/i, '')
    .replace(/\s+Tram Stop$/i, '')
    .trim()
}

export function parseArrivals(payload: unknown, limit = 8): Departure[] {
  if (!Array.isArray(payload)) return []

  return (payload as TflArrival[])
    .filter((a) => typeof a?.timeToStation === 'number' && typeof a.lineId === 'string')
    .map((a, index) => ({
      id: a.id ?? `${a.lineId}-${a.timeToStation}-${index}`,
      lineCode: a.lineId as string,
      lineName: a.lineName ?? (a.lineId as string),
      destination: cleanDestination(a.destinationName ?? a.towards ?? 'Check front of train'),
      platform: a.platformName ?? '',
      seconds: a.timeToStation as number,
    }))
    .sort((a, b) => a.seconds - b.seconds)
    .slice(0, limit)
}

export function formatDue(seconds: number): string {
  if (seconds < 45) return 'Due'
  return `${Math.round(seconds / 60)} min`
}

async function getJson(url: string, signal?: AbortSignal): Promise<unknown> {
  const response = await fetch(url, { signal })
  if (!response.ok) throw new Error(`TfL request failed: ${response.status}`)
  return response.json()
}

// Interchange "HUB" ids group several real stations and carry no arrivals of
// their own, so resolve them to their rail/metro children once per page view.
const stopIdCache = new Map<string, string[]>()

async function resolveStopIds(stationId: string, signal?: AbortSignal): Promise<string[]> {
  if (!stationId.startsWith('HUB')) return [stationId]
  const cached = stopIdCache.get(stationId)
  if (cached) return cached

  const stop = (await getJson(`${API}/${encodeURIComponent(stationId)}`, signal)) as TflStopPoint
  const ids = (stop.children ?? [])
    .filter((child) => child.id && child.stopType && RAIL_STOP_TYPES.has(child.stopType))
    .map((child) => child.id as string)
    .slice(0, 4)
  stopIdCache.set(stationId, ids)
  return ids
}

export async function fetchDepartures(stationId: string, signal?: AbortSignal): Promise<Departure[]> {
  const stopIds = await resolveStopIds(stationId, signal)
  const results = await Promise.all(
    stopIds.map((id) =>
      getJson(`${API}/${encodeURIComponent(id)}/Arrivals`, signal).catch(() => []),
    ),
  )
  return parseArrivals(results.flatMap((r) => (Array.isArray(r) ? r : [])))
}
