'use client'

import { useEffect, useState } from 'react'

import { fetchLineStatuses, type LineStatus } from '@/app/lib/tfl/status'

const REFRESH_MS = 60_000

export interface LineStatusState {
  statuses: LineStatus[] | null
  error: boolean
  updatedAt: Date | null
}

/** Polls TfL line status once a minute while the tab is visible. */
export function useLineStatus(): LineStatusState {
  const [state, setState] = useState<LineStatusState>({ statuses: null, error: false, updatedAt: null })

  useEffect(() => {
    let cancelled = false
    let timer: number | null = null
    const controller = new AbortController()

    const load = async () => {
      try {
        const statuses = await fetchLineStatuses(controller.signal)
        if (!cancelled) setState({ statuses, error: false, updatedAt: new Date() })
      } catch {
        // Keep showing the last good data if a refresh fails.
        if (!cancelled) setState((prev) => ({ ...prev, error: true }))
      }
    }

    const schedule = () => {
      if (timer !== null) window.clearInterval(timer)
      timer = window.setInterval(() => {
        if (document.visibilityState === 'visible') void load()
      }, REFRESH_MS)
    }

    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        void load()
        schedule()
      }
    }

    void load()
    schedule()
    document.addEventListener('visibilitychange', onVisible)

    return () => {
      cancelled = true
      controller.abort()
      if (timer !== null) window.clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [])

  return state
}
