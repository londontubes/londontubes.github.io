import { getGygExperienceUrl, withRevenueAttribution, type GygExperienceKey, type RevenueIntentSegment } from '@/app/lib/revenue'

import RevenueSurface from './RevenueSurface'
import styles from './VisitorOffers.module.css'

interface Offer {
  title: string
  description: string
  ctaLabel: string
  eyebrow: string
  intentSegment: RevenueIntentSegment
}

const OFFERS: Record<GygExperienceKey, Offer> = {
  'heathrow-express': {
    title: 'Heathrow Express tickets',
    description: 'Heathrow to Paddington in 15 minutes, with trains every 15 minutes.',
    ctaLabel: 'Check Heathrow Express tickets',
    eyebrow: 'Airport transfer',
    intentSegment: 'airport-transfer',
  },
  'stansted-express': {
    title: 'Stansted Express tickets',
    description: 'Direct trains between Stansted Airport and Liverpool Street.',
    ctaLabel: 'Check Stansted Express tickets',
    eyebrow: 'Airport transfer',
    intentSegment: 'airport-transfer',
  },
  'gatwick-transfer': {
    title: 'Gatwick Airport transfers',
    description: 'Book a train or coach between Gatwick and central London ahead of time.',
    ctaLabel: 'See Gatwick transfers',
    eyebrow: 'Airport transfer',
    intentSegment: 'airport-transfer',
  },
  'london-pass': {
    title: 'The London Pass',
    description: 'One pass for 90+ attractions, handy if you are sightseeing by Tube for a few days.',
    ctaLabel: 'See London Pass prices',
    eyebrow: 'Sightseeing',
    intentSegment: 'tourist-experiences',
  },
  'tower-of-london': {
    title: 'Tower of London tickets',
    description: 'Book entry ahead, including the Crown Jewels. A short walk from Tower Hill.',
    ctaLabel: 'Check Tower of London tickets',
    eyebrow: 'Nearby attraction',
    intentSegment: 'tourist-experiences',
  },
  'thames-cruise': {
    title: 'Thames river cruise',
    description: 'Hop-on hop-off sightseeing cruises between Westminster, the Tower and Greenwich.',
    ctaLabel: 'See Thames cruises',
    eyebrow: 'Nearby attraction',
    intentSegment: 'tourist-experiences',
  },
  'harry-potter-tour': {
    title: 'Harry Potter studio tour',
    description: 'Warner Bros. Studio Tour tickets with transport from central London.',
    ctaLabel: 'Check studio tour tickets',
    eyebrow: 'Day trip',
    intentSegment: 'tourist-experiences',
  },
  frameless: {
    title: 'Frameless immersive art',
    description: 'The immersive art experience at Marble Arch.',
    ctaLabel: 'Check Frameless tickets',
    eyebrow: 'Nearby attraction',
    intentSegment: 'tourist-experiences',
  },
}

interface VisitorOffersProps {
  keys: GygExperienceKey[]
  placement: string
  heading: string
}

/** Affiliate offers. Renders nothing unless at least one partner link is configured. */
export function VisitorOffers({ keys, placement, heading }: VisitorOffersProps) {
  const offers = keys
    .map((key) => ({ key, offer: OFFERS[key], url: getGygExperienceUrl(key) }))
    .filter((entry): entry is { key: GygExperienceKey; offer: Offer; url: string } => entry.url !== null)

  if (offers.length === 0) return null

  return (
    <section className={styles.section} aria-label={heading}>
      <h2 className={styles.heading}>{heading}</h2>
      <div className={styles.grid}>
        {offers.map(({ key, offer, url }) => (
          <RevenueSurface
            key={key}
            title={offer.title}
            description={offer.description}
            partner="getyourguide"
            placement={`${placement}-${key}`}
            intentSegment={offer.intentSegment}
            href={withRevenueAttribution(url, {
              partner: 'getyourguide',
              placement: `${placement}-${key}`,
              intentSegment: offer.intentSegment,
            })}
            ctaLabel={offer.ctaLabel}
            eyebrow={offer.eyebrow}
            compact
          />
        ))}
      </div>
      <p className={styles.note}>Partner links: we may earn a commission if you book, at no extra cost to you.</p>
    </section>
  )
}

export default VisitorOffers
