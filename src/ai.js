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

export async function identifyObservation({ imageDataUrl, fileName, scene, identifyTarget }) {
  const endpoint = import.meta.env.VITE_AI_ENDPOINT || getDefaultApiEndpoint('identify');
  const canUseEndpoint = await shouldUseAiEndpoint(endpoint);
  if (!imageDataUrl) {
    const error = new Error('请先拍照或从相册选择照片。');
    error.code = 'IMAGE_REQUIRED';
    throw error;
  }

  if (!canUseEndpoint) {
    const error = new Error('云端识别服务暂时无法连接，请稍后再试。');
    error.code = 'AI_UNAVAILABLE';
    throw error;
  }

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      imageDataUrl,
      fileName: fileName || 'observation.jpg',
      scene: scene || '',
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

export async function compressImage(file, maxEdge = 2048, quality = 0.88) {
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
