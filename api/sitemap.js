const SITE_URL = 'https://one-medical-site.vercel.app';

async function readPublicRows(table, query) {
  const url = process.env.VITE_SUPABASE_URL;
  const key = process.env.VITE_SUPABASE_ANON_KEY;
  if (!url || !key) throw new Error('Supabase public environment is not configured');
  const response = await fetch(`${url}/rest/v1/${table}?${query}`, {
    headers: { apikey: key, Authorization: `Bearer ${key}` },
  });
  if (!response.ok) throw new Error(`Supabase ${table} request failed: ${response.status}`);
  return response.json();
}

export default async function handler(_request, response) {
  try {
    const [categories, products] = await Promise.all([
      readPublicRows('categories', 'select=id,updated_at&is_active=eq.true&order=sort_order.asc'),
      readPublicRows('products', 'select=id,updated_at&is_active=eq.true&order=updated_at.desc'),
    ]);
    const entries = [
      { url: SITE_URL, priority: '1.0' },
      ...categories.map((row) => ({
        url: `${SITE_URL}/category/${row.id}`,
        lastmod: row.updated_at,
        priority: '0.8',
      })),
      ...products.map((row) => ({
        url: `${SITE_URL}/product/${row.id}`,
        lastmod: row.updated_at,
        priority: '0.7',
      })),
    ];
    const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${entries.map((entry) => `  <url>\n    <loc>${entry.url}</loc>${entry.lastmod ? `\n    <lastmod>${new Date(entry.lastmod).toISOString()}</lastmod>` : ''}\n    <priority>${entry.priority}</priority>\n  </url>`).join('\n')}\n</urlset>`;
    response.setHeader('Content-Type', 'application/xml; charset=utf-8');
    response.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=600');
    response.status(200).send(xml);
  } catch (error) {
    console.error('Sitemap generation failed:', error);
    response.status(502).send('Unable to generate sitemap');
  }
}
