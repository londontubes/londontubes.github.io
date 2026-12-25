import { formatDue, parseArrivals } from '@/app/lib/tfl/arrivals'
import { levelForSeverity, parseLineStatuses } from '@/app/lib/tfl/status'
import { offersForStation } from '@/app/lib/revenue'

describe('TfL line status parsing', () => {
  it('classifies severities', () => {
    expect(levelForSeverity(10)).toBe('good')
    expect(levelForSeverity(9)).toBe('minor')
    expect(levelForSeverity(6)).toBe('severe')
    expect(levelForSeverity(undefined)).toBe('good')
  })

  it('takes the worst status per line and de-duplicates reasons', () => {
    const result = parseLineStatuses([
      { id: 'victoria', lineStatuses: [{ statusSeverity: 10, statusSeverityDescription: 'Good Service' }] },
      {
        id: 'central',
        lineStatuses: [
          { statusSeverity: 9, statusSeverityDescription: 'Minor Delays', reason: 'Signal failure' },
          { statusSeverity: 5, statusSeverityDescription: 'Part Closure', reason: 'Signal failure' },
          { statusSeverity: 6, statusSeverityDescription: 'Severe Delays', reason: 'Earlier incident' },
        ],
      },
      { lineStatuses: [] },
    ])

    expect(result).toEqual([
      { lineCode: 'victoria', level: 'good', label: 'Good service', reasons: [] },
      {
        lineCode: 'central',
        level: 'severe',
        label: 'Minor Delays, Part Closure, Severe Delays',
        reasons: ['Signal failure', 'Earlier incident'],
      },
    ])
  })

  it('returns nothing for an unexpected payload', () => {
    expect(parseLineStatuses({ message: 'error' })).toEqual([])
  })
})

describe('TfL arrivals parsing', () => {
  it('sorts by time, trims station suffixes and limits rows', () => {
    const result = parseArrivals(
      [
        { id: 'b', lineId: 'northern', lineName: 'Northern', destinationName: 'Morden Underground Station', platformName: 'Southbound - Platform 2', timeToStation: 300 },
        { id: 'a', lineId: 'northern', lineName: 'Northern', towards: 'Edgware via Bank', platformName: 'Northbound - Platform 1', timeToStation: 20 },
        { lineId: 'northern' },
      ],
      1,
    )

    expect(result).toEqual([
      { id: 'a', lineCode: 'northern', lineName: 'Northern', destination: 'Edgware via Bank', platform: 'Northbound - Platform 1', seconds: 20 },
    ])
    expect(parseArrivals(null)).toEqual([])
  })

  it('formats due times', () => {
    expect(formatDue(10)).toBe('Due')
    expect(formatDue(125)).toBe('2 min')
  })
})

describe('station offers', () => {
  it('matches airports, landmarks and zone 1', () => {
    expect(offersForStation('Heathrow Terminals 2 & 3', '6')).toEqual(['heathrow-express'])
    expect(offersForStation('Tower Hill', '1')).toEqual(['tower-of-london', 'london-pass'])
    expect(offersForStation('Balham', '3')).toEqual([])
    expect(offersForStation('Elephant & Castle', '1/2')).toEqual(['london-pass'])
  })
})
