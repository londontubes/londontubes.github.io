import Link from 'next/link'
import { notFound } from 'next/navigation'
import type { Metadata } from 'next'

import { offersForStation } from '@/app/lib/revenue'
import { buildRightmoveStationUrls, buildZooplaStationUrl, buildZooplaStationBuyUrl } from '@/app/lib/map/propertySearch'
import {
  SITE_URL,
  cleanStationName,
  formatPounds,
  formatZone,
  getAllStationSlugs,
  getStationPageData,
  PRICE_SAMPLE_RENT_SCOPE,
  PRICE_SAMPLE_SALE_SCOPE,
  readableTextColor,
  type StationFacilities,
  type StationPageData,
  type StationRef,
} from '@/app/lib/seo/stationPages'
import AdSlot from '@/app/components/ads/AdSlot'
import VisitorOffers from '@/app/components/revenue/VisitorOffers'
import LiveDepartures from '@/app/components/StationLive/LiveDepartures'
import SaveStationButton from '@/app/components/StationLive/SaveStationButton'
import styles from '../Stations.module.css'

interface PageProps {
  params: { slug: string }
}

export function generateStaticParams() {
  return getAllStationSlugs().map((slug) => ({ slug }))
}

function isTramOnly(data: StationPageData) {
  return data.lines.length === 1 && data.lines[0].lineCode === 'tram'
}

function stationNoun(data: StationPageData) {
  return isTramOnly(data) ? 'tram stop' : 'station'
}

function joinNames(names: string[]) {
  if (names.length <= 1) return names.join('')
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
}

// "the Central line, DLR and Northern line" for TfL lines, then "National
// Rail services from Southern and Thameslink" for operators.
function listLines(data: StationPageData) {
  const tfl = data.lines.filter((l) => l.mode !== 'national-rail')
    .map((l) => (l.mode === 'tube' ? `${l.displayName} line` : l.displayName))
  const rail = data.lines.filter((l) => l.mode === 'national-rail').map((l) => l.displayName)
  const parts = [
    tfl.length ? `the ${joinNames(tfl)}` : '',
    rail.length ? `National Rail services from ${joinNames(rail)}` : '',
  ].filter(Boolean)
  return parts.join(tfl.length && rail.length ? ', plus ' : '')
}

function summary(data: StationPageData) {
  const zone = data.zone ? ` in ${formatZone(data.zone)}` : ''
  if (isTramOnly(data)) {
    return `${data.name} is a stop on the London Trams network in south London. Trams charge a flat fare, the same as London buses, so there are no fare zones.`
  }
  const lineCount = data.lines.length
  const served = lineCount === 1
    ? `served by ${listLines(data)}`
    : `an interchange served by ${listLines(data)}`
  return `${data.name} is a ${data.modes.join(' and ')} ${stationNoun(data)}${zone}, ${served}.`
}

const FACILITY_LABELS: [key: string, label: string][] = [
  ['toilets', 'Toilets'],
  ['lifts', 'Lifts'],
  ['escalators', 'Escalators'],
  ['wifi', 'Wi-Fi'],
  ['gates', 'Ticket gates'],
  ['ticketHalls', 'Ticket halls'],
  ['waitingRoom', 'Waiting room'],
  ['cashMachines', 'Cash machines'],
  ['carPark', 'Car park'],
  ['boardingRamps', 'Boarding ramps'],
  ['leftLuggage', 'Left luggage'],
]

// TfL records a facility as "yes"/"no" at rail stations and as a count at
// Underground stations.
function facilityValue(value: string) {
  if (value === 'no' || value === '0') return 'No'
  return value.charAt(0).toUpperCase() + value.slice(1)
}

function hasFacility(facilities: StationFacilities, key: string): boolean | null {
  const value = facilities.facilities[key]
  if (value === undefined) return null
  return !value.startsWith('no') && value !== '0'
}

function ticketOfficeRows(facilities: StationFacilities) {
  const office = facilities.ticketOffice
  if (!office) return []
  const rows: [label: string, hours: string][] = []
  if (office.monFri) rows.push(['Monday to Friday', `${office.monFri[0]} to ${office.monFri[1]}`])
  if (office.sat) rows.push(['Saturday', `${office.sat[0]} to ${office.sat[1]}`])
  if (office.sun) rows.push(['Sunday', `${office.sun[0]} to ${office.sun[1]}`])
  return rows
}

function lineLabel(line: StationPageData['lines'][number]) {
  return line.mode === 'tube' ? `${line.displayName} line` : line.displayName
}

// `more` is how many further names were left off the end of the list.
function StationLinks({ stations, more = 0 }: { stations: StationRef[]; more?: number }) {
  return (
    <>
      {stations.map((ref, index) => (
        <span key={ref.slug}>
          {index > 0 && (index === stations.length - 1 && more === 0 ? ' and ' : ', ')}
          <Link href={`/stations/${ref.slug}/`}>{ref.name}</Link>
        </span>
      ))}
      {more > 0 && ` and ${more} other ${more === 1 ? 'destination' : 'destinations'}`}
    </>
  )
}

// National Rail operators can have dozens of route ends; keep the list readable.
const MAX_TERMINI = 6

function buildFaq(data: StationPageData) {
  const faq: { q: string; a: string }[] = [
    { q: `Which lines serve ${data.name}?`, a: `${data.name} is served by ${listLines(data)}.` },
  ]
  if (data.zone) {
    faq.push({ q: `What zone is ${data.name} in?`, a: `${data.name} is in ${formatZone(data.zone)} of the TfL fare zones.` })
  }
  const bank = data.journeys.find((j) => j.hub.stationId === 'HUBBAN')
  const oxford = data.journeys.find((j) => j.hub.stationId === '940GZZLUOXC')
  for (const j of [bank, oxford]) {
    if (!j) continue
    faq.push({
      q: `How long does it take from ${data.name} to ${cleanStationName(j.hub.displayName)}?`,
      a: `About ${j.minutes} minutes on the train${j.changes ? ` with ${j.changes} change${j.changes > 1 ? 's' : ''}` : ' with no changes'}, based on typical rush-hour run times. Allow extra time for waiting and walking between platforms.`,
    })
  }
  if (data.nearby[0]) {
    faq.push({
      q: `What is the nearest station to ${data.name}?`,
      a: `${cleanStationName(data.nearby[0].station.displayName)} is about ${data.nearby[0].distanceMiles} miles away, roughly a ${data.nearby[0].walkMinutes}-minute walk.`,
    })
  }
  if (data.price?.medianRentPcm) {
    faq.push({
      q: `How much is rent near ${data.name}?`,
      a: `In our latest sample of ${data.price.rentListingCount} Rightmove listings within half a mile of ${data.name} (${PRICE_SAMPLE_RENT_SCOPE}), the median asking rent was ${formatPounds(data.price.medianRentPcm)} per month.`,
    })
  }
  const first = data.linePositions[0]
  if (first) {
    const stops = joinNames(first.nextStops.map((ref) => ref.name))
    faq.push({
      q: `What is the next stop after ${data.name}?`,
      a: `On the ${lineLabel(first.line)}, the ${first.nextStops.length === 1 ? 'next stop' : 'adjacent stops'} from ${data.name} ${first.nextStops.length === 1 ? 'is' : 'are'} ${stops}.`,
    })
  }
  if (data.facilities?.postcode) {
    faq.push({ q: `What is the postcode for ${data.name} ${stationNoun(data)}?`, a: `The postcode for ${data.name} ${stationNoun(data)} is ${data.facilities.postcode}.` })
  }
  if (data.facilities) {
    const toilets = hasFacility(data.facilities, 'toilets')
    if (toilets !== null) {
      faq.push({
        q: `Are there toilets at ${data.name} ${stationNoun(data)}?`,
        a: toilets
          ? `Yes. TfL lists toilets at ${data.name} ${stationNoun(data)}.`
          : `No. TfL does not list any toilets at ${data.name} ${stationNoun(data)}.`,
      })
    }
    if (data.facilities.nightTube) {
      faq.push({ q: `Is ${data.name} on the Night Tube?`, a: `Yes. TfL lists ${data.name} as a Night Tube station, with trains through the night on Fridays and Saturdays.` })
    }
  }
  if (data.buses) {
    const all = [...data.buses.day, ...data.buses.night]
    faq.push({
      q: `Which buses stop at ${data.name} ${stationNoun(data)}?`,
      a: `Bus ${all.length === 1 ? 'route' : 'routes'} ${joinNames(all)} ${all.length === 1 ? 'stops' : 'stop'} within about ${data.buses.withinMetres} metres of ${data.name} ${stationNoun(data)}.`,
    })
  }
  return faq
}

export function generateMetadata({ params }: PageProps): Metadata {
  const data = getStationPageData(params.slug)
  if (!data) return { title: 'Station not found' }

  const noun = stationNoun(data)
  const title = data.zone
    ? `${data.name} ${noun} – ${formatZone(data.zone)}: lines, map & journey times`
    : `${data.name} ${noun}: lines, map & journey times`
  const description = `${summary(data)} Journey times, nearby stations${data.price ? ', local rents' : ''} and an interactive map.`

  return {
    title,
    description,
    alternates: { canonical: `/stations/${data.slug}/` },
    openGraph: { title, description, type: 'website', url: `${SITE_URL}/stations/${data.slug}/` },
    twitter: { card: 'summary_large_image', title, description, images: [`${SITE_URL}/opengraph-image`] },
  }
}

export default function StationPage({ params }: PageProps) {
  const data = getStationPageData(params.slug)
  if (!data) notFound()

  const url = `${SITE_URL}/stations/${data.slug}/`
  const [lng, lat] = data.station.position.coordinates
  const faq = buildFaq(data)
  const rightmove = buildRightmoveStationUrls(data.station)[0]?.url ?? null
  const zooplaRent = buildZooplaStationUrl(data.station)
  const zooplaBuy = buildZooplaStationBuyUrl(data.station)
  // TfL publishes live arrivals for its own services, not for National Rail.
  const hasLiveDepartures = data.lines.some((l) => l.mode !== 'national-rail')
  const schemaType = data.lines.every((l) => l.mode === 'tube') ? 'SubwayStation' : 'TrainStation'

  const structuredData = [
    {
      '@context': 'https://schema.org',
      '@type': schemaType,
      '@id': `${url}#station`,
      name: `${data.name} ${stationNoun(data)}`,
      url,
      description: summary(data),
      geo: { '@type': 'GeoCoordinates', latitude: lat, longitude: lng },
      address: { '@type': 'PostalAddress', addressLocality: 'London', addressCountry: 'GB' },
      containedInPlace: { '@type': 'City', name: 'London' },
      publicAccess: true,
    },
    {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'London Tube Map', item: `${SITE_URL}/` },
        { '@type': 'ListItem', position: 2, name: 'Stations', item: `${SITE_URL}/stations/` },
        { '@type': 'ListItem', position: 3, name: data.name, item: url },
      ],
    },
    {
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: faq.map(({ q, a }) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })),
    },
  ]

  return (
    <main className={styles.page}>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData) }} />
      <div className={styles.container}>
        <nav className={styles.breadcrumb} aria-label="Breadcrumb">
          <Link href="/">London Tube Map</Link> › <Link href="/stations/">Stations</Link> › {data.name}
        </nav>

        <h1 className={styles.title}>{data.name} {stationNoun(data)}</h1>
        <p className={styles.lead}>{summary(data)}</p>

        <ul className={styles.chips} aria-label="Lines">
          {data.lines.map((line) => (
            <li key={line.lineCode}>
              <Link
                href={`/lines/${line.lineCode}/`}
                className={styles.chip}
                style={{ backgroundColor: line.brandColor, color: readableTextColor(line.brandColor, line.textColor) }}
              >
                {line.displayName}
              </Link>
            </li>
          ))}
        </ul>

        <SaveStationButton slug={data.slug} name={data.name} />

        {hasLiveDepartures && <LiveDepartures stationId={data.station.stationId} name={data.name} />}

        <section className={styles.section}>
          <h2>Station facts</h2>
          <dl className={styles.facts}>
            <div><dt>Lines</dt><dd>{data.lines.length}</dd></div>
            <div>
              <dt>Fare zone</dt>
              <dd>{data.zone ? formatZone(data.zone) : isTramOnly(data) ? 'None (flat tram fare)' : 'Outside TfL zones'}</dd>
            </div>
            <div><dt>Network</dt><dd>{data.modes.join(', ')}</dd></div>
            <div><dt>Location</dt><dd>{lat.toFixed(4)}, {lng.toFixed(4)}</dd></div>
          </dl>
        </section>

        <AdSlot />

        {data.linePositions.length > 0 && (
          <section className={styles.section}>
            <h2>Next stops from {data.name}</h2>
            <ul className={styles.list}>
              {data.linePositions.map((position) => (
                <li key={position.line.lineCode}>
                  <strong>{lineLabel(position.line)}:</strong>{' '}
                  {position.nextStops.length === 1 ? 'the next stop is ' : 'the adjacent stops are '}
                  <StationLinks stations={position.nextStops} />.
                  {position.isTerminus && ` Some ${lineLabel(position.line)} services start or finish here.`}
                  {position.termini.length > 0 && (
                    <>
                      {' '}Services run to and from{' '}
                      <StationLinks
                        stations={position.termini.slice(0, MAX_TERMINI)}
                        more={Math.max(0, position.termini.length - MAX_TERMINI)}
                      />.
                    </>
                  )}
                </li>
              ))}
            </ul>
          </section>
        )}

        {data.facilities && (
          <section className={styles.section}>
            <h2>Facilities at {data.name}</h2>
            {data.facilities.address && <p>{data.facilities.address}</p>}
            <dl className={styles.facts}>
              {FACILITY_LABELS.filter(([key]) => data.facilities!.facilities[key] !== undefined).map(([key, label]) => (
                <div key={key}><dt>{label}</dt><dd>{facilityValue(data.facilities!.facilities[key])}</dd></div>
              ))}
              {data.facilities.nightTube && <div><dt>Night Tube</dt><dd>Yes</dd></div>}
              {data.facilities.cycleHireDocks > 0 && (
                <div><dt>Santander Cycles docks nearby</dt><dd>{data.facilities.cycleHireDocks}</dd></div>
              )}
              {data.facilities.taxiRanks > 0 && <div><dt>Taxi ranks nearby</dt><dd>{data.facilities.taxiRanks}</dd></div>}
            </dl>
            {ticketOfficeRows(data.facilities).length > 0 && (
              <>
                <h3>Rail ticket office opening hours</h3>
                <ul className={styles.list}>
                  {ticketOfficeRows(data.facilities).map(([label, hours]) => (
                    <li key={label}>{label}: {hours}</li>
                  ))}
                </ul>
              </>
            )}
            <p className={styles.note}>
              From Transport for London open data, collected{' '}
              {new Date(data.facilitiesCheckedAt!).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}.
              Facilities change and lifts can be out of service, and a lift does not by itself mean step-free access
              to every platform, so check with TfL before travelling if you rely on one.
            </p>
          </section>
        )}

        {data.buses && (
          <section className={styles.section}>
            <h2>Buses from {data.name}</h2>
            <p>
              {data.buses.day.length + data.buses.night.length} bus{' '}
              {data.buses.day.length + data.buses.night.length === 1 ? 'route stops' : 'routes stop'} within about{' '}
              {data.buses.withinMetres} metres of {data.name} {stationNoun(data)}.
            </p>
            <ul className={styles.list}>
              {data.buses.day.length > 0 && <li><strong>Day routes:</strong> {data.buses.day.join(', ')}</li>}
              {data.buses.night.length > 0 && <li><strong>Night routes:</strong> {data.buses.night.join(', ')}</li>}
            </ul>
            <p><Link href="/bus/">See London bus routes on the map</Link></p>
          </section>
        )}

        {data.journeys.length > 0 && (
          <section className={styles.section}>
            <h2>Journey times from {data.name}</h2>
            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <thead>
                  <tr><th scope="col">To</th><th scope="col">Time on train</th><th scope="col">Changes</th></tr>
                </thead>
                <tbody>
                  {data.journeys.map((j) => (
                    <tr key={j.hub.stationId}>
                      <td><Link href={`/stations/${j.hubSlug}/`}>{cleanStationName(j.hub.displayName)}</Link></td>
                      <td>{j.minutes} min</td>
                      <td>{j.changes}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className={styles.note}>
              Estimated in-train time from typical weekday rush-hour Tube and Elizabeth line run times. Waiting and
              walking between platforms are not included.
            </p>
          </section>
        )}

        {data.nearby.length > 0 && (
          <section className={styles.section}>
            <h2>Stations near {data.name}</h2>
            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <thead>
                  <tr><th scope="col">Station</th><th scope="col">Distance</th><th scope="col">Walk</th></tr>
                </thead>
                <tbody>
                  {data.nearby.map((n) => (
                    <tr key={n.station.stationId}>
                      <td><Link href={`/stations/${n.slug}/`}>{cleanStationName(n.station.displayName)}</Link></td>
                      <td>{n.distanceMiles} mi</td>
                      <td>~{n.walkMinutes} min</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}

        <section className={styles.section}>
          <h2>Renting or buying near {data.name}</h2>
          {data.price?.medianRentPcm || data.price?.medianSalePrice ? (
            <>
              {data.price.medianRentPcm ? (
                <p>
                  Median asking rent within half a mile: <strong>{formatPounds(data.price.medianRentPcm)} pcm</strong>{' '}
                  ({data.price.rentListingCount} listings; {PRICE_SAMPLE_RENT_SCOPE}).
                </p>
              ) : null}
              {data.price.medianSalePrice ? (
                <p>
                  Median asking price within half a mile: <strong>{formatPounds(data.price.medianSalePrice)}</strong>{' '}
                  ({data.price.saleListingCount} listings; {PRICE_SAMPLE_SALE_SCOPE}).
                </p>
              ) : null}
            </>
          ) : (
            <p>Search current homes to rent or buy within half a mile of the {stationNoun(data)}.</p>
          )}
          <div className={styles.actions}>
            {rightmove && <a className={styles.button} href={rightmove} rel="noopener" target="_blank">Rightmove rentals</a>}
            {zooplaRent && <a className={styles.buttonGhost} href={zooplaRent} rel="noopener" target="_blank">Zoopla rentals</a>}
            {zooplaBuy && <a className={styles.buttonGhost} href={zooplaBuy} rel="noopener" target="_blank">Zoopla homes for sale</a>}
          </div>
          {data.priceSampledAt && (
            <p className={styles.note}>
              Prices sampled from Rightmove listings on {new Date(data.priceSampledAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}.
            </p>
          )}
        </section>

        <VisitorOffers
          keys={offersForStation(data.name, data.zone)}
          placement="station"
          heading={`Visiting London from ${data.name}?`}
        />

        {data.universities.length > 0 && (
          <section className={styles.section}>
            <h2>Universities near {data.name}</h2>
            <ul className={styles.list}>
              {data.universities.map((u) => (
                <li key={`${u.name}-${u.campus}`}>{u.name} ({u.campus}): {u.distanceMiles} mi</li>
              ))}
            </ul>
            <p><Link href="/universities/">Compare commutes to London universities</Link></p>
          </section>
        )}

        <AdSlot />

        <section className={styles.section}>
          <h2>{data.name}: common questions</h2>
          <dl className={styles.faq}>
            {faq.map(({ q, a }) => (
              <div key={q}><dt>{q}</dt><dd>{a}</dd></div>
            ))}
          </dl>
        </section>

        <section className={styles.section}>
          <h2>See {data.name} on the map</h2>
          <p>Explore every Underground, Elizabeth line, DLR, Overground and Tram route on the free interactive London transport map.</p>
          <div className={styles.actions}>
            <Link className={styles.button} href="/">Open the interactive map</Link>
            <Link className={styles.buttonGhost} href="/stations/">All London stations</Link>
          </div>
        </section>
      </div>
    </main>
  )
}
