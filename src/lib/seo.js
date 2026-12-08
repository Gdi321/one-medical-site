// Search metadata and structured data setup for the public site.
export function applySearchMetadata() {
  const routeParts = window.location.pathname.split('/').filter(Boolean);
  if (routeParts.length === 2 && ['product', 'category'].includes(routeParts[0])) {
    document
      .querySelector('[data-route-menu]')
      ?.addEventListener('click', () =>
        document.querySelector('.main-nav')?.classList.toggle('nav-open'),
      );
    return;
  }
  const siteUrl = new URL('/', window.location.origin).href;
  const canonical = document.querySelector('link[rel="canonical"]');
  const openGraphUrl = document.querySelector('meta[property="og:url"]');
  const openGraphImage = document.querySelector('meta[property="og:image"]');
  if (canonical) canonical.href = siteUrl;
  if (openGraphUrl) openGraphUrl.content = siteUrl;
  if (openGraphImage)
    openGraphImage.content = new URL('/images/one-medical-social.webp', siteUrl).href;

  const structuredData = document.createElement('script');
  structuredData.type = 'application/ld+json';
  structuredData.textContent = JSON.stringify({
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Organization',
        '@id': `${siteUrl}#organization`,
        name: 'One Medical',
        alternateName: 'وان ميديكال',
        description:
          'متجر إلكتروني لعرض منتجات ومستلزمات الصيدليات والعناية والتجميل، بإدارة دكتور هشام الشطوري.',
        employee: { '@type': 'Person', name: 'دكتور هشام الشطوري', jobTitle: 'مدير One Medical' },
        knowsAbout: ['منتجات الصيدليات', 'منتجات العناية بالبشرة والشعر', 'مستحضرات التجميل'],

        url: siteUrl,
        logo: new URL('/images/one-medical-logo.jpg', siteUrl).href,
      },
      {
        '@type': 'WebSite',
        '@id': `${siteUrl}#website`,
        url: siteUrl,
        name: 'One Medical',
        alternateName: 'وان ميديكال',
        inLanguage: 'ar-EG',
        publisher: { '@id': `${siteUrl}#organization` },
      },
    ],
  });
  document.head.append(structuredData);
}
