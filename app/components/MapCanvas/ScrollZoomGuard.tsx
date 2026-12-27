'use client'

import { useEffect } from 'react'
import { useMap } from 'react-leaflet'

const HINT_CLASS = 'map-scroll-hint-visible'
const HINT_MS = 1500

/**
 * Stops the map swallowing the page scroll. A plain mouse wheel scrolls the
 * page and briefly shows a hint; Ctrl/⌘ + wheel (which is also what a trackpad
 * pinch sends) zooms the map. Must be rendered inside a MapContainer.
 */
export default function ScrollZoomGuard() {
  const map = useMap()

  useEffect(() => {
    const container = map.getContainer()
    const isApple = /Mac|iPhone|iPad/.test(navigator.platform)
    container.dataset.scrollHint = `Use ${isApple ? '⌘' : 'Ctrl'} + scroll to zoom the map`
    map.scrollWheelZoom.disable()

    let timer: number | undefined
    const onWheel = (event: WheelEvent) => {
      if (event.ctrlKey || event.metaKey) {
        // Keep the browser from zooming the whole page instead of the map.
        event.preventDefault()
        map.scrollWheelZoom.enable()
        container.classList.remove(HINT_CLASS)
        return
      }
      map.scrollWheelZoom.disable()
      container.classList.add(HINT_CLASS)
      window.clearTimeout(timer)
      timer = window.setTimeout(() => container.classList.remove(HINT_CLASS), HINT_MS)
    }

    container.addEventListener('wheel', onWheel, { capture: true, passive: false })
    return () => {
      window.clearTimeout(timer)
      container.removeEventListener('wheel', onWheel, { capture: true })
      container.classList.remove(HINT_CLASS)
      delete container.dataset.scrollHint
    }
  }, [map])

  return null
}
