import type { MetadataRoute } from 'next'

// Lets visitors add the site to their phone's home screen, opening straight
// to the map like an app.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'London Tube Map',
    short_name: 'Tube Map',
    description: 'Interactive London Tube map with live line status and station departures.',
    start_url: '/',
    display: 'standalone',
    background_color: '#09090b',
    theme_color: '#09090b',
    icons: [{ src: '/images/app-icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' }],
    shortcuts: [
      { name: 'Live line status', url: '/status/' },
      { name: 'Stations', url: '/stations/' },
    ],
  }
}
