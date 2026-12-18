import { MetadataRoute } from 'next';

export default function sitemap(): MetadataRoute.Sitemap {
  const baseUrl = process.env.NEXT_PUBLIC_APP_URL || 'https://www.masdika.id';

  // Public routes to be indexed by Google
  const routes = [
    { path: '', priority: 1.0, changeFrequency: 'daily' },
    { path: '/login', priority: 0.9, changeFrequency: 'monthly' },
    { path: '/register', priority: 0.9, changeFrequency: 'monthly' },
    { path: '/vps', priority: 0.95, changeFrequency: 'daily' },
    { path: '/nat-vps', priority: 0.95, changeFrequency: 'daily' },
    { path: '/app-platform', priority: 0.95, changeFrequency: 'daily' },
    { path: '/managed-db', priority: 0.95, changeFrequency: 'daily' },
    { path: '/managed-apps', priority: 0.95, changeFrequency: 'daily' },
    { path: '/app-catalog', priority: 0.95, changeFrequency: 'daily' },
    { path: '/whatsapp-otp', priority: 0.95, changeFrequency: 'daily' },
    { path: '/status', priority: 0.85, changeFrequency: 'hourly' },
    { path: '/lg', priority: 0.8, changeFrequency: 'weekly' },
    { path: '/mirror', priority: 0.85, changeFrequency: 'daily' },
    { path: '/dns', priority: 0.85, changeFrequency: 'daily' },
    { path: '/email', priority: 0.95, changeFrequency: 'daily' },
    { path: '/ai-gateway', priority: 0.95, changeFrequency: 'daily' },
    { path: '/services', priority: 0.8, changeFrequency: 'weekly' },
    { path: '/blog', priority: 0.8, changeFrequency: 'daily' },
    { path: '/events', priority: 0.75, changeFrequency: 'weekly' },
    { path: '/vacancies', priority: 0.75, changeFrequency: 'weekly' },
    { path: '/opportunities', priority: 0.75, changeFrequency: 'weekly' },
    { path: '/about', priority: 0.7, changeFrequency: 'monthly' },
    { path: '/portfolio', priority: 0.7, changeFrequency: 'weekly' },
    { path: '/community', priority: 0.6, changeFrequency: 'weekly' },
    { path: '/contact', priority: 0.7, changeFrequency: 'monthly' },
    { path: '/object-storage', priority: 0.85, changeFrequency: 'weekly' },
    { path: '/file-cdn', priority: 0.6, changeFrequency: 'monthly' },
    { path: '/series', priority: 0.6, changeFrequency: 'weekly' },
    { path: '/skills', priority: 0.6, changeFrequency: 'monthly' },
    { path: '/resume', priority: 0.6, changeFrequency: 'monthly' },
    { path: '/sla', priority: 0.7, changeFrequency: 'monthly' },
    { path: '/terms', priority: 0.5, changeFrequency: 'yearly' },
    { path: '/privacy', priority: 0.5, changeFrequency: 'yearly' },
  ].map((item) => ({
    url: `${baseUrl}${item.path}`,
    lastModified: new Date().toISOString(),
    changeFrequency: item.changeFrequency as any,
    priority: item.priority,
  }));

  return [...routes];
}
