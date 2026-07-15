let tokenCache = {
  accessToken: '',
  expiresAt: 0,
};

const ANIMAL_ENDPOINT = 'https://aip.baidubce.com/rest/2.0/image-classify/v1/animal';
const PLANT_ENDPOINT = 'https://aip.baidubce.com/rest/2.0/image-classify/v1/plant';
const ADVANCED_GENERAL_ENDPOINT = 'https://aip.baidubce.com/rest/2.0/image-classify/v2/advanced_general';
const OBJECT_DETECT_ENDPOINT = 'https://aip.baidubce.com/rest/2.0/image-classify/v1/object_detect';
const MULTI_OBJECT_DETECT_ENDPOINT = 'https://aip.baidubce.com/rest/2.0/image-classify/v1/multi_object_detect';
const IMAGE_UNDERSTANDING_ENDPOINT = 'https://aip.baidubce.com/rest/2.0/image-classify/v1/image_understanding';
const OBJECT_RECOGNITION_ENDPOINT = 'https://aip.baidubce.com/rest/2.0/image-classify/v1/object_recognition/stream';
const COMBINATION_ENDPOINT = 'https://aip.baidubce.com/api/v1/solution/direct/imagerecognition/combination';
const TOKEN_ENDPOINT = 'https://aip.baidubce.com/oauth/2.0/token';
const DEEPSEEK_BASE_URL = 'https://api.deepseek.com';
const QWEN_BASE_URL = 'https://dashscope.aliyuncs.com/compatible-mode/v1';
const QWEN_DEFAULT_MODEL = 'qwen3.7-plus';

const targetProfiles = {
  auto: {
    label: '自动识别',
    copy: '使用旗舰视觉模型自动判断生物类别和可能物种，无需手动选择环境。',
  },
  insect: {
    label: '昆虫/动物接口',
    copy: '使用百度动物识别接口，适合昆虫、鸟类和小动物。',
  },
  animal: {
    label: '动物接口',
    copy: '使用百度动物识别接口，适合鸟兽、两栖爬行动物和昆虫线索。',
  },
  plant: {
    label: '植物接口',
    copy: '使用百度植物识别接口，适合花、叶、树和果实。',
  },
  general: {
    label: '通用识别接口',
    copy: '使用百度通用物体和场景识别，适合主体不确定或非典型自然照片。',
  },
  precise: {
    label: '看图识万物',
    copy: '使用额度更少的高精度接口，适合昆虫细分、低可信复核和家长确认。',
  },
  search: {
    label: '识万物搜索增强',
    copy: '使用看图识万物搜索增强，适合需要联网信息辅助的复核。',
  },
  objectDetect: {
    label: '图像主体检测',
    copy: '检测图片中的主要主体位置，适合判断照片是否拍清楚。',
  },
  multiObject: {
    label: '图像多主体检测',
    copy: '检测画面里的多个主体，适合一张图中有多种生物或背景复杂时使用。',
  },
  understanding: {
    label: '图像内容理解',
    copy: '用图像内容理解生成自然观察描述，适合识别结果不稳定时补充线索。',
  },
  qwen: {
    label: '千问旗舰视觉',
    copy: '使用千问旗舰视觉模型直接看图识别，适合昆虫、幼虫和复杂自然照片。',
  },
  deepseek: {
    label: 'DeepSeek复核',
    copy: 'DeepSeek API 先基于百度视觉候选做文本复核，适合测试昆虫名称和待确认策略。',
  },
};

function stripDataUrl(imageDataUrl = '') {
  return imageDataUrl.replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/, '');
}

function normalizeConfidence(score) {
  const numeric = Number(score);
  if (!Number.isFinite(numeric)) return 0;
  return Math.max(0, Math.min(100, Math.round(numeric <= 1 ? numeric * 100 : numeric)));
}

function getFetchTimeoutMs() {
  const numeric = Number(process.env.UPSTREAM_FETCH_TIMEOUT_MS || process.env.BAIDU_FETCH_TIMEOUT_MS || 15000);
  return Number.isFinite(numeric) && numeric > 1000 ? numeric : 15000;
}

async function fetchWithTimeout(resource, options = {}, label = '上游识别接口') {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), getFetchTimeoutMs());

  try {
    return await fetch(resource, {
      ...options,
      signal: options.signal || controller.signal,
    });
  } catch (error) {
    if (error?.name === 'AbortError') {
      const timeoutError = new Error(`${label}请求超时，请换一个识别接口或稍后再试。`);
      timeoutError.code = 'UPSTREAM_TIMEOUT';
      throw timeoutError;
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

function normalizeTarget(value = '') {
  const target = `${value || ''}`.trim().toLowerCase().replace(/[_\s]+/g, '-');
  if (['insect', 'bug', '昆虫'].includes(target)) return 'insect';
  if (['animal', 'bird', 'mammal', '动物', '鸟类', '鸟兽'].includes(target)) return 'animal';
  if (['plant', '植物'].includes(target)) return 'plant';
  if (['general', 'advanced-general', '通用'].includes(target)) return 'general';
  if (['precise', 'object-recognition', 'all-things', '看图识万物', '精确'].includes(target)) return 'precise';
  if (['search', 'search-enhance', 'object-search', '识万物搜索增强', '搜索增强'].includes(target)) return 'search';
  if (['object-detect', 'subject', 'subject-detect', '图像主体检测', '主体检测'].includes(target)) return 'objectDetect';
  if (['multi-object', 'multi-object-detect', '图像多主体检测', '多主体检测'].includes(target)) return 'multiObject';
  if (['understanding', 'image-understanding', 'content-understanding', '图像内容理解', '内容理解'].includes(target)) return 'understanding';
  if (['qwen', 'qwen-vl', 'qwenvl', 'tongyi', 'dashscope', '千问', '通义千问'].includes(target)) return 'qwen';
  if (['deepseek', 'deepseek-review', 'ds', 'deepseek复核', '深度求索'].includes(target)) return 'deepseek';
  return 'auto';
}

function attachEngineInfo(result, target, source = '') {
  const profile = targetProfiles[target] || targetProfiles.auto;
  return {
    ...result,
    identifyTarget: target,
    engineLabel: result.engineLabel || profile.label,
    engineNote: result.engineNote || profile.copy,
    source: result.source || source,
  };
}

async function runBaiduTarget(target, identifyFn, source = '') {
  try {
    return attachEngineInfo(await identifyFn(), target, source);
  } catch (error) {
    const profile = targetProfiles[target] || targetProfiles.auto;
    if (Number(error?.code) === 6 || /No permission/i.test(error?.message || '')) {
      error.message = `当前百度应用还没有「${profile.label}」接口权限，请在百度控制台给当前应用授权或开通后再试。`;
      error.code = 'BAIDU_PERMISSION_MISSING';
    }
    throw error;
  }
}

function isWeakRecognitionResult(result = {}) {
  const name = `${result.speciesName || result.name || ''}`.trim();
  const confidence = normalizeConfidence(result.confidence);
  const candidates = Array.isArray(result.candidates) ? result.candidates.filter((item) => item?.name) : [];

  return (
    !name ||
    name === '待确认自然观察' ||
    name === '图像内容理解结果' ||
    /待确认|无法确认|不确定/.test(name) ||
    confidence < 58 ||
    (!candidates.length && confidence < 72)
  );
}

function withSearchFallbackNote(result, fallbackReason) {
  const visualEvidence = Array.isArray(result.visualEvidence) ? result.visualEvidence : [];
  return {
    ...result,
    engineLabel: '识万物搜索增强',
    engineNote: fallbackReason,
    visualEvidence: [
      fallbackReason,
      ...visualEvidence,
    ].filter(Boolean).slice(0, 4),
  };
}

function slugifyName(name = 'unknown') {
  return encodeURIComponent(name.trim().toLowerCase()).replace(/%/g, '').slice(0, 42) || 'unknown';
}

function inferCategory(name = '') {
  if (/鸟|雀|鹭|鸦|鸽|鹰|燕|鹊|鸫|鹎|鹀|啄木鸟|雁|鸭|鹤/.test(name)) return '鸟类';
  if (/蛙|蟾|蝾螈|娃娃鱼/.test(name)) return '两栖动物';
  if (/蛇|蜥|龟|鳖|壁虎/.test(name)) return '爬行动物';
  if (/鼠|猫|犬|狗|兔|鼬|猬|蝙蝠|猴|鹿|猪|牛|羊/.test(name)) return '哺乳动物';
  if (/虫|蝶|蛾|蜻蜓|豆娘|蜂|蚁|蝉|甲|瓢虫|天牛|蟋蟀|螳螂|蚱蜢|蝗|蚊|蝇|蛛/.test(name)) {
    return '昆虫';
  }
  return '其他';
}

function inferGeneralCategory(item = {}) {
  const source = `${item.keyword || ''} ${item.name || ''} ${item.root || ''}`;
  if (/植物|花|草|树|叶|果|菊|葵|兰|莲|竹/.test(source)) return '植物';
  return inferCategory(source);
}

function normalizePreciseCategory(value = '', fallback = '其他') {
  const source = `${value || ''}`.trim();
  if (/昆虫|虫|蝶|蛾|蜂|蚁|蝉|甲虫|瓢虫|蜻蜓|螳螂|蟋蟀|蚱蜢/.test(source)) return '昆虫';
  if (/植物|花|草|树|叶|果|藤|蕨|苔/.test(source)) return '植物';
  if (/鸟|雀|鹭|鸦|鸽|鹰|燕|鹊|雁|鸭|鹤/.test(source)) return '鸟类';
  if (/哺乳|兽|鼠|猫|犬|狗|兔|猴|鹿|牛|羊|蝙蝠/.test(source)) return '哺乳动物';
  if (/爬行|蛇|蜥|龟|鳖|壁虎/.test(source)) return '爬行动物';
  if (/两栖|蛙|蟾|蝾螈/.test(source)) return '两栖动物';
  return fallback;
}

function inferGroup(name = '', category = '其他') {
  if (/蜻蜓|豆娘/.test(name)) return '蜻蜓目';
  if (/蝶|蛾/.test(name)) return '鳞翅目';
  if (/瓢虫|甲虫|天牛|金龟|锹甲/.test(name)) return '鞘翅目';
  if (/蜂|蚁/.test(name)) return '膜翅目';
  if (/鸟|雀|鹭|鸦|鸽|鹰|燕|鹊/.test(name)) return '鸟类';
  if (category === '昆虫') return '昆虫纲';
  return category;
}

function inferPlantGroup(name = '') {
  if (/花|菊|兰|莲|荷|梅|樱|桃|玫瑰|月季|牡丹|杜鹃/.test(name)) return '开花植物';
  if (/树|松|柏|杉|榕|柳|槐|枫|杨/.test(name)) return '乔木';
  if (/草|苔|藓|蕨|藤|竹/.test(name)) return '草本植物';
  return '植物界';
}

function safetyFor(name = '', category = '其他') {
  if (category === '植物') {
    return '只观察和拍照，不采摘、不入口。遇到不认识的果实、花和叶子，先请大人确认。';
  }
  if (/蜂|马蜂|胡蜂|蛇|蜈蚣|蝎|蟾|毛虫|蜘蛛/.test(name)) {
    return '保持距离观察，不要触碰。遇到不认识的生物，先请大人一起确认。';
  }
  if (category === '鸟类') return '保持安静距离，不要追赶，也不要随意投喂。';
  if (category === '昆虫') return '可以近距离观察，但不要用手抓、捏或带回家。';
  return '保持距离，只观察、不打扰生命。';
}

function introFor(result, category) {
  const description = result?.baike_info?.description?.trim();
  if (description) return description.slice(0, 140);
  if (category === '植物') return '这可能是一种植物。记录它的叶片、花、果实和生长位置，会更容易确认身份。';
  return `这可能是一种${category === '其他' ? '自然生物' : category}。先记录照片、地点和行为，再和家长一起确认图鉴结果。`;
}

function hintFor(category) {
  if (category === '植物') return '观察叶片形状、花色、果实和生长环境，不要采摘或品尝。';
  if (category === '昆虫') return '观察它的翅膀、触角、足和身体花纹，这些都是重要线索。';
  if (category === '鸟类') return '观察它的体型、羽色、嘴形和叫声，尽量不要靠太近。';
  return '观察它出现的位置、活动时间和移动方式。';
}

function isNonTargetResult(name = '') {
  return ['非动物', '非植物'].includes(name.trim());
}

function mapBaiduResult(raw, provider = 'animal') {
  const results = Array.isArray(raw?.result) ? raw.result : [];
  const primary = results[0];

  if (!primary?.name) {
    throw new Error(raw?.error_msg || '百度识别没有返回可用结果');
  }

  const speciesName = primary.name;
  if (isNonTargetResult(speciesName)) {
    const error = new Error(`${speciesName}，继续尝试其他识别接口`);
    error.code = 'BAIDU_NON_TARGET';
    throw error;
  }

  const category = provider === 'plant' ? '植物' : inferCategory(speciesName);
  const group = provider === 'plant' ? inferPlantGroup(speciesName) : inferGroup(speciesName, category);

  return {
    source: provider === 'plant' ? 'baidu-plant' : 'baidu-animal',
    speciesId: `baidu-${slugifyName(speciesName)}`,
    speciesName,
    latin: '',
    category,
    group,
    confidence: normalizeConfidence(primary.score),
    safety: safetyFor(speciesName, category),
    intro: introFor(primary, category),
    fact: primary?.baike_info?.description?.trim()?.slice(0, 100) || '把每一次观察记录下来，会慢慢形成自己的自然图鉴。',
    hint: hintFor(category),
    candidates: results.slice(0, 5).map((item) => ({
      name: item.name,
      confidence: normalizeConfidence(item.score),
      imageUrl: item?.baike_info?.image_url || '',
      baikeUrl: item?.baike_info?.baike_url || '',
    })),
    referenceImage: primary?.baike_info?.image_url || '',
    baikeUrl: primary?.baike_info?.baike_url || '',
    rawProvider: {
      logId: raw.log_id,
    },
  };
}

function mapAdvancedGeneralResult(raw) {
  const results = Array.isArray(raw?.result) ? raw.result : [];
  const primary = results.find((item) => item?.keyword || item?.name || item?.root);

  if (!primary) {
    throw new Error(raw?.error_msg || '通用识别没有返回可用结果');
  }

  const speciesName = primary.keyword || primary.name || primary.root;
  if (isNonTargetResult(speciesName)) {
    const error = new Error(`${speciesName}，继续尝试其他识别接口`);
    error.code = 'BAIDU_NON_TARGET';
    throw error;
  }

  const category = inferGeneralCategory(primary);
  const group = category === '植物' ? inferPlantGroup(speciesName) : inferGroup(speciesName, category);

  return {
    source: 'baidu-advanced-general',
    speciesId: `baidu-general-${slugifyName(speciesName)}`,
    speciesName,
    latin: '',
    category,
    group,
    confidence: normalizeConfidence(primary.score),
    safety: safetyFor(speciesName, category),
    intro: introFor(primary, category),
    fact: primary?.baike_info?.description?.trim()?.slice(0, 100) || '这是一条通用图像识别结果，可以先保存为观察线索，再和家长一起确认。',
    hint: hintFor(category),
    candidates: results.slice(0, 5).map((item) => ({
      name: item.keyword || item.name || item.root || '未知',
      confidence: normalizeConfidence(item.score),
      imageUrl: item?.baike_info?.image_url || '',
      baikeUrl: item?.baike_info?.baike_url || '',
    })),
    referenceImage: primary?.baike_info?.image_url || '',
    baikeUrl: primary?.baike_info?.baike_url || '',
    rawProvider: {
      logId: raw.log_id,
    },
  };
}

function mapObjectDetectResult(raw, provider = 'objectDetect') {
  const result = raw?.result;
  const boxes = Array.isArray(result)
    ? result
    : Array.isArray(result?.objects)
      ? result.objects
      : result
        ? [result]
        : [];

  if (!boxes.length) {
    throw new Error(raw?.error_msg || '主体检测没有返回可用区域');
  }

  const usableBoxes = boxes
    .map((item, index) => ({
      name: item.label || item.name || item.class_name || `主体 ${index + 1}`,
      confidence: normalizeConfidence(item.score ?? item.confidence ?? 0),
      left: item.left ?? item.x ?? item.location?.left ?? item.location?.x,
      top: item.top ?? item.y ?? item.location?.top ?? item.location?.y,
      width: item.width ?? item.w ?? item.location?.width,
      height: item.height ?? item.h ?? item.location?.height,
    }))
    .slice(0, 8);

  const primary = usableBoxes[0];
  const isMulti = provider === 'multiObject';
  const source = isMulti ? 'baidu-multi-object-detect' : 'baidu-object-detect';
  const speciesName = isMulti ? `检测到 ${usableBoxes.length} 个主体` : '主体检测结果';
  const boxText = [primary.left, primary.top, primary.width, primary.height]
    .every((item) => item !== undefined && item !== null)
    ? `主体区域约为 x:${primary.left} y:${primary.top} w:${primary.width} h:${primary.height}`
    : '已找到画面中的主要主体区域';

  return {
    source,
    speciesId: `${source}-${slugifyName(speciesName)}`,
    speciesName,
    latin: '',
    category: '其他',
    group: isMulti ? '多主体线索' : '主体线索',
    confidence: primary.confidence || 70,
    safety: '这只是主体检测结果，不能代表物种已确认。请结合动物、植物或精确识别继续判断。',
    intro: isMulti
      ? '图片中可能有多个主体。建议先选择最清楚的一个目标，再做动物、植物或精确识别。'
      : '图片主体已经被检测出来。它适合用来判断照片是否拍清楚，但还不能单独确认物种。',
    fact: boxText,
    hint: '如果主体太小或背景太复杂，可以靠近一点拍清楚，或裁剪后再识别。',
    candidates: usableBoxes.map((item) => ({
      name: item.name,
      confidence: item.confidence,
      imageUrl: '',
      baikeUrl: '',
    })),
    visualEvidence: [
      boxText,
      isMulti ? `画面中检测到 ${usableBoxes.length} 个候选主体` : '画面中检测到一个主要主体',
      '检测类接口只负责定位主体，不负责确认物种',
    ],
    rawProvider: {
      logId: raw.log_id,
    },
  };
}

function extractJsonObject(text = '') {
  const source = `${text || ''}`.trim();
  if (!source) return null;

  const withoutFence = source
    .replace(/^```(?:json)?/i, '')
    .replace(/```$/i, '')
    .trim();

  const candidates = [withoutFence];
  const firstBrace = withoutFence.indexOf('{');
  const lastBrace = withoutFence.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    candidates.push(withoutFence.slice(firstBrace, lastBrace + 1));
  }

  for (const candidate of candidates) {
    try {
      return JSON.parse(candidate);
    } catch {
      // Keep trying other extracted candidates.
    }
  }

  return null;
}

function collectObjectRecognitionText(rawText = '') {
  const chunks = [];
  const events = [];

  for (const line of rawText.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || !trimmed.startsWith('data:')) continue;
    const payload = trimmed.replace(/^data:\s*/, '');
    if (!payload || payload === '[DONE]') continue;

    try {
      const data = JSON.parse(payload);
      events.push(data);
      const description = data?.result?.description || data?.description || data?.choices?.[0]?.delta?.content || '';
      if (description) chunks.push(description);
    } catch {
      chunks.push(payload);
    }
  }

  if (!chunks.length) {
    try {
      const data = JSON.parse(rawText);
      events.push(data);
      const description = data?.result?.description || data?.description || data?.result?.content || '';
      if (description) chunks.push(description);
    } catch {
      if (rawText.trim()) chunks.push(rawText.trim());
    }
  }

  return {
    text: chunks.join('').trim(),
    events,
  };
}

function mapObjectRecognitionResult(rawText, logId = '') {
  const collected = collectObjectRecognitionText(rawText);
  const parsed = extractJsonObject(collected.text) || {};
  const parsedName = parsed.name || parsed.speciesName || parsed.commonName || parsed['中文名'] || '';
  const fallbackName = (collected.text.match(/["“]?名称["”]?[：:]\s*([^，。\n]+)/) || [])[1] || '';
  const speciesName = `${parsedName || fallbackName || '待确认自然观察'}`.trim();
  const rawCategory = parsed.category || parsed.type || parsed['类别'] || '';
  const category = normalizePreciseCategory(rawCategory, inferCategory(speciesName));
  const group = parsed.group || parsed.taxonomy || parsed.order || (category === '植物' ? inferPlantGroup(speciesName) : inferGroup(speciesName, category));
  const confidence = normalizeConfidence(parsed.confidence ?? parsed.score ?? (speciesName.includes('待确认') ? 48 : 76));
  const visualEvidence = Array.isArray(parsed.visualEvidence)
    ? parsed.visualEvidence
    : Array.isArray(parsed.features)
      ? parsed.features
      : [];

  const candidateSource = Array.isArray(parsed.candidates)
    ? parsed.candidates
    : Array.isArray(parsed.otherCandidates)
      ? parsed.otherCandidates
      : [];

  const candidates = candidateSource
    .map((item) => ({
      name: item.name || item.speciesName || item.commonName || '',
      confidence: normalizeConfidence(item.confidence ?? item.score ?? 0),
      imageUrl: item.imageUrl || '',
      baikeUrl: item.baikeUrl || '',
    }))
    .filter((item) => item.name);

  return {
    source: 'baidu-object-recognition',
    speciesId: `baidu-object-${slugifyName(speciesName)}`,
    speciesName,
    latin: parsed.latin || parsed.scientificName || '',
    category,
    group,
    confidence,
    safety: parsed.safety || safetyFor(speciesName, category),
    intro: `${parsed.intro || parsed.description || collected.text || introFor(null, category)}`.trim().slice(0, 180),
    fact: `${parsed.fact || parsed.knowledge || '这是一条高精度识别结果，建议结合照片细节和家长确认后再正式收录。'}`.trim().slice(0, 120),
    hint: `${parsed.hint || parsed.observationHint || hintFor(category)}`.trim().slice(0, 120),
    candidates: candidates.slice(0, 5),
    referenceImage: parsed.imageUrl || '',
    baikeUrl: parsed.baikeUrl || '',
    visualEvidence: visualEvidence.map((item) => `${item}`.trim()).filter(Boolean).slice(0, 4),
    rawProvider: {
      logId,
      eventCount: collected.events.length,
    },
  };
}

function mapImageUnderstandingResult(rawText, logId = '') {
  const collected = collectObjectRecognitionText(rawText);
  const parsed = extractJsonObject(collected.text) || {};
  const name = `${parsed.name || parsed.speciesName || parsed.title || '图像内容理解结果'}`.trim();
  const category = normalizePreciseCategory(parsed.category || parsed.type || '', inferCategory(name));
  const group = parsed.group || parsed.scene || (category === '植物' ? inferPlantGroup(name) : inferGroup(name, category));
  const summary = `${parsed.intro || parsed.description || parsed.summary || collected.text || '已生成这张照片的内容理解结果。'}`.trim();
  const visualEvidence = Array.isArray(parsed.visualEvidence)
    ? parsed.visualEvidence
    : Array.isArray(parsed.features)
      ? parsed.features
      : summary
        .split(/[。.!?！？\n]/)
        .map((item) => item.trim())
        .filter(Boolean);

  return {
    source: 'baidu-image-understanding',
    speciesId: `baidu-understanding-${slugifyName(name)}`,
    speciesName: name,
    latin: parsed.latin || parsed.scientificName || '',
    category,
    group,
    confidence: normalizeConfidence(parsed.confidence ?? parsed.score ?? 68),
    safety: parsed.safety || safetyFor(name, category),
    intro: summary.slice(0, 180),
    fact: `${parsed.fact || parsed.knowledge || visualEvidence[0] || '内容理解更适合作为观察说明，具体物种仍建议再确认。'}`.trim().slice(0, 120),
    hint: `${parsed.hint || parsed.observationHint || hintFor(category)}`.trim().slice(0, 120),
    candidates: Array.isArray(parsed.candidates)
      ? parsed.candidates.map((item) => ({
        name: item.name || item.speciesName || '',
        confidence: normalizeConfidence(item.confidence ?? item.score ?? 0),
        imageUrl: item.imageUrl || '',
        baikeUrl: item.baikeUrl || '',
      })).filter((item) => item.name).slice(0, 5)
      : [],
    visualEvidence: visualEvidence.slice(0, 4),
    rawProvider: {
      logId,
      eventCount: collected.events.length,
    },
  };
}

function pickJsonFromText(text = '') {
  return extractJsonObject(text) || {};
}

function normalizeDeepSeekChoice(value = '', fallback = '') {
  const source = `${value || ''}`.trim();
  if (!source || source === '未知' || source === '不确定') return fallback;
  return source;
}

function getOpenAICompatibleEndpoint(baseUrl = '') {
  const normalized = `${baseUrl || ''}`.trim().replace(/\/+$/, '');
  if (!normalized) return `${QWEN_BASE_URL}/chat/completions`;
  if (normalized.endsWith('/chat/completions')) return normalized;
  return `${normalized}/chat/completions`;
}

function normalizeVisionCandidates(items = []) {
  if (!Array.isArray(items)) return [];
  return items
    .map((item) => ({
      name: item.name || item.speciesName || item.commonName || item['名称'] || '',
      latin: item.latin || item.scientificName || '',
      confidence: normalizeConfidence(item.confidence ?? item.score ?? item.probability ?? 0),
      reason: item.reason || item.evidence || item.why || item['判断依据'] || '',
      imageUrl: item.imageUrl || '',
      baikeUrl: item.baikeUrl || '',
    }))
    .filter((item) => item.name)
    .slice(0, 5);
}

function needsVisionCandidateFallback(speciesName = '', group = '') {
  const text = `${speciesName} ${group}`;
  return /待确认|某类|未知|幼虫|蛹|若虫|虫/.test(text);
}

function createVisionCandidateFallback({ speciesName = '', category = '', group = '', visualEvidence = [] }) {
  const evidenceText = `${speciesName} ${category} ${group} ${visualEvidence.join(' ')}`;

  if (/幼虫|蛹|若虫|鳞翅|蛾|蝶|虫/.test(evidenceText)) {
    return [
      {
        name: '鳞翅目幼虫',
        latin: 'Lepidoptera larva',
        confidence: 58,
        reason: '有明显分节、体表斑纹，形态更像蛾或蝶的幼虫。',
      },
      {
        name: '凤蝶科幼虫',
        latin: 'Papilionidae larva',
        confidence: 46,
        reason: '部分幼虫会伪装成鸟粪或枯斑，需结合寄主植物确认。',
      },
      {
        name: '尺蛾科幼虫',
        latin: 'Geometridae larva',
        confidence: 38,
        reason: '细长体形和贴叶停留常见于尺蛾类幼虫，但照片角度仍不足。',
      },
      {
        name: '夜蛾科幼虫',
        latin: 'Noctuidae larva',
        confidence: 34,
        reason: '夜蛾类幼虫花纹变化很大，适合作为低置信候选方向。',
      },
    ];
  }

  if (category === '植物') {
    return [
      { name: '被子植物', latin: 'Angiosperms', confidence: 52, reason: '可先根据叶片、花和果实继续确认。' },
      { name: '草本植物', latin: 'Herbaceous plant', confidence: 38, reason: '如果茎较软、植株较矮，可作为候选方向。' },
      { name: '木本植物', latin: 'Woody plant', confidence: 32, reason: '如果有木质枝条或树皮，再考虑这个方向。' },
    ];
  }

  return [
    { name: '待确认生物类群', confidence: 40, reason: '照片线索不足，建议补拍侧面、背面和出现环境。' },
  ];
}

function mapQwenVisionResult(content = '', usage = null) {
  const textContent = Array.isArray(content)
    ? content.map((item) => item?.text || item?.content || '').filter(Boolean).join('\n')
    : `${content || ''}`;
  const parsed = extractJsonObject(textContent) || {};
  const speciesName = `${parsed.name || parsed.speciesName || parsed.commonName || parsed['中文名'] || '待确认自然观察'}`.trim();
  const category = normalizePreciseCategory(parsed.category || parsed.type || parsed['类别'] || '', inferCategory(speciesName));
  const group = parsed.group || parsed.taxonomy || parsed.order || (category === '植物' ? inferPlantGroup(speciesName) : inferGroup(speciesName, category));
  const confidence = normalizeConfidence(parsed.confidence ?? parsed.score ?? (speciesName.includes('待确认') ? 48 : 76));
  const visualEvidence = Array.isArray(parsed.visualEvidence)
    ? parsed.visualEvidence
    : Array.isArray(parsed.features)
      ? parsed.features
      : [];
  const normalizedCandidates = normalizeVisionCandidates(parsed.candidates || parsed.otherCandidates || parsed.possibleSpecies);
  const candidates = normalizedCandidates.length || !needsVisionCandidateFallback(speciesName, group)
    ? normalizedCandidates
    : createVisionCandidateFallback({ speciesName, category, group, visualEvidence });

  return {
    source: 'qwen-vl',
    speciesId: `qwen-${slugifyName(speciesName)}`,
    speciesName,
    latin: parsed.latin || parsed.scientificName || '',
    category,
    group,
    confidence,
    safety: parsed.safety || safetyFor(speciesName, category),
    intro: `${parsed.intro || parsed.description || textContent || introFor(null, category)}`.trim().slice(0, 180),
    fact: `${parsed.fact || parsed.knowledge || '这是千问视觉模型给出的识别线索，建议结合照片细节和家长确认。'}`.trim().slice(0, 120),
    hint: `${parsed.hint || parsed.observationHint || hintFor(category)}`.trim().slice(0, 120),
    candidates,
    referenceImage: parsed.imageUrl || '',
    baikeUrl: parsed.baikeUrl || '',
    visualEvidence: visualEvidence.map((item) => `${item}`.trim()).filter(Boolean).slice(0, 4),
    rawProvider: {
      model: process.env.QWEN_MODEL || process.env.DASHSCOPE_MODEL || QWEN_DEFAULT_MODEL,
      usage,
    },
  };
}

async function identifyWithQwenVision({ imageDataUrl, fileName = '', scene = '' }) {
  const imagePayload = `${imageDataUrl || ''}`.trim();
  if (!stripDataUrl(imagePayload)) {
    const error = new Error('没有收到图片数据');
    error.code = 'IMAGE_REQUIRED';
    throw error;
  }

  const apiKey = process.env.QWEN_API_KEY || process.env.DASHSCOPE_API_KEY;
  if (!apiKey) {
    const error = new Error('缺少 QWEN_API_KEY 或 DASHSCOPE_API_KEY，无法使用千问视觉识别。');
    error.code = 'QWEN_CONFIG_MISSING';
    throw error;
  }

  const endpoint = getOpenAICompatibleEndpoint(
    process.env.QWEN_API_HOST ||
      process.env.DASHSCOPE_API_HOST ||
      process.env.QWEN_BASE_URL ||
      process.env.DASHSCOPE_BASE_URL ||
      QWEN_BASE_URL,
  );
  const model = process.env.QWEN_MODEL || process.env.DASHSCOPE_MODEL || QWEN_DEFAULT_MODEL;
  const maxTokens = Number(process.env.QWEN_MAX_TOKENS || process.env.DASHSCOPE_MAX_TOKENS || 1000);
  const prompt = [
    '你是儿童自然观察应用“万物有灵”的自然图鉴识别助手。请直接观察图片，识别主要生物。',
    '只返回 JSON，不要 Markdown，不要额外解释。',
    'JSON 字段：name、latin、category、group、confidence、intro、fact、hint、safety、visualEvidence、candidates。',
    'candidates 必须是数组，至少 3 个候选；每个候选包含 name、latin、confidence、reason。',
    'category 只能从 昆虫、植物、鸟类、哺乳动物、爬行动物、两栖动物、其他 中选择。',
    'confidence 为 0-100。幼虫、蛹、相似物种或照片不清晰时，不要编造具体种名；主名称可以写“待确认幼虫”“某类蛾幼虫”，但 candidates 必须给出可能的科、属或物种方向。',
    '如果看到幼虫，请优先判断可能属于哪类鳞翅目幼虫，例如凤蝶科、尺蛾科、夜蛾科、舟蛾科等；能判断物种再给物种，不能判断就给科/属级方向。',
    '候选项 confidence 不确定时不要超过 65；候选 reason 要说明依据和不确定原因。',
    'intro、fact、hint、safety 每项不超过 60 个汉字；visualEvidence 只写 3 条，每条不超过 35 个汉字；candidate reason 不超过 45 个汉字。',
    '请直接从照片推断环境和主体，不要求儿童补充地点、季节或场景；无法看清时诚实降低识别层级。',
    '面向儿童自然观察，文案使用“发现、观察、记录、收录、研究”，强调保持距离、不触碰、不惊扰。',
    'visualEvidence 写 3-4 条你从图片中看到的判断依据，如身体形态、花纹、足、翅、叶片或寄主植物线索。',
    fileName ? `照片文件名：${fileName}` : '',
    scene ? `观察场景：${scene}` : '',
  ].filter(Boolean).join('\n');

  const requestBody = {
    model,
    messages: [
      {
        role: 'user',
        content: [
          {
            type: 'text',
            text: prompt,
          },
          {
            type: 'image_url',
            image_url: {
              url: imagePayload,
            },
          },
        ],
      },
    ],
    max_tokens: Number.isFinite(maxTokens) && maxTokens > 0 ? maxTokens : 1000,
    temperature: Number(process.env.QWEN_TEMPERATURE || process.env.DASHSCOPE_TEMPERATURE || 0.1),
    response_format: { type: 'json_object' },
    stream: false,
  };

  const enableThinkingValue = process.env.QWEN_ENABLE_THINKING || process.env.DASHSCOPE_ENABLE_THINKING;
  if (enableThinkingValue) {
    requestBody.enable_thinking = /^(1|true|yes|on)$/i.test(enableThinkingValue);
  } else if (!/thinking/i.test(model)) {
    requestBody.enable_thinking = false;
  }

  const thinkingBudget = Number(process.env.QWEN_THINKING_BUDGET || process.env.DASHSCOPE_THINKING_BUDGET || 0);
  if (Number.isFinite(thinkingBudget) && thinkingBudget > 0) {
    requestBody.thinking_budget = thinkingBudget;
  }

  const response = await fetchWithTimeout(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify(requestBody),
  }, '千问 Qwen-VL');

  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.error) {
    const message = data?.error?.message || data?.message || `千问视觉识别请求失败：${response.status}`;
    const error = new Error(message);
    error.code = data?.error?.code || 'QWEN_VISION_FAILED';
    throw error;
  }

  const content = data?.choices?.[0]?.message?.content || data?.output_text || data?.output?.text || '';
  if (!content.trim()) {
    const error = new Error('千问视觉模型没有返回可解析结果。');
    error.code = 'QWEN_EMPTY_RESPONSE';
    throw error;
  }

  return mapQwenVisionResult(content, data?.usage || null);
}

async function callDeepSeekReview(baseResult, payload = {}) {
  const apiKey = process.env.DEEPSEEK_API_KEY;
  if (!apiKey) {
    const error = new Error('缺少 DEEPSEEK_API_KEY，无法使用 DeepSeek 复核。');
    error.code = 'DEEPSEEK_CONFIG_MISSING';
    throw error;
  }

  const baseUrl = (process.env.DEEPSEEK_BASE_URL || DEEPSEEK_BASE_URL).replace(/\/+$/, '');
  const model = process.env.DEEPSEEK_MODEL || 'deepseek-chat';
  const endpoint = `${baseUrl}/chat/completions`;
  const candidates = Array.isArray(baseResult.candidates) ? baseResult.candidates : [];
  const candidateText = candidates
    .slice(0, 6)
    .map((item, index) => `${index + 1}. ${item.name || '未知'} ${item.confidence || 0}%`)
    .join('\n');

  const prompt = [
    '你是儿童自然观察应用“万物有灵”的昆虫图鉴复核助手。',
    '重要限制：你不能直接看到图片，只能根据上游视觉识别结果、候选项、场景和文件名复核。不要假装看到了图片。',
    '任务：判断上游结果是否适合给孩子作为正式物种名；如果不够确定，应该降级为“待确认自然观察”或“可能是某类昆虫”。',
    '只返回 JSON，不要 Markdown，不要额外解释。',
    'JSON 字段：name、latin、category、group、confidence、intro、fact、hint、safety、visualEvidence、reviewNote、shouldConfirm。',
    'confidence 为 0-100。若上游只有大类或候选分散，confidence 不要超过 65，shouldConfirm=true。',
    '文案必须使用“发现、观察、记录、收录、研究”，不要使用“捕获、抓到、战斗”。',
    '安全文案要鼓励保持距离、不触碰、不惊扰。',
    '',
    `上游名称：${baseResult.speciesName || ''}`,
    `上游分类：${baseResult.category || ''} / ${baseResult.group || ''}`,
    `上游可信度：${baseResult.confidence || 0}`,
    `观察场景：${payload.scene || ''}`,
    `文件名：${payload.fileName || ''}`,
    `上游说明：${baseResult.intro || ''}`,
    `候选项：\n${candidateText || '无'}`,
  ].join('\n');

  const response = await fetchWithTimeout(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      messages: [
        {
          role: 'system',
          content: '你只输出严格 JSON。你不能直接看图，只能复核上游视觉识别文字结果。',
        },
        {
          role: 'user',
          content: prompt,
        },
      ],
      temperature: Number(process.env.DEEPSEEK_TEMPERATURE || 0.2),
      stream: false,
    }),
  }, 'DeepSeek复核');

  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.error) {
    const message = data?.error?.message || data?.message || `DeepSeek 复核请求失败：${response.status}`;
    const error = new Error(message);
    error.code = data?.error?.code || 'DEEPSEEK_REVIEW_FAILED';
    throw error;
  }

  const content = data?.choices?.[0]?.message?.content || '';
  const parsed = pickJsonFromText(content);
  if (!parsed || Object.keys(parsed).length === 0) {
    const error = new Error('DeepSeek 没有返回可解析的 JSON 复核结果。');
    error.code = 'DEEPSEEK_JSON_INVALID';
    throw error;
  }

  return {
    parsed,
    usage: data?.usage || null,
  };
}

async function identifyWithDeepSeekReview(payload) {
  let baseResult;
  try {
    baseResult = await identifyWithBaiduProvider(payload, 'animal');
  } catch {
    baseResult = await identifyWithBaiduCombination(payload, ['animal', 'advanced_general']);
  }

  const review = await callDeepSeekReview(baseResult, payload);
  const parsed = review.parsed || {};
  const speciesName = normalizeDeepSeekChoice(parsed.name || parsed.speciesName, baseResult.speciesName);
  const category = normalizePreciseCategory(parsed.category || '', baseResult.category || inferCategory(speciesName));
  const group = normalizeDeepSeekChoice(parsed.group, baseResult.group || inferGroup(speciesName, category));
  const confidence = normalizeConfidence(parsed.confidence ?? baseResult.confidence);
  const visualEvidence = Array.isArray(parsed.visualEvidence) ? parsed.visualEvidence : [];
  const reviewNote = `${parsed.reviewNote || 'DeepSeek 已根据百度视觉候选完成文本复核。'}`.trim();

  return {
    ...baseResult,
    source: 'deepseek-review',
    speciesId: `deepseek-${slugifyName(speciesName)}`,
    speciesName,
    latin: parsed.latin || parsed.scientificName || baseResult.latin || '',
    category,
    group,
    confidence,
    safety: parsed.safety || baseResult.safety,
    intro: `${parsed.intro || baseResult.intro}`.trim().slice(0, 180),
    fact: `${parsed.fact || reviewNote || baseResult.fact}`.trim().slice(0, 120),
    hint: `${parsed.hint || baseResult.hint || hintFor(category)}`.trim().slice(0, 120),
    visualEvidence: [
      ...visualEvidence,
      reviewNote,
      'DeepSeek 本次没有直接读取图片，只复核上游视觉候选',
    ].filter(Boolean).slice(0, 4),
    notice: 'DeepSeek 复核基于百度视觉候选，并非直接看图识别。适合用来判断是否需要待确认。',
    deepSeekReview: {
      shouldConfirm: Boolean(parsed.shouldConfirm),
      reviewNote,
      model: process.env.DEEPSEEK_MODEL || 'deepseek-chat',
      usage: review.usage,
    },
  };
}

async function getBaiduAccessToken() {
  const staticToken = process.env.BAIDU_ACCESS_TOKEN;
  if (staticToken) return staticToken;

  const apiKey = process.env.BAIDU_API_KEY;
  const secretKey = process.env.BAIDU_SECRET_KEY;

  if (!apiKey || !secretKey) {
    const error = new Error('缺少 BAIDU_API_KEY 或 BAIDU_SECRET_KEY');
    error.code = 'BAIDU_CONFIG_MISSING';
    throw error;
  }

  const now = Date.now();
  if (tokenCache.accessToken && tokenCache.expiresAt > now + 60_000) {
    return tokenCache.accessToken;
  }

  const url = new URL(TOKEN_ENDPOINT);
  url.searchParams.set('grant_type', 'client_credentials');
  url.searchParams.set('client_id', apiKey);
  url.searchParams.set('client_secret', secretKey);

  const response = await fetchWithTimeout(url, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
    },
  }, '百度鉴权');
  const data = await response.json();

  if (!response.ok || !data.access_token) {
    const error = new Error(data.error_description || data.error || '获取百度 access token 失败');
    error.code = 'BAIDU_TOKEN_FAILED';
    throw error;
  }

  tokenCache = {
    accessToken: data.access_token,
    expiresAt: now + Number(data.expires_in || 2_592_000) * 1000,
  };

  return tokenCache.accessToken;
}

function getProviderConfig(provider) {
  if (provider === 'plant') {
    return {
      endpoint: process.env.BAIDU_PLANT_ENDPOINT || PLANT_ENDPOINT,
      topNum: process.env.BAIDU_PLANT_TOP_NUM || process.env.BAIDU_TOP_NUM || '6',
      baikeNum: process.env.BAIDU_PLANT_BAIKE_NUM || process.env.BAIDU_BAIKE_NUM || '1',
    };
  }

  if (provider === 'advanced_general') {
    return {
      endpoint: process.env.BAIDU_GENERAL_ENDPOINT || ADVANCED_GENERAL_ENDPOINT,
      topNum: process.env.BAIDU_GENERAL_TOP_NUM || process.env.BAIDU_TOP_NUM || '6',
      baikeNum: process.env.BAIDU_GENERAL_BAIKE_NUM || process.env.BAIDU_BAIKE_NUM || '1',
    };
  }

  return {
    endpoint: process.env.BAIDU_ANIMAL_ENDPOINT || ANIMAL_ENDPOINT,
    topNum: process.env.BAIDU_ANIMAL_TOP_NUM || process.env.BAIDU_TOP_NUM || '6',
    baikeNum: process.env.BAIDU_ANIMAL_BAIKE_NUM || process.env.BAIDU_BAIKE_NUM || '1',
  };
}

async function identifyWithBaiduProvider({ imageDataUrl }, provider) {
  const base64 = stripDataUrl(imageDataUrl);
  if (!base64) {
    const error = new Error('没有收到图片数据');
    error.code = 'IMAGE_REQUIRED';
    throw error;
  }

  const accessToken = await getBaiduAccessToken();
  const config = getProviderConfig(provider);
  const endpoint = new URL(config.endpoint);
  endpoint.searchParams.set('access_token', accessToken);

  const body = new URLSearchParams();
  body.set('image', base64);
  body.set('top_num', config.topNum);
  body.set('baike_num', config.baikeNum);

  const response = await fetchWithTimeout(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'application/json',
    },
    body,
  }, `百度${provider === 'advanced_general' ? '通用识别' : provider === 'plant' ? '植物识别' : '动物识别'}`);
  const data = await response.json();

  if (!response.ok || data.error_code) {
    const error = new Error(data.error_msg || `百度识别请求失败：${response.status}`);
    error.code = data.error_code || 'BAIDU_IDENTIFY_FAILED';
    throw error;
  }

  if (provider === 'advanced_general') return mapAdvancedGeneralResult(data);
  return mapBaiduResult(data, provider);
}

async function callBaiduFormEndpoint({ imageDataUrl }, endpointUrl, extraBody = {}) {
  const base64 = stripDataUrl(imageDataUrl);
  if (!base64) {
    const error = new Error('没有收到图片数据');
    error.code = 'IMAGE_REQUIRED';
    throw error;
  }

  const accessToken = await getBaiduAccessToken();
  const endpoint = new URL(endpointUrl);
  endpoint.searchParams.set('access_token', accessToken);

  const body = new URLSearchParams();
  body.set('image', base64);
  Object.entries(extraBody).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '') body.set(key, String(value));
  });

  const response = await fetchWithTimeout(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'application/json',
    },
    body,
  }, '百度图像检测');
  const data = await response.json();

  if (!response.ok || data.error_code) {
    const error = new Error(data.error_msg || `百度接口请求失败：${response.status}`);
    error.code = data.error_code || 'BAIDU_FORM_ENDPOINT_FAILED';
    throw error;
  }

  return data;
}

async function identifyWithBaiduObjectDetect(payload) {
  const endpoint = process.env.BAIDU_OBJECT_DETECT_ENDPOINT || OBJECT_DETECT_ENDPOINT;
  const raw = await callBaiduFormEndpoint(payload, endpoint);
  return mapObjectDetectResult(raw, 'objectDetect');
}

async function identifyWithBaiduMultiObject(payload) {
  const endpoint = process.env.BAIDU_MULTI_OBJECT_DETECT_ENDPOINT || MULTI_OBJECT_DETECT_ENDPOINT;
  const raw = await callBaiduFormEndpoint(payload, endpoint);
  return mapObjectDetectResult(raw, 'multiObject');
}

function getRecognitionProviders() {
  const raw = process.env.BAIDU_RECOGNITION_SCOPE || 'animal,plant';
  const selected = raw
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item === 'animal' || item === 'plant');
  return selected.length ? selected : ['animal'];
}

function getCombinationScenes() {
  const raw = process.env.BAIDU_COMBINATION_SCENES || 'animal,plant,advanced_general';
  const selected = raw
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item === 'animal' || item === 'plant' || item === 'advanced_general');
  return selected.length ? selected : ['animal', 'plant'];
}

function getIdentifyMode() {
  return process.env.BAIDU_IDENTIFY_MODE || 'combination';
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function sortRecognitionResults(results) {
  return results.sort((a, b) => {
    const aIsGeneral = a.source === 'baidu-advanced-general' ? 1 : 0;
    const bIsGeneral = b.source === 'baidu-advanced-general' ? 1 : 0;
    return aIsGeneral - bIsGeneral || b.confidence - a.confidence;
  });
}

function sceneConfigForCombination(scene) {
  if (scene === 'advanced_general') {
    return {
      baike_num: process.env.BAIDU_GENERAL_BAIKE_NUM || process.env.BAIDU_BAIKE_NUM || '1',
    };
  }

  const config = getProviderConfig(scene);
  return {
    top_num: config.topNum,
    baike_num: config.baikeNum,
  };
}

function mapCombinationScene(scene, sceneResult, logId) {
  if (!sceneResult || sceneResult.error_code) {
    const error = new Error(sceneResult?.error_msg || `${scene} 识别不可用`);
    error.code = sceneResult?.error_code || 'BAIDU_SCENE_FAILED';
    throw error;
  }

  const raw = {
    ...sceneResult,
    log_id: logId,
  };

  if (scene === 'advanced_general') return mapAdvancedGeneralResult(raw);
  return mapBaiduResult(raw, scene);
}

async function identifyWithBaiduCombination({ imageDataUrl }, sceneOverride = null) {
  const base64 = stripDataUrl(imageDataUrl);
  if (!base64) {
    const error = new Error('没有收到图片数据');
    error.code = 'IMAGE_REQUIRED';
    throw error;
  }

  const accessToken = await getBaiduAccessToken();
  const scenes = Array.isArray(sceneOverride) && sceneOverride.length ? sceneOverride : getCombinationScenes();
  const endpoint = new URL(process.env.BAIDU_COMBINATION_ENDPOINT || COMBINATION_ENDPOINT);
  endpoint.searchParams.set('access_token', accessToken);

  const sceneConf = Object.fromEntries(
    scenes.map((scene) => [scene, sceneConfigForCombination(scene)]),
  );

  const response = await fetchWithTimeout(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json;charset=utf-8',
      Accept: 'application/json',
    },
    body: JSON.stringify({
      image: base64,
      scenes,
      sceneConf,
    }),
  }, '百度组合识别');
  const data = await response.json();

  if (!response.ok || data.error_code) {
    const error = new Error(data.error_msg || `百度组合识别请求失败：${response.status}`);
    error.code = data.error_code || 'BAIDU_COMBINATION_FAILED';
    throw error;
  }

  const successful = [];
  const failures = [];

  for (const scene of scenes) {
    try {
      successful.push(mapCombinationScene(scene, data?.result?.[scene], data.log_id));
    } catch (error) {
      failures.push(error);
    }
  }

  sortRecognitionResults(successful);

  if (successful.length) return successful[0];
  throw failures[0] || new Error('百度组合识别没有返回可用结果');
}

async function identifyWithBaiduObjectRecognition({ imageDataUrl, fileName = '', scene = '' }, { searchMode = 'disabled' } = {}) {
  const base64 = stripDataUrl(imageDataUrl);
  if (!base64) {
    const error = new Error('没有收到图片数据');
    error.code = 'IMAGE_REQUIRED';
    throw error;
  }

  const accessToken = await getBaiduAccessToken();
  const endpoint = new URL(process.env.BAIDU_OBJECT_RECOGNITION_ENDPOINT || OBJECT_RECOGNITION_ENDPOINT);
  endpoint.searchParams.set('access_token', accessToken);

  const prompt = [
    '请识别图片中的主要自然观察对象。只返回 JSON，不要 Markdown，不要解释。',
    'JSON 字段：name、latin、category、group、confidence、intro、fact、hint、safety、visualEvidence、candidates。',
    'category 只能从 昆虫、植物、鸟类、哺乳动物、爬行动物、两栖动物、其他 中选择。',
    '如果无法确认具体物种，name 写“待确认自然观察”，confidence 不超过 55。',
    '面向儿童自然观察，避免“捕获、抓到、战斗”等文案，强调保持距离、不触碰。',
    fileName ? `照片文件名：${fileName}` : '',
    scene ? `观察场景：${scene}` : '',
  ].filter(Boolean).join('\n');

  const response = await fetchWithTimeout(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json;charset=utf-8',
      Accept: 'application/json, text/event-stream',
    },
    body: JSON.stringify({
      stream: true,
      search_mode: searchMode,
      messages: [
        {
          role: 'user',
          content: [
            {
              type: 'image_url',
              image_url: {
                url: imageDataUrl,
              },
            },
            {
              type: 'text',
              text: prompt,
            },
          ],
        },
      ],
    }),
  }, searchMode === 'required' ? '百度识万物搜索增强' : '百度看图识万物');

  const rawText = await response.text();
  if (!response.ok) {
    let message = `百度看图识万物请求失败：${response.status}`;
    try {
      const data = JSON.parse(rawText);
      message = data.error_msg || data.message || message;
    } catch {
      if (rawText.trim()) message = rawText.trim().slice(0, 160);
    }
    const error = new Error(message);
    error.code = 'BAIDU_OBJECT_RECOGNITION_FAILED';
    throw error;
  }

  return mapObjectRecognitionResult(rawText);
}

async function identifyWithBaiduSearchEnhanced(payload) {
  let searchResult = null;
  let searchError = null;

  try {
    searchResult = await identifyWithBaiduObjectRecognition(payload, { searchMode: 'required' });
  } catch (error) {
    searchError = error;
  }

  if (searchResult && !isWeakRecognitionResult(searchResult)) {
    return searchResult;
  }

  const fallbackAttempts = await Promise.allSettled([
    identifyWithBaiduCombination(payload).then((result) => ({
      result,
      note: '搜索增强没有给出明确物种，已自动改用动物、植物和通用组合识别兜底。',
    })),
    identifyWithBaiduSequential(payload).then((result) => ({
      result,
      note: '搜索增强没有给出明确物种，已自动改用独立动物/植物识别接口兜底。',
    })),
  ]);

  const fallbackResults = fallbackAttempts
    .filter((item) => item.status === 'fulfilled' && item.value?.result)
    .map((item) => item.value)
    .sort((a, b) => normalizeConfidence(b.result.confidence) - normalizeConfidence(a.result.confidence));

  const strongFallback = fallbackResults.find((item) => !isWeakRecognitionResult(item.result));
  if (strongFallback) {
    return withSearchFallbackNote(strongFallback.result, strongFallback.note);
  }

  const weakFallback = fallbackResults[0];
  if (weakFallback) {
    return withSearchFallbackNote(
      weakFallback.result,
      '搜索增强没有给出明确物种，其他兜底接口也只给出低可信线索，建议换角度再拍一张。',
    );
  }

  const fallbackError = fallbackAttempts.find((item) => item.status === 'rejected')?.reason;
  if (searchResult) {
    return withSearchFallbackNote(
      searchResult,
      '搜索增强没有给出明确物种，其他兜底接口也暂时没有更可靠结果，建议换角度再拍一张。',
    );
  }

  if (searchError || fallbackError) {
    const error = searchError || fallbackError;
    if (error?.code === 'UPSTREAM_TIMEOUT') {
      return withSearchFallbackNote(
        {
          source: 'baidu-search-timeout',
          speciesId: 'baidu-search-timeout',
          speciesName: '待确认自然观察',
          latin: '',
          category: '其他',
          group: '其他',
          confidence: 40,
          safety: safetyFor('', '其他'),
          intro: '这次联网识别没有及时返回可靠结果，可以换个角度再拍一张，或改用“昆虫/动物”接口。',
          fact: '近距离昆虫照片很容易因为角度、光线和幼虫阶段导致识别不稳定。',
          hint: '尽量拍到完整身体、头部、叶片或寄主植物，再试一次。',
          candidates: [],
          visualEvidence: [],
        },
        '联网识别接口超时，已停止继续等待，建议换用“昆虫/动物”或重新拍摄。',
      );
    }

    throw error;
  }

  throw new Error('搜索增强没有返回可用结果');
}

async function identifyWithBaiduImageUnderstanding({ imageDataUrl, fileName = '', scene = '' }) {
  const base64 = stripDataUrl(imageDataUrl);
  if (!base64) {
    const error = new Error('没有收到图片数据');
    error.code = 'IMAGE_REQUIRED';
    throw error;
  }

  const accessToken = await getBaiduAccessToken();
  const endpoint = new URL(process.env.BAIDU_IMAGE_UNDERSTANDING_ENDPOINT || IMAGE_UNDERSTANDING_ENDPOINT);
  endpoint.searchParams.set('access_token', accessToken);

  const prompt = [
    '请理解这张自然观察照片，并只返回 JSON。',
    '字段：name、category、group、confidence、intro、fact、hint、safety、visualEvidence、candidates。',
    '如果不能确认物种，name 写“图像内容理解结果”，confidence 不超过 65。',
    fileName ? `照片文件名：${fileName}` : '',
    scene ? `观察场景：${scene}` : '',
  ].filter(Boolean).join('\n');

  const response = await fetchWithTimeout(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json;charset=utf-8',
      Accept: 'application/json, text/event-stream',
    },
    body: JSON.stringify({
      image: base64,
      prompt,
      messages: [
        {
          role: 'user',
          content: [
            {
              type: 'image_url',
              image_url: {
                url: imageDataUrl,
              },
            },
            {
              type: 'text',
              text: prompt,
            },
          ],
        },
      ],
    }),
  }, '百度图像内容理解');

  const rawText = await response.text();
  if (!response.ok) {
    let message = `百度图像内容理解请求失败：${response.status}`;
    try {
      const data = JSON.parse(rawText);
      message = data.error_msg || data.message || message;
    } catch {
      if (rawText.trim()) message = rawText.trim().slice(0, 160);
    }
    const error = new Error(message);
    error.code = 'BAIDU_IMAGE_UNDERSTANDING_FAILED';
    throw error;
  }

  return mapImageUnderstandingResult(rawText);
}

async function identifyWithBaiduTarget(payload) {
  const target = normalizeTarget(payload.identifyTarget || payload.target || process.env.BAIDU_DEFAULT_TARGET || 'auto');

  if (target === 'plant') {
    return runBaiduTarget(target, () => identifyWithBaiduProvider(payload, 'plant'), 'baidu-plant');
  }

  if (target === 'animal' || target === 'insect') {
    return runBaiduTarget(target, () => identifyWithBaiduProvider(payload, 'animal'), 'baidu-animal');
  }

  if (target === 'general') {
    return runBaiduTarget(target, () => identifyWithBaiduProvider(payload, 'advanced_general'), 'baidu-advanced-general');
  }

  if (target === 'precise') {
    return runBaiduTarget(target, () => identifyWithBaiduObjectRecognition(payload, { searchMode: 'disabled' }), 'baidu-object-recognition');
  }

  if (target === 'search') {
    return runBaiduTarget(target, () => identifyWithBaiduSearchEnhanced(payload), 'baidu-object-recognition');
  }

  if (target === 'objectDetect') {
    return runBaiduTarget(target, () => identifyWithBaiduObjectDetect(payload), 'baidu-object-detect');
  }

  if (target === 'multiObject') {
    return runBaiduTarget(target, () => identifyWithBaiduMultiObject(payload), 'baidu-multi-object-detect');
  }

  if (target === 'understanding') {
    return runBaiduTarget(target, () => identifyWithBaiduImageUnderstanding(payload), 'baidu-image-understanding');
  }

  if (target === 'qwen') {
    return runBaiduTarget(target, () => identifyWithQwenVision(payload), 'qwen-vl');
  }

  if (target === 'deepseek') {
    return runBaiduTarget(target, () => identifyWithDeepSeekReview(payload), 'deepseek-review');
  }

  return null;
}

async function identifyWithBaiduSequential(payload) {
  const providers = getRecognitionProviders();
  const successful = [];
  const failures = [];
  const delayMs = Number(process.env.BAIDU_PROVIDER_DELAY_MS || 900);

  for (let index = 0; index < providers.length; index += 1) {
    const provider = providers[index];

    try {
      successful.push(await identifyWithBaiduProvider(payload, provider));
    } catch (error) {
      failures.push(error);
    }

    if (index < providers.length - 1 && delayMs > 0) {
      await wait(delayMs);
    }
  }

  sortRecognitionResults(successful);

  if (successful.length) return successful[0];

  throw failures[0] || new Error('百度识别失败');
}

export async function identifyWithBaidu(payload) {
  const target = normalizeTarget(payload.identifyTarget || payload.target || process.env.BAIDU_DEFAULT_TARGET || 'auto');
  const qwenConfigured = Boolean(process.env.QWEN_API_KEY || process.env.DASHSCOPE_API_KEY);

  if (target === 'auto' && qwenConfigured) {
    try {
      return attachEngineInfo(await identifyWithQwenVision(payload), 'auto', 'qwen-auto');
    } catch (error) {
      if (error?.code === 'IMAGE_REQUIRED') throw error;
    }
  }

  const routedResult = await identifyWithBaiduTarget(payload);
  if (routedResult) return routedResult;

  if (getIdentifyMode() !== 'sequential') {
    try {
      return attachEngineInfo(await identifyWithBaiduCombination(payload), 'auto');
    } catch (error) {
      if (error?.code === 'IMAGE_REQUIRED') throw error;
    }
  }

  return attachEngineInfo(await identifyWithBaiduSequential(payload), 'auto');
}

export async function identifyObservation(payload) {
  if (process.env.WANWU_MOCK_IDENTIFY === '1') {
    return {
      source: 'server-mock',
      speciesId: 'coccinella-septempunctata',
      speciesName: '七星瓢虫',
      latin: 'Coccinella septempunctata',
      category: '昆虫',
      group: '鞘翅目',
      confidence: 91,
      safety: '可以观察，不要捏它，也不要把它带回家。',
      intro: '它常在植物叶片上活动，会吃蚜虫，是花园里的小帮手。',
      fact: '它背上的七个黑点是很容易记住的识别线索。',
      hint: '找找附近的叶片上有没有蚜虫，那可能是它的食物。',
      candidates: [{ name: '七星瓢虫', confidence: 91 }],
    };
  }

  return identifyWithBaidu(payload);
}
