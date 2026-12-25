'use client'

import Link from 'next/link'

import type { StatusLevel } from '@/app/lib/tfl/status'

import { useLineStatus } from './useLineStatus'
import styles from './LiveStatus.module.css'

export interface StatusBoardLine {
  lineCode: string
  name: string
  brandColor: string
  textColor: string
}

const LEVEL_CLASS: Record<StatusLevel, string> = {
  good: styles.good,
  minor: styles.minor,
  severe: styles.severe,
}

function summarise(disrupted: number, total: number) {
  if (disrupted === 0) return 'Good service on all lines'
  if (disrupted === total) return 'Disruption on all lines'
  return `${disrupted} of ${total} lines disrupted`
}

export function LineStatusBoard({ lines }: { lines: StatusBoardLine[] }) {
  const { statuses, error, updatedAt } = useLineStatus()
  const byCode = new Map((statuses ?? []).map((s) => [s.lineCode, s]))
  const known = lines.filter((line) => byCode.has(line.lineCode))
  const disrupted = known.filter((line) => byCode.get(line.lineCode)?.level !== 'good').length

  return (
    <div>
      <p className={styles.summary} role="status" aria-live="polite">
        {statuses
          ? summarise(disrupted, known.length)
          : error
            ? 'Live status is unavailable right now. Please try again shortly.'
            : 'Loading live status…'}
        {updatedAt ? (
          <span className={styles.updated}>
            {' '}Updated {updatedAt.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}, refreshes every minute.
          </span>
        ) : null}
      </p>

      <ul className={styles.board}>
        {lines.map((line) => {
          const status = byCode.get(line.lineCode)
          return (
            <li key={line.lineCode} className={styles.row}>
              <Link
                href={`/lines/${line.lineCode}/`}
                className={styles.lineName}
                style={{ backgroundColor: line.brandColor, color: line.textColor }}
              >
                {line.name}
              </Link>
              <div className={styles.statusCell}>
                {status ? (
                  status.reasons.length > 0 ? (
                    <details className={styles.details}>
                      <summary>
                        <span className={`${styles.pill} ${LEVEL_CLASS[status.level]}`}>{status.label}</span>
                        <span className={styles.more}>Details</span>
                      </summary>
                      {status.reasons.map((reason) => (
                        <p key={reason} className={styles.reason}>{reason}</p>
                      ))}
                    </details>
                  ) : (
                    <span className={`${styles.pill} ${LEVEL_CLASS[status.level]}`}>{status.label}</span>
                  )
                ) : (
                  <span className={styles.pending}>{statuses ? 'No data' : '…'}</span>
                )}
              </div>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

export default LineStatusBoard
