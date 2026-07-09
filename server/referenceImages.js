const CACHE_TTL_MS = Number(process.env.REFERENCE_IMAGE_CACHE_TTL_MS || 12 * 60 * 60 * 1000);
const PROVIDER_TIMEOUT_MS = Number(process.env.REFERENCE_IMAGE_PROVIDER_TIMEOUT_MS || 4500);
const WIKIMEDIA_ENABLED = process.env.REFERENCE_IMAGE_WIKIMEDIA_ENABLED !== 'false';
const WIKIPEDIA_ENABLED = process.env.REFERENCE_IMAGE_WIKIPEDIA_ENABLED !== 'false';
const MAX_LIMIT = 6;

const referenceCache = new Map();

function normalizeText(value = '') {
  return `${value}`.replace(/\s+/g, ' ').trim();
}

function isUsefulQuery(value = '') {
  const query = normalizeText(value);
  if (!query) return false;
  return !/^(待补充|未知|其他|待确认自然观察)$/i.test(query);
}

function stripHtml(value = '') {
  return normalizeText(`${value}`.replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' '));
}

function cleanChineseNatureName(value = '') {
  return normalizeText(value)
    .replace(/待确认/g, '')
    .replace(/某种|某只|一种|可能的/g, '')
    .replace(/（.*?）|\(.*?\)/g, '')
    .replace(/幼虫|成虫|若虫|卵|蛹/g, '')
    .replace(/自然观察/g, '')
    .trim();
}

function cleanLatinName(value = '') {
  return normalizeText(value)
    .replace(/\b(larva|larvae|nymph|adult|juvenile|egg|pupa|caterpillar)\b/gi, '')
    .replace(/\s+(sp\.|spp\.)$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function createQueries({ name = '', latin = '' }) {
  const queries = [];
  const addQuery = (value) => {
    const query = normalizeText(value);
    if (isUsefulQuery(query) && !queries.includes(query)) queries.push(query);
  };

  addQuery(latin);
  addQuery(cleanLatinName(latin));
  addQuery(name);
  addQuery(cleanChineseNatureName(name));

  const latinBase = cleanLatinName(latin).split(' ').slice(0, 2).join(' ');
  if (latinBase !== latin) addQuery(latinBase);

  return queries.slice(0, 5);
}

function createCacheKey(params) {
  return JSON.stringify({
    name: normalizeText(params.name),
    latin: normalizeText(params.latin),
    limit: Math.min(MAX_LIMIT, Math.max(1, Number(params.limit) || 3)),
  });
}

async function fetchJson(url, timeoutMs = PROVIDER_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        'User-Agent': 'WanwuYouling/0.1 (+reference-images)',
      },
    });

    if (!response.ok) {
      const error = new Error(`HTTP ${response.status}`);
      error.statusCode = response.status;
      throw error;
    }

    return response.json();
  } finally {
    clearTimeout(timer);
  }
}

function dedupeImages(images) {
  const seen = new Set();
  return images.filter((image) => {
    const key = image.imageUrl || image.thumbnailUrl || image.pageUrl;
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function normalizeInaturalistPhotoUrl(url = '') {
  if (!url) return '';
  return url.replace('/square.', '/medium.').replace('/small.', '/medium.');
}

async function searchInaturalist(query, limit) {
  const url = new URL('https://api.inaturalist.org/v1/taxa');
  url.searchParams.set('q', query);
  url.searchParams.set('per_page', String(Math.min(limit, 4)));
  url.searchParams.set('locale', 'zh-CN');
  url.searchParams.set('order', 'desc');
  url.searchParams.set('order_by', 'observations_count');

  const data = await fetchJson(url);
  return (data.results || [])
    .map((taxon) => {
      const photo = taxon.default_photo || {};
      const thumbnailUrl = normalizeInaturalistPhotoUrl(photo.medium_url || photo.square_url || photo.url || '');
      if (!thumbnailUrl) return null;

      return {
        source: 'iNaturalist',
        title: taxon.preferred_common_name || taxon.name || query,
        latin: taxon.name || '',
        thumbnailUrl,
        imageUrl: photo.original_url || thumbnailUrl,
        pageUrl: taxon.uri || `https://www.inaturalist.org/taxa/${taxon.id}`,
        author: normalizeText(photo.attribution || ''),
        license: normalizeText(photo.license_code || ''),
        query,
      };
    })
    .filter(Boolean);
}

async function searchGbif(query, limit) {
  const url = new URL('https://api.gbif.org/v1/occurrence/search');
  url.searchParams.set(/[a-z]+ [a-z-]+/i.test(query) ? 'scientificName' : 'q', query);
  url.searchParams.set('media_type', 'StillImage');
  url.searchParams.set('limit', String(Math.min(20, Math.max(limit * 5, 8))));

  const data = await fetchJson(url);
  const images = [];

  for (const item of data.results || []) {
    for (const media of item.media || []) {
      const imageUrl = media.identifier || media.references || '';
      if (!imageUrl || !/^https?:\/\//i.test(imageUrl)) continue;
      images.push({
        source: 'GBIF',
        title: item.vernacularName || item.acceptedScientificName || item.scientificName || query,
        latin: item.acceptedScientificName || item.scientificName || '',
        thumbnailUrl: imageUrl,
        imageUrl,
        pageUrl: item.key ? `https://www.gbif.org/occurrence/${item.key}` : 'https://www.gbif.org/',
        author: normalizeText(media.creator || media.rightsHolder || item.recordedBy || ''),
        license: normalizeText(media.license || item.license || ''),
        query,
      });
      if (images.length >= limit) return images;
    }
  }

  return images;
}

async function searchWikimedia(query, limit) {
  const url = new URL('https://commons.wikimedia.org/w/api.php');
  url.searchParams.set('action', 'query');
  url.searchParams.set('format', 'json');
  url.searchParams.set('origin', '*');
  url.searchParams.set('generator', 'search');
  url.searchParams.set('gsrnamespace', '6');
  url.searchParams.set('gsrsearch', query);
  url.searchParams.set('gsrlimit', String(Math.min(limit * 3, 10)));
  url.searchParams.set('prop', 'imageinfo');
  url.searchParams.set('iiprop', 'url|mime|extmetadata');
  url.searchParams.set('iiurlwidth', '360');

  const data = await fetchJson(url);
  const pages = Object.values(data.query?.pages || {});
  return pages
    .map((page) => {
      const info = page.imageinfo?.[0];
      const meta = info?.extmetadata || {};
      const mime = info?.mime || '';
      if (!info || !mime.startsWith('image/') || mime.includes('svg')) return null;

      return {
        source: 'Wikimedia Commons',
        title: normalizeText(page.title?.replace(/^File:/, '') || query),
        latin: '',
        thumbnailUrl: info.thumburl || info.url,
        imageUrl: info.url,
        pageUrl: info.descriptionurl || `https://commons.wikimedia.org/wiki/${encodeURIComponent(page.title || '')}`,
        author: stripHtml(meta.Artist?.value || meta.Credit?.value || ''),
        license: stripHtml(meta.LicenseShortName?.value || meta.UsageTerms?.value || ''),
        licenseUrl: meta.LicenseUrl?.value || '',
        query,
      };
    })
    .filter(Boolean)
    .slice(0, limit);
}

async function searchWikipedia(query, limit, lang = 'en') {
  const url = new URL(`https://${lang}.wikipedia.org/w/api.php`);
  url.searchParams.set('action', 'query');
  url.searchParams.set('format', 'json');
  url.searchParams.set('origin', '*');
  url.searchParams.set('generator', 'search');
  url.searchParams.set('gsrsearch', query);
  url.searchParams.set('gsrlimit', String(Math.min(limit * 2, 8)));
  url.searchParams.set('prop', 'pageimages|extracts');
  url.searchParams.set('piprop', 'thumbnail|original');
  url.searchParams.set('pithumbsize', '420');
  url.searchParams.set('exintro', '1');
  url.searchParams.set('explaintext', '1');
  url.searchParams.set('exsentences', '2');

  const data = await fetchJson(url);
  const pages = Object.values(data.query?.pages || {});
  return pages
    .map((page) => {
      const thumbnailUrl = page.thumbnail?.source || page.original?.source || '';
      if (!thumbnailUrl || !/^https?:\/\//i.test(thumbnailUrl)) return null;

      const title = normalizeText(page.title || query);
      return {
        source: lang === 'zh' ? '维基百科' : 'Wikipedia',
        title,
        latin: '',
        thumbnailUrl,
        imageUrl: page.original?.source || thumbnailUrl,
        pageUrl: `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(title.replace(/\s+/g, '_'))}`,
        author: '',
        license: '百科缩略图',
        summary: normalizeText(page.extract || '').slice(0, 160),
        query,
      };
    })
    .filter(Boolean)
    .slice(0, limit);
}

async function searchProvider(providerName, searchFn, queries, limit) {
  const startedAt = Date.now();

  try {
    for (const query of queries) {
      const images = await searchFn(query, limit);
      if (images.length) {
        return {
          provider: providerName,
          ok: true,
          ms: Date.now() - startedAt,
          count: images.length,
          images,
        };
      }
    }

    return { provider: providerName, ok: true, ms: Date.now() - startedAt, count: 0, images: [] };
  } catch (error) {
    return {
      provider: providerName,
      ok: false,
      ms: Date.now() - startedAt,
      count: 0,
      error: error.name === 'AbortError' ? '请求超时' : error.message,
      images: [],
    };
  }
}

export async function findReferenceImages(params = {}) {
  const limit = Math.min(MAX_LIMIT, Math.max(1, Number(params.limit) || 3));
  const queries = createQueries(params);
  const cacheKey = createCacheKey({ ...params, limit });
  const cached = referenceCache.get(cacheKey);

  if (cached && Date.now() - cached.createdAt < CACHE_TTL_MS) {
    return { ...cached.payload, cached: true };
  }

  if (!queries.length) {
    return { images: [], providers: [], cached: false };
  }

  const fastResult = await searchProvider('iNaturalist', searchInaturalist, queries, limit);
  if (fastResult.images.length >= limit) {
    const payload = {
      images: dedupeImages(fastResult.images).slice(0, limit),
      providers: [{ provider: fastResult.provider, ok: fastResult.ok, ms: fastResult.ms, count: fastResult.count, error: fastResult.error }],
      cached: false,
    };
    referenceCache.set(cacheKey, { createdAt: Date.now(), payload });
    return payload;
  }

  const providerTasks = [
    searchProvider('GBIF', searchGbif, queries, limit),
  ];

  if (WIKIMEDIA_ENABLED) {
    providerTasks.push(searchProvider('Wikimedia Commons', searchWikimedia, queries, limit));
  }

  if (WIKIPEDIA_ENABLED) {
    providerTasks.push(
      searchProvider('Wikipedia', (query, currentLimit) => searchWikipedia(query, currentLimit, 'en'), queries, limit),
      searchProvider('维基百科', (query, currentLimit) => searchWikipedia(query, currentLimit, 'zh'), queries, limit)
    );
  }

  const providerResults = await Promise.all(providerTasks);

  const allResults = [fastResult, ...providerResults];
  const images = dedupeImages(allResults.flatMap((result) => result.images)).slice(0, limit);
  const payload = {
    images,
    providers: allResults.map(({ provider, ok, ms, count, error }) => ({ provider, ok, ms, count, error })),
    cached: false,
  };

  referenceCache.set(cacheKey, { createdAt: Date.now(), payload });
  return payload;
}
