import { searchNetwork } from '@/app/lib/stationSearch'
import type { Station, TransitLine } from '@/app/types/transit'

const line = (lineCode: string, displayName: string, mode: TransitLine['mode']): TransitLine => ({
  lineCode,
  displayName,
  mode,
  brandColor: '#000000',
  textColor: '#ffffff',
  strokeWeight: 4,
  polyline: { type: 'LineString', coordinates: [] },
  stationIds: [],
  lastUpdated: '',
})

const station = (stationId: string, displayName: string, lineCodes: string[]): Station => ({
  stationId,
  displayName,
  lineCodes,
  position: { type: 'Point', coordinates: [0, 0] },
  isInterchange: lineCodes.length > 1,
  markerIcon: 'default',
  tooltipSummary: displayName,
  order: 0,
})

const lines = [line('victoria', 'Victoria', 'tube'), line('southern', 'Southern', 'national-rail')]
const stations = [
  station('a', 'Balham Underground Station', ['victoria']),
  station('b', 'Balham Rail Station', ['southern']),
  station('c', 'Barking Rail Station', ['southern']),
  station('d', 'East Ham Underground Station', ['victoria']),
  station('e', 'Victoria Underground Station', ['victoria', 'southern']),
]

describe('searchNetwork', () => {
  it('returns nothing for fewer than two characters', () => {
    expect(searchNetwork('b', stations, lines)).toEqual([])
  })

  it('ranks names that start with the query first and merges same-named stations', () => {
    const names = searchNetwork('ba', stations, lines).map((result) => result.name)
    expect(names).toEqual(['Balham', 'Barking'])
  })

  it('prefers the TfL station when two share a name', () => {
    const [first] = searchNetwork('balham', stations, lines)
    expect(first.kind === 'station' && first.station.stationId).toBe('a')
  })

  it('matches a word inside the name', () => {
    expect(searchNetwork('ham', stations, lines).map((result) => result.name)).toContain('East Ham')
  })

  it('finds lines as well as stations', () => {
    const kinds = searchNetwork('victoria', stations, lines).map((result) => `${result.kind}:${result.name}`)
    expect(kinds).toEqual(expect.arrayContaining(['station:Victoria', 'line:Victoria line']))
  })
})
