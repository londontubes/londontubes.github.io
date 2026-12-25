/**
 * Smart property search: turns a sentence such as
 *   "2 bed flat to rent under £1,800 within 30 minutes of Bank, zone 2-3"
 * into filters over the station data the site already has (sampled prices,
 * fare zones, lines, journey times, universities). It runs entirely in the
 * browser: no listings database and no AI service.
 */
import type { Station, TransitLine } from '@/app/types/transit'
import type { StationPropertySummary } from '@/app/types/property'
import type { UniversitiesDataset } from '@/app/types/university'
import { calculateDistance, WALK_OVERHEAD_MINUTES, WALK_ROUTE_FACTOR, WALK_SPEED_MPH } from '@/app/lib/map/proximity'
import { shortestPathsFrom, type StationGraph } from '@/app/lib/map/stationGraph'
import { cleanStationName } from '@/app/lib/stationName'
import { MIN_RENT_SAMPLE, MIN_SALE_SAMPLE, PRICE_SAMPLE_EXCLUDED } from '@/app/lib/property/priceSampleExclusions'

export type SearchIntent = 'rent' | 'buy'

export interface SmartQuery {
  intent: SearchIntent
  /** False when rent/buy was guessed rather than stated or implied by a price. */
  intentStated: boolean
  maxPrice: number | null
  minPrice: number | null
  /** 0 means studio. */
  bedrooms: number | null
  propertyType: 'flat' | 'house' | null
  zones: number[] | null
  lineCodes: string[]
  commute: { stationId: string; stationName: string; maxMinutes: number } | null
  nearStation: { stationId: string; stationName: string } | null
  /** "5 minutes' walk from Euston": stations within that walk of the named one. */
  walk: { stationId: string; stationName: string; maxMinutes: number } | null
  university: { universityId: string; name: string } | null
  cheapestFirst: boolean
  /** Things the visitor asked for that the station data cannot answer. */
  unsupported: string[]
  /** A commute time given without a destination we could place. */
  unresolvedPlace: string | null
}

export interface SmartSearchContext {
  stations: Station[]
  lines: TransitLine[]
  zones: Record<string, string>
  prices: Record<string, StationPropertySummary>
  universities: UniversitiesDataset | null
  graph: StationGraph
}

export interface SmartResult {
  station: Station
  name: string
  zone: string | null
  price: number | null
  listingCount: number
  commuteMinutes: number | null
  /** Walk from the station named in a walking-distance search. */
  walkMinutes: number | null
  distanceMiles: number | null
}

const NEAR_STATION_MILES = 1
const DEFAULT_WALK_MINUTES = 10

/** Same estimate the rest of the site uses for a walk between two points. */
function walkMinutesFor(distanceMiles: number): number {
  return ((distanceMiles * WALK_ROUTE_FACTOR) / WALK_SPEED_MPH) * 60 + WALK_OVERHEAD_MINUTES
}

/** Straight-line miles covered by a walk of this many minutes (at least a quarter mile, the portals' smallest radius). */
export function walkRadiusMiles(minutes: number): number {
  const miles = (Math.max(minutes - WALK_OVERHEAD_MINUTES, 0) / 60) * WALK_SPEED_MPH / WALK_ROUTE_FACTOR
  return miles <= 0.25 ? 0.25 : miles <= 0.5 ? 0.5 : 1
}
const NEAR_UNIVERSITY_MILES = 1.5

const NUMBER_WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 }

// Places people name that are not station names.
const PLACE_ALIASES: Record<string, string> = {
  'the city': 'Bank',
  'city of london': 'Bank',
  'square mile': 'Bank',
  'central london': 'Oxford Circus',
  'the west end': 'Oxford Circus',
  'west end': 'Oxford Circus',
  soho: 'Oxford Circus',
  'kings cross': "King's Cross St Pancras",
  "king's cross": "King's Cross St Pancras",
  'st pancras': "King's Cross St Pancras",
  docklands: 'Canary Wharf',
  westminster: 'Westminster',
}

const UNIVERSITY_ALIASES: [pattern: RegExp, universityId: string][] = [
  [/\bucl\b|university college london/, 'UCL'],
  [/\bimperial\b/, 'IMPERIAL'],
  [/\blse\b|london school of economics/, 'LSE'],
  [/\bkcl\b|king'?s college/, 'KINGS'],
  [/\bqmul\b|queen mary/, 'QMUL'],
  [/city,? university|city st george'?s|\bcity uni\b/, 'CITY'],
  [/\bsoas\b/, 'SOAS'],
  [/university of westminster|westminster uni(versity)?/, 'WESTMINSTER'],
]

// Listing features: real, but not something station data can filter on.
const UNSUPPORTED_TERMS: [pattern: RegExp, label: string][] = [
  [/\bparks?\b|green space/, 'near a park'],
  [/\blight\b|\bbright\b|\bsunny\b/, 'natural light'],
  [/\bgardens?\b/, 'garden'],
  [/\bbalcon(y|ies)\b|\bterrace\b/, 'balcony'],
  [/\bquiet\b|\bpeaceful\b/, 'quiet street'],
  [/\bpets?\b|\bdogs?\b|\bcats?\b/, 'pets allowed'],
  [/\bparking\b|\bgarage\b/, 'parking'],
  [/\bfurnished\b/, 'furnished'],
  [/\bmodern\b|\bnew build\b|\bperiod\b|\bvictorian\b/, 'building style'],
  [/\bschools?\b/, 'schools'],
  [/\bsafe\b|\bcrime\b/, 'safety'],
  [/\briver\b|\bviews?\b/, 'views'],
  [/\bgym\b|\bconcierge\b|\blift\b/, 'building amenities'],
]

// Tube lines whose name is also an ordinary word or place need "line" after it.
const NEEDS_LINE_SUFFIX = new Set(['victoria', 'central', 'circle', 'district', 'northern'])

function normalise(value: string) {
  return value
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[‘’]/g, "'")
    .replace(/\s+/g, ' ')
    .trim()
}

function plainName(value: string) {
  return normalise(value).replace(/&/g, 'and').replace(/[^a-z0-9 ]+/g, '').replace(/\s+/g, ' ').trim()
}

function parseAmount(digits: string, unit: string | undefined): number {
  const value = Number(digits.replace(/,/g, ''))
  if (!unit) return value
  if (unit === 'k' || unit === 'grand') return value * 1_000
  return value * 1_000_000
}

/** Stations in the journey-time graph first, then better-connected ones. */
function resolveStation(phrase: string, ctx: SmartSearchContext): Station | null {
  const cleaned = plainName(phrase.replace(/\b(station|tube|underground)\b/g, ''))
  if (!cleaned) return null
  const target = plainName(PLACE_ALIASES[normalise(phrase)] ?? PLACE_ALIASES[cleaned] ?? cleaned)
  const matches = ctx.stations.filter((station) => plainName(cleanStationName(station.displayName)) === target)
  if (matches.length === 0) return null
  return [...matches].sort(
    (a, b) =>
      Number(Boolean(ctx.graph[b.stationId])) - Number(Boolean(ctx.graph[a.stationId])) ||
      b.lineCodes.length - a.lineCodes.length
  )[0]
}

export function parseSmartQuery(input: string, ctx: SmartSearchContext): SmartQuery {
  let text = ` ${normalise(input)} `
  const take = (pattern: RegExp): RegExpMatchArray | null => {
    const match = text.match(pattern)
    if (match) text = text.replace(match[0], ' ')
    return match
  }

  const query: SmartQuery = {
    intent: 'rent',
    intentStated: false,
    maxPrice: null,
    minPrice: null,
    bedrooms: null,
    propertyType: null,
    zones: null,
    lineCodes: [],
    commute: null,
    nearStation: null,
    walk: null,
    university: null,
    cheapestFirst: false,
    unsupported: [],
    unresolvedPlace: null,
  }

  // Universities first, so "near UCL" is not read as a station.
  for (const [pattern, universityId] of UNIVERSITY_ALIASES) {
    if (!pattern.test(text)) continue
    const feature = ctx.universities?.features.find((f) => f.properties.universityId === universityId)
    if (feature) {
      query.university = { universityId, name: feature.properties.displayName }
      text = text.replace(pattern, ' ')
      break
    }
  }

  // Walk: "5 mins walk to Euston station", "10 minute walk from Brixton",
  // "walking distance of Angel". Checked before the commute, which would
  // otherwise read the minutes as a Tube journey.
  const placeEnd =
    '(?=\\s*(?:,|\\.|;|$|\\band\\b|\\bon\\b|\\bin\\b|\\bnear\\b|\\bwith\\b|\\bunder\\b|\\bbelow\\b|\\bfor\\b|\\bzones?\\b|\\bmax\\b|\\bup to\\b|£|\\d))'
  const walk =
    take(
      new RegExp(
        `(\\d{1,2})\\s*-?\\s*(?:min|mins|minute|minutes)(?:'s|s')?\\s+(?:walk|walking|on foot)(?:\\s+distance)?\\s+(?:of|to|from)\\s+([a-z'& .-]+?)${placeEnd}`
      )
    ) ??
    take(new RegExp(`()(?:walking distance|short walk|a walk)\\s+(?:of|to|from)\\s+([a-z'& .-]+?)${placeEnd}`))
  if (walk) {
    const station = resolveStation(walk[2], ctx)
    if (station) {
      query.walk = {
        stationId: station.stationId,
        stationName: cleanStationName(station.displayName),
        maxMinutes: walk[1] ? Number(walk[1]) : DEFAULT_WALK_MINUTES,
      }
    } else {
      query.unresolvedPlace = walk[2].trim()
    }
  }

  // Commute: "within 30 minutes of Bank", "25 min to canary wharf".
  const commute = take(
    /(\d{1,3})\s*-?\s*(?:min|mins|minute|minutes)\b(?:\s+(?:commute|journey|ride|tube|by tube|door to door))*\s+(?:of|to|from|into)\s+([a-z'& .-]+?)(?=\s*(?:,|\.|;|$|\band\b|\bon\b|\bin\b|\bnear\b|\bwith\b|\bunder\b|\bbelow\b|\bfor\b|\bzones?\b|\bmax\b|\bup to\b|£|\d))/
  )
  if (commute) {
    const station = resolveStation(commute[2], ctx)
    if (station && ctx.graph[station.stationId]) {
      query.commute = {
        stationId: station.stationId,
        stationName: cleanStationName(station.displayName),
        maxMinutes: Number(commute[1]),
      }
    } else {
      query.unresolvedPlace = commute[2].trim()
    }
  }

  // Zones: "zone 2", "zones 2-3", "zones 1 to 3", "zone 2 or 3".
  const zones = take(/\bzones?\s*(\d)(?:\s*(-|to|and|or|&|\/)\s*(\d))?/)
  if (zones) {
    const first = Number(zones[1])
    const second = zones[3] ? Number(zones[3]) : null
    if (second === null) query.zones = [first]
    else if (zones[2] === '-' || zones[2] === 'to') {
      const [low, high] = [Math.min(first, second), Math.max(first, second)]
      query.zones = Array.from({ length: high - low + 1 }, (_, i) => low + i)
    } else query.zones = [first, second]
  }

  // Bedrooms.
  if (take(/\bstudios?\b/)) {
    query.bedrooms = 0
    query.propertyType = 'flat'
  }
  const beds = take(/\b(\d|one|two|three|four|five|six)\s*-?\s*(?:bed(?:room)?s?|br)\b/)
  if (beds) query.bedrooms = NUMBER_WORDS[beds[1]] ?? Number(beds[1])

  // Rent or buy, stated.
  if (/\b(rent|rental|renting|to let|pcm|per month|a month|monthly|pw|per week|a week)\b/.test(text)) {
    query.intent = 'rent'
    query.intentStated = true
  } else if (/\b(buy|buying|purchase|for sale|sale|mortgage|first[- ]time buyer)\b/.test(text)) {
    query.intent = 'buy'
    query.intentStated = true
  }

  // Money: needs a £, a k/m suffix, a "per month/week" suffix or a budget word.
  const money =
    /(under|below|less than|max(?:imum)?(?: of)?|up to|no more than|budget(?: of)?|around|about|over|above|more than|from|at least|min(?:imum)?(?: of)?)?\s*(£)?\s*(\d[\d,]*(?:\.\d+)?)\s*(k|m|million|grand)?\b\s*(pcm|pm|per month|a month|\/month|pw|per week|a week)?/g
  for (const match of text.matchAll(money)) {
    const [whole, qualifier, pound, digits, unit, period] = match
    if (!pound && !unit && !period && !qualifier) continue
    let amount = parseAmount(digits, unit)
    if (!pound && !unit && !period && amount < 300) continue
    if (period && /pw|week/.test(period)) amount = Math.round((amount * 52) / 12)
    if (qualifier && /over|above|more than|from|at least|min/.test(qualifier)) query.minPrice = amount
    else query.maxPrice = amount
    text = text.replace(whole, ' ')
  }
  const price = query.maxPrice ?? query.minPrice
  if (!query.intentStated && price !== null) {
    query.intent = price >= 20_000 ? 'buy' : 'rent'
    query.intentStated = true
  }

  // Property type.
  if (/\b(flats?|apartments?|maisonettes?)\b/.test(text)) query.propertyType = 'flat'
  else if (/\b(houses?|bungalows?|detached|semi|terraced)\b/.test(text)) query.propertyType = 'house'

  // Lines.
  for (const line of ctx.lines) {
    if (line.mode === 'national-rail') continue
    const name = plainName(line.displayName).replace(/ line$/, '')
    const withSuffix = new RegExp(`\\b${name} line\\b`)
    const bare = new RegExp(`\\b${name}\\b`)
    const plainText = plainName(text)
    const matched =
      withSuffix.test(plainText) || (!NEEDS_LINE_SUFFIX.has(name) && name !== 'london trams' && bare.test(plainText))
    if (matched) query.lineCodes.push(line.lineCode)
  }
  if (/\b(lizzie|lizzy) line\b|\bcrossrail\b/.test(text)) {
    const elizabeth = ctx.lines.find((line) => line.mode === 'elizabeth-line')
    if (elizabeth && !query.lineCodes.includes(elizabeth.lineCode)) query.lineCodes.push(elizabeth.lineCode)
  }

  // "near Brixton", "around Clapham Common", "in Balham".
  const near = text.match(/\b(?:near|around|close to|by|in|at)\s+((?:[a-z'&.-]+\s?){1,4})/)
  if (near) {
    const words = near[1].trim().split(' ')
    for (let length = Math.min(words.length, 4); length >= 1 && !query.nearStation; length--) {
      const station = resolveStation(words.slice(0, length).join(' '), ctx)
      if (station) query.nearStation = { stationId: station.stationId, stationName: cleanStationName(station.displayName) }
    }
  }

  if (/\b(cheap|cheapest|affordable|inexpensive|low cost|bargain)\b/.test(text)) query.cheapestFirst = true

  for (const [pattern, label] of UNSUPPORTED_TERMS) {
    if (pattern.test(text) && !query.unsupported.includes(label)) query.unsupported.push(label)
  }

  return query
}

export function hasFilters(query: SmartQuery): boolean {
  return Boolean(
    query.maxPrice !== null ||
      query.minPrice !== null ||
      query.zones ||
      query.lineCodes.length ||
      query.commute ||
      query.walk ||
      query.nearStation ||
      query.university ||
      query.cheapestFirst
  )
}

/**
 * The sale sample only covers houses with 3+ bedrooms, so it says nothing
 * about the price of a flat or a smaller home. In that case areas are not
 * filtered by budget; the budget still goes to Rightmove and Zoopla.
 */
export function salePricesApply(query: SmartQuery): boolean {
  if (query.intent !== 'buy') return true
  return query.propertyType !== 'flat' && !(query.bedrooms !== null && query.bedrooms < 3)
}

/**
 * Whether the budget narrows the list of areas. It does not when the sale
 * sample cannot price what was asked for, or when the visitor named the exact
 * area by walking distance: then the budget only goes to the listing sites.
 */
export function budgetFiltersAreas(query: SmartQuery): boolean {
  return salePricesApply(query) && !query.walk
}

export function runSmartSearch(query: SmartQuery, ctx: SmartSearchContext): SmartResult[] {
  if (!hasFilters(query)) return []

  const commuteMinutes = new Map<string, number>()
  if (query.commute) {
    commuteMinutes.set(query.commute.stationId, 0)
    for (const path of shortestPathsFrom(query.commute.stationId, ctx.graph, query.commute.maxMinutes)) {
      commuteMinutes.set(path.stationId, Math.round(path.minutes))
    }
  }
  const nearOrigin = query.nearStation
    ? ctx.stations.find((station) => station.stationId === query.nearStation!.stationId)
    : undefined
  const campuses = query.university
    ? ctx.universities?.features
        .find((feature) => feature.properties.universityId === query.university!.universityId)
        ?.properties.campuses.map((campus) => campus.coordinates) ?? []
    : []
  const pricesApply = salePricesApply(query)
  const wantsPrice =
    budgetFiltersAreas(query) && (query.maxPrice !== null || query.minPrice !== null || query.cheapestFirst)
  const walkOrigin = query.walk ? ctx.stations.find((station) => station.stationId === query.walk!.stationId) : undefined

  const results: SmartResult[] = []
  for (const station of ctx.stations) {
    const zone = ctx.zones[station.stationId] ?? null
    const summary = PRICE_SAMPLE_EXCLUDED.has(station.stationId) ? undefined : ctx.prices[station.stationId]
    // Only London stations: ones with a fare zone or a price sample.
    if (!zone && !summary) continue

    if (query.zones) {
      const stationZones = zone ? zone.split('/').map(Number) : []
      if (!stationZones.some((z) => query.zones!.includes(z))) continue
    }
    if (query.lineCodes.length && !station.lineCodes.some((code) => query.lineCodes.includes(code))) continue

    let minutes: number | null = null
    if (query.commute) {
      const found = commuteMinutes.get(station.stationId)
      if (found === undefined) continue
      minutes = found
    }

    let distance: number | null = null
    let walkMinutes: number | null = null
    if (query.walk) {
      if (!walkOrigin) continue
      const isOrigin = station.stationId === walkOrigin.stationId
      distance = calculateDistance(walkOrigin.position.coordinates, station.position.coordinates)
      // The named station always counts, however short the walk asked for.
      walkMinutes = isOrigin ? 0 : Math.round(walkMinutesFor(distance))
      if (!isOrigin && walkMinutesFor(distance) > query.walk.maxMinutes) continue
    }
    if (nearOrigin) {
      distance = calculateDistance(nearOrigin.position.coordinates, station.position.coordinates)
      if (distance > NEAR_STATION_MILES) continue
    }
    if (query.university) {
      const nearest = Math.min(...campuses.map((coords) => calculateDistance(coords, station.position.coordinates)))
      if (!(nearest <= NEAR_UNIVERSITY_MILES)) continue
      distance = distance === null ? nearest : Math.min(distance, nearest)
    }

    const listingCount = query.intent === 'rent' ? summary?.rentListingCount ?? 0 : summary?.saleListingCount ?? 0
    const enoughListings = listingCount >= (query.intent === 'rent' ? MIN_RENT_SAMPLE : MIN_SALE_SAMPLE)
    const sampled = query.intent === 'rent' ? summary?.medianRentPcm ?? null : summary?.medianSalePrice ?? null
    const price = enoughListings && pricesApply ? sampled : null
    if (wantsPrice && price === null) continue
    if (wantsPrice && query.maxPrice !== null && price !== null && price > query.maxPrice) continue
    if (wantsPrice && query.minPrice !== null && price !== null && price < query.minPrice) continue

    results.push({
      station,
      name: cleanStationName(station.displayName),
      zone,
      price,
      listingCount,
      commuteMinutes: minutes,
      walkMinutes,
      distanceMiles: distance === null ? null : Math.round(distance * 10) / 10,
    })
  }

  const byPrice = (a: SmartResult, b: SmartResult) =>
    (a.price ?? Number.POSITIVE_INFINITY) - (b.price ?? Number.POSITIVE_INFINITY)
  results.sort((a, b) => {
    if (query.walk) return (a.walkMinutes ?? 0) - (b.walkMinutes ?? 0) || a.name.localeCompare(b.name)
    // With a budget, the useful order is best value; the commute is a limit.
    if (query.cheapestFirst || query.maxPrice !== null) {
      return byPrice(a, b) || (a.commuteMinutes ?? 0) - (b.commuteMinutes ?? 0) || a.name.localeCompare(b.name)
    }
    if (query.commute) return (a.commuteMinutes ?? 0) - (b.commuteMinutes ?? 0) || byPrice(a, b)
    if (a.distanceMiles !== null && b.distanceMiles !== null) return a.distanceMiles - b.distanceMiles || byPrice(a, b)
    return byPrice(a, b) || a.name.localeCompare(b.name)
  })

  // A hub and its rail station can share a name; keep the better-ranked one.
  const seen = new Set<string>()
  return results.filter((result) => (seen.has(result.name) ? false : (seen.add(result.name), true)))
}

/** Short labels describing what was understood, for display as chips. */
export function describeQuery(query: SmartQuery, ctx: SmartSearchContext): string[] {
  const chips: string[] = []
  const pounds = (value: number) => `£${value.toLocaleString('en-GB')}`
  const suffix = query.intent === 'rent' ? ' pcm' : ''
  chips.push(query.intent === 'rent' ? 'To rent' : 'To buy')
  if (query.bedrooms !== null) chips.push(query.bedrooms === 0 ? 'Studio' : `${query.bedrooms} bed`)
  if (query.propertyType) chips.push(query.propertyType === 'flat' ? 'Flat' : 'House')
  if (query.maxPrice !== null) chips.push(`Up to ${pounds(query.maxPrice)}${suffix}`)
  if (query.minPrice !== null) chips.push(`From ${pounds(query.minPrice)}${suffix}`)
  if (query.commute) chips.push(`Within ${query.commute.maxMinutes} min of ${query.commute.stationName}`)
  if (query.walk) chips.push(`Within ${query.walk.maxMinutes} min walk of ${query.walk.stationName}`)
  if (query.zones) chips.push(`Zone${query.zones.length > 1 ? 's' : ''} ${query.zones.join(', ')}`)
  for (const code of query.lineCodes) {
    const line = ctx.lines.find((l) => l.lineCode === code)
    if (line) chips.push(line.mode === 'tube' ? `${line.displayName} line` : line.displayName)
  }
  if (query.nearStation) chips.push(`Near ${query.nearStation.stationName}`)
  if (query.university) chips.push(`Near ${query.university.name}`)
  if (query.cheapestFirst) chips.push('Cheapest first')
  return chips
}

// Portals only accept prices from their own dropdowns, so round a budget up
// to the next step rather than send a value they would ignore.
function roundUpPrice(value: number, intent: SearchIntent): number {
  const step =
    intent === 'rent'
      ? value <= 1000 ? 100 : value <= 3000 ? 250 : 500
      : value <= 300_000 ? 10_000 : value <= 500_000 ? 25_000 : value <= 1_000_000 ? 50_000 : 250_000
  return Math.ceil(value / step) * step
}

/** Applies the visitor's budget, bedrooms and property type to a Rightmove or Zoopla search link. */
export function tailorPortalUrl(rawUrl: string, query: SmartQuery, radiusMiles?: number): string {
  let url: URL
  try {
    url = new URL(rawUrl)
  } catch {
    return rawUrl
  }
  const params = url.searchParams
  const isRightmove = url.hostname.includes('rightmove')
  const max = query.maxPrice !== null ? String(roundUpPrice(query.maxPrice, query.intent)) : null
  const min = query.minPrice !== null ? String(query.minPrice) : null
  const beds = query.bedrooms !== null ? String(query.bedrooms) : null

  if (radiusMiles) params.set('radius', String(radiusMiles))
  if (isRightmove) {
    if (max) params.set('maxPrice', max)
    if (min) params.set('minPrice', min)
    if (beds) {
      params.set('minBedrooms', beds)
      params.set('maxBedrooms', beds)
    }
    if (query.propertyType === 'flat') {
      params.set('propertyTypes', 'flat')
      // The site's default sale search is for freehold houses with a garden.
      params.delete('tenureTypes')
      params.delete('mustHave')
    } else if (query.propertyType === 'house') {
      params.set('propertyTypes', 'detached,semi-detached,terraced,bungalow')
    }
  } else {
    if (max) params.set('price_max', max)
    if (min) params.set('price_min', min)
    if (beds) {
      params.set('beds_min', beds)
      params.set('beds_max', beds)
    }
    if (query.propertyType === 'flat') {
      params.delete('property_sub_type')
      params.delete('feature')
      params.set('property_sub_type', 'flat')
    } else if (query.propertyType === 'house') {
      params.delete('property_sub_type')
      for (const type of ['terraced', 'semi_detached', 'detached', 'bungalow']) params.append('property_sub_type', type)
    }
  }
  return url.toString()
}
