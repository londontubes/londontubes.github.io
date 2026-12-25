'use client'

import Link from 'next/link'

import { useLineStatus } from './useLineStatus'
import styles from './LiveStatus.module.css'

/** Live status for a single line, shown on that line's page. */
export function LineStatusBadge({ lineCode, name }: { lineCode: string; name: string }) {
  const { statuses } = useLineStatus()
  const status = statuses?.find((s) => s.lineCode === lineCode)
  if (!status) return null

  return (
    <div className={styles.badge} role="status">
      <p className={styles.badgeLine}>
        <span className={styles.stripLabel}>Live</span>
        <span className={`${styles.pill} ${styles[status.level]}`}>{status.label}</span>
        <span>on the {name} right now.</span>
        <Link href="/status/">All lines →</Link>
      </p>
      {status.reasons.map((reason) => (
        <p key={reason} className={styles.reason}>{reason}</p>
      ))}
    </div>
  )
}

export default LineStatusBadge
