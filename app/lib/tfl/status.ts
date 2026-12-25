/**
 * Live line status from the TfL Unified API. Called from the browser (the API
 * allows cross-origin requests and needs no key at this volume), because the
 * site is a static export and status changes minute to minute.
 */

export const TFL_STATUS_URL =
  'https://api.tfl.gov.uk/Line/Mode/tube,dlr,overground,elizabeth-line,tram/Status'

export type StatusLevel = 'good' | 'minor' | 'severe'

export interface LineStatus {
  lineCode: string
  level: StatusLevel
  /** TfL's own wording, e.g. "Good Service", "Minor Delays". */
  label: string
  /** Disruption details, one per distinct reason. Empty for good service. */
  reasons: string[]
}

interface TflLineStatusEntry {
  statusSeverity?: number
  statusSeverityDescription?: string
  reason?: string
}

interface TflLine {
  id?: string
  lineStatuses?: TflLineStatusEntry[]
}

// TfL severity codes: 10 Good Service, 18 No Issues, 19 Information.
const GOOD_SEVERITIES = new Set([10, 18, 19])
// 1 Closed, 2 Suspended, 4 Planned Closure, 6 Severe Delays, 16 Not Running,
// 20 Service Closed.
const SEVERE_SEVERITIES = new Set([1, 2, 4, 6, 16, 20])

export function levelForSeverity(severity: number | undefined): StatusLevel {
  if (severity === undefined || GOOD_SEVERITIES.has(severity)) return 'good'
  return SEVERE_SEVERITIES.has(severity) ? 'severe' : 'minor'
}

const LEVEL_RANK: Record<StatusLevel, number> = { good: 0, minor: 1, severe: 2 }

export function parseLineStatuses(payload: unknown): LineStatus[] {
  if (!Array.isArray(payload)) return []

  return (payload as TflLine[])
    .filter((line) => typeof line?.id === 'string')
    .map((line) => {
      const entries = Array.isArray(line.lineStatuses) ? line.lineStatuses : []
      let level: StatusLevel = 'good'
      const labels: string[] = []
      const reasons: string[] = []

      for (const entry of entries) {
        const entryLevel = levelForSeverity(entry.statusSeverity)
        if (LEVEL_RANK[entryLevel] > LEVEL_RANK[level]) level = entryLevel
        const label = entry.statusSeverityDescription?.trim()
        if (label && entryLevel !== 'good' && !labels.includes(label)) labels.push(label)
        const reason = entry.reason?.trim()
        if (reason && !reasons.includes(reason)) reasons.push(reason)
      }

      return {
        lineCode: line.id as string,
        level,
        label: labels.length ? labels.join(', ') : 'Good service',
        reasons: level === 'good' ? [] : reasons,
      }
    })
}

export async function fetchLineStatuses(signal?: AbortSignal): Promise<LineStatus[]> {
  const response = await fetch(TFL_STATUS_URL, { signal })
  if (!response.ok) throw new Error(`TfL status request failed: ${response.status}`)
  return parseLineStatuses(await response.json())
}
