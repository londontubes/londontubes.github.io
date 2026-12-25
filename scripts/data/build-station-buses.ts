/**
 * Builds public/data/station-buses.json: the bus routes that call at stops
 * within a short walk of each station, from the bus data already in
 * public/data (no network access).
 *
 *   npx tsx scripts/data/build-station-buses.ts
 */
import fs from 'fs/promises'
import path from 'path'

const DATA_DIR = path.join(process.cwd(), 'public', 'data')
const MAX_DISTANCE_METRES = 250

interface Point {
  position: { coordinates: [number, number] }
}
interface Station extends Point {
  stationId: string
}
interface BusStop extends Point {
  servedRouteIds: string[]
}
interface BusRoute {
  routeId: string
  routeCode: string
}

function metresBetween(a: [number, number], b: [number, number]): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180
  const dLat = toRad(b[1] - a[1])
  const dLng = toRad(b[0] - a[0])
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a[1])) * Math.cos(toRad(b[1])) * Math.sin(dLng / 2) ** 2
  return 6371000 * 2 * Math.asin(Math.sqrt(h))
}

async function readJson<T>(file: string): Promise<T> {
  return JSON.parse(await fs.readFile(path.join(DATA_DIR, file), 'utf-8')) as T
}

async function main() {
  const { stations } = await readJson<{ stations: Station[] }>('stations.json')
  const { stops } = await readJson<{ stops: BusStop[] }>('bus-stops.json')
  const { routes } = await readJson<{ routes: BusRoute[] }>('buses.json')
  const routeById = new Map(routes.map((route) => [route.routeId, route]))

  // Route numbers only: the origin/destination names in buses.json describe
  // one stretch of each route and are not reliable as termini.
  const output: Record<string, string[]> = {}
  for (const station of stations) {
    const [lng, lat] = station.position.coordinates
    const routeIds = new Set<string>()
    for (const stop of stops) {
      const [stopLng, stopLat] = stop.position.coordinates
      // Cheap bounding-box reject before the exact distance.
      if (Math.abs(stopLat - lat) > 0.004 || Math.abs(stopLng - lng) > 0.006) continue
      if (metresBetween([lng, lat], [stopLng, stopLat]) > MAX_DISTANCE_METRES) continue
      for (const routeId of stop.servedRouteIds) routeIds.add(routeId)
    }
    const found = [...routeIds]
      .map((routeId) => routeById.get(routeId))
      .filter((route): route is BusRoute => Boolean(route))
      .map((route) => route.routeCode.toUpperCase())
      .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
    if (found.length > 0) output[station.stationId] = found
  }

  await fs.writeFile(
    path.join(DATA_DIR, 'station-buses.json'),
    JSON.stringify({ generatedAt: new Date().toISOString(), maxDistanceMetres: MAX_DISTANCE_METRES, stations: output }) + '\n',
  )
  console.log(`Wrote bus routes for ${Object.keys(output).length} of ${stations.length} stations.`)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
