'use client'

import { useEffect, useId, useMemo, useState } from 'react'
import type { Station, TransitLine } from '@/app/types/transit'
import type { StationPropertyDataset } from '@/app/types/property'
import type { UniversitiesDataset } from '@/app/types/university'
import { trackRightmoveClick, trackZooplaClick } from '@/app/lib/analytics'
import { loadPublicUniversitiesData } from '@/app/lib/data/load-public-data'
import { getCachedGraph } from '@/app/lib/map/stationGraph'
import {
  buildRightmoveStationBuyUrls,
  buildRightmoveStationUrls,
  buildZooplaStationBuyUrl,
  buildZooplaStationUrl,
} from '@/app/lib/map/propertySearch'
import {
  describeQuery,
  hasFilters,
  parseSmartQuery,
  runSmartSearch,
  salePricesApply,
  walkRadiusMiles,
  tailorPortalUrl,
  type SmartQuery,
  type SmartResult,
  type SmartSearchContext,
} from '@/app/lib/property/smartSearch'
import { useStationSlugs } from '@/app/lib/useStationSlugs'
import styles from './SmartSearch.module.css'

interface SmartSearchProps {
  stations: Station[]
  lines: TransitLine[]
  propertyDataset: StationPropertyDataset
  /** Station ids to show on the map, or null to show the whole network. */
  onResults: (stationIds: string[] | null) => void
  onStationPick: (station: Station) => void
}

const EXAMPLES = [
  '2 bed flat to rent under £1,800 within 30 minutes of Bank',
  'Cheapest rent on the Elizabeth line',
  'House to buy under £550k in zone 4',
  'Studio near UCL under £1,500',
]
const PAGE_SIZE = 6

let zonesPromise: Promise<Record<string, string>> | null = null
function loadZones(): Promise<Record<string, string>> {
  if (!zonesPromise) {
    zonesPromise = fetch('/data/station-zones.json')
      .then((response) => (response.ok ? response.json() : { zones: {} }))
      .then((json: { zones?: Record<string, string> }) => json.zones ?? {})
      .catch(() => ({}))
  }
  return zonesPromise
}

function formatPrice(result: SmartResult, query: SmartQuery) {
  if (result.price === null) return 'No price sample'
  const amount = `£${result.price.toLocaleString('en-GB')}`
  return query.intent === 'rent' ? `${amount} pcm` : amount
}

export default function SmartSearch({ stations, lines, propertyDataset, onResults, onStationPick }: SmartSearchProps) {
  const inputId = useId()
  const stationSlugs = useStationSlugs()
  const [text, setText] = useState('')
  const [zones, setZones] = useState<Record<string, string> | null>(null)
  const [universities, setUniversities] = useState<UniversitiesDataset | null>(null)
  const [submitted, setSubmitted] = useState<string | null>(null)
  const [shown, setShown] = useState(PAGE_SIZE)

  useEffect(() => {
    let cancelled = false
    void loadZones().then((loaded) => !cancelled && setZones(loaded))
    void loadPublicUniversitiesData()
      .then((loaded) => !cancelled && setUniversities(loaded))
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [])

  const ctx = useMemo<SmartSearchContext | null>(() => {
    if (!zones) return null
    return {
      stations,
      lines,
      zones,
      universities,
      prices: Object.fromEntries(propertyDataset.stations.map((summary) => [summary.stationId, summary])),
      graph: getCachedGraph(lines, stations),
    }
  }, [stations, lines, zones, universities, propertyDataset.stations])

  const outcome = useMemo(() => {
    if (!ctx || !submitted) return null
    const query = parseSmartQuery(submitted, ctx)
    return { query, chips: describeQuery(query, ctx), results: runSmartSearch(query, ctx), understood: hasFilters(query) }
  }, [ctx, submitted])

  useEffect(() => {
    onResults(outcome && outcome.results.length > 0 ? outcome.results.map((result) => result.station.stationId) : null)
  }, [outcome, onResults])

  // A walking-distance search names one place: take the map straight there.
  const walkTargetId = outcome?.query.walk?.stationId ?? null
  useEffect(() => {
    if (!walkTargetId) return
    const target = stations.find((station) => station.stationId === walkTargetId)
    if (target) onStationPick(target)
  }, [walkTargetId, submitted, stations, onStationPick])

  const lineByCode = useMemo(() => new Map(lines.map((line) => [line.lineCode, line])), [lines])
  const sampledOn = new Date(propertyDataset.generatedAt).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })

  const run = (value: string) => {
    const trimmed = value.trim()
    setText(value)
    setShown(PAGE_SIZE)
    setSubmitted(trimmed || null)
  }

  const portalLinks = (result: SmartResult, query: SmartQuery) => {
    const zoopla = query.intent === 'rent' ? buildZooplaStationUrl(result.station) : buildZooplaStationBuyUrl(result.station)
    const rightmove =
      query.intent === 'rent' ? buildRightmoveStationUrls(result.station) : buildRightmoveStationBuyUrls(result.station)
    // For the station named in a walking-distance search, search only as far
    // as that walk reaches.
    const radius =
      query.walk && query.walk.stationId === result.station.stationId ? walkRadiusMiles(query.walk.maxMinutes) : undefined
    return {
      zoopla: zoopla ? tailorPortalUrl(zoopla, query, radius) : null,
      rightmove: rightmove[0] ? tailorPortalUrl(rightmove[0].url, query, radius) : null,
    }
  }

  return (
    <section className={styles.wrap} aria-label="Smart property search">
      <form
        className={styles.form}
        onSubmit={(event) => {
          event.preventDefault()
          run(text)
        }}
      >
        <label className={styles.label} htmlFor={inputId}>I’m looking for</label>
        <input
          id={inputId}
          className={styles.input}
          type="text"
          value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder="2 bed flat to rent under £1,800, 30 minutes from Bank"
          autoComplete="off"
          enterKeyHint="search"
        />
        {submitted && (
          <button type="button" className={styles.clear} onClick={() => run('')}>
            Clear
          </button>
        )}
        <button type="submit" className={styles.submit} disabled={!ctx}>
          Search
        </button>
      </form>

      {!submitted && (
        <ul className={styles.examples} aria-label="Example searches">
          {EXAMPLES.map((example) => (
            <li key={example}>
              <button type="button" className={styles.example} onClick={() => run(example)} disabled={!ctx}>
                {example}
              </button>
            </li>
          ))}
        </ul>
      )}

      {outcome && (
        <div className={styles.outcome} aria-live="polite">
          {outcome.understood && (
            <ul className={styles.chips} aria-label="What we understood">
              {outcome.chips.map((chip) => (
                <li key={chip} className={styles.chip}>{chip}</li>
              ))}
            </ul>
          )}

          {outcome.query.unsupported.length > 0 && (
            <p className={styles.note}>
              We can’t filter by {outcome.query.unsupported.join(', ')} yet: that depends on the individual listing, so
              look for it once you open Rightmove or Zoopla.
            </p>
          )}
          {outcome.understood && !salePricesApply(outcome.query) && (
            <p className={styles.note}>
              Our sale prices only cover houses with three or more bedrooms, so areas are not filtered by your budget
              here. It is still applied when you open Rightmove or Zoopla.
            </p>
          )}
          {outcome.query.walk && (outcome.query.maxPrice !== null || outcome.query.minPrice !== null) && (
            <p className={styles.note}>
              These are the stations within that walk of {outcome.query.walk.stationName}. Your budget is applied when
              you open Rightmove or Zoopla, which search within {walkRadiusMiles(outcome.query.walk.maxMinutes)} miles
              of {outcome.query.walk.stationName}.
            </p>
          )}
          {outcome.query.unresolvedPlace && (
            <p className={styles.note}>
              We couldn’t place “{outcome.query.unresolvedPlace}” on the Tube map, so the travel time was ignored. Try
              a station name such as Bank or Canary Wharf.
            </p>
          )}

          {!outcome.understood ? (
            <p className={styles.empty}>
              Tell us a budget, a commute, a zone, a line or a place, for example “{EXAMPLES[0]}”.
            </p>
          ) : outcome.results.length === 0 ? (
            <p className={styles.empty}>No station areas match all of that. Try a higher budget, a longer commute or more zones.</p>
          ) : (
            <>
              <p className={styles.count}>
                {outcome.results.length} station {outcome.results.length === 1 ? 'area matches' : 'areas match'}, shown on the map
                below.
              </p>
              <ol className={styles.results}>
                {outcome.results.slice(0, shown).map((result) => {
                  const links = portalLinks(result, outcome.query)
                  const slug = stationSlugs[result.station.stationId]
                  return (
                    <li key={result.station.stationId} className={styles.result}>
                      <div className={styles.resultMain}>
                        <button type="button" className={styles.resultName} onClick={() => onStationPick(result.station)}>
                          {result.name}
                        </button>
                        <span className={styles.dots} aria-hidden="true">
                          {result.station.lineCodes.slice(0, 6).map((code) => (
                            <span key={code} className={styles.dot} style={{ backgroundColor: lineByCode.get(code)?.brandColor ?? '#64748b' }} />
                          ))}
                        </span>
                      </div>
                      <p className={styles.facts}>
                        {(result.price !== null || salePricesApply(outcome.query)) && (
                          <>
                            <strong>{formatPrice(result, outcome.query)}</strong>
                            {result.price !== null && ' median'}
                            {result.zone && ' · '}
                          </>
                        )}
                        {result.zone && `Zone ${result.zone}`}
                        {result.commuteMinutes !== null && outcome.query.commute &&
                          ` · ${result.commuteMinutes} min to ${outcome.query.commute.stationName}`}
                        {result.walkMinutes !== null
                          ? result.walkMinutes === 0
                            ? ' · The station you named'
                            : ` · ${result.walkMinutes} min walk`
                          : result.distanceMiles !== null && ` · ${result.distanceMiles} mi away`}
                      </p>
                      <div className={styles.actions}>
                        {links.rightmove && (
                          <a
                            className={styles.rightmove}
                            href={links.rightmove}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={() => trackRightmoveClick(`${result.name}: smart search`, { placement: 'smart-search', href: links.rightmove! })}
                          >
                            Rightmove
                          </a>
                        )}
                        {links.zoopla && (
                          <a
                            className={styles.zoopla}
                            href={links.zoopla}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={() => trackZooplaClick(`${result.name}: smart search`, { placement: 'smart-search', href: links.zoopla! })}
                          >
                            Zoopla
                          </a>
                        )}
                        {slug && <a className={styles.details} href={`/stations/${slug}/`}>Station details</a>}
                      </div>
                    </li>
                  )
                })}
              </ol>
              {outcome.results.length > shown && (
                <button type="button" className={styles.more} onClick={() => setShown((count) => count + PAGE_SIZE)}>
                  Show more ({outcome.results.length - shown} left)
                </button>
              )}
              <p className={styles.note}>
                Prices are the median asking price in a Rightmove sample within {propertyDataset.radiusMiles} miles of each
                station, taken in {sampledOn}. The sample covered rentals up to £2,000 a month with up to 2 bedrooms, and
                houses for sale up to £700,000, so use it to compare areas rather than as a quote. Your budget, bedrooms and
                property type are passed on when you open Rightmove or Zoopla.
              </p>
            </>
          )}
        </div>
      )}
    </section>
  )
}
