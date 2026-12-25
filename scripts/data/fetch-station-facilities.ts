/**
 * Builds public/data/station-facilities.json: address, facilities, ticket
 * office hours and nearby cycle hire / taxi ranks for every station that has a
 * TfL fare zone, from TfL's StopPoint/{id} data.
 *
 *   npx tsx scripts/data/fetch-station-facilities.ts
 *
 * Anonymous TfL requests are rate-limited, so this takes roughly 15 minutes.
 */
import fs from 'fs/promises'
import path from 'path'

const TFL_API_BASE = 'https://api.tfl.gov.uk'
const DATA_DIR = path.join(process.cwd(), 'public', 'data')
const STATION_TYPES = new Set(['NaptanMetroStation', 'NaptanRailStation', 'TransportInterchange'])

interface Property {
  category: string
  key: string
  value: string
}

interface StopPoint {
  id?: string
  naptanId?: string
  stopType?: string
  additionalProperties?: Property[]
  children?: StopPoint[]
}

export interface StationFacilities {
  address: string | null
  postcode: string | null
  /** Normalised facility key -> TfL's value ("yes", "no" or a count). */
  facilities: Record<string, string>
  ticketOffice: { monFri?: [string, string]; sat?: [string, string]; sun?: [string, string] } | null
  nightTube: boolean
  cycleHireDocks: number
  taxiRanks: number
}

const FACILITY_KEYS: Record<string, string> = {
  toilets: 'toilets',
  lifts: 'lifts',
  escalators: 'escalators',
  wifi: 'wifi',
  gates: 'gates',
  'ticket halls': 'ticketHalls',
  'car park': 'carPark',
  'waiting room': 'waitingRoom',
  'cash machines': 'cashMachines',
  'boarding ramps': 'boardingRamps',
  'left luggage': 'leftLuggage',
}

async function fetchJson<T>(url: string, retries = 6): Promise<T | null> {
  for (let attempt = 1; ; attempt++) {
    const response = await fetch(url, { headers: { Accept: 'application/json' } })
    if (response.ok) {
      const text = await response.text()
      // TfL occasionally answers with XML or an HTML error page; retry those.
      if (text.trimStart().startsWith('{')) return JSON.parse(text) as T
      if (attempt >= retries) throw new Error(`Non-JSON response for ${url}`)
      await new Promise((resolve) => setTimeout(resolve, 3000 * attempt))
      continue
    }
    if (response.status === 404) return null
    if (attempt >= retries) throw new Error(`HTTP ${response.status} for ${url}`)
    const retryAfter = Number(response.headers.get('retry-after'))
    const waitMs = Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 5000 * attempt
    await new Promise((resolve) => setTimeout(resolve, waitMs))
  }
}

function flatten(node: StopPoint, out: StopPoint[] = []): StopPoint[] {
  if (!node.stopType || STATION_TYPES.has(node.stopType)) out.push(node)
  for (const child of node.children ?? []) flatten(child, out)
  return out
}

function cleanAddress(raw: string): { address: string; postcode: string | null } {
  const parts = raw
    .split(/[,\r\n]+/)
    .map((part) => part.trim())
    .filter(Boolean)
  const address = [...new Set(parts)].join(', ')
  const postcode = address.match(/\b[A-Z]{1,2}\d[A-Z\d]? ?\d[A-Z]{2}\b/)?.[0] ?? null
  return { address, postcode }
}

function extract(stationId: string, root: StopPoint): StationFacilities {
  const nodes = flatten(root)
  const idOf = (node: StopPoint) => node.naptanId ?? node.id
  const own = nodes.find((node) => idOf(node) === stationId)
  // A hub page covers every station inside it; any other page describes only
  // its own node, falling back to the hub for facts TfL records there.
  const isHub = stationId.startsWith('HUB')
  const ordered = isHub ? nodes : [own, root].filter((node): node is StopPoint => Boolean(node))

  const result: StationFacilities = {
    address: null,
    postcode: null,
    facilities: {},
    ticketOffice: null,
    nightTube: false,
    cycleHireDocks: 0,
    taxiRanks: 0,
  }
  const opening: Record<string, string> = {}
  const places = new Set<string>()

  for (const node of ordered) {
    for (const property of node.additionalProperties ?? []) {
      const key = property.key.trim().toLowerCase()
      const value = property.value.trim()
      if (property.category === 'Facility' && FACILITY_KEYS[key]) {
        const name = FACILITY_KEYS[key]
        if (!(name in result.facilities)) result.facilities[name] = value.toLowerCase()
      } else if (property.category === 'Address' && key === 'address' && !result.address) {
        const cleaned = cleanAddress(value)
        result.address = cleaned.address
        result.postcode = cleaned.postcode
      } else if (property.category === 'Opening Time' && !(property.key in opening)) {
        opening[property.key] = value
      } else if (property.category === 'ServiceInfo' && key === 'night' && value.toLowerCase() === 'yes') {
        result.nightTube = true
      } else if (property.category === 'NearestPlaces') {
        places.add(value)
      }
    }
  }

  const span = (from?: string, to?: string): [string, string] | undefined =>
    from && to && /^\d{2}:\d{2}$/.test(from) && /^\d{2}:\d{2}$/.test(to) ? [from, to] : undefined
  const ticketOffice = {
    monFri: span(opening.MonFriFrom, opening.MonFriTo),
    sat: span(opening.SatFrom, opening.SatTo),
    sun: span(opening.SunFrom, opening.SunTo),
  }
  if (ticketOffice.monFri || ticketOffice.sat || ticketOffice.sun) result.ticketOffice = ticketOffice
  result.cycleHireDocks = [...places].filter((place) => place.startsWith('BikePoints_')).length
  result.taxiRanks = [...places].filter((place) => place.startsWith('TaxiRank_')).length
  return result
}

async function main() {
  const zones = JSON.parse(await fs.readFile(path.join(DATA_DIR, 'station-zones.json'), 'utf-8')) as {
    zones: Record<string, string>
  }
  const stationIds = Object.keys(zones.zones).sort()
  const key = process.env.TFL_APP_KEY ? `?app_key=${process.env.TFL_APP_KEY}` : ''
  const stations: Record<string, StationFacilities> = {}
  let missing = 0

  for (const [index, stationId] of stationIds.entries()) {
    const root = await fetchJson<StopPoint>(`${TFL_API_BASE}/StopPoint/${stationId}${key}`)
    if (root) stations[stationId] = extract(stationId, root)
    else missing++
    if ((index + 1) % 50 === 0) console.log(`${index + 1}/${stationIds.length}`)
    await new Promise((resolve) => setTimeout(resolve, key ? 200 : 1300))
  }

  const output = {
    generatedAt: new Date().toISOString(),
    source: 'TfL Unified API StopPoint/{id}',
    stations,
  }
  await fs.writeFile(path.join(DATA_DIR, 'station-facilities.json'), JSON.stringify(output, null, 1) + '\n')
  console.log(`Wrote ${Object.keys(stations).length} stations (${missing} not found).`)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
