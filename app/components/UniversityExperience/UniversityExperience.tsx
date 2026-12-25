/**
 * UniversityExperience Component
 * 
 * Main orchestration component for the universities filter page.
 * Manages university selection, proximity filtering, and map display.
 * 
 * Feature: 002-university-transit-filter
 */

'use client'

import { useMemo, useState, useCallback, useEffect, useRef } from 'react'
import { trackUniversitySelect, trackUniversityDeselect, trackCampusApply, trackLineFilterChange, trackRadiusChange, trackTimeFilterChange, trackFilterModeChange } from '@/app/lib/analytics'
import styles from './UniversityExperience.module.css'
import LineFilter from '@/app/components/LineFilter/LineFilter'
import StationSearch from '@/app/components/StationSearch/StationSearch'
import { useNetworkControls } from '@/app/lib/useNetworkControls'
import MapCanvas from '@/app/components/MapCanvas/MapCanvasWrapper'
import { CampusSelector } from '@/app/components/CampusSelector'
import { RadiusSlider } from '@/app/components/RadiusSlider'
import { TimeSlider } from '@/app/components/TimeSlider'
import { UniversitySelector } from '@/app/components/UniversitySelector'
import type { StationPropertyDataset } from '@/app/types/property'
import type { Station, TransitDataset } from '@/app/types/transit'
import type { UniversitiesDataset, University } from '@/app/types/university'
import { createLineLabelMap } from '@/app/lib/data/load-static-data'
import { calculateWalkingTimeFilter, calculateTimeBasedFilter, WALK_SPEED_MPH, WALK_ROUTE_FACTOR, WALK_OVERHEAD_MINUTES, calculateDistance } from '@/app/lib/map/proximity'
import { type TravelTimeResult, calculateTravelTimesHeuristic, calculateGraphTransitTimes, isGraphAvailable } from '@/app/lib/map/travelTime'

// Derive straight-line radius (miles) from walk minutes using walking-time heuristic
// Inverse of: minutes = ((distanceMiles * WALK_ROUTE_FACTOR) / WALK_SPEED_MPH) * 60 + WALK_OVERHEAD_MINUTES
function straightLineRadiusFromMinutes(minutes: number): number {
  const effective = Math.max(0, minutes - WALK_OVERHEAD_MINUTES)
  const routeMiles = (effective / 60) * WALK_SPEED_MPH
  const straightLineMiles = routeMiles / WALK_ROUTE_FACTOR
  return straightLineMiles
}
const MIN_WALK_MINUTES = 5
const MAX_WALK_MINUTES = 60
const STEP_WALK_MINUTES = 1

interface UniversityExperienceProps {
  transitDataset: TransitDataset
  universitiesDataset: UniversitiesDataset
  propertyDataset: StationPropertyDataset
}

export default function UniversityExperience({ 
  transitDataset,
  universitiesDataset,
  propertyDataset,
}: UniversityExperienceProps) {
  const { lines, stations } = transitDataset
  
  // University selection state
  const [selectedUniversityId, setSelectedUniversityId] = useState<string | null>(null)
  const [selectedCampusId, setSelectedCampusId] = useState<string | null>(null)
  const [showCampusSelector, setShowCampusSelector] = useState(false)
  const [campusSelectorUniversity, setCampusSelectorUniversity] = useState<University | null>(null)
  
  // Walk time (minutes) replacing distance radius (default 10 mins ~0.5 miles)
  const [walkMinutes, setWalkMinutes] = useState(10)
  
  // Travel time filter state (in minutes) – default tube time starts at 5 min
  const [travelTimeMins, setTravelTimeMins] = useState(5)
  
  // Travel time results (populated when time-based filtering is active)
  const [travelTimeResults, setTravelTimeResults] = useState<TravelTimeResult[]>([])
  // Purple tube-time reachable station IDs (multi-source from all walk-reachable stations while in walk mode)
  const [purpleStationIds, setPurpleStationIds] = useState<string[]>([])
  // Mapping of purple stationId -> { originStationId, minutes } for explanation of why shown
  const [purpleReachInfo, setPurpleReachInfo] = useState<Record<string, { originStationId: string; minutes: number }>>({})
  
  // Filter mode: 'radius' (default) or 'time'
  const [filterMode, setFilterMode] = useState<'radius' | 'time'>('radius')
  
  // Filtered station IDs (only stations within radius/time should be visible)
  const [filteredStationIds, setFilteredStationIds] = useState<string[]>([])
  
  // Filter state - empty array shows all lines
  const [activeLineCodes, setActiveLineCodes] = useState<string[]>([])
  const [liveMessage, setLiveMessage] = useState<string>('')
  // Track last deselection to suppress immediate reselect on double click
  const lastDeselectionRef = useRef<{ id: string; time: number } | null>(null)
  
  const handleFilterChange = useCallback((codes: string[]) => {
    setActiveLineCodes(codes)
  }, [])

  const formatWalkTime = useCallback((minutes: number) => `${minutes} min walk`, [])
  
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

  // Handle university marker click
  const handleUniversityClick = useCallback((universityId: string) => {
    // If clicking same university, deselect it
    if (selectedUniversityId === universityId) {
      setSelectedUniversityId(null)
      setSelectedCampusId(null)
    setActiveLineCodes([]) // Show all lines
    setFilteredStationIds([]) // Show all stations
    setTravelTimeResults([]) // Clear tube time results
    setWalkMinutes(MIN_WALK_MINUTES) // Reset walk time to minimum
      setFilterMode('radius') // Reset to radius mode
      // Record deselection to suppress immediate reselect on double click
      ;(lastDeselectionRef.current = { id: universityId, time: Date.now() })
      handleAnnounce('University deselected, map reset to show all lines and stations')
      trackUniversityDeselect(universityId)
      return
    }

    // Suppress immediate reselect if just deselected (double click scenario)
    if (!selectedUniversityId && lastDeselectionRef.current && lastDeselectionRef.current.id === universityId) {
      const elapsed = Date.now() - lastDeselectionRef.current.time
      if (elapsed < 450) { // 450ms tolerance for double click
        return
      }
    }

    // Find the university
    const feature = universitiesDataset.features.find(
      f => f.properties.universityId === universityId
    )
    
    if (!feature) return
    
    const university = feature.properties

    // If multi-campus, show campus selector
    if (university.isMultiCampus) {
      setCampusSelectorUniversity(university)
      setShowCampusSelector(true)
      setSelectedUniversityId(universityId)
      trackUniversitySelect(universityId)
      return
    }

    // Single campus - apply filter immediately
    const campus = university.campuses[0]
    setSelectedUniversityId(universityId)
    setSelectedCampusId(campus.campusId)
    trackUniversitySelect(universityId)
    
    // Calculate walking-time based filter
    const filter = calculateWalkingTimeFilter(
      campus.coordinates,
      walkMinutes,
      stations
    )

    setActiveLineCodes(filter.filteredLineCodes)
    setFilteredStationIds(filter.reachableStationIds)
    setFilterMode('radius') // Ensure we're in radius mode
    setTravelTimeResults([]) // Clear time-based results
    handleAnnounce(
      `Selected ${university.displayName}, showing ${filter.reachableStationIds.length} stations reachable within ${formatWalkTime(walkMinutes)} on ${filter.filteredLineCodes.length} lines`
    )
  }, [selectedUniversityId, universitiesDataset, walkMinutes, stations, handleAnnounce, formatWalkTime])

  // Handle campus selection from modal
  const handleCampusSelect = useCallback((campusId: string) => {
    if (!campusSelectorUniversity) return

    setSelectedCampusId(campusId)
    setSelectedUniversityId(campusSelectorUniversity.universityId)
    setShowCampusSelector(false)

    // Find the selected campus
    const campus = campusSelectorUniversity.campuses.find(c => c.campusId === campusId)
    if (!campus) return

    // Calculate walking-time based filter
    const filter = calculateWalkingTimeFilter(
      campus.coordinates,
      walkMinutes,
      stations
    )

    setActiveLineCodes(filter.filteredLineCodes)
    setFilteredStationIds(filter.reachableStationIds)
    setFilterMode('radius') // Ensure we're in radius mode
    setTravelTimeResults([]) // Clear time-based results
    handleAnnounce(
      `Selected ${campus.name}, showing ${filter.reachableStationIds.length} stations reachable within ${formatWalkTime(walkMinutes)} on ${filter.filteredLineCodes.length} lines`
    )
    trackCampusApply(campusSelectorUniversity.universityId, campusId)
  }, [campusSelectorUniversity, walkMinutes, stations, handleAnnounce, formatWalkTime])

  // Handle campus selector cancel
  const handleCampusCancel = useCallback(() => {
    setShowCampusSelector(false)
    setCampusSelectorUniversity(null)
    setSelectedUniversityId(null)
    setSelectedCampusId(null)
    setActiveLineCodes([]) // Show all lines
    setFilteredStationIds([]) // Show all stations
    setTravelTimeResults([]) // Clear tube time results
    setWalkMinutes(MIN_WALK_MINUTES) // Reset walk time to minimum
    setFilterMode('radius') // Reset to radius mode
    handleAnnounce('Selection cancelled, map reset')
  }, [handleAnnounce])

  // Handle radius change
  const handleRadiusChange = useCallback((rawMinutes: number) => {
    const candidateMinutes = Math.min(MAX_WALK_MINUTES, Math.max(MIN_WALK_MINUTES, rawMinutes))
    setWalkMinutes(candidateMinutes)

    // Switch back to radius-based filtering mode
    setFilterMode('radius')
    trackFilterModeChange('radius')
    setTravelTimeResults([])
    setPurpleStationIds([]) // Clear layered tube results when walk minutes change
    setPurpleReachInfo({})

    // If a university is selected, recalculate proximity filter
    if (!selectedUniversityId || !selectedCampusId) return

    // Find the selected university and campus
    const universityFeature = universitiesDataset.features.find(
      f => f.properties.universityId === selectedUniversityId
    )
    if (!universityFeature) return

    const university = universityFeature.properties
    const campus = university.campuses.find(c => c.campusId === selectedCampusId)
    if (!campus) return

    // Recalculate walking-time filter with new max minutes
    const filter = calculateWalkingTimeFilter(
      campus.coordinates,
      candidateMinutes,
      stations
    )

    setActiveLineCodes(filter.filteredLineCodes)
    setFilteredStationIds(filter.reachableStationIds)
    trackRadiusChange(rawMinutes, selectedUniversityId || '')

    // Announce change
    if (filter.filteredLineCodes.length === 0) {
      handleAnnounce(
        `No stations within ${candidateMinutes} min walk of ${campus.name}`
      )
    } else {
      handleAnnounce(
        `Walk time adjusted to ${candidateMinutes} min, showing ${filter.reachableStationIds.length} stations on ${filter.filteredLineCodes.length} lines`
      )
    }
  }, [selectedUniversityId, selectedCampusId, universitiesDataset, stations, handleAnnounce])

  // Distance unit toggle removed (walk time in minutes only)

  // Handle travel time change
  const handleTimeChange = useCallback(async (newTime: number) => {
    setTravelTimeMins(newTime)
    trackTimeFilterChange(newTime)

    // If no university/campus selected, just announce
    if (!selectedUniversityId || !selectedCampusId) {
      handleAnnounce(`Tube time set to ${newTime} minutes`)
      return
    }

    // When in walk (radius) mode: layer purple stations reachable within tube time from ANY green (walk-reachable) station
    if (filterMode === 'radius') {
      if (!filteredStationIds.length) {
        setPurpleStationIds([])
        setPurpleReachInfo({})
        handleAnnounce(`No walk-reachable stations to expand by tube within ${newTime} minutes`)
        return
      }
      handleAnnounce(`Calculating tube reachability within ${newTime} minutes from ${filteredStationIds.length} walk-reachable stations…`)
      try {
        const greenSet = new Set(filteredStationIds)

        // Precompute the set of tube lines that any green (walk-reachable) station belongs to.
        // We will only keep purple stations that are on at least one of these lines.
        const greenStations = filteredStationIds
          .map(id => stations.find(s => s.stationId === id))
          .filter(Boolean) as Station[]
        const allowedLineCodes = new Set<string>()
        greenStations.forEach(s => {
          s.lineCodes.forEach(code => allowedLineCodes.add(code))
        })

        // Compute travel times concurrently for all walk-reachable station origins (cap for safety)
        const MAX_ORIGINS = 150
        const origins = filteredStationIds.slice(0, MAX_ORIGINS)
        const originStations = origins.map(id => stations.find(s => s.stationId === id)).filter(Boolean) as Station[]
        const useGraph = isGraphAvailable(stations, lines)
        const resultsArrays = useGraph
          ? originStations.map(originStation => calculateGraphTransitTimes(originStation.stationId, stations, lines, newTime))
          : await Promise.all(originStations.map(originStation => {
              const [lng, lat] = originStation.position.coordinates
              return calculateTravelTimesHeuristic([lat, lng], stations, { mode: 'TRANSIT', maxDurationMinutes: newTime })
            }))
        const union = new Set<string>()
        const reachInfo: Record<string, { originStationId: string; minutes: number }> = {}
        resultsArrays.forEach((arr, idx) => {
          const originId = originStations[idx].stationId
          arr.forEach(r => {
            if (greenSet.has(r.stationId)) return // skip green (walk) stations
            const destStation = stations.find(s => s.stationId === r.stationId)
            if (!destStation) return
            // Only consider destinations that are on at least one of the lines
            // that any green station belongs to.
            const sharesAllowedLine = destStation.lineCodes.some(code => allowedLineCodes.has(code))
            if (!sharesAllowedLine) return
            union.add(r.stationId)
            const existing = reachInfo[r.stationId]
            if (!existing || r.durationMinutes < existing.minutes) {
              reachInfo[r.stationId] = { originStationId: originId, minutes: r.durationMinutes }
            }
          })
        })
        // After initial reachInfo build, override originStationId with nearest green (walk) station
        if (greenStations.length) {
          const allGreenCoords = greenStations.map(s => ({ id: s.stationId, lat: s.position.coordinates[1], lng: s.position.coordinates[0], lines: s.lineCodes }))
          Array.from(union).forEach(purpleId => {
            const purpleStation = stations.find(s => s.stationId === purpleId)
            if (!purpleStation) return
            const purpleLines = new Set(purpleStation.lineCodes)
            // Prefer green stations sharing at least one line with the purple station
            const sharedLineCandidates = allGreenCoords.filter(g => g.lines.some(code => purpleLines.has(code)))
            // New behaviour: only keep purple stations that share at least one line with
            // at least one green (walk-reachable) station. If there is no same-line
            // green station, drop this purple station from the layered results.
            if (!sharedLineCandidates.length) {
              union.delete(purpleId)
              delete reachInfo[purpleId]
              return
            }
            const candidateSet = sharedLineCandidates
            const pLat = purpleStation.position.coordinates[1]
            const pLng = purpleStation.position.coordinates[0]
            let nearestId: string | null = null
            let nearestDist = Infinity
            candidateSet.forEach(g => {
              const d = calculateDistance([pLng, pLat], [g.lng, g.lat])
              if (d < nearestDist) {
                nearestDist = d
                nearestId = g.id
              }
            })
            if (nearestId && reachInfo[purpleId]) {
              reachInfo[purpleId].originStationId = nearestId
            }
          })
          // If using graph, recompute minutes for each purple with its nearest origin so minutes reflect that pair
          if (useGraph) {
            Array.from(union).forEach(purpleId => {
              const originId = reachInfo[purpleId]?.originStationId
              if (!originId) return
              const pairResults = calculateGraphTransitTimes(originId, stations, lines, newTime)
              const target = pairResults.find(r => r.stationId === purpleId)
              if (target) {
                reachInfo[purpleId].minutes = target.durationMinutes
              }
            })
          }
        }
        // Fallback: if no additional stations found, optionally widen origins or report zero
        if (union.size === 0) {
          setPurpleStationIds([])
          setPurpleReachInfo({})
          handleAnnounce(`No additional stations reachable within ${newTime} min tube time beyond walk set`)
        } else {
          const layered = Array.from(union)
          setPurpleStationIds(layered)
          setPurpleReachInfo(reachInfo)
          handleAnnounce(`Tube time ${newTime} min adds ${layered.length} stations reachable via tube from walk set`)
        }
        trackTimeFilterChange(newTime, selectedUniversityId || undefined)
      } catch (e) {
        console.error('Multi-source tube time error', e)
        handleAnnounce('Error calculating multi-source tube reachability')
      }
      return
    }

    // If in time mode: retain existing single-source campus-based logic
    setFilterMode('time')
    trackFilterModeChange('time')
    const universityFeature = universitiesDataset.features.find(f => f.properties.universityId === selectedUniversityId)
    if (!universityFeature) return
    const university = universityFeature.properties
    const campus = university.campuses.find(c => c.campusId === selectedCampusId)
    if (!campus) return
    handleAnnounce(`Calculating stations reachable via tube within ${newTime} minutes from ${campus.name}...`)
    try {
      const filter = await calculateTimeBasedFilter(campus.coordinates, newTime, stations, lines, 'TRANSIT')
      setTravelTimeResults(filter.travelTimes)
      setActiveLineCodes(filter.filteredLineCodes)
      setFilteredStationIds(filter.reachableStationIds)
      setPurpleStationIds([]) // Clear layered purple when switching modes
      if (filter.filteredLineCodes.length === 0) {
        handleAnnounce(`No stations reachable within ${newTime} minutes from ${campus.name}`)
      } else {
        handleAnnounce(`Found ${filter.reachableStationIds.length} stations reachable within ${newTime} min tube time, showing ${filter.filteredLineCodes.length} lines`)
      }
    } catch (error) {
      console.error('Tube time calculation error:', error)
      handleAnnounce('Error calculating tube times. Please try again.')
    }
  }, [filterMode, selectedUniversityId, selectedCampusId, filteredStationIds, universitiesDataset, stations, lines, handleAnnounce])

  // Push announcements into hidden live region in layout
  useEffect(() => {
    if (!liveMessage) return
    const region = document.getElementById('live-region')
    if (region) {
      region.textContent = liveMessage
    }
  }, [liveMessage])

  // Clear radius results when switching to time mode
  useEffect(() => {
    if (filterMode === 'time') {
      // Clear all filters to show full map with just university selected
      setActiveLineCodes([])
      setFilteredStationIds([])
      setTravelTimeResults([])
      setPurpleStationIds([])
      setPurpleReachInfo({})
      
      if (selectedUniversityId) {
        handleAnnounce('Tube time mode activated. Adjust the slider to filter stations.')
      }
    }
  }, [filterMode, selectedUniversityId, handleAnnounce])

  // Track line filter changes driven by university proximity or campus selection
  useEffect(() => {
    trackLineFilterChange(activeLineCodes)
  }, [activeLineCodes])

  // Ensure when university is deselected, we're in radius mode
  useEffect(() => {
    if (!selectedUniversityId) {
      setFilterMode('radius')
    }
  }, [selectedUniversityId])
  
  const [selectedStation, setSelectedStation] = useState<Station | null>(null)
  const { showNationalRail, hiddenLineCodes, handleNationalRailChange, focusStation, handleSearchSelect } =
    useNetworkControls({ lines, stations, setActiveLineCodes, setSelectedStation })

  // Previously required a selected green station; now enable tube time slider whenever
  // there is at least one walk-reachable (green) station while in walk mode.
  const canLayerTubeTime = useMemo(() => {
    return filterMode === 'radius' && filteredStationIds.length > 0 && !!selectedUniversityId
  }, [filterMode, filteredStationIds, selectedUniversityId])

  const lineLabels = useMemo(() => createLineLabelMap(lines), [lines])
  const propertySummariesByStationId = useMemo(() => {
    return propertyDataset.stations.reduce<Record<string, StationPropertyDataset['stations'][number]>>((acc, summary) => {
      acc[summary.stationId] = summary
      return acc
    }, {})
  }, [propertyDataset.stations])

  const radiusSliderValue = walkMinutes
  const radiusMinValue = MIN_WALK_MINUTES
  const radiusMaxValue = MAX_WALK_MINUTES
  const radiusStepValue = STEP_WALK_MINUTES

  // Current selected campus coordinates (lng, lat) or null
  const campusCoordinates = useMemo(() => {
    if (!selectedUniversityId || !selectedCampusId) return null
    const uniFeature = universitiesDataset.features.find(f => f.properties.universityId === selectedUniversityId)
    if (!uniFeature) return null
    const campus = uniFeature.properties.campuses.find(c => c.campusId === selectedCampusId)
    return campus ? campus.coordinates : null
  }, [selectedUniversityId, selectedCampusId, universitiesDataset.features])

  return (
    <div className="map-experience university-experience">
      <div className="map-experience__header-inline">
        <StationSearch stations={stations} lines={lines} onSelect={handleSearchSelect} />
      </div>
      <LineFilter
        lines={lines}
        activeLineCodes={activeLineCodes}
        onChange={handleFilterChange}
        stationCounts={stationCounts}
        onAnnounce={handleAnnounce}
        showNationalRail={showNationalRail}
        onNationalRailChange={handleNationalRailChange}
      />

      {/* Show university selection grid when no university is selected */}
      {!selectedUniversityId ? (
        <div style={{ padding: '0.5rem 0' }}>
          <div className={styles.selectorLanding}> 
            <UniversitySelector
              universities={universitiesDataset}
              selectedUniversityId={selectedUniversityId}
              onUniversitySelect={handleUniversityClick}
              inline={false}
            />
            <div className={styles.landingInstructions}>
              <p className={styles.instructionsIntro}>Tap a university to begin.</p>
              <p className={styles.landingInstructionLine}>Adjust the walk time first, then adjust the tube time.</p>
            </div>
          </div>
        </div>
      ) : (
        <div className={styles.universityInlineBar} aria-label="University selection and walk time">
          <div className={styles.inlineTopRow}>
            <div className={styles.iconsArea}>
              <UniversitySelector
                universities={universitiesDataset}
                selectedUniversityId={selectedUniversityId}
                onUniversitySelect={handleUniversityClick}
                inline
              />
            </div>
            <div className={styles.filterModeContainer}>
              <div
                className={`${styles.filterOption} ${filterMode === 'radius' ? styles.active : styles.inactive}`}
                onClick={() => selectedUniversityId && setFilterMode('radius')}
                role="radio"
                tabIndex={selectedUniversityId ? 0 : -1}
                aria-label="Walk time filter"
                aria-checked={filterMode === 'radius'}
                onKeyDown={(e) => {
                  if (selectedUniversityId && (e.key === 'Enter' || e.key === ' ')) {
                    e.preventDefault()
                    setFilterMode('radius')
                  }
                }}
              >
                <RadiusSlider
                  value={radiusSliderValue}
                  onChange={handleRadiusChange}
                  min={radiusMinValue}
                  max={radiusMaxValue}
                  step={radiusStepValue}
                  disabled={!selectedUniversityId || filterMode !== 'radius'}
                />
              </div>
              <div
                className={`${styles.filterOption} ${canLayerTubeTime ? styles.active : styles.inactive}`}
                role="group"
                aria-label="Tube time layering (adjust to show additional purple stations reachable via tube from all green stations)"
              >
                <TimeSlider
                  value={travelTimeMins}
                  onChange={handleTimeChange}
                  min={5}
                  max={60}
                  step={1}
                  disabled={!canLayerTubeTime}
                />
              </div>
            </div>
          </div>
        </div>
      )}

      <MapCanvas
        deferUntilIdle
        lines={lines}
        stations={stations}
        activeLineCodes={activeLineCodes}
        selectedStation={selectedStation}
        onStationSelect={setSelectedStation}
        lineLabels={lineLabels}
        hiddenLineCodes={hiddenLineCodes}
        focusStation={focusStation}
        universities={universitiesDataset}
        universityMode={true}
        selectedUniversityId={selectedUniversityId}
        onUniversityClick={handleUniversityClick}
  travelTimeResults={travelTimeResults}
        filterMode={filterMode}
        filteredStationIds={filteredStationIds}
  radiusMiles={straightLineRadiusFromMinutes(walkMinutes)}
    campusCoordinates={campusCoordinates || undefined}
        purpleStationIds={purpleStationIds}
        purpleReachInfo={purpleReachInfo}
        stationPropertySummaries={propertySummariesByStationId}
      />

      {showCampusSelector && campusSelectorUniversity && (
        <CampusSelector
          universityName={campusSelectorUniversity.displayName}
          campuses={campusSelectorUniversity.campuses}
          selectedCampusId={selectedCampusId}
          onSelect={handleCampusSelect}
          onCancel={handleCampusCancel}
          isOpen={showCampusSelector}
        />
      )}
      {/* Unified station popup now contains line info + tube time; card removed */}
    </div>
  )
}
