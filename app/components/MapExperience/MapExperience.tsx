"use client"
// Restored client directive so that stateful hooks and map initialization run properly.

import { useMemo, useState, useCallback, useEffect } from 'react'
import { trackLineFilterChange } from '@/app/lib/analytics'
import LineFilter from '@/app/components/LineFilter/LineFilter'
import StationSearch, { type SearchResult } from '@/app/components/StationSearch/StationSearch'
import MapCanvas from '@/app/components/MapCanvas/MapCanvasWrapper'
import type { Station, TransitDataset } from '@/app/types/transit'
import { createLineLabelMap } from '@/app/lib/data/load-static-data'

interface MapExperienceProps {
  dataset: TransitDataset
}

export default function MapExperience({ dataset }: MapExperienceProps) {
  const { lines, stations } = dataset
  // Empty array => show all lines (MapCanvas treats no active codes as full network)
  const [activeLineCodes, setActiveLineCodes] = useState<string[]>([])
  const [liveMessage, setLiveMessage] = useState<string>('')
  const handleFilterChange = useCallback((codes: string[]) => {
    setActiveLineCodes(codes)
  }, [])
  const stationCounts = useMemo(() => {
    const counts: Record<string, number> = {}
    lines.forEach(line => {
      counts[line.lineCode] = line.stationIds.length
    })
    return counts
  }, [lines])
  const handleAnnounce = useCallback((msg: string) => {
    setLiveMessage(msg)
  }, [])

  // Push announcements into hidden live region in layout
  useEffect(() => {
    if (!liveMessage) return
    const region = document.getElementById('live-region')
    if (region) {
      region.textContent = liveMessage
    }
  }, [liveMessage])
  // Track line filter changes for analytics
  useEffect(() => {
    trackLineFilterChange(activeLineCodes)
  }, [activeLineCodes])
  const [selectedStation, setSelectedStation] = useState<Station | null>(null)

  // National Rail operators stay off the map until asked for: most visitors
  // want the TfL network, and 18 operators bury it.
  const [showNationalRail, setShowNationalRail] = useState(false)
  const nationalRailCodes = useMemo(
    () => lines.filter((line) => line.mode === 'national-rail').map((line) => line.lineCode),
    [lines]
  )
  const hiddenLineCodes = useMemo(
    () => (showNationalRail ? [] : nationalRailCodes),
    [showNationalRail, nationalRailCodes]
  )
  const handleNationalRailChange = useCallback(
    (show: boolean) => {
      setShowNationalRail(show)
      if (!show) {
        const rail = new Set(nationalRailCodes)
        setActiveLineCodes((codes) => codes.filter((code) => !rail.has(code)))
      }
    },
    [nationalRailCodes]
  )
  const visibleCounts = useMemo(() => {
    const hidden = new Set(hiddenLineCodes)
    return {
      lines: lines.filter((line) => !hidden.has(line.lineCode)).length,
      stations: stations.filter((station) => station.lineCodes.some((code) => !hidden.has(code))).length,
    }
  }, [lines, stations, hiddenLineCodes])

  // A search pick may first need the filter changed so the station is on the
  // map. The map clears its selection whenever the filter changes, so select
  // the station one render later.
  const [focusStation, setFocusStation] = useState<{ stationId: string; nonce: number } | null>(null)
  const [pendingStation, setPendingStation] = useState<Station | null>(null)
  useEffect(() => {
    if (!pendingStation) return
    setSelectedStation(pendingStation)
    setFocusStation((previous) => ({ stationId: pendingStation.stationId, nonce: (previous?.nonce ?? 0) + 1 }))
    setPendingStation(null)
  }, [pendingStation])

  const handleSearchSelect = useCallback(
    (result: SearchResult) => {
      const rail = new Set(nationalRailCodes)
      if (result.kind === 'line') {
        if (rail.has(result.line.lineCode)) setShowNationalRail(true)
        setActiveLineCodes([result.line.lineCode])
        return
      }
      const { station } = result
      if (station.lineCodes.every((code) => rail.has(code))) setShowNationalRail(true)
      setActiveLineCodes((codes) =>
        codes.length === 0 || station.lineCodes.some((code) => codes.includes(code)) ? codes : []
      )
      setPendingStation(station)
    },
    [nationalRailCodes]
  )

  const lineLabels = useMemo(() => createLineLabelMap(lines), [lines])
  const activeLineSummary = useMemo(() => {
    if (activeLineCodes.length === 0) return 'All lines'
    if (activeLineCodes.length === 1) return `${lineLabels[activeLineCodes[0]] || activeLineCodes[0]}`
    return `${activeLineCodes.length} lines selected`
  }, [activeLineCodes, lineLabels])

  return (
    <div className="map-experience">
      <header className="map-experience__header-inline">
        <h1 className="map-title">London Tube Map</h1>
        <span className="map-stats" data-testid="network-stats">
          {visibleCounts.stations} stations · {visibleCounts.lines} lines · {activeLineSummary}
        </span>
        <StationSearch stations={stations} lines={lines} onSelect={handleSearchSelect} />
        <p className="map-subtitle">Underground, Elizabeth line, DLR, Overground, Trams &amp; National Rail</p>
      </header>

      <LineFilter
        lines={lines}
        activeLineCodes={activeLineCodes}
        onChange={handleFilterChange}
        stationCounts={stationCounts}
        onAnnounce={handleAnnounce}
        showNationalRail={showNationalRail}
        onNationalRailChange={handleNationalRailChange}
      />

      <MapCanvas
        lines={lines}
        stations={stations}
        activeLineCodes={activeLineCodes}
        selectedStation={selectedStation}
        onStationSelect={setSelectedStation}
        lineLabels={lineLabels}
        hiddenLineCodes={hiddenLineCodes}
        focusStation={focusStation}
      />
    </div>
  )
}
