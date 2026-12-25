import linesJson from '@/public/data/lines.json'
import stationsJson from '@/public/data/stations.json'
import zonesJson from '@/public/data/station-zones.json'
import pricesJson from '@/public/data/station-property-prices.json'
import universitiesJson from '@/public/data/universities.json'
import { buildStationGraph } from '@/app/lib/map/stationGraph'
import {
  describeQuery,
  hasFilters,
  parseSmartQuery,
  runSmartSearch,
  tailorPortalUrl,
  type SmartSearchContext,
} from '@/app/lib/property/smartSearch'
import type { Station, TransitLine } from '@/app/types/transit'
import type { StationPropertySummary } from '@/app/types/property'
import type { UniversitiesDataset } from '@/app/types/university'

const lines = linesJson.lines as unknown as TransitLine[]
const stations = stationsJson.stations as unknown as Station[]
const ctx: SmartSearchContext = {
  lines,
  stations,
  zones: zonesJson.zones as Record<string, string>,
  prices: Object.fromEntries(
    (pricesJson.stations as unknown as StationPropertySummary[]).map((summary) => [summary.stationId, summary])
  ),
  universities: universitiesJson as unknown as UniversitiesDataset,
  graph: buildStationGraph(lines, stations),
}

describe('parseSmartQuery', () => {
  it('reads a full rental request', () => {
    const query = parseSmartQuery('2 bed flat to rent under £1,800 within 30 minutes of Bank, zone 2-3', ctx)
    expect(query).toMatchObject({
      intent: 'rent',
      bedrooms: 2,
      propertyType: 'flat',
      maxPrice: 1800,
      zones: [2, 3],
    })
    expect(query.commute).toMatchObject({ stationName: 'Bank', maxMinutes: 30 })
  })

  it('infers buying from the size of the budget', () => {
    const query = parseSmartQuery('3 bed house up to 600k on the Jubilee line', ctx)
    expect(query).toMatchObject({ intent: 'buy', bedrooms: 3, propertyType: 'house', maxPrice: 600000 })
    expect(query.lineCodes).toEqual(['jubilee'])
  })

  it('does not mistake bedrooms, minutes or zones for a budget', () => {
    const query = parseSmartQuery('1 bed in zone 2, 20 minutes to Oxford Circus', ctx)
    expect(query.maxPrice).toBeNull()
    expect(query.minPrice).toBeNull()
    expect(query.zones).toEqual([2])
    expect(query.commute?.maxMinutes).toBe(20)
  })

  it('converts weekly rent and understands place nicknames', () => {
    const query = parseSmartQuery('studio max £300 per week, 25 min from the city', ctx)
    expect(query.maxPrice).toBe(1300)
    expect(query.bedrooms).toBe(0)
    expect(query.commute?.stationName).toBe('Bank')
  })

  it('only treats "victoria" as a line when followed by "line"', () => {
    expect(parseSmartQuery('cheap rent near Victoria', ctx).lineCodes).toEqual([])
    expect(parseSmartQuery('cheap rent on the Victoria line', ctx).lineCodes).toEqual(['victoria'])
  })

  it('finds universities and nearby stations', () => {
    expect(parseSmartQuery('room near UCL under £1500', ctx).university?.universityId).toBe('UCL')
    expect(parseSmartQuery('flat near Brixton', ctx).nearStation?.stationName).toBe('Brixton')
  })

  it('reads walking distance to a station as a walk, not a Tube journey', () => {
    const query = parseSmartQuery('3 bed house under £650k with 5 mins walk to Euston station', ctx)
    expect(query).toMatchObject({ intent: 'buy', bedrooms: 3, propertyType: 'house', maxPrice: 650000, commute: null })
    expect(query.walk).toMatchObject({ stationName: 'Euston', maxMinutes: 5 })
    expect(parseSmartQuery('flat within walking distance of Angel', ctx).walk).toMatchObject({ stationName: 'Angel', maxMinutes: 10 })
    expect(parseSmartQuery('10 minute walk from Brixton', ctx).walk?.maxMinutes).toBe(10)
  })

  it('reports listing features it cannot search', () => {
    const query = parseSmartQuery('London flat near a park, full of light', ctx)
    expect(query.unsupported).toEqual(expect.arrayContaining(['near a park', 'natural light']))
    expect(hasFilters(query)).toBe(false)
    expect(runSmartSearch(query, ctx)).toEqual([])
  })
})

describe('runSmartSearch', () => {
  it('keeps every result inside the budget, zone and commute asked for', () => {
    const query = parseSmartQuery('flat to rent under £1,600 within 25 minutes of Bank zone 2-3', ctx)
    const results = runSmartSearch(query, ctx)
    expect(results.length).toBeGreaterThan(0)
    for (const result of results) {
      expect(result.price).not.toBeNull()
      expect(result.price!).toBeLessThanOrEqual(1600)
      expect(result.commuteMinutes!).toBeLessThanOrEqual(25)
      expect(result.zone!.split('/').some((zone) => ['2', '3'].includes(zone))).toBe(true)
    }
    const prices = results.map((result) => result.price!)
    expect(prices).toEqual([...prices].sort((a, b) => a - b))
  })

  it('orders by commute when no budget is given', () => {
    const results = runSmartSearch(parseSmartQuery('within 15 minutes of Bank', ctx), ctx)
    const minutes = results.map((result) => result.commuteMinutes!)
    expect(minutes.length).toBeGreaterThan(3)
    expect(minutes).toEqual([...minutes].sort((a, b) => a - b))
  })

  it('leaves out stations whose price sample is known to be wrong', () => {
    const results = runSmartSearch(parseSmartQuery('rent under £2,000 zone 1', ctx), ctx)
    expect(results.map((result) => result.station.stationId)).not.toContain('HUBBAN')
  })

  it('sorts cheapest first when asked', () => {
    const results = runSmartSearch(parseSmartQuery('cheapest rent on the Central line', ctx), ctx)
    const prices = results.map((result) => result.price!)
    expect(prices.length).toBeGreaterThan(3)
    expect(prices).toEqual([...prices].sort((a, b) => a - b))
  })

  it('does not filter flats for sale by the house price sample', () => {
    const results = runSmartSearch(parseSmartQuery('flat to buy under 300k zone 2 on the Jubilee line', ctx), ctx)
    expect(results.length).toBeGreaterThan(0)
    expect(results.every((result) => result.price === null)).toBe(true)
  })

  it('returns only the named station for a short walk, whatever the budget', () => {
    const query = parseSmartQuery('3 bed house under £650k with 5 mins walk to Euston station', ctx)
    const results = runSmartSearch(query, ctx)
    expect(results.map((result) => result.name)).toEqual(['Euston'])
    expect(results[0].walkMinutes).toBe(0)
    expect(describeQuery(query, ctx)).toContain('Within 5 min walk of Euston')
  })

  it('widens to neighbouring stations for a longer walk, nearest first', () => {
    const results = runSmartSearch(parseSmartQuery('flat to rent 15 min walk from Euston', ctx), ctx)
    expect(results[0].name).toBe('Euston')
    expect(results.length).toBeGreaterThan(1)
    expect(results.every((result) => result.walkMinutes! <= 15)).toBe(true)
  })

  it('describes what it understood', () => {
    const chips = describeQuery(parseSmartQuery('2 bed to rent under £1,800 zone 2', ctx), ctx)
    expect(chips).toEqual(['To rent', '2 bed', 'Up to £1,800 pcm', 'Zone 2'])
  })
})

describe('tailorPortalUrl', () => {
  const query = parseSmartQuery('2 bed flat to buy under 430k', ctx)

  it('applies budget, bedrooms and type to a Rightmove link', () => {
    const url = new URL(
      tailorPortalUrl(
        'https://www.rightmove.co.uk/property-for-sale/map.html?maxPrice=700000&minBedrooms=3&tenureTypes=FREEHOLD&mustHave=garden%2Cparking',
        query
      )
    )
    expect(url.searchParams.get('maxPrice')).toBe('450000')
    expect(url.searchParams.get('minBedrooms')).toBe('2')
    expect(url.searchParams.get('maxBedrooms')).toBe('2')
    expect(url.searchParams.get('propertyTypes')).toBe('flat')
    expect(url.searchParams.has('mustHave')).toBe(false)
  })

  it('applies them to a Zoopla link', () => {
    const url = new URL(tailorPortalUrl('https://www.zoopla.co.uk/for-sale/map/property/x/?price_max=700000&beds_min=3', query))
    expect(url.searchParams.get('price_max')).toBe('450000')
    expect(url.searchParams.get('beds_min')).toBe('2')
    expect(url.searchParams.getAll('property_sub_type')).toEqual(['flat'])
  })

  it('narrows the search radius for a walking-distance search', () => {
    const url = new URL(tailorPortalUrl('https://www.rightmove.co.uk/property-for-sale/map.html?radius=0.5', query, 0.25))
    expect(url.searchParams.get('radius')).toBe('0.25')
  })
})
