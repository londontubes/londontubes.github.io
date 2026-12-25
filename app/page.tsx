import MapExperienceLoader from '@/app/components/MapExperience/MapExperienceLoader'
import RevenueLaunchpad from '@/app/components/revenue/RevenueLaunchpad'
import StatusStrip from '@/app/components/LiveStatus/StatusStrip'
import MyStations from '@/app/components/StationLive/MyStations'
import { getAllLines } from '@/app/lib/seo/stationPages'
import { SEOContent } from '@/app/components/SEOContent'
import { FAQ } from '@/app/components/FAQ'
import type { Metadata } from 'next'
import { faqItems } from '@/app/data/faqData'

export const metadata: Metadata = {
  title: 'London Tube Map 2026 | Interactive Underground, Elizabeth Line & DLR Map',
  description:
    'Explore an interactive London Tube map with Underground, Overground, Elizabeth line, DLR, Tram and National Rail routes, station travel times, and university commute tools across 450+ stations.',
  keywords:
    'london tube map, london underground map, interactive tube map london, elizabeth line map, dlr map london, london station travel times, london transport map',
  alternates: {
    canonical: '/',
  },
  openGraph: {
    title: 'London Tube Map 2026 | Interactive Underground, Elizabeth Line & DLR Map',
    description:
      'Interactive London Tube map with all Underground lines, Overground, Elizabeth line, DLR, Trams, station travel times and London university commute tools.',
    type: 'website',
    url: 'https://londontubes.co.uk/',
  },
}

const homePageStructuredData = {
  '@context': 'https://schema.org',
  '@type': 'WebPage',
  name: 'London Tube Map 2026',
  url: 'https://londontubes.co.uk/',
  description:
    'Interactive London Tube map with Underground, Overground, Elizabeth line, DLR, Tram, station travel times and London university commute planning.',
  primaryImageOfPage: 'https://londontubes.co.uk/opengraph-image',
  breadcrumb: {
    '@type': 'BreadcrumbList',
    itemListElement: [
      {
        '@type': 'ListItem',
        position: 1,
        name: 'Home',
        item: 'https://londontubes.co.uk/',
      },
    ],
  },
  mainEntity: {
    '@type': 'Dataset',
    name: 'London Tube Map station and line dataset',
    description:
      'A public interactive map dataset covering London Underground, Overground, Elizabeth line, DLR and Tram stations used to power route and commute discovery on London Tube Map.',
    creator: {
      '@type': 'Organization',
      name: 'London Tube Map',
    },
  },
}

// FAQPage data belongs only on the page that shows these questions (the <FAQ />
// section below), not site-wide.
const faqStructuredData = {
  '@context': 'https://schema.org',
  '@type': 'FAQPage',
  mainEntity: faqItems.map((faq) => ({
    '@type': 'Question',
    name: faq.question,
    acceptedAnswer: { '@type': 'Answer', text: faq.answer },
  })),
}

// Dynamic import of MapExperience with SSR disabled can cause blank HTML if nothing is rendered.
// Instead we keep MapExperience SSR-capable and provide a static skeleton to ensure non-empty HTML.

const statusLineNames = Object.fromEntries(
  getAllLines()
    .filter((line) => line.mode !== 'national-rail')
    .map((line) => [line.lineCode, line.displayName]),
)

export default function HomePage() {
  return (
    <main>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(homePageStructuredData) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(faqStructuredData) }}
      />
      {/* SSR skeleton to ensure content for crawlers / curl */}
      <noscript>
        <p>Interactive map requires JavaScript. Enable it to view the network.</p>
      </noscript>
      <StatusStrip lineNames={statusLineNames} />
      <MyStations />
      <MapExperienceLoader />
      <RevenueLaunchpad
        title="Moving to London? Find where to live by Tube"
        description="Area guides that compare commute times, rents and Tube links for students and renters, with shortcuts into room and rental searches."
        placementPrefix="home-launchpad"
      />
      <SEOContent />
      <FAQ />
    </main>
  )
}
