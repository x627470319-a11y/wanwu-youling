import { speciesCatalog } from './data';

const imageFileNamePattern = /\.(jpe?g|png|webp|gif|heic|heif)$/i;
const maxUploadDataUrlLength = 5.4 * 1024 * 1024;

export function isLikelyImageFile(file) {
  if (!file) return false;
  if (file.type?.startsWith('image/')) return true;
  return imageFileNamePattern.test(file.name || '');
}

function getDefaultApiEndpoint(name) {
  const base = import.meta.env.BASE_URL || '/';
  const normalizedBase = base.endsWith('/') ? base : `${base}/`;
  return `${normalizedBase}api/${name}`;
}

function getHealthEndpoint(endpoint) {
  if (!endpoint) return '';

  try {
    const url = new URL(endpoint, window.location.origin);
    url.pathname = url.pathname.replace(/\/identify\/?$/, '/health');
    return url.origin === window.location.origin ? `${url.pathname}${url.search}` : url.href;
  } catch {
    return getDefaultApiEndpoint('health');
  }
}

async function shouldUseAiEndpoint(endpoint) {
  if (!endpoint) return false;

  try {
    const response = await fetch(getHealthEndpoint(endpoint));
    if (!response.ok) return true;
    const status = await response.json();
    return status.baiduConfigured !== false;
  } catch {
    return true;
  }
}

function pickMockSpecies(seedText = '') {
  const normalized = seedText.toLowerCase();
  const directMatch = speciesCatalog.find((species) => {
    const source = `${species.name} ${species.latin} ${species.category}`.toLowerCase();
    return normalized && source.includes(normalized);
  });

  if (directMatch) return directMatch;

  const index = Math.floor(Math.random() * speciesCatalog.length);
  return speciesCatalog[index];
}

export async function identifyObservation({ imageDataUrl, fileName, scene, identifyTarget }) {
  const endpoint = import.meta.env.VITE_AI_ENDPOINT || getDefaultApiEndpoint('identify');
  const canUseEndpoint = await shouldUseAiEndpoint(endpoint);
  let fallbackNotice = canUseEndpoint
    ? '云端识别暂时不可用，先显示一条演示结果。'
    : '未配置云端识别，当前使用演示结果。';

  if (canUseEndpoint && imageDataUrl) {
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          imageDataUrl,
          fileName: fileName || 'observation.jpg',
          scene: scene || 'nearby',
          identifyTarget: identifyTarget || 'auto',
        }),
      });

      if (!response.ok) {
        const errorPayload = await response.json().catch(() => ({}));
        const error = new Error(errorPayload.message || `AI endpoint returned ${response.status}`);
        error.code = errorPayload.error;
        error.status = response.status;
        error.quota = errorPayload.quota;
        throw error;
      }
      return response.json();
    } catch (error) {
      if (['AUTH_REQUIRED', 'QUOTA_EXCEEDED', 'USER_DISABLED'].includes(error?.code)) throw error;
      console.warn('AI endpoint failed, using mock result', error);
      fallbackNotice = error?.message
        ? `云端识别暂时不可用：${error.message}。先显示一条演示结果。`
        : fallbackNotice;
    }
  }

  await new Promise((resolve) => setTimeout(resolve, 900));
  const species = pickMockSpecies(fileName);

  return {
    source: canUseEndpoint ? 'fallback-mock' : 'local-demo',
    notice: fallbackNotice,
    speciesId: species.id,
    speciesName: species.name,
    latin: species.latin,
    category: species.category,
    group: species.group,
    confidence: species.confidence,
    safety: species.safety,
    intro: species.intro,
    fact: species.fact,
    hint: species.hint,
    candidates: [
      { name: species.name, confidence: species.confidence },
      { name: species.group, confidence: Math.max(42, species.confidence - 18) },
      { name: species.category, confidence: Math.max(24, species.confidence - 34) },
    ],
  };
}

export async function fetchReferenceImages({ name, latin, limit = 3 }) {
  const endpoint = getDefaultApiEndpoint('reference-images');
  const url = new URL(endpoint, window.location.origin);
  if (name) url.searchParams.set('name', name);
  if (latin) url.searchParams.set('latin', latin);
  url.searchParams.set('limit', String(limit));

  const response = await fetch(`${url.pathname}${url.search}`, {
    headers: { Accept: 'application/json' },
  });

  if (!response.ok) {
    const errorPayload = await response.json().catch(() => ({}));
    throw new Error(errorPayload.message || '参考图加载失败');
  }

  return response.json();
}

function drawImageToDataUrl(image, maxEdge, quality) {
  const scale = Math.min(1, maxEdge / Math.max(image.width, image.height));
  const width = Math.max(1, Math.round(image.width * scale));
  const height = Math.max(1, Math.round(image.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(image, 0, 0, width, height);
  return canvas.toDataURL('image/jpeg', quality);
}

export async function compressImage(file, maxEdge = 1280, quality = 0.78) {
  const dataUrl = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });

  const image = await new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = dataUrl;
  });

  let edge = maxEdge;
  let nextQuality = quality;
  let output = drawImageToDataUrl(image, edge, nextQuality);

  while (output.length > maxUploadDataUrlLength && edge > 720) {
    edge = Math.round(edge * 0.86);
    nextQuality = Math.max(0.62, nextQuality - 0.06);
    output = drawImageToDataUrl(image, edge, nextQuality);
  }

  return output;
}
