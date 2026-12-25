/**
 * NavigationTabs Component
 * 
 * Provides horizontal tab navigation between the main map experiences and content pages.
 * Uses Next.js Link for client-side routing.
 * 
 * Feature: 002-university-transit-filter
 */

'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import styles from './NavigationTabs.module.css'

export interface NavigationTabsProps {
  /** Optional CSS class for custom styling */
  className?: string
}

export function NavigationTabs({ className }: NavigationTabsProps) {
  const pathname = usePathname()

  const isLinesActive = pathname === '/'
  const isPropertyActive = pathname?.startsWith('/property') ?? false
  const isStatusActive = pathname?.startsWith('/status') ?? false
  const isBusActive = pathname?.startsWith('/bus') ?? false
  const isUniversitiesActive = pathname?.startsWith('/universities') ?? false
  const isBlogActive = pathname?.startsWith('/blog') ?? false
  const isStationsActive = pathname?.startsWith('/stations') ?? false
  const isLinesPageActive = pathname?.startsWith('/lines') ?? false
  const isFeedbackActive = pathname?.startsWith('/contact-us') ?? false

  return (
    <nav className={`${styles.navigationTabs} ${className || ''}`} aria-label="Main navigation">
      <ul className={styles.tabList}>
        <li className={styles.tabItem}>
          <Link
            href="/"
            className={`${styles.tab} ${isLinesActive ? styles.active : ''}`}
            aria-current={isLinesActive ? 'page' : undefined}
          >
            Tube Map
          </Link>
        </li>
        <li className={styles.tabItem}>
          <Link
            href="/status/"
            className={`${styles.tab} ${isStatusActive ? styles.active : ''}`}
            aria-current={isStatusActive ? 'page' : undefined}
          >
            Live Status
          </Link>
        </li>
        <li className={styles.tabItem}>
          <Link
            href="/property/"
            className={`${styles.tab} ${isPropertyActive ? styles.active : ''}`}
            aria-current={isPropertyActive ? 'page' : undefined}
          >
            Property
          </Link>
        </li>
        <li className={styles.tabItem}>
          <Link
            href="/universities/"
            className={`${styles.tab} ${isUniversitiesActive ? styles.active : ''}`}
            aria-current={isUniversitiesActive ? 'page' : undefined}
          >
            Universities
          </Link>
        </li>
        <li className={styles.tabItem}>
          <Link
            href="/bus/"
            className={`${styles.tab} ${isBusActive ? styles.active : ''}`}
            aria-current={isBusActive ? 'page' : undefined}
          >
            Bus
          </Link>
        </li>
        <li className={styles.blogItem}>
          <Link
            href="/stations/"
            className={`${styles.tab} ${isStationsActive ? styles.active : ''}`}
            aria-current={isStationsActive ? 'page' : undefined}
          >
            Stations
          </Link>
        </li>
        <li className={styles.tabItem}>
          <Link
            href="/lines/"
            className={`${styles.tab} ${isLinesPageActive ? styles.active : ''}`}
            aria-current={isLinesPageActive ? 'page' : undefined}
          >
            Lines
          </Link>
        </li>
        <li className={styles.tabItem}>
          <Link
            href="/blog/"
            className={`${styles.tab} ${isBlogActive ? styles.active : ''}`}
            aria-current={isBlogActive ? 'page' : undefined}
          >
            Blog
          </Link>
        </li>
        <li className={styles.feedbackItem}>
          <Link
            href="/contact-us/"
            className={`${styles.feedbackButton} ${isFeedbackActive ? styles.feedbackButtonActive : ''}`}
          >
            Feedback
          </Link>
        </li>
      </ul>
    </nav>
  )
}
