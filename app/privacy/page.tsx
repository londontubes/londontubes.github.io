import Link from 'next/link'
import type { Metadata } from 'next'

import styles from '../stations/Stations.module.css'

export const metadata: Metadata = {
  title: 'Privacy and cookies',
  description:
    'How London Tube Map uses cookies, analytics, advertising and affiliate links, and the choices you have.',
  alternates: { canonical: '/privacy/' },
}

export default function PrivacyPage() {
  return (
    <main className={styles.page}>
      <div className={styles.container}>
        <nav className={styles.breadcrumb} aria-label="Breadcrumb">
          <Link href="/">London Tube Map</Link> › Privacy and cookies
        </nav>
        <h1 className={styles.title}>Privacy and cookies</h1>
        <p className={styles.lead}>
          London Tube Map is free to use and does not ask you to create an account. This page explains what data is
          used when you visit, and the choices you have.
        </p>

        <section className={styles.section}>
          <h2>Advertising</h2>
          <p>
            The site is funded by adverts served by Google AdSense. Google and its advertising partners may use
            cookies and similar identifiers to show and measure ads, and to personalise them if you agree. Visitors in
            the UK, EEA and Switzerland are asked for consent before this happens, and can choose non-personalised
            ads instead.
          </p>
          <p>
            You can read how Google uses data at{' '}
            <a href="https://policies.google.com/technologies/partner-sites" rel="noopener" target="_blank">
              policies.google.com/technologies/partner-sites
            </a>{' '}
            and manage ad personalisation at{' '}
            <a href="https://adssettings.google.com" rel="noopener" target="_blank">adssettings.google.com</a>.
          </p>
        </section>

        <section className={styles.section}>
          <h2>Analytics</h2>
          <p>
            Google Analytics is used to understand which pages and features are useful, such as page views and clicks
            on map controls. This information is aggregated and is not used to identify you.
          </p>
        </section>

        <section className={styles.section}>
          <h2>Data kept in your browser</h2>
          <p>
            Stations you save to My stations, and your consent choice, are stored only in your own browser. They are
            not sent to us. Clearing your browser data for this site removes them.
          </p>
        </section>

        <section className={styles.section}>
          <h2>Live travel data</h2>
          <p>
            Live line status and departures are requested by your browser directly from Transport for London&apos;s
            open data service, so TfL receives the request in the same way as any website you visit. Map tiles are
            loaded from the map provider in the same way.
          </p>
        </section>

        <section className={styles.section}>
          <h2>Affiliate links</h2>
          <p>
            Some links to partners such as ticket, tour and accommodation sites are affiliate links. If you book after
            following one, we may earn a commission at no extra cost to you. Partner sites have their own privacy
            policies.
          </p>
        </section>

        <section className={styles.section}>
          <h2>Contacting us</h2>
          <p>
            If you send a message through the <Link href="/contact-us/">contact form</Link>, the details you enter are
            used only to read and reply to your message.
          </p>
        </section>
      </div>
    </main>
  )
}
