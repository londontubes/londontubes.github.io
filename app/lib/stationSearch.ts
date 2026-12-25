import type { Station, TransitLine } from '@/app/types/transit'
import { cleanStationName } from '@/app/lib/stationName'

export type SearchResult =
  | { kind: 'station'; station: Station; name: string }
  | { kind: 'line'; line: TransitLine; name: string }

const MAX_RESULTS = 8

function normalise(value: string) {
  return value
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

export function searchNetwork(
  query: string,
  stations: Station[],
  lines: TransitLine[],
  limit = MAX_RESULTS
): SearchResult[] {
  const q = normalise(query)
  if (q.length < 2) return []
  const tflCodes = new Set(lines.filter((line) => line.mode !== 'national-rail').map((line) => line.lineCode))

  // Lower is better: starts-with beats word-start beats contains; TfL
  // stations beat National Rail-only ones; then shorter names first.
  const scored: { result: SearchResult; score: number }[] = []
  const rank = (name: string): number | null => {
    const n = normalise(name)
    if (n.startsWith(q)) return 0
    if (n.split(' ').some((word) => word.startsWith(q))) return 1
    if (n.includes(q)) return 2
    return null
  }
  for (const line of lines) {
    const name = line.mode === 'tube' ? `${line.displayName} line` : line.displayName
    const score = rank(name)
    if (score !== null) scored.push({ result: { kind: 'line', line, name }, score: score * 10 + 1 })
  }
  const seen = new Set<string>()
  for (const station of stations) {
    const name = cleanStationName(station.displayName)
    const score = rank(name)
    if (score === null) continue
    const onTfl = station.lineCodes.some((code) => tflCodes.has(code))
    // Same-named entries (a hub and its rail station): keep the first, which
    // is the better-connected one after the sort below.
    scored.push({ result: { kind: 'station', station, name }, score: score * 10 + (onTfl ? 0 : 5) })
  }
  scored.sort(
    (a, b) =>
      a.score - b.score ||
      a.result.name.length - b.result.name.length ||
      a.result.name.localeCompare(b.result.name) ||
      (b.result.kind === 'station' ? b.result.station.lineCodes.length : 0) -
        (a.result.kind === 'station' ? a.result.station.lineCodes.length : 0)
  )
  const results: SearchResult[] = []
  for (const { result } of scored) {
    const key = `${result.kind}:${result.name}`
    if (seen.has(key)) continue
    seen.add(key)
    results.push(result)
    if (results.length >= limit) break
  }
  return results
}
