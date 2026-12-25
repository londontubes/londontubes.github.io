import { getAllStationsSorted } from '@/app/lib/seo/stationPages'

// Built once into the static export as /station-index.json: station id ->
// station page slug, so the map can link each station to its page without
// shipping the page data to the browser.
export const dynamic = 'force-static'

export function GET() {
  const slugs = Object.fromEntries(getAllStationsSorted().map(({ station, slug }) => [station.stationId, slug]))
  return Response.json(slugs)
}
