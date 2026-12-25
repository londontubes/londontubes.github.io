'use client'

import Link from 'next/link'

import { useLineStatus } from './useLineStatus'
import styles from './LiveStatus.module.css'

/** One-line live summary linking to the full status board. */
export function StatusStrip({ lineNames }: { lineNames: Record<string, string> }) {
  const { statuses } = useLineStatus()

  let text = 'Check live Tube, Elizabeth line, DLR and Overground status'
  let level: 'good' | 'minor' | 'severe' | 'idle' = 'idle'

  if (statuses) {
    const disrupted = statuses.filter((s) => s.level !== 'good' && lineNames[s.lineCode])
    if (disrupted.length === 0) {
      text = 'Good service on all lines'
      level = 'good'
    } else {
      level = disrupted.some((s) => s.level === 'severe') ? 'severe' : 'minor'
      const names = disrupted.map((s) => lineNames[s.lineCode])
      const total = statuses.filter((s) => lineNames[s.lineCode]).length
      text =
        names.length === total
          ? 'Disruption on all lines'
          : names.length > 2
            ? `Disruption on ${names.length} lines`
            : `Disruption: ${names.join(', ')}`
    }
  }

  return (
    <Link href="/status/" className={styles.strip}>
      <span className={`${styles.dot} ${level === 'idle' ? '' : styles[level]}`} aria-hidden="true" />
      <span className={styles.stripLabel}>Live</span>
      <span className={styles.stripText}>{text}</span>
      <span className={styles.stripCta}>Line status →</span>
    </Link>
  )
}

export default StatusStrip
