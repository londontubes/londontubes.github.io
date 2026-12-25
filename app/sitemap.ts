import { MetadataRoute } from 'next'
import { blogQuestions } from '@/app/blog/content'
import { revenueLandingPages } from '@/app/data/revenuePages'
import { getAllLines, getAllStationSlugs } from '@/app/lib/seo/stationPages'

export default function sitemap(): MetadataRoute.Sitemap {
  const baseUrl = 'https://londontubes.co.uk'
  const lastModified = new Date('2026-11-07T00:00:00.000Z')
  
  return [
    {
      url: `${baseUrl}/`,
      lastModified,
      changeFrequency: 'weekly',
      priority: 1,
    },
    {
      url: `${baseUrl}/status/`,
      lastModified,
      changeFrequency: 'always',
      priority: 0.95,
    },
    {
      url: `${baseUrl}/privacy/`,
      lastModified,
      changeFrequency: 'yearly',
      priority: 0.2,
    },
    {
      url: `${baseUrl}/universities/`,
      lastModified,
      changeFrequency: 'weekly',
      priority: 0.9,
    },
    {
      url: `${baseUrl}/property/`,
      lastModified,
      changeFrequency: 'weekly',
      priority: 0.88,
    },
    {
      url: `${baseUrl}/bus/`,
      lastModified,
      changeFrequency: 'weekly',
      priority: 0.85,
    },
    {
      url: `${baseUrl}/blog/`,
      lastModified,
      changeFrequency: 'weekly',
      priority: 0.8,
    },
    {
      url: `${baseUrl}/student-accommodation/`,
      lastModified,
      changeFrequency: 'weekly',
      priority: 0.84,
    },
    {
      url: `${baseUrl}/stations/`,
      lastModified,
      changeFrequency: 'weekly',
      priority: 0.9,
    },
    {
      url: `${baseUrl}/lines/`,
      lastModified,
      changeFrequency: 'weekly',
      priority: 0.9,
    },
    {
      url: `${baseUrl}/contact-us/`,
      lastModified,
      changeFrequency: 'yearly',
      priority: 0.3,
    },
    ...blogQuestions.map((entry) => ({
      url: `${baseUrl}/blog/${entry.slug}/`,
      lastModified,
      changeFrequency: 'monthly' as const,
      priority: 0.7,
    })),
    ...getAllLines().map((line) => ({
      url: `${baseUrl}/lines/${line.lineCode}/`,
      lastModified,
      changeFrequency: 'monthly' as const,
      priority: 0.8,
    })),
    ...getAllStationSlugs().map((slug) => ({
      url: `${baseUrl}/stations/${slug}/`,
      lastModified,
      changeFrequency: 'monthly' as const,
      priority: 0.7,
    })),
    ...revenueLandingPages.map((page) => ({
      url: `${baseUrl}/student-accommodation/${page.slug}/`,
      lastModified,
      changeFrequency: 'weekly' as const,
      priority: 0.76,
    })),
  ]
}
