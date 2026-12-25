'use client'

import { useEffect, useRef } from 'react'

declare global {
  interface Window {
    adsbygoogle?: unknown[]
  }
}

const LAZY_MARGIN_PX = 400

function isNearViewport(node: HTMLElement) {
  const rect = node.getBoundingClientRect()
  return rect.top <= window.innerHeight + LAZY_MARGIN_PX && rect.bottom >= -LAZY_MARGIN_PX
}

interface AdUnitProps {
  style?: React.CSSProperties
  slot?: string
  /** Use 'in-article' for ads embedded inside editorial content.
   *  Sets data-ad-layout="in-article" and data-ad-format="fluid",
   *  which unlocks higher-paying in-article creatives from AdSense. */
  layout?: 'in-article'
}

export default function AdUnit({ style, slot = '4220798337', layout }: AdUnitProps) {
  const isInArticle = layout === 'in-article'
  const ref = useRef<HTMLModElement>(null)
  const pushed = useRef(false)

  useEffect(() => {
    const node = ref.current

    if (!node || pushed.current) {
      return
    }

    let cancelled = false
    let observer: IntersectionObserver | null = null

    // adsbygoogle is a command queue: pushing before the library has loaded is
    // the documented pattern, and the library drains the queue when it arrives.
    // Do not wait for the script or test Array.isArray() here. Once loaded, the
    // library replaces the array with a plain object, so that check never passes
    // and the slot is never requested.
    const pushAd = () => {
      if (cancelled || pushed.current || !node.isConnected) {
        return
      }

      try {
        window.adsbygoogle = window.adsbygoogle || []
        window.adsbygoogle.push({})
        pushed.current = true
      } catch {
        // AdSense is optional; fail silently when it cannot be loaded.
      }
    }

    // Request the slot only as it approaches the viewport, so below-the-fold
    // units are not counted as unviewed impressions (which drags down Active
    // View and the bids the site attracts).
    // IntersectionObserver does the work in normal browsing; the scroll check
    // is a backstop for embedded and background views where it never fires.
    const onScroll = () => {
      if (isNearViewport(node)) {
        stopWatching()
        pushAd()
      }
    }
    const stopWatching = () => {
      observer?.disconnect()
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', onScroll)
    }

    if (isNearViewport(node)) {
      pushAd()
    } else {
      if ('IntersectionObserver' in window) {
        observer = new IntersectionObserver(
          (entries) => {
            if (entries.some((entry) => entry.isIntersecting)) {
              stopWatching()
              pushAd()
            }
          },
          { rootMargin: `${LAZY_MARGIN_PX}px 0px` },
        )
        observer.observe(node)
      }
      window.addEventListener('scroll', onScroll, { passive: true })
      window.addEventListener('resize', onScroll, { passive: true })
    }

    return () => {
      cancelled = true
      stopWatching()
    }
  }, [])

  return (
    <ins
      ref={ref}
      className="adsbygoogle"
      style={{ display: 'block', ...(isInArticle ? {} : { minHeight: '120px' }), ...style }}
      data-ad-client="ca-pub-2691145261785175"
      data-ad-slot={slot}
      data-ad-format={isInArticle ? 'fluid' : 'auto'}
      {...(isInArticle
        ? { 'data-ad-layout': 'in-article' }
        : { 'data-full-width-responsive': 'true' })}
    />
  )
}
