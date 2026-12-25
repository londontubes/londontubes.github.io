import Link from 'next/link'
import type { Metadata } from 'next'

import AdSlot from '@/app/components/ads/AdSlot'
import LineStatusBoard from '@/app/components/LiveStatus/LineStatusBoard'
import VisitorOffers from '@/app/components/revenue/VisitorOffers'
import MyStations from '@/app/components/StationLive/MyStations'
import { SITE_URL, getAllLines, readableTextColor } from '@/app/lib/seo/stationPages'
import styles from '../stations/Stations.module.css'

const title = 'London Tube Status Live: Underground, Elizabeth Line, DLR & Overground'
const description =
  'Live London Tube status for every Underground line, the Elizabeth line, DLR, London Overground and Trams. See delays, closures and good service at a glance, refreshed every minute from TfL.'

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: '/status/' },
  openGraph: { title, description, type: 'website', url: `${SITE_URL}/status/` },
}

const faq = [
  {
    q: 'How often is the Tube status updated?',
    a: 'This page reads live data from Transport for London and refreshes every minute while it is open.',
  },
  {
    q: 'What does "Minor delays" mean?',
    a: 'Trains are running but with longer gaps than timetabled. Allow a few extra minutes. "Severe delays" means much longer waits, so consider another route.',
  },
  {
    q: 'What is a part closure or part suspension?',
    a: 'Trains are not running on one section of the line. A part closure is planned (often weekend engineering work), while a part suspension is unplanned. Open the details for the affected stations.',
  },
  {
    q: 'Does this cover National Rail?',
    a: 'No. Status here covers TfL services: the Underground, Elizabeth line, DLR, London Overground and Trams. Check your train operator for National Rail services.',
  },
]

const structuredData = [
  {
    '@context': 'https://schema.org',
    '@type': 'WebPage',
    name: title,
    url: `${SITE_URL}/status/`,
    description,
  },
  {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: faq.map(({ q, a }) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })),
  },
]

export default function StatusPage() {
  const lines = getAllLines()
    .filter((line) => line.mode !== 'national-rail')
    .map((line) => ({
      lineCode: line.lineCode,
      name: line.mode === 'tube' ? `${line.displayName} line` : line.displayName,
      brandColor: line.brandColor,
      textColor: readableTextColor(line.brandColor, line.textColor),
    }))

  return (
    <main className={styles.page}>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData) }} />
      <div className={styles.container}>
        <nav className={styles.breadcrumb} aria-label="Breadcrumb">
          <Link href="/">London Tube Map</Link> › Live status
        </nav>
        <h1 className={styles.title}>London Tube status</h1>
        <p className={styles.lead}>
          Live service status for the Underground, Elizabeth line, DLR, London Overground and Trams, straight from TfL.
        </p>

        <section className={styles.section}>
          <h2>Line status right now</h2>
          <LineStatusBoard lines={lines} />
        </section>

        <section className={styles.section}>
          <h2>My stations</h2>
          <MyStations showEmptyHint />
        </section>

        <AdSlot />

        <VisitorOffers
          keys={['london-pass', 'thames-cruise']}
          placement="status"
          heading="Visiting London?"
        />

        <section className={styles.section}>
          <h2>Tube status: common questions</h2>
          <dl className={styles.faq}>
            {faq.map(({ q, a }) => <div key={q}><dt>{q}</dt><dd>{a}</dd></div>)}
          </dl>
        </section>

        <section className={styles.section}>
          <h2>Plan around a disruption</h2>
          <p>Find another route on the interactive map, or look up live departures from your station.</p>
          <div className={styles.actions}>
            <Link className={styles.button} href="/">Open the interactive map</Link>
            <Link className={styles.buttonGhost} href="/stations/">Find a station</Link>
            <Link className={styles.buttonGhost} href="/bus/">London bus map</Link>
          </div>
        </section>
      </div>
    </main>
  )
}
