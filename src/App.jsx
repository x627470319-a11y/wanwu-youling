import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  ArrowLeft,
  Award,
  Bookmark,
  BookOpen,
  CalendarDays,
  Camera,
  CheckCircle2,
  ChevronRight,
  Cloud,
  Download,
  Droplets,
  Eye,
  Feather,
  FileText,
  Filter,
  Grid2X2,
  Home,
  ImagePlus,
  Info,
  KeyRound,
  Leaf,
  Loader2,
  LockKeyhole,
  Map,
  MapPin,
  Moon,
  PawPrint,
  Printer,
  RotateCcw,
  Search,
  Settings,
  ShieldCheck,
  Share2,
  Smartphone,
  Sparkles,
  Star,
  Sun,
  Trophy,
  UploadCloud,
  User,
  Wifi,
  X,
} from 'lucide-react';
import {
  achievements,
  categoryColors,
  commonAtlasEntries,
  demoRecords,
  levels,
  localNatureGuides,
  natureTasks,
  sceneOptions,
  seasonalGuides,
  specialBadges,
  speciesCatalog,
} from './data';
import { calculateGrowth } from './growth';
import {
  clearIdentifyHistory,
  clearRecords,
  getStorageScope,
  loadIdentifyHistory,
  loadRecords,
  saveIdentifyHistory,
  saveRecords,
} from './storage';
import { compressImage, fetchReferenceImages, identifyObservation, isLikelyImageFile } from './ai';
import {
  adminLogin,
  createAdminBackup,
  createAdminInvite,
  clearAdminUserRecords,
  fetchAdminBackups,
  fetchAdminInvites,
  fetchAdminLogs,
  fetchAdminSummary,
  fetchAdminUser,
  fetchAdminUsers,
  fetchCloudRecords,
  getAdminBackupDownloadUrl,
  getAdminUserRecordsExportUrl,
  getAuthState,
  loginAccount,
  logoutAccount,
  registerAccount,
  saveCloudRecords,
  startGuestAccount,
  updateAdminInvite,
  updateAdminUser,
} from './authApi';

const tabs = [
  { id: 'capture', label: '观察', icon: Camera },
  { id: 'atlas', label: '图鉴', icon: BookOpen },
  { id: 'history', label: '历史', icon: CalendarDays },
  { id: 'growth', label: '成长', icon: Trophy },
  { id: 'settings', label: '设置', icon: Settings },
];

const identifyHistoryLimit = 30;

const ageRangeOptions = ['6岁以下', '6-8岁', '9-12岁', '13岁以上', '家长'];
const usageModeOptions = ['孩子自己使用', '家长陪同使用', '亲子一起使用'];
const interestOptions = ['昆虫', '鸟类', '植物', '小型动物', '夜间自然', '水边生命'];
const placeOptions = ['家附近', '小区花园', '学校', '公园', '乡村', '水边'];
const playStyleOptions = ['拍照识别', '点亮图鉴', '收集徽章', '每日任务', '观察笔记', '分享卡片'];
const experienceOptions = ['刚刚开始', '认识一些常见生物', '经常观察和记录'];
const identifyTargetOptions = [
  { value: 'auto', label: '自动', hint: '省心模式' },
  { value: 'insect', label: '昆虫/动物', hint: '动物接口' },
  { value: 'plant', label: '植物', hint: '植物接口' },
  { value: 'general', label: '通用', hint: '通用识别' },
  { value: 'object-detect', label: '主体', hint: '主体检测' },
  { value: 'multi-object', label: '多主体', hint: '多主体检测' },
  { value: 'understanding', label: '理解', hint: '内容理解' },
  { value: 'precise', label: '精确', hint: '看图识万物' },
  { value: 'search', label: '搜索增强', hint: '联网增强' },
  { value: 'qwen', label: '千问', hint: 'Qwen-VL' },
  { value: 'deepseek', label: 'DeepSeek', hint: '文本复核' },
];

const parentReviewLabels = {
  insect: { label: '动物复核', hint: '昆虫、鸟和小动物' },
  plant: { label: '植物复核', hint: '花、叶、果实和树木' },
  precise: { label: '细节复核', hint: '适合相似昆虫' },
  qwen: { label: '视觉复核', hint: '适合幼虫和复杂照片' },
};

const roleLabels = {
  guest: '游客',
  free: '普通会员',
  plus: 'Plus 会员',
  pro: 'Pro 会员',
  privileged: '特权账户',
  admin: '管理员',
};

const roleQuotaLabels = {
  guest: '累计 5 次',
  free: '每日 30 次',
  plus: '每日 50 次',
  pro: '每日 200 次',
  privileged: '每日 1000 次',
  admin: '不限制',
};

function formatCost(value = 0) {
  const numeric = Number(value || 0);
  if (!numeric) return '未配置';
  return `¥${numeric.toFixed(numeric >= 1 ? 2 : 4)}`;
}

function formatBytes(value = 0) {
  const bytes = Number(value || 0);
  if (!bytes) return '0 KB';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function formatRoleUsage(items = []) {
  if (!items.length) return '暂无成功识别';
  return items.map((item) => `${roleLabels[item.role] || item.role} ${item.count}`).join(' / ');
}

function formatLimitValue(value) {
  return value === null || value === undefined ? '不限' : value;
}

function getRecordTimestamp(record) {
  const time = new Date(record?.updatedAt || record?.createdAt || 0).getTime();
  return Number.isFinite(time) ? time : 0;
}

function sortRecords(records) {
  return [...records].sort((a, b) => getRecordTimestamp(b) - getRecordTimestamp(a));
}

function mergeObservationRecords(localRecords = [], cloudRecords = []) {
  const merged = new globalThis.Map();
  [...cloudRecords, ...localRecords].forEach((record) => {
    if (!record || typeof record !== 'object') return;
    const key = record.id || `${record.speciesId || record.speciesName || 'record'}-${record.createdAt || Math.random()}`;
    const existing = merged.get(key);
    if (!existing || getRecordTimestamp(record) >= getRecordTimestamp(existing)) {
      merged.set(key, record);
    }
  });
  return sortRecords([...merged.values()]);
}

function getAdminUserQuotaTone(user) {
  if (!user.enabled) return 'disabled';
  if (user.dailyLimit === null || user.dailyLimit === undefined) return 'normal';
  const ratio = Number(user.todayCount || 0) / Math.max(1, Number(user.dailyLimit || 1));
  if (ratio >= 1) return 'danger';
  if (ratio >= 0.8) return 'warning';
  return 'normal';
}

const defaultDraft = {
  scene: 'nearby',
  identifyTarget: 'auto',
  safeObservation: false,
  note: '',
  imageDataUrl: '',
  fileName: '',
  imageQueue: [],
};

function createPhotoQueueId(fileName = '') {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `photo-${crypto.randomUUID()}`;
  }

  return `photo-${Date.now().toString(36)}-${fileName}-${Math.random().toString(36).slice(2, 8)}`;
}

function getDraftImageQueue(draft = {}) {
  const queued = Array.isArray(draft.imageQueue)
    ? draft.imageQueue.filter((item) => item?.imageDataUrl)
    : [];
  if (queued.length) return queued;
  if (!draft.imageDataUrl) return [];
  return [
    {
      id: 'current-photo',
      imageDataUrl: draft.imageDataUrl,
      fileName: draft.fileName || 'observation.jpg',
    },
  ];
}

const identificationStatusCopy = {
  confirmed: {
    label: '已确认',
    tone: 'confirmed',
    modalKicker: '确认后收录',
    modalTitle: '补充本次观察',
    modalCopy: '地点和行为可以稍后再写，现在确认后会点亮图鉴。',
    actionLabel: '点亮图鉴',
    collectionTitle: '图鉴已点亮',
    collectionCopy: '本次发现已作为新的观察记录收录。',
  },
  uncertain: {
    label: '待确认',
    tone: 'uncertain',
    modalKicker: '待确认记录',
    modalTitle: '先保存线索',
    modalCopy: '不确定也没关系。先保存为待确认观察，不计入等级进度，之后可以和家人一起核对。',
    actionLabel: '保存待确认',
    collectionTitle: '待确认观察已保存',
    collectionCopy: '这条记录会留在自然馆里，确认后再点亮图鉴。',
  },
};

function getRecordIdentificationStatus(record) {
  return record?.identificationStatus === 'uncertain' ? 'uncertain' : 'confirmed';
}

function isConfirmedObservation(record) {
  return getRecordIdentificationStatus(record) === 'confirmed';
}

function getConfirmationPrompt(result) {
  if (!result || result.confidence < 45 || inferDisplayCategory(result) === '待确认类群') {
    return {
      title: '这次需要一起确认',
      copy: 'AI 只能给出初步线索。照片角度、光线或相似物种都会影响结果，建议先保存为待确认。',
      primaryLabel: '确认是它',
      secondaryLabel: '不确定，先存线索',
      recommendedStatus: 'uncertain',
    };
  }

  if (result.confidence < 82) {
    return {
      title: '你觉得像它吗？',
      copy: '结果有一定参考价值，但最好再看看地点、行为和其他可能，确认后再点亮图鉴。',
      primaryLabel: '确认是它',
      secondaryLabel: '不确定，先待确认',
      recommendedStatus: 'confirmed',
    };
  }

  return {
    title: '请你最后确认',
    copy: 'AI 认为特征比较清晰。点亮图鉴前，仍建议你看一眼照片和名称是否对得上。',
    primaryLabel: '确认并收录',
    secondaryLabel: '先存为待确认',
    recommendedStatus: 'confirmed',
  };
}

function getSpecies(speciesId) {
  return speciesCatalog.find((species) => species.id === speciesId) || speciesCatalog[0];
}

function formatTime(value) {
  return new Intl.DateTimeFormat('zh-CN', {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(value));
}

function formatDate(value) {
  return new Intl.DateTimeFormat('zh-CN', {
    month: 'long',
    day: 'numeric',
  }).format(new Date(value));
}

function createDemoPhoto(record) {
  const species = getSpecies(record.speciesId);
  return {
    '--photo-start': species.palette[0],
    '--photo-end': species.palette[1],
  };
}

function getPublicAsset(path) {
  return `${import.meta.env.BASE_URL}${path.replace(/^\/+/, '')}`;
}

function getCommonAtlasEntryById(id) {
  return commonAtlasEntries.find((entry) => entry.id === id) || commonAtlasEntries[0];
}

function getGuidePreviewEntry(item, contextLabel) {
  const name = item.name || '';
  const directMatch = commonAtlasEntries.find((entry) => name.includes(entry.name) || entry.name.includes(name));
  const aliasRules = [
    { pattern: /蜻蜓|水边/, id: 'companion-dragonfly' },
    { pattern: /蝉|鸣虫/, id: 'companion-dragonfly' },
    { pattern: /蝶|蝴蝶|蜜蜂|飞/, id: 'companion-butterfly' },
    { pattern: /瓢虫|甲虫|虫/, id: 'companion-ladybug' },
    { pattern: /向阳|花|果实|种子/, id: 'companion-sunflower' },
    { pattern: /蒲公英/, id: 'companion-dandelion' },
    { pattern: /叶|常绿|落叶|新叶|树|香樟|榕|槐|银杏|紫薇/, id: 'companion-camphor' },
  ];
  const alias = aliasRules.find((rule) => rule.pattern.test(name));
  const fallbackId = item.category === '植物' ? 'companion-camphor' : 'companion-ladybug';
  const base = directMatch || getCommonAtlasEntryById(alias?.id || fallbackId);

  return {
    ...base,
    name,
    category: item.category || base.category,
    group: contextLabel || base.group,
    habitat: item.places || base.habitat,
    cue: item.hint || base.cue,
    safety: item.safety || base.safety,
    note: base.note,
  };
}

function createRecordId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }

  return `record-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function createIdentifyHistoryId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `history-${crypto.randomUUID()}`;
  }

  return `history-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function createIdentifyHistoryResult(result = {}) {
  return {
    speciesId: result.speciesId || '',
    speciesName: result.speciesName || '待确认自然观察',
    latin: result.latin || '',
    category: result.category || '',
    group: result.group || '',
    confidence: result.confidence || 0,
    intro: result.intro || '',
    fact: result.fact || '',
    hint: result.hint || '',
    safety: result.safety || '',
    source: result.source || '',
    engineLabel: result.engineLabel || '',
    engineNote: result.engineNote || '',
    identifyTarget: result.identifyTarget || '',
    notice: result.notice || '',
    baikeUrl: result.baikeUrl || '',
    referenceImage: result.referenceImage || '',
    selectedCandidateName: result.selectedCandidateName || '',
    selectedCandidateReason: result.selectedCandidateReason || '',
    selectedFromCandidates: Boolean(result.selectedFromCandidates),
    selectedCandidateReference: result.selectedCandidateReference || null,
    candidates: Array.isArray(result.candidates) ? result.candidates : [],
    visualEvidence: Array.isArray(result.visualEvidence) ? result.visualEvidence : [],
  };
}

function createIdentifyHistoryEntry(result, draft) {
  const createdAt = new Date().toISOString();
  const savedResult = createIdentifyHistoryResult(result);

  return {
    id: createIdentifyHistoryId(),
    status: 'unconfirmed',
    result: savedResult,
    speciesId: savedResult.speciesId,
    speciesName: savedResult.speciesName,
    latin: savedResult.latin,
    category: savedResult.category,
    group: savedResult.group,
    confidence: savedResult.confidence,
    scene: draft.scene,
    identifyTarget: result?.identifyTarget || draft.identifyTarget || 'auto',
    fileName: draft.fileName || '',
    note: draft.note || '',
    photo: draft.imageDataUrl || '',
    createdAt,
    updatedAt: createdAt,
  };
}

function updateIdentifyHistoryWithResult(history, historyId, result, updates = {}) {
  if (!historyId) return history;
  const savedResult = createIdentifyHistoryResult(result);
  const updatedAt = new Date().toISOString();

  return history.map((entry) => (
    entry.id === historyId
      ? {
          ...entry,
          ...updates,
          result: savedResult,
          speciesId: savedResult.speciesId,
          speciesName: savedResult.speciesName,
          latin: savedResult.latin,
          category: savedResult.category,
          group: savedResult.group,
          confidence: savedResult.confidence,
          identifyTarget: savedResult.identifyTarget || entry.identifyTarget,
          updatedAt,
        }
      : entry
  ));
}

function sortIdentifyHistory(history = []) {
  return [...history].sort((a, b) => getRecordTimestamp(b) - getRecordTimestamp(a));
}

function isSameDay(left, right) {
  const a = new Date(left);
  const b = new Date(right);
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

function getTodayTaskStates(records, date = new Date()) {
  const todayRecords = records.filter((record) => record.createdAt && isSameDay(record.createdAt, date));
  const daySeed = Math.floor(date.getTime() / 86400000);
  const pickedTasks = natureTasks
    .map((_, index) => natureTasks[(daySeed + index) % natureTasks.length])
    .slice(0, 3);

  return pickedTasks.map((task) => ({
    ...task,
    completed: task.test({ records, todayRecords }),
  }));
}

function getCurrentSeasonGuide(date = new Date()) {
  const month = date.getMonth();
  return seasonalGuides.find((guide) => guide.months.includes(month)) || seasonalGuides[0];
}

function getLocalGuideById(id) {
  return localNatureGuides.find((guide) => guide.id === id) || localNatureGuides[0];
}

function getLocalGuideIdByCoordinates(latitude, longitude) {
  if (longitude >= -170 && longitude <= -50) return 'north-america';

  if (longitude >= 73 && longitude <= 135 && latitude >= 18 && latitude <= 54) {
    if (latitude < 26) return 'south-china';
    if (latitude <= 34 && longitude >= 105) return 'east-china';
    if (latitude >= 34) return 'north-china';
    return 'east-china';
  }

  if (latitude < 25) return 'south-china';
  if (latitude > 35) return 'north-china';
  return 'generic';
}

const habitatTypes = [
  { id: 'nearby', label: '家附近', icon: Home, clue: '留意墙角、路边、小区绿化带。' },
  { id: 'garden', label: '花园', icon: Leaf, clue: '花、叶片背面和盆栽附近常有发现。' },
  { id: 'forest', label: '森林', icon: Map, clue: '树干、落叶和灌木层藏着很多线索。' },
  { id: 'wetland', label: '湿地', icon: MapPin, clue: '水边草叶、池塘边缘和潮湿地带更容易遇到。' },
  { id: 'sky', label: '天空', icon: Feather, clue: '抬头观察飞行、停栖和羽色。' },
  { id: 'water', label: '水域', icon: Droplets, clue: '岸边、水面和浅水处会留下活动痕迹。' },
  { id: 'night', label: '夜间世界', icon: Moon, clue: '夜晚只在安全环境下观察，使用柔和光线。' },
];

const categoryClassNames = {
  昆虫: '昆虫纲',
  鸟类: '鸟纲',
  两栖动物: '两栖纲',
  哺乳动物: '哺乳纲',
  植物: '植物界',
};

const highRiskPattern = /虎|狮|豹|熊|狼|野猪|鳄|毒蛇|蛇|蝮|眼镜蛇|蜂群|马蜂|胡蜂|黄蜂|蜈蚣|蝎/;
const distanceRiskPattern = /猴|猕猴|狐狸|獾|猛禽|鹰|隼|鸮|大型|野生哺乳/;

function getEntityKey(item) {
  return item?.speciesId || item?.speciesName || item?.name || '';
}

function isSameSpecies(record, item) {
  const recordKey = getEntityKey(record);
  const itemKey = getEntityKey(item);
  return Boolean(recordKey && itemKey && recordKey === itemKey);
}

function hasObservedSpecies(records, item) {
  return records.some((record) => isSameSpecies(record, item));
}

function uniqueOrderedSpecies(records) {
  const keys = [];
  records.forEach((record) => {
    const key = getEntityKey(record);
    if (key && !keys.includes(key)) keys.push(key);
  });
  return keys;
}

function getAtlasNumber(item, records = []) {
  const catalogIndex = speciesCatalog.findIndex((species) => species.id === item?.speciesId || species.name === item?.speciesName);
  if (catalogIndex >= 0) return `N-${String(catalogIndex + 1).padStart(3, '0')}`;

  const keys = uniqueOrderedSpecies(records);
  const recordIndex = keys.indexOf(getEntityKey(item));
  if (recordIndex >= 0) return `N-${String(recordIndex + speciesCatalog.length + 1).padStart(3, '0')}`;

  const key = getEntityKey(item) || item?.scientificName || item?.description || 'unknown';
  const hash = Array.from(key).reduce((sum, char) => sum + char.charCodeAt(0), 0);
  return `N-${String(800 + (hash % 180)).padStart(3, '0')}`;
}

function normalizeCategory(value) {
  if (!value || value === '其他') return '待确认类群';
  return value;
}

function normalizeGroup(value) {
  if (!value || value === '其他') return '待补充分类';
  return value;
}

function getTrustProfile(confidence = 0) {
  if (confidence >= 82) return { label: '高度可信', tone: 'high', copy: '特征比较清晰，适合先收录后继续观察。' };
  if (confidence >= 58) return { label: '中等可信', tone: 'mid', copy: '建议再补充角度、地点或行为线索。' };
  return { label: '需要确认', tone: 'low', copy: '这次线索不足，先作为待确认记录。' };
}

function getCandidateConfidenceLabel(confidence = 0) {
  if (confidence >= 70) return '较接近';
  if (confidence >= 45) return '有可能';
  return '仅供参考';
}

function getFriendlyIdentifyError(error) {
  const message = `${error?.message || ''}`;
  if (/超时|timeout/i.test(message)) return '识别等待太久了。照片已保留，请检查网络后再试。';
  if (/API_KEY|接口权限|没有.*权限|缺少.*KEY/i.test(message)) return '识别服务暂时不可用。照片已保留，请稍后再试。';
  if (/非动物|非植物|主体|目标|继续尝试/.test(message)) return '照片里的主体不够清楚，可以换个角度或靠近一些再拍。';
  return message || '这次没有认出来。照片已保留，可以换个角度再试。';
}

function getTaxonomyTags(result) {
  const category = inferDisplayCategory(result);
  const group = inferDisplayGroup(result, category);
  const name = result?.speciesName || '';
  const tags = [categoryClassNames[category] || category, group];

  if (/虎|豹|狮|猫/.test(name)) tags.push('猫科');
  else if (/犬|狼|狐/.test(name)) tags.push('犬科');
  else if (/蛾|蝶|蝴蝶|凤蝶/.test(name)) tags.push('鳞翅目');
  else if (/蜻蜓/.test(name)) tags.push('蜻蜓目');
  else if (/瓢虫|甲虫/.test(name)) tags.push('鞘翅目');
  else if (result?.category === '植物') tags.push('植物观察');
  else if (result?.category === '鸟类') tags.push('野外鸟类');

  return [...new Set(tags.filter(Boolean).filter((item) => item !== '其他'))].slice(0, 4);
}

function inferDisplayCategory(result) {
  const category = normalizeCategory(result?.category);
  if (category !== '待确认类群') return category;

  const text = `${result?.speciesName || ''} ${result?.group || ''}`;
  if (/虎|狮|豹|猫|熊|狼|狐|犬|狗|鼠|兔|猴|鹿|猪|牛|羊|蝙蝠|猬/.test(text)) return '哺乳动物';
  if (/鸟|雀|鹭|鸦|鸽|鹰|燕|鹊|鸫|鹎|鹀|啄木鸟|雁|鸭|鹤/.test(text)) return '鸟类';
  if (/蛙|蟾|蝾螈|娃娃鱼/.test(text)) return '两栖动物';
  if (/蛇|蜥|龟|鳖|壁虎|鳄/.test(text)) return '爬行动物';
  if (/虫|蝶|蛾|蜻蜓|豆娘|蜂|蚁|蝉|甲|瓢虫|天牛|蟋蟀|螳螂|蚱蜢|蝗|蚊|蝇|蛛/.test(text)) return '昆虫';
  if (/植物|花|草|树|叶|果|菊|葵|兰|莲|竹|藤|蕨|苔/.test(text)) return '植物';
  return category;
}

function inferDisplayGroup(result, category) {
  const group = normalizeGroup(result?.group);
  if (group !== '待补充分类') return group;

  const name = result?.speciesName || '';
  if (/虎|狮|豹|猫|熊|狼|狐|犬|狗/.test(name)) return '食肉目';
  if (/鼠/.test(name)) return '啮齿目';
  if (/兔/.test(name)) return '兔形目';
  if (/猴/.test(name)) return '灵长目';
  if (/鹿|牛|羊|猪/.test(name)) return '偶蹄目';
  if (/蝶|蛾/.test(name)) return '鳞翅目';
  if (/蜻蜓|豆娘/.test(name)) return '蜻蜓目';
  if (/瓢虫|甲虫|天牛|锹甲/.test(name)) return '鞘翅目';
  if (/蜂|蚁/.test(name)) return '膜翅目';
  if (category === '鸟类') return '鸟纲';
  if (category === '植物') return '植物界';
  return group;
}

function getSafetyProfile(result) {
  const text = `${result?.speciesName || ''} ${result?.category || ''} ${result?.group || ''} ${result?.safety || ''}`;
  if (!result || (result.confidence || 0) < 35) {
    return {
      level: '无法判断',
      tone: 'unknown',
      title: '先保持距离',
      copy: '画面线索不足，不触碰、不投喂，等成年人一起确认。',
      icon: Info,
    };
  }

  if (highRiskPattern.test(text)) {
    return {
      level: '危险，请立即远离',
      tone: 'danger',
      title: '停止靠近，回到安全位置',
      copy: '不要为了拍清楚继续靠近，立刻告诉成年人，保持足够距离。',
      icon: AlertTriangle,
    };
  }

  if (distanceRiskPattern.test(text) || result.category === '哺乳动物') {
    return {
      level: '保持较远距离',
      tone: 'distance',
      title: '远距离观察',
      copy: '使用放大或裁切照片记录，不追赶、不投喂、不堵住它的去路。',
      icon: Eye,
    };
  }

  if (/毒|刺|蟾蜍|蜂|不要触碰|不触摸|不抓/.test(text) || ['两栖动物', '昆虫'].includes(result.category)) {
    return {
      level: '请勿触碰',
      tone: 'touch',
      title: '只观察，不上手',
      copy: result.category === '昆虫' ? '翅膀、触角和足都很脆弱，拍照记录即可。' : '皮肤或分泌物可能刺激皮肤，保持距离观察。',
      icon: ShieldCheck,
    };
  }

  return {
    level: '温和观察',
    tone: 'gentle',
    title: '适合安静记录',
    copy: '保持距离，不打扰它的移动、取食或休息。',
    icon: Leaf,
  };
}

function getVisualEvidence(result) {
  const name = result?.speciesName || '目标生物';
  const category = result?.category || '';
  const group = result?.group || '';
  const evidence = Array.isArray(result?.visualEvidence) ? [...result.visualEvidence] : [];

  if (/虎|豹|猫/.test(name)) evidence.push('身体轮廓、毛色和条纹分布较醒目');
  if (/蛾|蝶|蝴蝶|凤蝶/.test(name) || group.includes('鳞翅')) evidence.push('翅形宽大，翅面纹路可作为重要线索');
  if (/蜻蜓/.test(name)) evidence.push('细长腹部和透明翅膀符合蜻蜓类特征');
  if (/瓢虫|甲虫/.test(name)) evidence.push('圆拱背部和硬质鞘翅是甲虫类线索');
  if (category === '鸟类') evidence.push('喙形、羽色和站姿提供了鸟类判断线索');
  if (category === '植物') evidence.push('叶形、花序或果实位置用于植物初步判断');
  if (category === '两栖动物') evidence.push('体表质感和蹲伏姿态用于区分两栖动物');

  evidence.push(`识别结果更接近「${name}」的常见外形`);
  if (result?.hint) evidence.push(result.hint.replace(/[。.!?！？]+$/, ''));
  if (result?.fact) evidence.push(result.fact.replace(/[。.!?！？]+$/, ''));

  return [...new Set(evidence)].slice(0, 4);
}

function getFilteredCandidates(result) {
  if (!result) return [];

  const rawCandidates = Array.isArray(result.candidates)
    ? result.candidates.filter((candidate) => candidate?.name && candidate.name !== '其他' && Number(candidate.confidence || 0) > 0)
    : [];
  const speciesName = result.speciesName && result.speciesName !== '其他' ? result.speciesName : '';
  const sameAsPrimary = rawCandidates.find((candidate) => candidate.name === speciesName);
  const primaryCandidate = speciesName
    ? {
        ...(sameAsPrimary || {}),
        name: speciesName,
        latin: sameAsPrimary?.latin || result.latin || '',
        confidence: sameAsPrimary?.confidence || result.confidence || 0,
        reason:
          sameAsPrimary?.reason ||
          result.selectedCandidateReason ||
          result.hint ||
          result.intro ||
          'AI 当前认为这是最可能的方向，建议对照参考图和现场特征继续确认。',
        group: sameAsPrimary?.group || result.group || result.category || '',
        imageUrl: sameAsPrimary?.imageUrl || result.referenceImage || '',
        baikeUrl: sameAsPrimary?.baikeUrl || result.baikeUrl || '',
        isPrimaryResult: true,
      }
    : null;

  const candidates = [];
  const seen = new Set();
  const addCandidate = (candidate) => {
    if (!candidate?.name || candidate.name === '其他') return;
    const key = `${candidate.name}|${candidate.latin || ''}`;
    if (seen.has(key)) return;
    seen.add(key);
    candidates.push(candidate);
  };

  addCandidate(primaryCandidate);
  rawCandidates
    .filter((candidate) => candidate.name !== speciesName)
    .sort((a, b) => Number(b.confidence || 0) - Number(a.confidence || 0))
    .forEach(addCandidate);

  return candidates;
}

function createCandidateSpeciesId(candidate) {
  return `candidate-${sanitizeFileName(candidate?.name || 'nature').toLowerCase()}`;
}

function getCandidateReferenceKey(candidate) {
  return `${candidate?.name || ''}|${candidate?.latin || ''}`;
}

function getInlineCandidateReference(candidate, result) {
  const imageUrl = candidate?.imageUrl || (candidate?.isPrimaryResult ? result?.referenceImage : '');
  if (!imageUrl) return null;

  return {
    imageUrl,
    thumbnailUrl: imageUrl,
    source: candidate?.isPrimaryResult ? '首选结果参考图' : '候选结果参考图',
    pageUrl: candidate?.baikeUrl || (candidate?.isPrimaryResult ? result?.baikeUrl : '') || '',
    license: '',
  };
}

function getCandidateReferences(candidate, result, referenceState) {
  const references = [
    getInlineCandidateReference(candidate, result),
    ...(Array.isArray(referenceState?.images) ? referenceState.images : []),
  ].filter(Boolean);
  const seen = new Set();

  return references.filter((item) => {
    const key = item.imageUrl || item.thumbnailUrl || item.pageUrl || item.title;
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function normalizeReferenceText(value = '') {
  return `${value}`
    .toLowerCase()
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/[()（）【】[\]{}.,，。:：;；"'“”‘’/\\|_-]/g, ' ')
    .replace(/\b(larva|larvae|nymph|adult|juvenile|egg|pupa|caterpillar|sp|spp)\b/g, ' ')
    .replace(/待确认|某种|某只|一种|可能的|自然观察|幼虫|成虫|若虫|卵|蛹|图片|参考图|首选结果|候选结果/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function getLatinNameParts(value = '') {
  return `${value}`
    .trim()
    .split(/\s+/)
    .filter((part) => /^[a-z][a-z-]+$/i.test(part) && !/^(sp|spp|larva|larvae|nymph|adult|juvenile|egg|pupa|caterpillar)$/i.test(part));
}

function hasMeaningfulTextMatch(candidateText, referenceText) {
  const candidateName = normalizeReferenceText(candidateText);
  const referenceName = normalizeReferenceText(referenceText);
  if (!candidateName || !referenceName || candidateName.length < 2) return false;
  return referenceName.includes(candidateName) || candidateName.includes(referenceName);
}

function hasLatinMatch(candidateLatin, referenceLatinOrTitle) {
  const candidateParts = getLatinNameParts(candidateLatin);
  const referenceText = normalizeReferenceText(referenceLatinOrTitle);
  if (!candidateParts.length || !referenceText) return false;

  const genus = candidateParts[0]?.toLowerCase();
  const species = candidateParts[1]?.toLowerCase();
  if (genus && species && referenceText.includes(`${genus} ${species}`)) return true;
  return Boolean(genus && genus.length >= 4 && referenceText.includes(genus));
}

function isInlineCandidateReference(reference) {
  return /首选结果参考图|候选结果参考图/.test(reference?.source || '');
}

function isCandidateReferenceReliable(candidate, reference, result) {
  if (!reference) return false;
  if (isInlineCandidateReference(reference)) return true;

  const pageUrl = reference.pageUrl || '';
  if (candidate?.baikeUrl && pageUrl === candidate.baikeUrl) return true;
  if (candidate?.isPrimaryResult && result?.baikeUrl && pageUrl === result.baikeUrl) return true;

  // A search query describes the lookup request, not the returned image.
  const referenceTitle = [reference.title, reference.latin, reference.summary].filter(Boolean).join(' ');
  if (hasMeaningfulTextMatch(candidate?.name, referenceTitle)) return true;
  if (hasLatinMatch(candidate?.latin, referenceTitle)) return true;

  return false;
}

function getReliableCandidateReferences(candidate, result, referenceState) {
  return getCandidateReferences(candidate, result, referenceState).filter((reference) =>
    isCandidateReferenceReliable(candidate, reference, result)
  );
}

function getCandidateSearchText(candidate, result) {
  return candidate?.latin || candidate?.name || result?.speciesName || 'nature';
}

function getCandidateDetailUrl(candidate, referenceImage, result) {
  const fallbackQuery = encodeURIComponent(getCandidateSearchText(candidate, result));
  return (
    candidate?.baikeUrl ||
    referenceImage?.pageUrl ||
    (candidate?.isPrimaryResult ? result?.baikeUrl : '') ||
    `https://www.inaturalist.org/search?q=${fallbackQuery}`
  );
}

function getCandidateLearningFact(candidate, result, referenceImage) {
  if (candidate?.reason) return candidate.reason;
  if (referenceImage?.summary) return referenceImage.summary;
  if (candidate?.isPrimaryResult && result?.hint) return result.hint;
  if (referenceImage?.title && referenceImage.title !== candidate?.name) {
    return `参考图库中相近的资料名是「${referenceImage.title}」，可以继续对照照片细节。`;
  }
  return '先对照体形、颜色、斑纹和出现环境，再和家人一起确认。';
}

function getCandidateLearningLinks(candidate, result, references = []) {
  const query = getCandidateSearchText(candidate, result);
  const encoded = encodeURIComponent(query);
  const links = [
    candidate?.baikeUrl ? { label: '百科资料', url: candidate.baikeUrl } : null,
    result?.baikeUrl && candidate?.isPrimaryResult ? { label: '首选百科', url: result.baikeUrl } : null,
    references.find((item) => item?.pageUrl)?.pageUrl
      ? { label: '图片来源', url: references.find((item) => item?.pageUrl)?.pageUrl }
      : null,
    { label: '物种库', url: `https://www.inaturalist.org/search?q=${encoded}` },
    { label: '分布记录', url: `https://www.gbif.org/species/search?q=${encoded}` },
    { label: '资料搜索', url: `https://www.wikipedia.org/search-redirect.php?search=${encoded}&language=zh&go=Go` },
  ].filter(Boolean);
  const seen = new Set();

  return links.filter((link) => {
    if (!link.url || seen.has(link.url)) return false;
    seen.add(link.url);
    return true;
  }).slice(0, 4);
}

function applyCandidateSelection(result, candidate, referenceImage = null) {
  if (!result || !candidate?.name) return result;
  const selectedName = candidate.name;
  const selectedLatin = candidate.latin || result.latin || '';
  const selectedConfidence = candidate.confidence || result.confidence || 50;
  const selectedReason = candidate.reason || '';
  const fallbackReferenceImage = candidate.isPrimaryResult ? result.referenceImage : '';

  return {
    ...result,
    speciesId: createCandidateSpeciesId(candidate),
    speciesName: selectedName,
    latin: selectedLatin,
    confidence: selectedConfidence,
    intro: selectedReason || result.intro,
    fact: selectedReason || result.fact,
    selectedCandidateName: selectedName,
    selectedCandidateReason: selectedReason,
    selectedFromCandidates: true,
    referenceImage: referenceImage?.thumbnailUrl || referenceImage?.imageUrl || fallbackReferenceImage || '',
    selectedCandidateReference: referenceImage || null,
    candidates: result.candidates || [],
  };
}

function getResultHeadline(result, records) {
  if (!result || result.confidence < 45 || inferDisplayCategory(result) === '待确认类群') return '等待确认';
  return hasObservedSpecies(records, result) ? '再次遇见' : '新发现！';
}

function getHabitatForRecord(record) {
  const text = `${record?.speciesName || ''} ${record?.category || ''} ${record?.group || ''} ${record?.scene || ''}`;
  if (record?.scene === 'night') return habitatTypes.find((item) => item.id === 'night');
  if (/水|湿|蜻蜓|蛙|蟾蜍|鸭|鱼/.test(text)) return habitatTypes.find((item) => item.id === 'wetland');
  if (record?.category === '鸟类') return habitatTypes.find((item) => item.id === 'sky');
  if (/水域|鱼|虾|蟹/.test(text)) return habitatTypes.find((item) => item.id === 'water');
  if (record?.scene === 'nearby') return habitatTypes.find((item) => item.id === 'nearby');
  if (record?.category === '植物') return habitatTypes.find((item) => item.id === 'garden');
  return habitatTypes.find((item) => item.id === 'forest');
}

function getResearchStars(observations) {
  if (!observations.length) return 0;
  let score = 1;
  if (observations.some((record) => record.scene)) score += 1;
  if (observations.some((record) => (record.note || '').trim().length >= 4)) score += 1;
  if (new Set(observations.map((record) => new Date(record.createdAt).toDateString())).size > 1) score += 1;
  if (observations.some((record) => record.safeObservation)) score += 1;
  return Math.min(5, score);
}

function sortObservationsByTime(observations = []) {
  return [...observations].sort((a, b) => new Date(a.createdAt || 0).getTime() - new Date(b.createdAt || 0).getTime());
}

function getEntryStatusProfile(entry) {
  if (entry?.discovered) {
    return {
      tone: 'confirmed',
      label: '已点亮',
      copy: '已确认收录，继续补充观察可以提高研究完成度。',
    };
  }

  if (entry?.pendingReview) {
    return {
      tone: 'pending',
      label: '待确认',
      copy: '这是一条待确认观察，暂不计入图鉴进度。',
    };
  }

  return {
    tone: 'locked',
    label: '未发现',
    copy: '还没有观察记录，根据线索去附近找一找。',
  };
}

function getObservationSummary(entry) {
  const observations = sortObservationsByTime(entry?.observations || []);
  const confirmed = observations.filter(isConfirmedObservation);
  const pending = observations.filter((record) => getRecordIdentificationStatus(record) === 'uncertain');
  const first = observations[0];
  const latest = observations[observations.length - 1];

  return {
    total: observations.length,
    confirmed: confirmed.length,
    pending: pending.length,
    firstSeen: first ? formatDate(first.createdAt) : '未记录',
    lastSeen: latest ? formatTime(latest.createdAt) : '未记录',
  };
}

function getResearchChecklist(entry) {
  const observations = entry?.discovered
    ? (entry.observations || []).filter(isConfirmedObservation)
    : entry?.observations || [];
  const observedDays = new Set(
    observations
      .map((record) => new Date(record.createdAt || 0).toDateString())
      .filter(Boolean)
  );

  return [
    {
      label: '首次发现',
      done: observations.length > 0 && entry?.discovered,
      detail: entry?.discovered ? '已经点亮图鉴' : entry?.pendingReview ? '已保存线索，待确认后点亮' : '等待第一次观察',
    },
    {
      label: '补充地点',
      done: observations.some((record) => record.scene),
      detail: observations.some((record) => record.scene) ? '已记录模糊场景' : '可补充家附近、公园或夜间等场景',
    },
    {
      label: '补充行为',
      done: observations.some((record) => (record.note || '').trim().length >= 4),
      detail: observations.some((record) => (record.note || '').trim().length >= 4) ? '已有行为或环境备注' : '可记录它在哪里、在做什么',
    },
    {
      label: '不同日期重复观察',
      done: observedDays.size > 1,
      detail: observedDays.size > 1 ? '已经在不同日期再次遇见' : '下次再遇见时可以继续记录',
    },
    {
      label: '完成安全观察',
      done: observations.some((record) => record.safeObservation),
      detail: observations.some((record) => record.safeObservation) ? '已保持距离完成观察' : '观察时保持距离，不触碰、不惊扰',
    },
  ];
}

function getSimilarCandidatesForEntry(entry) {
  const candidates = entry?.bestRecord?.aiSummary?.candidates || [];
  return candidates
    .filter((candidate) => candidate?.name && candidate.confidence > 0)
    .filter((candidate) => candidate.name !== entry.speciesName && candidate.name !== '其他')
    .slice(0, 3);
}

function getEntrySafetyProfile(entry) {
  const source = entry?.bestRecord || entry || {};
  return getSafetyProfile({
    ...source,
    speciesName: entry?.speciesName || source.speciesName,
    category: entry?.category || source.category,
    group: entry?.group || source.group,
    confidence: source.confidence || (entry?.pendingReview ? 45 : 88),
    safety: entry?.safety || source.safety,
  });
}

function getConfirmationTips(entry) {
  const text = `${entry?.speciesName || ''} ${entry?.category || ''} ${entry?.group || ''} ${entry?.safety || ''}`;

  if (highRiskPattern.test(text)) {
    return ['不要继续靠近或追拍，只保留现有照片。', '告诉成年人，由成年人判断是否需要联系专业人员。', '后续记录只写大概场景，不公开精确位置。'];
  }

  if (entry?.category === '植物') {
    return ['补拍叶片正反面、花或果实，避免采摘不认识的植物。', '记录它是在花盆、草地、树下还是水边。', '如果有气味或汁液，不要直接触摸。'];
  }

  if (entry?.category === '鸟类') {
    return ['用远距离照片记录外形、羽色和站姿。', '可以写下叫声、飞行方向或停留位置。', '不要投喂，也不要靠近巢穴。'];
  }

  if (entry?.category === '昆虫' || /虫|蝶|蛾|蜻蜓|蜂|蚁|甲/.test(text)) {
    return ['补拍背部、侧面或翅膀纹路，保持手不接触。', '记录它停在叶片、花朵、树干还是水边。', '如果像蜂类或不确定是否有毒刺，保持更远距离。'];
  }

  return ['再拍一张更清晰的远距离照片。', '记录出现时间、地点类型和它的动作。', '不确定身份时先保存线索，之后再确认。'];
}

function getAtlasEntries(records) {
  const sourceRecords = records;
  const entries = speciesCatalog.map((species, index) => {
    const observations = sourceRecords.filter((record) => record.speciesId === species.id || record.speciesName === species.name);
    const confirmedObservations = observations.filter(isConfirmedObservation);
    const latest = confirmedObservations[0] || observations[0];
    const discovered = confirmedObservations.length > 0;
    const pendingReview = !discovered && observations.length > 0;
    const habitat = getHabitatForRecord(latest || species);

    return {
      id: species.id,
      catalogIndex: index,
      atlasNo: `N-${String(index + 1).padStart(3, '0')}`,
      discovered,
      pendingReview,
      speciesName: discovered || pendingReview ? latest.speciesName : '？？？',
      latin: species.latin,
      category: species.category,
      group: species.group,
      habitat,
      observations,
      bestRecord: latest,
      intro: species.intro,
      fact: species.fact,
      hint: species.hint,
      safety: species.safety,
      stars: getResearchStars(confirmedObservations),
      palette: species.palette,
    };
  });

  sourceRecords.forEach((record) => {
    if (entries.some((entry) => entry.id === record.speciesId || entry.speciesName === record.speciesName)) return;
    const habitat = getHabitatForRecord(record);
    const observations = sourceRecords.filter((item) => isSameSpecies(item, record));
    const confirmedObservations = observations.filter(isConfirmedObservation);
    const bestRecord = confirmedObservations[0] || observations[0];
    const discovered = confirmedObservations.length > 0;
    entries.unshift({
      id: getEntityKey(record),
      catalogIndex: -1,
      atlasNo: getAtlasNumber(record, sourceRecords),
      discovered,
      pendingReview: !discovered,
      speciesName: record.speciesName,
      latin: record.latin || '待补充学名',
      category: normalizeCategory(record.category),
      group: normalizeGroup(record.group),
      habitat,
      observations,
      bestRecord,
      intro: getRecordIntro(record),
      fact: getRecordText(record),
      hint: record.aiSummary?.hint || '补充更多照片可以提升研究完成度。',
      safety: record.aiSummary?.safety || record.safety || '保持距离观察。',
      stars: getResearchStars(confirmedObservations),
      palette: ['#0f6b7f', '#d7e9b9'],
    });
  });

  return entries;
}

function getMuseumStats(entries, records) {
  const discoveredCount = entries.filter((entry) => entry.discovered).length;
  const total = entries.length || 1;
  const weekStart = Date.now() - 1000 * 60 * 60 * 24 * 7;
  const weekly = new Set(
    records
      .filter((record) => new Date(record.createdAt).getTime() >= weekStart)
      .map((record) => getEntityKey(record))
  ).size;
  const stars = entries.reduce((sum, entry) => sum + entry.stars, 0);

  return {
    discoveredCount,
    total,
    progress: Math.round((discoveredCount / total) * 100),
    weekly,
    research: Math.round((stars / (total * 5)) * 100),
  };
}

function getHabitatProgress(entries, habitatId) {
  const scoped = entries.filter((entry) => entry.habitat?.id === habitatId);
  if (!scoped.length) return { discovered: 0, total: 0, percent: 0 };
  const discovered = scoped.filter((entry) => entry.discovered).length;
  return { discovered, total: scoped.length, percent: Math.round((discovered / scoped.length) * 100) };
}

function getRecordText(record) {
  const species = getSpecies(record.speciesId);
  return record.aiSummary?.fact || record.aiSummary?.hint || record.aiSummary?.intro || record.note || species.fact || species.intro;
}

function getShareCardText(record) {
  const source = getRecordText(record).replace(/\s+/g, ' ').trim();
  const sentences = source.split(/[。！？.!?]/).map((item) => item.trim()).filter(Boolean);
  const sentence =
    sentences.find((item) => !item.includes('学名') && !item.includes('英文名') && item.length > 6) ||
    sentences.find(Boolean) ||
    source;
  return sentence.length > 62 ? `${sentence.slice(0, 62)}...` : `${sentence}。`;
}

function getRecordIntro(record) {
  const species = getSpecies(record.speciesId);
  return record.note || record.aiSummary?.intro || record.aiSummary?.fact || species.intro;
}

function sanitizeFileName(value) {
  return (value || 'nature-card').replace(/[\\/:*?"<>|\s]+/g, '-').replace(/^-+|-+$/g, '') || 'nature-card';
}

function drawRoundRect(ctx, x, y, width, height, radius) {
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + width - radius, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + radius);
  ctx.lineTo(x + width, y + height - radius);
  ctx.quadraticCurveTo(x + width, y + height, x + width - radius, y + height);
  ctx.lineTo(x + radius, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function drawWrappedText(ctx, text, x, y, maxWidth, lineHeight, maxLines) {
  const source = `${text || ''}`.trim();
  if (!source) return y;

  const lines = [];
  let current = '';

  for (const char of source) {
    const next = current + char;
    if (ctx.measureText(next).width > maxWidth && current) {
      lines.push(current);
      current = char.trimStart();
      if (lines.length === maxLines) break;
    } else {
      current = next;
    }
  }

  if (current && lines.length < maxLines) lines.push(current);

  lines.forEach((line, index) => {
    const suffix = index === maxLines - 1 && source.length > line.length ? '...' : '';
    ctx.fillText(`${line}${suffix}`, x, y + index * lineHeight);
  });

  return y + lines.length * lineHeight;
}

function drawFittedText(ctx, text, x, y, maxWidth, options = {}) {
  const source = `${text || ''}`.trim();
  const {
    maxSize = 76,
    minSize = 44,
    weight = 950,
    color = '#17323a',
    family = '"PingFang SC", "Microsoft YaHei", sans-serif',
  } = options;
  if (!source) return maxSize;

  let size = maxSize;
  ctx.font = `${weight} ${size}px ${family}`;
  while (size > minSize && ctx.measureText(source).width > maxWidth) {
    size -= 2;
    ctx.font = `${weight} ${size}px ${family}`;
  }

  let output = source;
  if (ctx.measureText(output).width > maxWidth) {
    while (output.length > 1 && ctx.measureText(`${output}...`).width > maxWidth) {
      output = output.slice(0, -1);
    }
    output = `${output}...`;
  }

  ctx.fillStyle = color;
  ctx.fillText(output, x, y);
  return size;
}

function hexToRgba(hex, alpha = 1) {
  const normalized = `${hex || ''}`.replace('#', '');
  if (!/^[0-9a-fA-F]{6}$/.test(normalized)) return `rgba(47, 158, 103, ${alpha})`;
  const value = Number.parseInt(normalized, 16);
  const red = (value >> 16) & 255;
  const green = (value >> 8) & 255;
  const blue = value & 255;
  return `rgba(${red}, ${green}, ${blue}, ${alpha})`;
}

function loadCanvasImage(src) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = reject;
    image.crossOrigin = 'anonymous';
    image.src = src;
  });
}

function drawLeafShape(ctx, x, y, width, height, color, rotation = 0, alpha = 0.2) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rotation);
  ctx.globalAlpha = alpha;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(0, height * 0.5);
  ctx.bezierCurveTo(width * 0.22, -height * 0.08, width * 0.82, -height * 0.06, width, height * 0.48);
  ctx.bezierCurveTo(width * 0.72, height * 1.02, width * 0.18, height * 1.05, 0, height * 0.5);
  ctx.fill();
  ctx.globalAlpha = alpha * 1.25;
  ctx.strokeStyle = color;
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(width * 0.08, height * 0.5);
  ctx.quadraticCurveTo(width * 0.48, height * 0.42, width * 0.92, height * 0.5);
  ctx.stroke();
  ctx.restore();
  ctx.globalAlpha = 1;
}

function drawCoverImage(ctx, image, x, y, width, height) {
  const scale = Math.max(width / image.width, height / image.height);
  const sourceWidth = width / scale;
  const sourceHeight = height / scale;
  const sourceX = (image.width - sourceWidth) / 2;
  const sourceY = (image.height - sourceHeight) / 2;
  ctx.drawImage(image, sourceX, sourceY, sourceWidth, sourceHeight, x, y, width, height);
}

function drawContainImage(ctx, image, x, y, width, height) {
  const scale = Math.min(width / image.width, height / image.height);
  const targetWidth = image.width * scale;
  const targetHeight = image.height * scale;
  const targetX = x + (width - targetWidth) / 2;
  const targetY = y + (height - targetHeight) / 2;
  ctx.drawImage(image, targetX, targetY, targetWidth, targetHeight);
}

function canvasToBlob(canvas) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('无法生成分享图片'));
    }, 'image/png');
  });
}

async function createShareCardBlob(record, growth) {
  const canvas = document.createElement('canvas');
  canvas.width = 1080;
  canvas.height = 1440;
  const ctx = canvas.getContext('2d');
  const species = getSpecies(record.speciesId);
  const title = growth.currentLevel?.name || growth.unlockedAchievements[0]?.name || '初遇自然';
  const palette = species.palette || ['#2f9e67', '#d7e9b9'];
  const categoryColor = categoryColors[record.category] || categoryColors.其他;
  const recordNumber = String(Math.max(1, growth.totalObservations || 1)).padStart(3, '0');
  const createdLabel = formatDate(record.createdAt || new Date());
  const groupLabel = record.group || species.group || '自然伙伴';
  const latinLabel = record.latin || species.latin || 'Nature note';
  const factText = getShareCardText(record);

  const background = ctx.createLinearGradient(0, 0, 1080, 1440);
  background.addColorStop(0, '#f7fbf8');
  background.addColorStop(0.52, '#eef8f3');
  background.addColorStop(1, '#e9f4f7');
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, 1080, 1440);

  drawLeafShape(ctx, 790, -20, 360, 220, '#f1d36d', -0.28, 0.18);
  drawLeafShape(ctx, -118, 1094, 430, 282, '#72c59b', -0.16, 0.18);
  drawLeafShape(ctx, 760, 1160, 290, 180, palette[0], 0.25, 0.08);

  ctx.save();
  ctx.shadowColor = 'rgba(23, 68, 58, 0.16)';
  ctx.shadowBlur = 52;
  ctx.shadowOffsetY = 26;
  drawRoundRect(ctx, 64, 64, 952, 1312, 62);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.96)';
  ctx.fill();
  ctx.restore();

  ctx.save();
  drawRoundRect(ctx, 64, 64, 952, 1312, 62);
  ctx.clip();
  const cardWash = ctx.createLinearGradient(64, 64, 1016, 1376);
  cardWash.addColorStop(0, 'rgba(255,255,255,0.94)');
  cardWash.addColorStop(0.58, 'rgba(255,255,255,0.99)');
  cardWash.addColorStop(1, 'rgba(247,252,249,0.96)');
  ctx.fillStyle = cardWash;
  ctx.fillRect(64, 64, 952, 1312);
  ctx.restore();

  const markGradient = ctx.createLinearGradient(110, 106, 180, 176);
  markGradient.addColorStop(0, '#0f6b7f');
  markGradient.addColorStop(1, '#2f9e67');
  ctx.fillStyle = markGradient;
  drawRoundRect(ctx, 104, 104, 78, 78, 24);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.82)';
  ctx.lineWidth = 4.5;
  ctx.beginPath();
  ctx.moveTo(133, 152);
  ctx.quadraticCurveTo(130, 128, 163, 122);
  ctx.quadraticCurveTo(161, 156, 135, 160);
  ctx.stroke();

  ctx.fillStyle = '#17323a';
  ctx.font = '900 44px "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.fillText('万物有灵', 204, 138);
  ctx.fillStyle = '#6f8388';
  ctx.font = '800 23px "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.fillText('自然观察卡', 206, 176);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#8aa0a2';
  ctx.font = '800 21px "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.fillText(`${createdLabel}`, 940, 138);
  ctx.fillStyle = '#17323a';
  ctx.font = '950 28px "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.fillText(`N-${recordNumber}`, 940, 176);
  ctx.textAlign = 'left';

  ctx.save();
  ctx.shadowColor = 'rgba(16, 70, 54, 0.18)';
  ctx.shadowBlur = 34;
  ctx.shadowOffsetY = 18;
  drawRoundRect(ctx, 104, 236, 872, 690, 48);
  const heroBase = ctx.createLinearGradient(104, 236, 976, 926);
  heroBase.addColorStop(0, hexToRgba(palette[0], 0.2));
  heroBase.addColorStop(1, hexToRgba(palette[1], 0.62));
  ctx.fillStyle = heroBase;
  ctx.fill();
  ctx.restore();

  ctx.save();
  drawRoundRect(ctx, 104, 236, 872, 690, 48);
  ctx.clip();
  if (record.photo) {
    const image = await loadCanvasImage(record.photo);
    ctx.save();
    ctx.globalAlpha = 0.3;
    ctx.filter = 'blur(26px) saturate(118%)';
    drawCoverImage(ctx, image, 74, 206, 932, 750);
    ctx.restore();

    const photoWash = ctx.createLinearGradient(104, 236, 976, 926);
    photoWash.addColorStop(0, 'rgba(255,255,255,0.28)');
    photoWash.addColorStop(0.55, 'rgba(255,255,255,0.1)');
    photoWash.addColorStop(1, 'rgba(13,48,42,0.18)');
    ctx.fillStyle = photoWash;
    ctx.fillRect(104, 236, 872, 690);

    ctx.save();
    ctx.shadowColor = 'rgba(15, 55, 44, 0.2)';
    ctx.shadowBlur = 28;
    ctx.shadowOffsetY = 16;
    drawRoundRect(ctx, 144, 292, 792, 510, 38);
    ctx.fillStyle = 'rgba(255,255,255,0.7)';
    ctx.fill();
    ctx.clip();
    drawContainImage(ctx, image, 144, 292, 792, 510);
    ctx.restore();
  } else {
    const photoGradient = ctx.createLinearGradient(104, 236, 976, 926);
    photoGradient.addColorStop(0, palette[0]);
    photoGradient.addColorStop(1, palette[1]);
    ctx.fillStyle = photoGradient;
    ctx.fillRect(104, 236, 872, 690);
    drawLeafShape(ctx, 356, 420, 320, 186, '#ffffff', -0.22, 0.34);
  }

  const heroVignette = ctx.createLinearGradient(104, 650, 104, 926);
  heroVignette.addColorStop(0, 'rgba(255,255,255,0)');
  heroVignette.addColorStop(1, 'rgba(14,50,43,0.34)');
  ctx.fillStyle = heroVignette;
  ctx.fillRect(104, 650, 872, 276);

  ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
  drawRoundRect(ctx, 136, 830, 326, 56, 28);
  ctx.fill();
  ctx.fillStyle = categoryColor;
  ctx.font = '900 24px "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.fillText(record.category || '自然观察', 162, 866);
  ctx.restore();

  ctx.fillStyle = '#8aa0a2';
  ctx.font = '850 22px "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.fillText(groupLabel, 116, 982);

  const titleSize = drawFittedText(ctx, record.speciesName, 116, 1070, 848, { maxSize: 82, minSize: 48 });

  ctx.fillStyle = '#7f9598';
  ctx.font = '760 23px "PingFang SC", "Microsoft YaHei", sans-serif';
  drawWrappedText(ctx, latinLabel, 118, 1120 + Math.max(0, titleSize - 70) * 0.15, 840, 30, 1);

  ctx.fillStyle = '#425d61';
  ctx.font = '760 31px "PingFang SC", "Microsoft YaHei", sans-serif';
  drawWrappedText(ctx, factText, 118, 1188, 842, 42, 2);

  ctx.fillStyle = 'rgba(255, 248, 221, 0.88)';
  drawRoundRect(ctx, 104, 1252, 872, 92, 28);
  ctx.fill();
  ctx.fillStyle = '#f5c542';
  ctx.beginPath();
  ctx.arc(142, 1298, 15, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#8a7842';
  ctx.font = '800 20px "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.fillText('成长称号', 176, 1286);
  ctx.fillStyle = '#17323a';
  ctx.font = '900 33px "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.fillText(title, 176, 1326);
  ctx.fillStyle = '#536a6d';
  ctx.textAlign = 'right';
  ctx.font = '800 22px "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.fillText('发现 · 观察 · 记录', 936, 1310);
  ctx.textAlign = 'left';

  ctx.fillStyle = '#7f9598';
  ctx.font = '800 20px "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.fillText('自然观察 · 家庭图鉴', 104, 1376);
  ctx.textAlign = 'right';
  ctx.fillStyle = '#8da0a3';
  ctx.font = '800 20px "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.fillText('wanwu-youling', 976, 1376);
  ctx.textAlign = 'left';

  return canvasToBlob(canvas);
}

async function createMuseumShareBlob(entries, stats) {
  const canvas = document.createElement('canvas');
  canvas.width = 1080;
  canvas.height = 1440;
  const ctx = canvas.getContext('2d');
  const discoveredEntries = entries.filter((entry) => entry.discovered);
  const featuredEntries = discoveredEntries.slice(0, 6);
  const createdLabel = formatDate(new Date());

  const background = ctx.createLinearGradient(0, 0, 1080, 1440);
  background.addColorStop(0, '#f6fbf6');
  background.addColorStop(0.45, '#eef8f1');
  background.addColorStop(1, '#e8f6f8');
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, 1080, 1440);

  drawLeafShape(ctx, 770, 36, 350, 226, '#f1d36d', -0.28, 0.24);
  drawLeafShape(ctx, -96, 1060, 430, 280, '#72c59b', -0.12, 0.2);

  ctx.fillStyle = 'rgba(21, 61, 58, 0.045)';
  for (let y = 118; y <= 1290; y += 46) {
    for (let x = 76; x <= 1000; x += 46) {
      if ((x * 3 + y) % 184 === 0) {
        ctx.beginPath();
        ctx.arc(x, y, 2.1, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  ctx.save();
  ctx.shadowColor = 'rgba(23, 68, 58, 0.16)';
  ctx.shadowBlur = 56;
  ctx.shadowOffsetY = 30;
  drawRoundRect(ctx, 64, 58, 952, 1322, 64);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.94)';
  ctx.fill();
  ctx.restore();

  const markGradient = ctx.createLinearGradient(104, 104, 190, 190);
  markGradient.addColorStop(0, '#0f6b7f');
  markGradient.addColorStop(1, '#2f9e67');
  ctx.fillStyle = markGradient;
  drawRoundRect(ctx, 104, 104, 86, 86, 28);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.82)';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(136, 156);
  ctx.quadraticCurveTo(132, 128, 168, 122);
  ctx.quadraticCurveTo(166, 160, 138, 164);
  ctx.stroke();

  ctx.fillStyle = '#17323a';
  ctx.font = '900 48px "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.fillText('万物有灵', 212, 140);
  ctx.fillStyle = '#6f8388';
  ctx.font = '800 24px "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.fillText('我的自然馆', 214, 178);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#8aa0a2';
  ctx.font = '800 22px "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.fillText(createdLabel, 946, 146);
  ctx.textAlign = 'left';

  ctx.save();
  ctx.shadowColor = 'rgba(15, 61, 68, 0.22)';
  ctx.shadowBlur = 34;
  ctx.shadowOffsetY = 20;
  drawRoundRect(ctx, 104, 236, 872, 326, 42);
  const hero = ctx.createLinearGradient(104, 236, 976, 562);
  hero.addColorStop(0, '#102f37');
  hero.addColorStop(1, '#0f6b7f');
  ctx.fillStyle = hero;
  ctx.fill();
  ctx.restore();

  ctx.fillStyle = '#cfe2df';
  ctx.font = '900 28px "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.fillText('Natural Museum', 148, 306);
  ctx.fillStyle = '#ffffff';
  ctx.font = '900 70px "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.fillText('我的自然馆', 146, 384);
  ctx.fillStyle = 'rgba(255,255,255,0.78)';
  ctx.font = '800 28px "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.fillText('发现、鉴定、收录，再一点点深入研究。', 148, 438);

  const statsItems = [
    { label: '已发现', value: `${stats.discoveredCount} 种` },
    { label: '图鉴进度', value: `${stats.progress}%` },
    { label: '研究完成', value: `${stats.research}%` },
  ];
  statsItems.forEach((item, index) => {
    const x = 148 + index * 246;
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    drawRoundRect(ctx, x, 474, 206, 58, 18);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.72)';
    ctx.font = '800 18px "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.fillText(item.label, x + 20, 498);
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 30px "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.fillText(item.value, x + 108, 516);
  });

  ctx.fillStyle = '#17323a';
  ctx.font = '900 38px "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.fillText('已点亮图鉴', 104, 650);
  ctx.fillStyle = '#6f8388';
  ctx.font = '800 22px "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.fillText(discoveredEntries.length ? '这些发现已经成为自然馆的一部分。' : '自然馆还在等待第一次发现。', 104, 686);

  const tileWidth = 270;
  const tileHeight = 296;
  const startX = 104;
  const startY = 736;
  const gapX = 38;
  const gapY = 38;

  for (let index = 0; index < Math.max(4, featuredEntries.length); index += 1) {
    const entry = featuredEntries[index];
    const x = startX + (index % 3) * (tileWidth + gapX);
    const y = startY + Math.floor(index / 3) * (tileHeight + gapY);
    const palette = entry?.palette || ['#9bbf74', '#d7e9b9'];

    ctx.save();
    ctx.shadowColor = 'rgba(18, 62, 52, 0.10)';
    ctx.shadowBlur = 20;
    ctx.shadowOffsetY = 12;
    drawRoundRect(ctx, x, y, tileWidth, tileHeight, 28);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.restore();

    ctx.save();
    drawRoundRect(ctx, x, y, tileWidth, 168, 28);
    ctx.clip();
    const tileGradient = ctx.createLinearGradient(x, y, x + tileWidth, y + 168);
    tileGradient.addColorStop(0, palette[0]);
    tileGradient.addColorStop(1, palette[1]);
    ctx.fillStyle = tileGradient;
    ctx.fillRect(x, y, tileWidth, 168);

    if (entry?.bestRecord?.photo) {
      try {
        const image = await loadCanvasImage(entry.bestRecord.photo);
        ctx.globalAlpha = 0.94;
        drawCoverImage(ctx, image, x, y, tileWidth, 168);
      } catch {
        drawLeafShape(ctx, x + 72, y + 52, 118, 74, '#ffffff', -0.2, 0.42);
      }
    } else {
      drawLeafShape(ctx, x + 72, y + 52, 118, 74, '#ffffff', -0.2, 0.42);
    }
    ctx.restore();

    ctx.fillStyle = '#17323a';
    ctx.font = '900 23px "PingFang SC", "Microsoft YaHei", sans-serif';
    drawWrappedText(ctx, entry?.speciesName || '等待发现', x + 22, y + 214, tileWidth - 44, 28, 1);
    ctx.fillStyle = '#6f8388';
    ctx.font = '800 17px "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.fillText(entry?.habitat?.label || '未发现', x + 22, y + 256);
    ctx.fillStyle = entry ? '#2f9e67' : '#9aa9aa';
    ctx.font = '900 18px "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.fillText(entry?.atlasNo || 'N-???', x + 22, y + 44);
  }

  ctx.fillStyle = 'rgba(255, 248, 221, 0.92)';
  drawRoundRect(ctx, 104, 1252, 872, 86, 28);
  ctx.fill();
  ctx.fillStyle = '#8a7842';
  ctx.font = '800 22px "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.fillText('发现、观察、记录，温柔地靠近自然。', 142, 1304);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#8da0a3';
  ctx.font = '800 20px "PingFang SC", "Microsoft YaHei", sans-serif';
  ctx.fillText('wanwu-youling', 976, 1362);
  ctx.textAlign = 'left';

  return canvasToBlob(canvas);
}

function downloadBlob(blob, fileName) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  anchor.click();
  URL.revokeObjectURL(url);
}

function escapeHtml(value) {
  return `${value ?? ''}`.replace(/[&<>"']/g, (char) => {
    const entities = {
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    };
    return entities[char];
  });
}

function getSceneLabel(scene) {
  return sceneOptions.find((option) => option.value === scene)?.label || '未记录位置';
}

function formatExportDate(value, includeTime = false) {
  const date = value ? new Date(value) : new Date();
  if (Number.isNaN(date.getTime())) return '未记录时间';

  return new Intl.DateTimeFormat('zh-CN', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    ...(includeTime ? { hour: '2-digit', minute: '2-digit' } : {}),
  }).format(date);
}

function getRecentAtlasRecords(records, limit = 18) {
  const seen = new Set();
  return [...records]
    .filter((record) => record?.speciesName || record?.speciesId)
    .sort((left, right) => new Date(right.createdAt || 0) - new Date(left.createdAt || 0))
    .filter((record) => {
      const key = getEntityKey(record) || `${record.speciesName}-${record.createdAt}`;
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, limit);
}

function buildAtlasExportHtml(exportRecords, allRecords) {
  const exportDate = formatExportDate(new Date(), true);
  const categorySummary = [...new Set(exportRecords.map((record) => normalizeCategory(record.category)))]
    .filter(Boolean)
    .join(' / ') || '自然观察';
  const documentTitle = `万物有灵｜近期发现图鉴`;
  const safeRecordCount = allRecords.filter((record) => record.safeObservation).length;
  const cards = exportRecords
    .map((record) => {
      const species = getSpecies(record.speciesId);
      const category = normalizeCategory(record.category || species.category);
      const group = normalizeGroup(record.group || species.group);
      const latin = record.latin || species.latin || '待补充学名';
      const atlasNo = getAtlasNumber(record, allRecords);
      const observations = allRecords.filter((item) => isSameSpecies(item, record));
      const stars = getResearchStars(observations);
      const habitat = getHabitatForRecord(record);
      const photo = typeof record.photo === 'string' && record.photo.startsWith('data:image/') ? record.photo : '';
      const intro = getRecordIntro(record);
      const fact = getShareCardText(record);
      const note = (record.note || '').trim();
      const safety = record.safeObservation ? '已完成温柔观察：保持距离，不触碰、不惊扰。' : '未标记安全观察，建议下次补充。';
      const photoMarkup = photo
        ? `<img src="${photo}" alt="${escapeHtml(record.speciesName)} 观察照片">`
        : `<div class="photo-placeholder"><span>${escapeHtml(category.slice(0, 2))}</span></div>`;

      return `
        <article class="species-card">
          <div class="photo">${photoMarkup}</div>
          <div class="card-body">
            <div class="card-kicker">
              <span>${escapeHtml(atlasNo)}</span>
              <span>${escapeHtml(category)}</span>
              <span>${'★'.repeat(stars)}${'☆'.repeat(5 - stars)}</span>
            </div>
            <h2>${escapeHtml(record.speciesName || species.name)}</h2>
            <p class="latin">${escapeHtml(latin)}</p>
            <div class="tags">
              <span>${escapeHtml(group)}</span>
              <span>${escapeHtml(habitat?.label || '自然环境')}</span>
              <span>${escapeHtml(getSceneLabel(record.scene))}</span>
            </div>
            <dl>
              <div><dt>观察时间</dt><dd>${escapeHtml(formatExportDate(record.createdAt, true))}</dd></div>
              <div><dt>观察次数</dt><dd>${observations.length || 1} 次</dd></div>
              <div><dt>安全记录</dt><dd>${escapeHtml(safety)}</dd></div>
              <div><dt>观察说明</dt><dd>${escapeHtml(note || intro || '这次还没有补充文字记录。')}</dd></div>
            </dl>
            <p class="fact">${escapeHtml(fact)}</p>
          </div>
        </article>
      `;
    })
    .join('');

  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <title>${escapeHtml(documentTitle)}</title>
  <style>
    @page { size: A4; margin: 18mm 14mm; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      color: #17323a;
      background: #f4faf6;
      font-family: "PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", Arial, sans-serif;
      line-height: 1.55;
    }
    .page {
      max-width: 920px;
      margin: 0 auto;
      padding: 34px;
      background:
        radial-gradient(circle at 94% 0%, rgba(245, 197, 66, 0.24), transparent 180px),
        linear-gradient(145deg, #ffffff, #f8fcf9);
      border: 1px solid #dcece7;
      border-radius: 28px;
    }
    header {
      display: grid;
      grid-template-columns: 1fr auto;
      gap: 20px;
      align-items: start;
      padding-bottom: 24px;
      border-bottom: 2px solid #e2f0ec;
    }
    .brand {
      display: inline-flex;
      align-items: center;
      gap: 12px;
      color: #2f9e67;
      font-size: 16px;
      font-weight: 900;
    }
    .brand-mark {
      display: inline-grid;
      width: 40px;
      height: 40px;
      place-items: center;
      color: #fff;
      background: linear-gradient(145deg, #1f8d75, #4eb06f);
      border-radius: 14px;
    }
    h1 {
      margin: 14px 0 8px;
      color: #102a31;
      font-size: 34px;
      line-height: 1.15;
    }
    .subtitle {
      margin: 0;
      color: #667d82;
      font-weight: 700;
    }
    .summary {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 10px;
      min-width: 260px;
    }
    .summary div {
      padding: 12px;
      background: #eaf7ef;
      border: 1px solid #cfe8db;
      border-radius: 16px;
    }
    .summary span {
      display: block;
      color: #668086;
      font-size: 12px;
      font-weight: 800;
    }
    .summary strong {
      display: block;
      margin-top: 4px;
      color: #123238;
      font-size: 22px;
    }
    .meta {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      margin: 22px 0;
    }
    .meta span {
      padding: 7px 12px;
      color: #0f6b7f;
      background: #e7f7fb;
      border: 1px solid #c5e6ee;
      border-radius: 999px;
      font-size: 12px;
      font-weight: 850;
    }
    .species-list {
      display: grid;
      gap: 18px;
    }
    .species-card {
      display: grid;
      grid-template-columns: 228px 1fr;
      gap: 22px;
      overflow: hidden;
      padding: 16px;
      background: #fff;
      border: 1px solid #dbeae6;
      border-radius: 22px;
      page-break-inside: avoid;
      box-shadow: 0 14px 28px rgba(30, 70, 60, 0.08);
    }
    .photo {
      min-height: 210px;
      overflow: hidden;
      background: linear-gradient(145deg, #e5f2df, #d7edf2);
      border-radius: 18px;
    }
    .photo img {
      width: 100%;
      height: 100%;
      min-height: 210px;
      object-fit: cover;
      display: block;
    }
    .photo-placeholder {
      display: grid;
      min-height: 210px;
      place-items: center;
      color: #2f9e67;
      font-size: 24px;
      font-weight: 900;
      background:
        radial-gradient(circle at 70% 22%, rgba(245, 197, 66, 0.28), transparent 80px),
        linear-gradient(145deg, #eaf7ef, #dff2f6);
    }
    .card-kicker {
      display: flex;
      flex-wrap: wrap;
      gap: 7px;
      margin-bottom: 8px;
    }
    .card-kicker span,
    .tags span {
      padding: 5px 9px;
      color: #267d67;
      background: #eaf7ef;
      border-radius: 999px;
      font-size: 11px;
      font-weight: 900;
    }
    .card-body h2 {
      margin: 0;
      color: #102a31;
      font-size: 28px;
      line-height: 1.15;
    }
    .latin {
      margin: 5px 0 12px;
      color: #607b82;
      font-size: 13px;
      font-style: italic;
      font-weight: 700;
    }
    .tags {
      display: flex;
      flex-wrap: wrap;
      gap: 7px;
      margin-bottom: 14px;
    }
    dl {
      display: grid;
      gap: 8px;
      margin: 0;
    }
    dl div {
      display: grid;
      grid-template-columns: 76px 1fr;
      gap: 10px;
    }
    dt {
      color: #0f6b7f;
      font-size: 13px;
      font-weight: 900;
    }
    dd {
      margin: 0;
      color: #476368;
      font-size: 13px;
      font-weight: 700;
    }
    .fact {
      margin: 14px 0 0;
      padding: 12px 14px;
      color: #806d32;
      background: #fff7da;
      border-radius: 14px;
      font-weight: 850;
    }
    footer {
      margin-top: 26px;
      padding-top: 18px;
      color: #6a8084;
      border-top: 1px solid #e2f0ec;
      font-size: 12px;
      font-weight: 750;
    }
    @media print {
      body { background: #fff; }
      .page { padding: 0; border: 0; border-radius: 0; }
      .species-card { box-shadow: none; }
    }
    @media (max-width: 700px) {
      .page { padding: 20px; border-radius: 0; }
      header,
      .species-card {
        grid-template-columns: 1fr;
      }
      .summary {
        min-width: 0;
      }
    }
  </style>
</head>
<body>
  <main class="page">
    <header>
      <div>
        <div class="brand"><span class="brand-mark">叶</span>万物有灵</div>
        <h1>近期发现图鉴</h1>
        <p class="subtitle">把最近的自然观察整理成一份可保存、可打印的家庭图鉴。</p>
      </div>
      <section class="summary" aria-label="图鉴概览">
        <div><span>收录物种</span><strong>${exportRecords.length}</strong></div>
        <div><span>观察记录</span><strong>${allRecords.length}</strong></div>
        <div><span>安全观察</span><strong>${safeRecordCount}</strong></div>
      </section>
    </header>
    <div class="meta">
      <span>导出时间：${escapeHtml(exportDate)}</span>
      <span>范围：最近 ${exportRecords.length} 个已发现物种</span>
      <span>类群：${escapeHtml(categorySummary)}</span>
    </div>
    <section class="species-list">
      ${cards}
    </section>
    <footer>发现、观察、记录，温柔地靠近自然。文档由「万物有灵」本地记录生成。</footer>
  </main>
</body>
</html>`;
}

function openPrintableDocument(html) {
  const printWindow = window.open('', '_blank');
  if (!printWindow) return false;

  printWindow.document.open();
  printWindow.document.write(html);
  printWindow.document.close();
  printWindow.focus();
  setTimeout(() => {
    printWindow.focus();
    printWindow.print();
  }, 500);
  return true;
}

function BadgeIcon({ item, locked = false, small = false }) {
  const Icon = item.icon || Leaf;
  const [start, end] = item.colors || ['#2f9e67', '#f5c542'];

  return (
    <div
      className={`badge-icon ${small ? 'badge-icon--small' : ''} ${locked ? 'badge-icon--locked' : ''}`}
      style={{ '--badge-start': start, '--badge-end': end }}
      aria-hidden="true"
    >
      <Icon size={small ? 18 : 28} strokeWidth={2.2} />
      {!locked && <span className="badge-spark" />}
    </div>
  );
}

function StatCard({ label, value, tone, Icon }) {
  return (
    <div className={`stat-card stat-card--${tone}`}>
      <div>
        <span>{label}</span>
        <strong>{value}</strong>
      </div>
      <Icon size={28} strokeWidth={2.2} />
    </div>
  );
}

function toggleOption(list, value) {
  return list.includes(value) ? list.filter((item) => item !== value) : [...list, value];
}

function OptionChips({ options, value, onChange, multi = false }) {
  const values = multi ? value : [value].filter(Boolean);
  return (
    <div className="option-chips">
      {options.map((option) => (
        <button
          key={option}
          type="button"
          className={values.includes(option) ? 'selected' : ''}
          onClick={() => onChange(multi ? toggleOption(values, option) : option)}
        >
          {option}
        </button>
      ))}
    </div>
  );
}

function AuthView({ initialMode = 'login', onAuthenticated }) {
  const [mode, setMode] = useState(initialMode);
  const [showGuestNotice, setShowGuestNotice] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [message, setMessage] = useState('');
  const [loginForm, setLoginForm] = useState({ nickname: '', password: '' });
  const [registerForm, setRegisterForm] = useState({
    nickname: '',
    password: '',
    ageRange: '6-8岁',
    usageMode: '亲子一起使用',
    interests: ['昆虫', '植物'],
    places: ['家附近'],
    playStyles: ['拍照识别', '点亮图鉴'],
    experience: '刚刚开始',
    inviteCode: '',
    safetyConfirmed: false,
  });

  useEffect(() => {
    setMode(initialMode);
  }, [initialMode]);

  async function submitLogin(event) {
    event.preventDefault();
    setIsSubmitting(true);
    setMessage('');
    try {
      const payload = await loginAccount(loginForm);
      onAuthenticated(payload);
    } catch (error) {
      setMessage(error.message);
    } finally {
      setIsSubmitting(false);
    }
  }

  async function submitRegister(event) {
    event.preventDefault();
    setIsSubmitting(true);
    setMessage('');
    try {
      const payload = await registerAccount(registerForm);
      onAuthenticated(payload);
    } catch (error) {
      setMessage(error.message);
    } finally {
      setIsSubmitting(false);
    }
  }

  async function startGuest() {
    setIsSubmitting(true);
    setMessage('');
    try {
      const payload = await startGuestAccount();
      onAuthenticated(payload);
    } catch (error) {
      setMessage(error.message);
    } finally {
      setIsSubmitting(false);
      setShowGuestNotice(false);
    }
  }

  return (
    <div className="app-shell auth-shell">
      <div className="app-background" />
      <main className="auth-card" aria-label="登录注册">
        <div className="auth-brand">
          <div className="brand-mark">
            <Leaf size={24} />
          </div>
          <div>
            <h1>欢迎来到万物有灵</h1>
            <p>创建自己的自然观察档案，点亮图鉴和徽章。</p>
          </div>
        </div>

        <div className="auth-tabs" role="tablist">
          <button type="button" className={mode === 'login' ? 'active' : ''} onClick={() => setMode('login')}>
            登录
          </button>
          <button type="button" className={mode === 'register' ? 'active' : ''} onClick={() => setMode('register')}>
            创建档案
          </button>
          <button type="button" onClick={() => setShowGuestNotice(true)}>
            游客体验
          </button>
        </div>

        {message && (
          <div className="auth-message" role="alert">
            <Info size={16} />
            {message}
          </div>
        )}

        {mode === 'login' ? (
          <form className="auth-form" onSubmit={submitLogin}>
            <label>
              <span>观察昵称</span>
              <input
                value={loginForm.nickname}
                onChange={(event) => setLoginForm((current) => ({ ...current, nickname: event.target.value }))}
                placeholder="例如：小小观察员"
                autoComplete="username"
              />
            </label>
            <label>
              <span>密码</span>
              <input
                value={loginForm.password}
                onChange={(event) => setLoginForm((current) => ({ ...current, password: event.target.value }))}
                placeholder="请输入密码"
                type="password"
                autoComplete="current-password"
              />
            </label>
            <button className="save-action" type="submit" disabled={isSubmitting}>
              {isSubmitting ? <Loader2 className="spin" size={18} /> : <User size={18} />}
              登录
            </button>
            <p className="auth-footnote">还没有账号？可以创建自然观察档案，也可以先用游客体验试用 5 次。</p>
            <a className="auth-admin-link" href={getPublicAsset('admin')}>
              <LockKeyhole size={15} />
              管理员请从这里进入后台
            </a>
          </form>
        ) : (
          <form className="auth-form register-form" onSubmit={submitRegister}>
            <label>
              <span>观察昵称</span>
              <input
                value={registerForm.nickname}
                onChange={(event) => setRegisterForm((current) => ({ ...current, nickname: event.target.value }))}
                placeholder="例如：小小观察员"
                autoComplete="username"
              />
            </label>
            <label>
              <span>密码</span>
              <input
                value={registerForm.password}
                onChange={(event) => setRegisterForm((current) => ({ ...current, password: event.target.value }))}
                placeholder="至少 6 位"
                type="password"
                autoComplete="new-password"
              />
            </label>
            <div className="question-block">
              <strong>年龄段</strong>
              <OptionChips
                options={ageRangeOptions}
                value={registerForm.ageRange}
                onChange={(ageRange) => setRegisterForm((current) => ({ ...current, ageRange }))}
              />
            </div>
            <div className="question-block">
              <strong>使用方式</strong>
              <OptionChips
                options={usageModeOptions}
                value={registerForm.usageMode}
                onChange={(usageMode) => setRegisterForm((current) => ({ ...current, usageMode }))}
              />
            </div>
            <details className="profile-preferences">
              <summary>
                <span>兴趣偏好与邀请码</span>
                <small>可选，帮助推荐更合适的内容</small>
              </summary>
              <div className="profile-preferences__body">
                <label>
                  <span>邀请码（可选）</span>
                  <input
                    value={registerForm.inviteCode}
                    onChange={(event) => setRegisterForm((current) => ({ ...current, inviteCode: event.target.value.toUpperCase() }))}
                    placeholder="有邀请码可获得更高额度"
                  />
                </label>
                <div className="question-block">
                  <strong>最想观察</strong>
                  <OptionChips
                    options={interestOptions}
                    value={registerForm.interests}
                    multi
                    onChange={(interests) => setRegisterForm((current) => ({ ...current, interests }))}
                  />
                </div>
                <div className="question-block">
                  <strong>常去场景</strong>
                  <OptionChips
                    options={placeOptions}
                    value={registerForm.places}
                    multi
                    onChange={(places) => setRegisterForm((current) => ({ ...current, places }))}
                  />
                </div>
                <div className="question-block">
                  <strong>喜欢玩法</strong>
                  <OptionChips
                    options={playStyleOptions}
                    value={registerForm.playStyles}
                    multi
                    onChange={(playStyles) => setRegisterForm((current) => ({ ...current, playStyles }))}
                  />
                </div>
                <div className="question-block">
                  <strong>自然观察经验</strong>
                  <OptionChips
                    options={experienceOptions}
                    value={registerForm.experience}
                    onChange={(experience) => setRegisterForm((current) => ({ ...current, experience }))}
                  />
                </div>
              </div>
            </details>
            <label className="safety-consent">
              <input
                type="checkbox"
                checked={registerForm.safetyConfirmed}
                onChange={(event) => setRegisterForm((current) => ({ ...current, safetyConfirmed: event.target.checked }))}
              />
              <span>我已了解：孩子应在家长陪同下使用；观察时保持距离，不触碰、不惊扰。</span>
            </label>
            <button className="save-action" type="submit" disabled={isSubmitting}>
              {isSubmitting ? <Loader2 className="spin" size={18} /> : <Sparkles size={18} />}
              开启自然观察
            </button>
            <p className="auth-footnote">只收集年龄段，不需要真实姓名、学校或精确位置。已注册图鉴会同步云端，识别历史暂时保存在当前设备。</p>
          </form>
        )}
      </main>

      {showGuestNotice && (
        <div className="modal-layer" role="dialog" aria-modal="true" aria-label="游客体验说明">
          <div className="modal-card">
            <button className="celebration-close" onClick={() => setShowGuestNotice(false)} aria-label="关闭">
              <X size={18} />
            </button>
            <div className="modal-icon">
              <KeyRound size={24} />
            </div>
            <h2>游客体验说明</h2>
            <p>游客可以免费试用 5 次 AI 图片分析。试用后，如需继续识别、保存图鉴和成长记录，请创建自然观察档案。</p>
            <button className="save-action" onClick={startGuest} disabled={isSubmitting}>
              开始游客体验
            </button>
            <button
              className="secondary-action"
              onClick={() => {
                setMode('register');
                setShowGuestNotice(false);
              }}
            >
              去注册
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function QuotaNotice({ onRegister, onClose }) {
  return (
    <div className="modal-layer" role="dialog" aria-modal="true" aria-label="试用次数已用完">
      <div className="modal-card">
        <button className="celebration-close" onClick={onClose} aria-label="关闭">
          <X size={18} />
        </button>
        <div className="modal-icon modal-icon--orange">
          <Sparkles size={24} />
        </div>
        <h2>游客试用已用完</h2>
        <p>创建自然观察档案后，每天可以使用 10 次 AI 图片分析，还能继续保存图鉴和徽章进度。</p>
        <button className="save-action" onClick={onRegister}>
          去注册
        </button>
        <button className="secondary-action" onClick={onClose}>
          稍后再说
        </button>
      </div>
    </div>
  );
}

function PhotoThumb({ record, compact = false }) {
  const species = getSpecies(record.speciesId);

  if (record.photo) {
    return (
      <img
        className={`photo-thumb ${compact ? 'photo-thumb--compact' : ''}`}
        src={record.photo}
        alt={`${record.speciesName || species.name} 观察照片`}
      />
    );
  }

  return (
    <div
      className={`photo-thumb photo-thumb--placeholder ${compact ? 'photo-thumb--compact' : ''}`}
      style={createDemoPhoto(record)}
      aria-hidden="true"
    >
      <Leaf size={compact ? 24 : 34} />
    </div>
  );
}

function TopBar({ growth, compact = false, authUser, quota, cloudSync, onLogout }) {
  const quotaText =
    quota?.limit === null
      ? '不限次数'
      : quota
        ? `剩余 ${quota.remaining}/${quota.limit}`
        : '本地保存';
  const syncText = authUser?.kind === 'user' ? cloudSync?.message || '云同步待连接' : authUser?.kind === 'guest' ? '游客本地保存' : '本地保存';

  return (
    <header className={`topbar ${compact ? 'topbar--compact' : ''}`}>
      <div className="brand-lockup">
        <div className="brand-mark">
          <Leaf size={22} />
        </div>
        <div>
          <h1>万物有灵</h1>
          <p>探索自然 · 记录生命</p>
        </div>
      </div>
      <div className="sync-chip">
        <Cloud size={15} />
        <span>{authUser?.nickname || '本地保存'} · {quotaText} · {syncText}</span>
      </div>
      {authUser && (
        <button className="logout-chip" onClick={onLogout}>
          退出
        </button>
      )}
      {!compact && (
        <div className="quick-stats" aria-label="观察概览">
          <StatCard label="发现生物" value={growth.observedSpeciesCount} tone="blue" Icon={Leaf} />
          <StatCard label="观察记录" value={growth.totalObservations} tone="green" Icon={BookOpen} />
          <StatCard
            label="获得徽章"
            value={growth.unlockedAchievements.length + growth.unlockedBadges.length}
            tone="gold"
            Icon={Award}
          />
        </div>
      )}
    </header>
  );
}

function PocketHomeHeader({ growth, quota, records }) {
  const weekStart = Date.now() - (7 * 24 * 60 * 60 * 1000);
  const weeklyCount = records.filter((record) => getRecordTimestamp(record) >= weekStart).length;
  const quotaText = quota?.limit === null ? '不限次数' : `今日 ${quota?.remaining ?? 0} 次`;

  return (
    <header className="pocket-header">
      <div className="pocket-header__brand">
        <span><Leaf size={27} /></span>
        <div>
          <h1>万物有灵</h1>
          <p>自然观察档案</p>
        </div>
      </div>
      <p className="pocket-header__progress">
        已发现 {growth.observedSpeciesCount} 种
        <span>·</span>
        本周 +{weeklyCount}
      </p>
      <span className="pocket-header__quota">{quotaText}</span>
      <Search className="pocket-header__watermark" size={92} strokeWidth={1.2} aria-hidden="true" />
    </header>
  );
}

function QuotaHint({ authUser, quota }) {
  if (!quota) return null;
  const exhausted = quota.limit !== null && quota.remaining <= 0;
  const low = quota.limit !== null && quota.remaining > 0 && quota.remaining <= 2;
  const role = authUser?.role || quota.role;
  const text =
    quota.limit === null
      ? '当前账号不限制识别次数。'
      : `${quota.reset}重置，当前还可以识别 ${quota.remaining} 次。`;

  return (
    <div className={`quota-hint ${exhausted ? 'quota-hint--danger' : low ? 'quota-hint--warn' : ''}`}>
      <ShieldCheck size={16} />
      <span>
        <strong>{roleLabels[role] || role}</strong>
        <small>{text}</small>
      </span>
    </div>
  );
}

function TodayTaskPanel({ tasks }) {
  const completedCount = tasks.filter((task) => task.completed).length;
  const orderedTasks = [...tasks].sort((a, b) => Number(a.completed) - Number(b.completed));

  return (
    <section className="quest-panel">
      <div className="section-title section-title--between">
        <span>
          <CalendarDays size={18} />
          <h2>今日自然任务</h2>
        </span>
        <strong>{completedCount}/{tasks.length}</strong>
      </div>
      <div className="quest-list">
        {orderedTasks.map((task) => {
          const Icon = task.icon || Leaf;
          const [start, end] = task.colors || ['#2f9e67', '#dbeebd'];
          return (
            <article
              className={`quest-card ${task.completed ? 'quest-card--done' : ''}`}
              style={{ '--quest-start': start, '--quest-end': end }}
              key={task.id}
            >
              <div className="quest-icon">
                {task.completed ? <CheckCircle2 size={18} /> : <Icon size={18} />}
              </div>
              <div>
                <div className="quest-title-row">
                  <h3>{task.title}</h3>
                  {task.completed && <span className="quest-status">已完成</span>}
                </div>
                <p>{task.completed ? task.reward : task.prompt}</p>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}

function PocketTaskStrip({ tasks }) {
  const completedCount = tasks.filter((task) => task.completed).length;
  const activeTask = tasks.find((task) => !task.completed) || tasks[0];
  const TaskIcon = activeTask?.icon || Sun;

  return (
    <section className="pocket-task-strip">
      <TaskIcon size={21} />
      <span>
        <strong>今日任务 · {completedCount}/{tasks.length}</strong>
        <small>{activeTask?.title || '去户外发现一种小生命'}</small>
      </span>
      <ChevronRight size={19} />
    </section>
  );
}

function AtlasPreviewPopover({ entry, popoverRef, onClose }) {
  return (
    <article
      className="companion-popover"
      ref={popoverRef}
      style={{ '--card-start': entry.palette[0], '--card-end': entry.palette[1] }}
    >
      <button className="companion-popover__close" type="button" onClick={onClose} aria-label="关闭图鉴预览">
        <X size={16} />
      </button>
      <div className="companion-popover__art">
        <img src={getPublicAsset(entry.art)} alt={`${entry.name} 放大图鉴`} />
      </div>
      <div className="companion-popover__body">
        <div className="companion-popover__tags">
          <span>{entry.category}</span>
          <span>{entry.group}</span>
        </div>
        <h3>{entry.name}</h3>
        <p>{entry.note}</p>
        <dl>
          <div>
            <dt>哪里找</dt>
            <dd>{entry.habitat}</dd>
          </div>
          <div>
            <dt>怎么看</dt>
            <dd>{entry.cue}</dd>
          </div>
          <div>
            <dt>温柔观察</dt>
            <dd>{entry.safety}</dd>
          </div>
        </dl>
      </div>
    </article>
  );
}

function SeasonGuidePanel({
  guide,
  localGuide,
  localGuides,
  selectedLocalGuideId,
  locationStatus,
  onUseLocation,
  onSelectLocalGuide,
}) {
  const [mode, setMode] = useState('season');
  const [selectedName, setSelectedName] = useState('');
  const [previewName, setPreviewName] = useState('');
  const panelRef = useRef(null);
  const popoverRef = useRef(null);
  const isLocalMode = mode === 'local';
  const activeGuide = isLocalMode ? localGuide : guide;
  const activeItems = activeGuide.items || [];
  const selectedItem = activeItems.find((item) => item.name === selectedName) || activeItems[0];
  const previewItem = activeItems.find((item) => item.name === previewName);
  const previewEntry = previewItem ? getGuidePreviewEntry(previewItem, isLocalMode ? localGuide.regionLabel : '本季推荐') : null;

  useEffect(() => {
    const nextItems = (mode === 'local' ? localGuide.items : guide.items) || [];
    setSelectedName(nextItems[0]?.name || '');
    setPreviewName('');
  }, [mode, guide.id, localGuide.id, guide.items, localGuide.items]);

  useEffect(() => {
    if (!previewEntry) return undefined;

    function handlePointerMove(event) {
      if (event.pointerType !== 'mouse') return;
      if (panelRef.current?.contains(event.target)) return;
      if (popoverRef.current?.contains(event.target)) return;
      setPreviewName('');
    }

    window.addEventListener('pointermove', handlePointerMove);
    return () => window.removeEventListener('pointermove', handlePointerMove);
  }, [previewEntry]);

  function handlePanelLeave(event) {
    if (event.pointerType !== 'mouse') return;
    if (popoverRef.current?.contains(event.relatedTarget)) return;
    setPreviewName('');
  }

  function handlePanelBlur(event) {
    if (event.currentTarget.contains(event.relatedTarget)) return;
    if (popoverRef.current?.contains(event.relatedTarget)) return;
    setPreviewName('');
  }

  return (
    <>
      <section className="season-panel" ref={panelRef} onPointerLeave={handlePanelLeave} onBlur={handlePanelBlur}>
        <div className="section-title section-title--between season-head">
          <span>
            <Sun size={18} />
            <h2>{isLocalMode ? '附近常见图鉴' : guide.name}</h2>
          </span>
          <button className="guide-location-action" type="button" onClick={onUseLocation}>
            <MapPin size={14} />
            定位推荐
          </button>
        </div>
        <p className="season-summary">{activeGuide.summary}</p>

        <div className="guide-mode-tabs" role="tablist" aria-label="图鉴推荐方式">
          <button type="button" className={!isLocalMode ? 'active' : ''} onClick={() => setMode('season')}>
            当季线索
          </button>
          <button type="button" className={isLocalMode ? 'active' : ''} onClick={() => setMode('local')}>
            附近常见
          </button>
        </div>

        {isLocalMode && (
          <>
            <div className="region-strip" aria-label="手动选择地区">
              {localGuides.map((item) => (
                <button
                  type="button"
                  key={item.id}
                  className={selectedLocalGuideId === item.id ? 'active' : ''}
                  onClick={() => onSelectLocalGuide(item.id)}
                >
                  {item.regionLabel}
                </button>
              ))}
            </div>
            {locationStatus && <p className="location-status">{locationStatus}</p>}
          </>
        )}

        <div className="season-list">
          {activeItems.map((item) => (
            <button
              type="button"
              className={`season-item season-item--button ${
                selectedItem?.name === item.name || previewName === item.name ? 'season-item--active' : ''
              }`}
              key={item.name}
              onPointerEnter={() => setPreviewName(item.name)}
              onFocus={() => setPreviewName(item.name)}
              onClick={() => {
                setSelectedName(item.name);
                setPreviewName(item.name);
              }}
            >
              <span style={{ color: categoryColors[item.category] || categoryColors.其他 }}>{item.category}</span>
              <strong>{item.name}</strong>
              <p>{item.hint}</p>
            </button>
          ))}
        </div>

        {selectedItem && (
          <article className="guide-detail">
            <div className="guide-detail__meta">
              <span style={{ color: categoryColors[selectedItem.category] || categoryColors.其他 }}>{selectedItem.category}</span>
              <span>{isLocalMode ? localGuide.regionLabel : '本季推荐'}</span>
            </div>
            <h3>{selectedItem.name}</h3>
            <dl className="guide-detail__facts">
              <div>
                <dt>哪里找</dt>
                <dd>{selectedItem.places || '花园、公园、小区绿化和步道附近。'}</dd>
              </div>
              <div>
                <dt>怎么看</dt>
                <dd>{selectedItem.hint}</dd>
              </div>
              <div>
                <dt>温柔观察</dt>
                <dd>{selectedItem.safety || '保持距离，只观察、不打扰生命。'}</dd>
              </div>
            </dl>
          </article>
        )}
      </section>

      {previewEntry && typeof document !== 'undefined' ? (
        createPortal(<AtlasPreviewPopover entry={previewEntry} popoverRef={popoverRef} onClose={() => setPreviewName('')} />, document.body)
      ) : null}
    </>
  );
}

function ObservationSupplement({ draft, setDraft, compact = false }) {
  return (
    <section className={`field-panel ${compact ? 'field-panel--compact' : ''}`}>
      <div className="section-title">
        <ShieldCheck size={18} />
        <h2>观察补充</h2>
      </div>

      <div className="observation-tip">
        <span className="observation-tip__icon">
          <Leaf size={16} />
        </span>
        <span>
          <strong>保持距离，安静拍下就好</strong>
          <small>不给它惊吓，也保护自己。真正的自然观察家，会把距离留给每一个小生命。</small>
        </span>
      </div>

      <div className="segmented">
        {sceneOptions.map((option) => (
          <button
            key={option.value}
            className={draft.scene === option.value ? 'active' : ''}
            onClick={() => setDraft((current) => ({ ...current, scene: option.value }))}
          >
            {option.label}
          </button>
        ))}
      </div>

      <textarea
        value={draft.note}
        onChange={(event) => setDraft((current) => ({ ...current, note: event.target.value }))}
        placeholder="可选：它在哪里？在做什么？"
        rows={compact ? 2 : 3}
      />
    </section>
  );
}

function ResearchStars({ count = 0 }) {
  return (
    <span className="research-stars" aria-label={`研究星级 ${count} 星`}>
      {Array.from({ length: 5 }).map((_, index) => (
        <Star key={index} size={13} fill={index < count ? 'currentColor' : 'none'} />
      ))}
    </span>
  );
}

function IdentifyingRoute({ draft, progress }) {
  const total = Math.max(1, Number(progress?.total || getDraftImageQueue(draft).length || 1));
  const current = Math.max(1, Number(progress?.index || 1));

  return (
    <main className="identifying-route" aria-label="正在鉴定" aria-live="polite">
      <header className="route-appbar identifying-route__appbar">
        <span aria-hidden="true" />
        <strong>正在鉴定</strong>
        <span aria-hidden="true" />
      </header>
      <div className="identifying-route__stage">
        <div className="identifying-route__photo">
          {draft.imageDataUrl ? (
            <img src={draft.imageDataUrl} alt="正在分析的自然观察照片" />
          ) : (
            <img src={getPublicAsset('nature-assets/tiger-swallowtail-field.jpg')} alt="自然观察示例" />
          )}
          <span className="identifying-route__scan" aria-hidden="true" />
          <span className="identifying-route__focus" aria-hidden="true" />
        </div>
        <div className="identifying-route__copy">
          <span>自然研究所</span>
          <h1>正在寻找它的名字</h1>
          <p>AI 正在对照外形、花纹与自然资料，请稍等片刻。</p>
          <div className="identifying-route__progress" aria-label={`正在识别第 ${current} 张，共 ${total} 张`}>
            <span style={{ width: `${Math.max(18, (current / total) * 100)}%` }} />
          </div>
          <small>{total > 1 ? `正在鉴定第 ${current} / ${total} 张` : '正在整理鉴定线索'}</small>
        </div>
      </div>
    </main>
  );
}

function IdentifyResultPanel({ result, draft, records, authUser, onSave, onDefer, onBack, onSelectCandidate, resultRef }) {
  const headline = getResultHeadline(result, records);
  const trust = getTrustProfile(result.confidence);
  const safety = getSafetyProfile(result);
  const SafetyIcon = safety.icon;
  const taxonomyTags = getTaxonomyTags(result);
  const evidence = getVisualEvidence(result);
  const candidates = getFilteredCandidates(result).slice(0, 3);
  const candidateSignature = candidates
    .map((candidate) => `${getCandidateReferenceKey(candidate)}|${candidate.imageUrl || ''}|${candidate.isPrimaryResult ? 'primary' : 'candidate'}`)
    .join('@@');
  const [candidateReferences, setCandidateReferences] = useState({});
  const [showCandidates, setShowCandidates] = useState(false);
  const isKnown = hasObservedSpecies(records, result);
  const atlasNo = getAtlasNumber(result, records);

  useEffect(() => {
    setShowCandidates(false);
  }, [result.speciesId, result.speciesName]);

  useEffect(() => {
    if (!candidates.length) {
      setCandidateReferences({});
      return undefined;
    }

    let ignore = false;
    const targets = candidates.map((candidate) => ({
      candidate,
      key: getCandidateReferenceKey(candidate),
    }));

    setCandidateReferences(Object.fromEntries(targets.map(({ key }) => [key, { status: 'loading', images: [] }])));

    Promise.all(
      targets.map(async ({ candidate, key }) => {
        try {
          const payload = await fetchReferenceImages({
            name: candidate.name,
            latin: candidate.latin,
            limit: 3,
          });
          return [key, { status: 'ready', images: payload.images || [], providers: payload.providers || [] }];
        } catch (error) {
          return [key, { status: 'error', images: [], error: error.message || '参考图加载失败' }];
        }
      })
    ).then((entries) => {
      if (!ignore) setCandidateReferences(Object.fromEntries(entries));
    });

    return () => {
      ignore = true;
    };
  }, [candidateSignature]);

  return (
    <section
      className={`identify-result identify-result--${safety.tone}`}
      ref={resultRef}
      tabIndex="-1"
      aria-label="识别结果"
    >
      <header className="route-appbar">
        <button type="button" onClick={onBack} aria-label="返回观察页">
          <ArrowLeft size={23} />
        </button>
        <strong>鉴定结果</strong>
        <button type="button" aria-label="结果已自动保存到历史" title="结果已自动保存到历史">
          <Bookmark size={22} />
        </button>
      </header>

      <div className="identify-hero">
        <div className="identify-hero__photo">
          {draft.imageDataUrl ? (
            <img className="identify-hero__image" src={draft.imageDataUrl} alt={`${result.speciesName} 观察照片`} />
          ) : (
            <PhotoThumb record={{ speciesId: result.speciesId, speciesName: result.speciesName }} />
          )}
          <div className="scan-mask" aria-hidden="true" />
          <div className="scan-line" aria-hidden="true" />
          <span className="particle particle--one" aria-hidden="true" />
          <span className="particle particle--two" aria-hidden="true" />
          <span className="particle particle--three" aria-hidden="true" />
        </div>

        <div className="identify-title-card">
          <span className="result-kicker">{atlasNo.replace('N-', 'FIELD NOTE ')}</span>
          <strong>{isKnown ? '再次遇见' : headline}</strong>
        </div>
      </div>

      <section className="species-identity-card">
        <div className="species-identity-card__main">
          <div>
            <h1>{result.speciesName}</h1>
            <p>{result.latin || '待补充学名'}</p>
          </div>
          <span className={`trust-pill trust-pill--${trust.tone}`}>{trust.label}</span>
        </div>

        <div className="taxonomy-strip">
          {taxonomyTags.map((tag) => (
            <span key={tag}>{tag}</span>
          ))}
        </div>

        {authUser?.role === 'admin' && result.engineLabel && (
          <div className="result-engine-note">
            <Sparkles size={15} />
            <span>{result.engineLabel}</span>
            {result.engineNote && <small>{result.engineNote}</small>}
          </div>
        )}
      </section>

      <section className={`safety-level safety-level--${safety.tone}`}>
        <div className="safety-level__icon">
          <SafetyIcon size={22} />
        </div>
        <div>
          <strong>{safety.title}</strong>
          <p>{safety.copy}</p>
        </div>
      </section>

      {candidates.length > 0 && (
        <section className={`candidate-panel ${showCandidates ? 'candidate-panel--open' : ''}`} aria-label="可能种类">
          <button
            className="candidate-panel__toggle"
            type="button"
            aria-expanded={showCandidates}
            onClick={() => setShowCandidates((current) => !current)}
          >
            <span>
              <Search size={18} />
              <span>
                <strong>查看 {candidates.length} 个可能种类</strong>
                <small>{showCandidates ? '收起对照' : '点开对照照片'}</small>
              </span>
            </span>
            <ChevronRight size={18} />
          </button>
          {showCandidates && (
            <div className="candidate-panel__body">
              <p>照片相似不代表同一种。先看花纹、体型和出现地点，再选择最接近的结果。</p>
              <div className="candidate-list" aria-label="候选结果">
                {candidates.map((candidate) => {
                  const referenceState = candidateReferences[getCandidateReferenceKey(candidate)];
                  const rawReferences = getCandidateReferences(candidate, result, referenceState);
                  const references = getReliableCandidateReferences(candidate, result, referenceState);
                  const hiddenReferenceCount = Math.max(0, rawReferences.length - references.length);
                  const referenceImage = references[0] || null;
                  const imageSrc = referenceImage?.thumbnailUrl || referenceImage?.imageUrl || '';
                  const isSelected = result.selectedCandidateName === candidate.name;
                  const detailUrl = getCandidateDetailUrl(candidate, referenceImage, result);
                  const learningFact = getCandidateLearningFact(candidate, result, referenceImage);
                  const referencePreviewImages = references.slice(0, 2);

                  return (
                    <article
                      className={`candidate-card ${isSelected ? 'candidate-card--selected' : ''} ${candidate.isPrimaryResult ? 'candidate-card--primary' : ''}`}
                      key={`${candidate.name}-${candidate.latin || ''}-${candidate.confidence}-${candidate.isPrimaryResult ? 'primary' : 'candidate'}`}
                    >
                      <button
                        className="candidate-card__select"
                        type="button"
                        aria-pressed={isSelected}
                        onClick={() => onSelectCandidate(candidate, referenceImage)}
                      >
                        <div className="candidate-card__media" aria-hidden="true">
                          {referenceState?.status === 'loading' && !referenceImage ? (
                            <Loader2 size={18} className="spin" />
                          ) : referenceImage ? (
                            <img src={imageSrc} alt="" loading="lazy" referrerPolicy="no-referrer" />
                          ) : (
                            <Search size={18} />
                          )}
                          <span>{referenceImage ? (candidate.isPrimaryResult ? '首选参考' : '可信参考') : '待确认'}</span>
                        </div>
                        <div className="candidate-card__content">
                          <strong>
                            {candidate.name}
                            {candidate.isPrimaryResult && !isSelected && <span>AI 首选</span>}
                            {isSelected && <span>已选择</span>}
                          </strong>
                          {candidate.latin && <small>{candidate.latin}</small>}
                          <p>{learningFact}</p>
                          {referenceImage && <small className="candidate-card__source">图片：{referenceImage.source}</small>}
                          {!referenceImage && hiddenReferenceCount > 0 && (
                            <small className="candidate-card__source">未找到可靠匹配图，已隐藏</small>
                          )}
                        </div>
                        <em>{getCandidateConfidenceLabel(candidate.confidence)}</em>
                      </button>
                      <div className="candidate-card__support">
                        {referencePreviewImages.length > 0 && (
                          <div className="candidate-card__thumbs" aria-label={`${candidate.name} 更多参考图`}>
                            {referencePreviewImages.map((item) => (
                              <a
                                href={item.pageUrl || detailUrl}
                                target="_blank"
                                rel="noreferrer"
                                key={`${item.source}-${item.imageUrl || item.thumbnailUrl || item.pageUrl}`}
                                aria-label={`打开${item.source}参考图`}
                              >
                                <img src={item.thumbnailUrl || item.imageUrl} alt="" loading="lazy" referrerPolicy="no-referrer" />
                              </a>
                            ))}
                          </div>
                        )}
                        <a className="candidate-card__learn" href={detailUrl} target="_blank" rel="noreferrer">
                          查看资料
                          <ChevronRight size={14} />
                        </a>
                      </div>
                    </article>
                  );
                })}
              </div>
            </div>
          )}
        </section>
      )}

      <details className="result-research-details">
        <summary>
          <span><Eye size={18} />AI 看到了什么</span>
          <ChevronRight size={18} />
        </summary>
        <div className="research-block visual-evidence">
          <p className="research-summary">{trust.copy}</p>
          <ul>
            {evidence.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </div>
      </details>

      {(result.referenceImage || result.baikeUrl) && (
        <details className="reference-details">
          <summary>资料参考</summary>
          <div className="reference-card">
            {result.referenceImage && (
              <img src={result.referenceImage} alt={`${result.speciesName} 参考图`} referrerPolicy="no-referrer" />
            )}
            <div>
              <span>百科资料</span>
              <strong>用于辅助理解，不替代现场安全判断</strong>
              {result.baikeUrl && (
                <a href={result.baikeUrl} target="_blank" rel="noreferrer">
                  查看资料
                </a>
              )}
            </div>
          </div>
        </details>
      )}

      <div className="result-action-dock">
        <button className="save-action collect-action" onClick={() => onSave('confirmed')}>
          <BookOpen size={19} />
          确认并收录
        </button>
        <button className="result-later-action" type="button" onClick={onDefer}>
          暂不确认，保存到历史
        </button>
      </div>

    </section>
  );
}

function CollectionSupplementModal({ result, draft, setDraft, status = 'confirmed', onConfirm, onClose }) {
  if (!result) return null;
  const copy = identificationStatusCopy[status] || identificationStatusCopy.confirmed;

  return (
    <main className="collection-detail-route" aria-label="收录详情">
      <header className="route-appbar">
        <button type="button" onClick={onClose} aria-label="返回鉴定结果">
          <ArrowLeft size={23} />
        </button>
        <strong>收录详情</strong>
        <span aria-hidden="true" />
      </header>
      <div className="collect-modal">
        <div className="collect-modal__header collection-detail-route__header">
          <div className="collect-modal__photo">
            {draft.imageDataUrl ? <img src={draft.imageDataUrl} alt={`${result.speciesName} 观察照片`} /> : <PawPrint size={30} />}
          </div>
          <div>
            <span>{copy.modalKicker}</span>
            <h2>{copy.modalTitle}</h2>
            <p>{copy.modalCopy}</p>
          </div>
        </div>
        <ObservationSupplement draft={draft} setDraft={setDraft} compact />
        <label className="safe-observation-toggle">
          <input
            type="checkbox"
            checked={Boolean(draft.safeObservation)}
            onChange={(event) => setDraft((current) => ({ ...current, safeObservation: event.target.checked }))}
          />
          <span className="safe-observation-toggle__track" aria-hidden="true">
            <span />
          </span>
          <span>
            <strong>本次我保持了距离</strong>
            <small>没有触碰、追赶或惊扰它，确认后才计入安全观察。</small>
          </span>
        </label>
        <div className="collect-modal__actions collection-detail-route__actions">
          <button className="save-action" onClick={onConfirm}>
            <BookOpen size={18} />
            {copy.actionLabel}
          </button>
        </div>
      </div>
    </main>
  );
}

function CollectionAnimation({ notice }) {
  if (!notice) return null;
  const HabitatIcon = notice.habitat?.icon || Leaf;
  const statusCopy = identificationStatusCopy[notice.record.identificationStatus] || identificationStatusCopy.confirmed;

  return (
    <div className="collection-layer" role="status" aria-live="polite">
      <div className="collection-card">
        <div className="collection-photo">
          {notice.record.photo ? <img src={notice.record.photo} alt={`${notice.record.speciesName} 已收录`} /> : <PawPrint size={42} />}
        </div>
        <div className="collection-card__back">
          <BookOpen size={34} />
          <span>{statusCopy.collectionTitle}</span>
        </div>
      </div>
      <div className="collection-panel">
        <strong>{statusCopy.collectionTitle}</strong>
        <p>{statusCopy.collectionCopy}</p>
        <div className="collection-stats">
          <span>
            <Sparkles size={15} />
            研究值 +{notice.researchValue}
          </span>
          <span>
            <ShieldCheck size={15} />
            {notice.record.safeObservation ? `安全观察 ${notice.safeObservationCount}` : '安全观察待补充'}
          </span>
          <span>
            <HabitatIcon size={15} />
            {notice.habitat?.label} {notice.habitatProgress.percent}%
          </span>
        </div>
        <small>今日任务进度已同步，稍后可在图鉴里补充行为记录。</small>
      </div>
    </div>
  );
}

function CaptureView({
  draft,
  setDraft,
  result,
  setResult,
  isIdentifying,
  identifyProgress,
  authUser,
  quota,
  onIdentify,
  onSave,
  onDefer,
  records,
  todayTasks,
  seasonGuide,
  localGuide,
  localGuides,
  selectedLocalGuideId,
  locationStatus,
  onUseLocation,
  onSelectLocalGuide,
  onSelectCandidate,
  onBackFromResult,
  onOpenAtlas,
  resultRef,
}) {
  const cameraInputRef = useRef(null);
  const albumInputRef = useRef(null);
  const [isPreparingPhoto, setIsPreparingPhoto] = useState(false);
  const [photoMessage, setPhotoMessage] = useState('');
  const imageQueue = getDraftImageQueue(draft);
  const queuedCount = imageQueue.length;
  const quotaExhausted = quota?.limit !== null && quota?.remaining <= 0;
  const reviewOptions = identifyTargetOptions.filter((option) => option.value !== 'auto')
    .map((option) => ({ ...option, ...(parentReviewLabels[option.value] || {}) }));
  const activeReviewOption = draft.identifyTarget === 'auto'
    ? null
    : reviewOptions.find((option) => option.value === draft.identifyTarget);
  const identifyLabel = !draft.imageDataUrl
    ? '先选择照片'
    : isPreparingPhoto
      ? '压缩中'
      : quotaExhausted
        ? '次数已用完'
        : isIdentifying
          ? queuedCount > 1
            ? `识别 ${queuedCount} 张`
            : '识别中'
          : queuedCount > 1
            ? `识别 ${queuedCount} 张`
            : '开始识别';
  const museumRecords = records
    .filter((record, index, allRecords) => (
      allRecords.findIndex((candidate) => (
        candidate.speciesId === record.speciesId
        || candidate.speciesName === record.speciesName
      )) === index
    ))
    .slice(0, 2);

  async function handleFileChange(event) {
    const files = Array.from(event.target.files || []);
    if (!files.length) return;

    const validFiles = files.filter(isLikelyImageFile);
    if (!validFiles.length) {
      setPhotoMessage('请选择照片文件，支持 JPG、PNG、WebP 和手机常见照片格式。');
      event.target.value = '';
      return;
    }

    setIsPreparingPhoto(true);
    setPhotoMessage(validFiles.length > 1 ? `正在准备 ${validFiles.length} 张照片，减少上传时间。` : '正在压缩照片，减少上传时间。');
    try {
      const prepared = [];
      for (const file of validFiles) {
        const compressed = await compressImage(file);
        prepared.push({
          id: createPhotoQueueId(file.name),
          imageDataUrl: compressed,
          fileName: file.name,
        });
      }
      const first = prepared[0];
      setDraft((current) => ({
        ...current,
        imageDataUrl: first.imageDataUrl,
        fileName: first.fileName,
        imageQueue: prepared,
      }));
      setResult(null);
      setPhotoMessage(prepared.length > 1 ? `已准备 ${prepared.length} 张照片，将按顺序识别并保存历史。` : '照片已准备好，可以开始识别。');
    } catch {
      setPhotoMessage('照片读取失败。如果是 HEIC 原图，可以先截图或选择 JPG/PNG 再试。');
    } finally {
      setIsPreparingPhoto(false);
      event.target.value = '';
    }
  }

  function handleSelectQueuedPhoto(item) {
    setDraft((current) => ({
      ...current,
      imageDataUrl: item.imageDataUrl,
      fileName: item.fileName,
    }));
  }

  if (result) {
    return (
      <main className="screen capture-screen capture-screen--result">
        <IdentifyResultPanel
          result={result}
          draft={draft}
          records={records}
          authUser={authUser}
          onSave={onSave}
          onDefer={onDefer}
          onSelectCandidate={onSelectCandidate}
          onBack={onBackFromResult}
          resultRef={resultRef}
        />
      </main>
    );
  }

  return (
    <main className="screen capture-screen capture-screen--pocket">
      <section className="camera-panel">
        <div className="camera-frame">
          {draft.imageDataUrl ? (
            <img src={draft.imageDataUrl} alt="待识别观察照片" />
          ) : (
            <div className="camera-empty camera-empty--photo">
              <img src={getPublicAsset('nature-assets/tiger-swallowtail-field.jpg')} alt="柑橘凤蝶停在花上的自然观察示例" />
              <span className="field-note-label">FIELD NOTE 018</span>
              <span className="camera-ready-cue"><Camera size={16} /> 对准拍摄</span>
            </div>
          )}
          <div className="camera-status">
            <Wifi size={14} />
            云端 AI
          </div>
        </div>

        <input
          ref={cameraInputRef}
          className="visually-hidden"
          type="file"
          accept="image/*"
          capture="environment"
          onChange={handleFileChange}
        />
        <input
          ref={albumInputRef}
          className="visually-hidden"
          type="file"
          accept="image/*"
          multiple
          onChange={handleFileChange}
        />

        <div className="camera-actions camera-actions--pocket">
          <button className="primary-action" onClick={() => draft.imageDataUrl ? onIdentify() : cameraInputRef.current?.click()} disabled={isPreparingPhoto || isIdentifying || quotaExhausted}>
            <Camera size={19} />
            {draft.imageDataUrl ? identifyLabel : '拍照识别'}
          </button>
          <button className="secondary-action pocket-album-action" onClick={() => albumInputRef.current?.click()} disabled={isPreparingPhoto || isIdentifying} aria-label="从相册选择照片">
            <ImagePlus size={19} />
            <span>相册</span>
          </button>
        </div>
        {imageQueue.length > 1 && (
          <div className="photo-batch-strip" aria-label="待识别照片队列">
            <div className="photo-batch-strip__head">
              <span>待识别队列</span>
              <strong>{imageQueue.length} 张</strong>
            </div>
            <div className="photo-batch-list">
              {imageQueue.map((item, index) => (
                <button
                  type="button"
                  key={item.id}
                  className={draft.imageDataUrl === item.imageDataUrl ? 'active' : ''}
                  onClick={() => handleSelectQueuedPhoto(item)}
                  disabled={isPreparingPhoto || isIdentifying}
                  aria-label={`预览第 ${index + 1} 张照片`}
                >
                  <img src={item.imageDataUrl} alt="" />
                  <span>{index + 1}</span>
                </button>
              ))}
            </div>
          </div>
        )}
        {photoMessage && <p className="photo-status">{photoMessage}</p>}
        {isIdentifying && identifyProgress && (
          <div className="identify-progress-note" role="status">
            <Loader2 className="spin" size={16} />
            <span>
              正在识别第 {identifyProgress.index} / {identifyProgress.total} 张
              {identifyProgress.fileName ? `：${identifyProgress.fileName}` : ''}
            </span>
          </div>
        )}
      </section>

      {authUser?.role === 'admin' && <section className="identify-router-panel" aria-label="管理员识别工具">
        <div className="auto-identify-summary">
          <span className="auto-identify-summary__icon">
            <Sparkles size={19} />
          </span>
          <span>
            <strong>{activeReviewOption ? activeReviewOption.label : '自动识别'}</strong>
            <small>{activeReviewOption ? activeReviewOption.hint : '系统会根据照片自动选择合适的识别方式'}</small>
          </span>
          {activeReviewOption && (
            <button
              type="button"
              onClick={() => setDraft((current) => ({ ...current, identifyTarget: 'auto' }))}
              disabled={isIdentifying || isPreparingPhoto}
            >
              恢复自动
            </button>
          )}
        </div>
        <details className="parent-review-details">
          <summary>管理员识别工具</summary>
          <p>用于测试不同识别服务，普通用户不会看到这些技术选项。</p>
          <div className="identify-target-grid identify-target-grid--review">
            {reviewOptions.map((option) => (
              <button
                type="button"
                key={option.value}
                className={draft.identifyTarget === option.value ? 'active' : ''}
                onClick={() => setDraft((current) => ({ ...current, identifyTarget: option.value }))}
                disabled={isIdentifying || isPreparingPhoto}
              >
                <span>{option.label}</span>
                <small>{option.hint}</small>
              </button>
            ))}
          </div>
        </details>
      </section>}

      {!result && (
        <section className="pocket-museum-preview">
          <div className="pocket-section-heading">
            <span><Leaf size={20} />我的自然馆</span>
            <button type="button" onClick={onOpenAtlas}>查看全部<ChevronRight size={17} /></button>
          </div>
          <div className="pocket-specimen-row">
            {museumRecords.map((record) => (
              <button type="button" key={record.id} onClick={onOpenAtlas}>
                <PhotoThumb record={record} compact />
                <span>{record.speciesName}</span>
              </button>
            ))}
            {museumRecords.length < 2 && (
              <button type="button" className="pocket-specimen-empty" onClick={onOpenAtlas}>
                <Search size={24} />
                <span>发现后点亮自然馆</span>
              </button>
            )}
            <button type="button" className="pocket-specimen-unknown" onClick={onOpenAtlas}>
              <PawPrint size={35} />
              <span>？？？</span>
            </button>
          </div>
        </section>
      )}

      {!result && <PocketTaskStrip tasks={todayTasks} />}
    </main>
  );
}

function CommonAtlasShowcase() {
  const [activeId, setActiveId] = useState(null);
  const panelRef = useRef(null);
  const popoverRef = useRef(null);
  const activeEntry = commonAtlasEntries.find((entry) => entry.id === activeId);

  useEffect(() => {
    if (!activeId) return undefined;

    function handlePointerMove(event) {
      if (event.pointerType !== 'mouse') return;
      if (panelRef.current?.contains(event.target)) return;
      if (popoverRef.current?.contains(event.target)) return;
      setActiveId(null);
    }

    window.addEventListener('pointermove', handlePointerMove);
    return () => window.removeEventListener('pointermove', handlePointerMove);
  }, [activeId]);

  function handleLeave(event) {
    if (event.pointerType !== 'mouse') return;
    if (popoverRef.current?.contains(event.relatedTarget)) return;
    setActiveId(null);
  }

  function handleBlur(event) {
    if (event.currentTarget.contains(event.relatedTarget)) return;
    if (popoverRef.current?.contains(event.relatedTarget)) return;
    setActiveId(null);
  }

  const preview = activeEntry ? (
    <article
      className="companion-popover"
      ref={popoverRef}
      style={{ '--card-start': activeEntry.palette[0], '--card-end': activeEntry.palette[1] }}
    >
      <button className="companion-popover__close" type="button" onClick={() => setActiveId(null)} aria-label="关闭图鉴预览">
        <X size={16} />
      </button>
      <div className="companion-popover__art">
        <img src={getPublicAsset(activeEntry.art)} alt={`${activeEntry.name} 放大图鉴`} />
      </div>
      <div className="companion-popover__body">
        <div className="companion-popover__tags">
          <span>{activeEntry.category}</span>
          <span>{activeEntry.group}</span>
        </div>
        <h3>{activeEntry.name}</h3>
        <p>{activeEntry.note}</p>
        <dl>
          <div>
            <dt>哪里找</dt>
            <dd>{activeEntry.habitat}</dd>
          </div>
          <div>
            <dt>怎么看</dt>
            <dd>{activeEntry.cue}</dd>
          </div>
          <div>
            <dt>温柔观察</dt>
            <dd>{activeEntry.safety}</dd>
          </div>
        </dl>
      </div>
    </article>
  ) : null;

  return (
    <>
      <section className="common-atlas-panel" ref={panelRef} onPointerLeave={handleLeave} onBlur={handleBlur}>
        <div className="section-title section-title--between">
          <span>
            <Sparkles size={18} />
            <h2>常见自然伙伴</h2>
          </span>
          <strong>{commonAtlasEntries.length} 张卡</strong>
        </div>

        <div className="companion-grid">
          {commonAtlasEntries.map((entry) => {
            const isActive = activeEntry?.id === entry.id;
            return (
              <button
                className={`companion-card ${isActive ? 'companion-card--active' : ''}`}
                type="button"
                key={entry.id}
                onPointerEnter={() => setActiveId(entry.id)}
                onFocus={() => setActiveId(entry.id)}
                onClick={() => setActiveId(entry.id)}
                style={{ '--card-start': entry.palette[0], '--card-end': entry.palette[1] }}
              >
                <span className="companion-art">
                  <img src={getPublicAsset(entry.art)} alt={`${entry.name} 图鉴插画`} />
                </span>
                <span className="companion-name">{entry.name}</span>
                <span className="companion-category">{entry.category}</span>
              </button>
            );
          })}
        </div>
      </section>

      {preview && typeof document !== 'undefined' ? createPortal(preview, document.body) : null}
    </>
  );
}

function MuseumStats({ stats, onShareMuseum }) {
  const items = [
    { label: '已发现', value: stats.discoveredCount, suffix: '种' },
    { label: '总进度', value: stats.progress, suffix: '%' },
    { label: '本周新增', value: stats.weekly, suffix: '种' },
    { label: '研究完成', value: stats.research, suffix: '%' },
  ];

  return (
    <section className="museum-hero">
      <div>
        <span className="result-kicker">Natural Museum</span>
        <h2>我的自然馆</h2>
        <p>发现、鉴定、收录，再一点点深入研究。</p>
        <button className="museum-share-summary" type="button" onClick={onShareMuseum}>
          <Share2 size={16} />
          分享图鉴
        </button>
      </div>
      <div className="museum-progress-ring" style={{ '--progress': `${stats.progress}%` }}>
        <strong>{stats.progress}%</strong>
        <span>图鉴进度</span>
      </div>
      <div className="museum-stat-grid">
        {items.map((item) => (
          <div className="museum-stat" key={item.label}>
            <span>{item.label}</span>
            <strong>
              {item.value}
              <small>{item.suffix}</small>
            </strong>
          </div>
        ))}
      </div>
    </section>
  );
}

function AtlasSpeciesCard({ entry, onSelect, onShareRecord }) {
  const HabitatIcon = entry.habitat?.icon || Leaf;
  const hasObservation = entry.discovered || entry.pendingReview;

  return (
    <article
      className={`museum-species-card ${entry.discovered ? 'museum-species-card--found' : entry.pendingReview ? 'museum-species-card--pending' : 'museum-species-card--locked'}`}
    >
      <button type="button" className="museum-species-card__main" onClick={() => onSelect(entry)}>
        <div className="museum-photo-frame">
          {hasObservation ? (
            <PhotoThumb record={entry.bestRecord || { speciesId: entry.id, speciesName: entry.speciesName }} />
          ) : (
            <div className="locked-silhouette" style={{ '--photo-start': entry.palette[0], '--photo-end': entry.palette[1] }}>
              <PawPrint size={42} />
              <LockKeyhole size={18} />
            </div>
          )}
          <span>{entry.atlasNo}</span>
        </div>
        <div className="museum-card-copy">
          <span className="museum-category">{entry.discovered ? normalizeCategory(entry.category) : entry.habitat?.label}</span>
          <h3>{entry.speciesName}</h3>
          <p>{entry.discovered ? entry.habitat?.label : entry.pendingReview ? '待确认观察，不计入图鉴进度' : entry.hint}</p>
          <div className="museum-card-meta">
            <span>
              <HabitatIcon size={13} />
              {entry.habitat?.label}
            </span>
            {entry.discovered ? (
              <span>{entry.observations.length} 次</span>
            ) : entry.pendingReview ? (
              <span>待确认</span>
            ) : (
              <span>未发现</span>
            )}
          </div>
          {entry.discovered && <ResearchStars count={entry.stars} />}
        </div>
      </button>
      {entry.discovered && entry.bestRecord && (
        <>
          <button
            className="museum-share-floating"
            type="button"
            aria-label={`分享${entry.speciesName}观察卡`}
            onClick={() => onShareRecord(entry.bestRecord)}
          >
            <Share2 size={14} />
          </button>
          <button className="share-card-action museum-share" type="button" onClick={() => onShareRecord(entry.bestRecord)}>
            <Share2 size={14} />
            分享观察卡
          </button>
        </>
      )}
    </article>
  );
}

function HabitatExhibitView({ entries, onSelect }) {
  return (
    <div className="habitat-exhibits">
      {habitatTypes.map((habitat) => {
        const progress = getHabitatProgress(entries, habitat.id);
        const discovered = entries.filter((entry) => entry.habitat?.id === habitat.id && entry.discovered).slice(0, 4);
        const HabitatIcon = habitat.icon;

        return (
          <section className="habitat-exhibit" key={habitat.id}>
            <div className="habitat-exhibit__head">
              <div className="habitat-icon">
                <HabitatIcon size={22} />
              </div>
              <div>
                <h3>{habitat.label}</h3>
                <p>{habitat.clue}</p>
              </div>
              <strong>{progress.discovered}/{progress.total}</strong>
            </div>
            <div className="habitat-progress">
              <span style={{ width: `${progress.percent}%` }} />
            </div>
            <div className="habitat-stage">
              {discovered.length ? (
                discovered.map((entry) => (
                  <button type="button" key={entry.id} onClick={() => onSelect(entry)}>
                    <PhotoThumb record={entry.bestRecord || { speciesId: entry.id, speciesName: entry.speciesName }} compact />
                    <span>{entry.speciesName}</span>
                  </button>
                ))
              ) : (
                <div className="empty-exhibit">
                  <PawPrint size={30} />
                  <span>展厅还在等待第一次点亮</span>
                </div>
              )}
            </div>
          </section>
        );
      })}
    </div>
  );
}

function SpeciesDetailSheet({ entry, tab, setTab, onClose, onShareRecord }) {
  if (!entry) return null;
  const hasObservation = entry.discovered || entry.pendingReview;
  const status = getEntryStatusProfile(entry);
  const summary = getObservationSummary(entry);
  const checklist = getResearchChecklist(entry);
  const similarCandidates = getSimilarCandidatesForEntry(entry);
  const safety = getEntrySafetyProfile(entry);
  const SafetyIcon = safety.icon || ShieldCheck;
  const sortedObservations = sortObservationsByTime(entry.observations || []).reverse();
  const confirmedObservations = entry.observations.filter(isConfirmedObservation);
  const researchPercent = Math.round((checklist.filter((item) => item.done).length / checklist.length) * 100);
  const tips = getConfirmationTips(entry);

  return (
    <div className="species-detail-layer" role="dialog" aria-modal="true" aria-label={`${entry.speciesName} 资料`}>
      <article className="species-detail">
        <button className="species-detail__close" type="button" onClick={onClose} aria-label="关闭">
          <X size={18} />
        </button>
        <div className="species-detail__hero">
          {hasObservation ? (
            <PhotoThumb record={entry.bestRecord || { speciesId: entry.id, speciesName: entry.speciesName }} />
          ) : (
            <div className="locked-silhouette" style={{ '--photo-start': entry.palette[0], '--photo-end': entry.palette[1] }}>
              <PawPrint size={48} />
            </div>
          )}
          <div>
            <span>{entry.atlasNo}</span>
            <h2>{entry.speciesName}</h2>
            <p>{entry.discovered ? entry.latin : entry.pendingReview ? '待确认观察，暂不计入图鉴进度。' : entry.hint}</p>
            <div className="species-detail__badges">
              <b className={`species-status species-status--${status.tone}`}>{status.label}</b>
              <b>{entry.habitat?.label}</b>
            </div>
            {entry.discovered && entry.bestRecord && (
              <button className="share-card-action species-detail__share" type="button" onClick={() => onShareRecord(entry.bestRecord)}>
                <Share2 size={14} />
                分享观察卡
              </button>
            )}
          </div>
        </div>

        <div className="detail-tabs">
          <button className={tab === 'profile' ? 'active' : ''} onClick={() => setTab('profile')}>
            物种资料
          </button>
          <button className={tab === 'observations' ? 'active' : ''} onClick={() => setTab('observations')}>
            我的观察
          </button>
        </div>

        {tab === 'profile' ? (
          <div className="species-profile">
            <section className={`species-dossier species-dossier--${status.tone}`} aria-label="研究档案状态">
              <div>
                <span>研究档案</span>
                <strong>{status.copy}</strong>
              </div>
              <div className="species-research-meter">
                <b>{entry.discovered ? `${researchPercent}%` : entry.pendingReview ? '待确认' : '未点亮'}</b>
                <small>研究进度</small>
              </div>
            </section>

            <section className="species-detail-stats" aria-label="观察统计">
              <div>
                <span>观察记录</span>
                <strong>{summary.total}</strong>
              </div>
              <div>
                <span>确认记录</span>
                <strong>{summary.confirmed}</strong>
              </div>
              <div>
                <span>首次记录</span>
                <strong>{summary.firstSeen}</strong>
              </div>
              <div>
                <span>最近观察</span>
                <strong>{summary.lastSeen}</strong>
              </div>
            </section>

            <div className="taxonomy-strip">
              {[normalizeCategory(entry.category), normalizeGroup(entry.group), entry.habitat?.label].map((tag) => (
                <span key={tag}>{tag}</span>
              ))}
            </div>
            <p>
              {entry.discovered
                ? entry.intro
                  : entry.pendingReview
                    ? '这条记录还没有确认身份。可以保留照片和观察线索，之后对照图鉴或请家人一起确认。'
                    : '还没有真正收录。根据线索去附近环境里找一找，点亮后会显示完整资料。'}
            </p>
            <section className="research-checklist" aria-label="研究星级进度">
              <div className="research-checklist__head">
                <div>
                  <span>研究星级</span>
                  <strong>{entry.pendingReview ? '待确认后计算' : <ResearchStars count={entry.stars} />}</strong>
                </div>
                <small>{checklist.filter((item) => item.done).length} / {checklist.length}</small>
              </div>
              {checklist.map((item) => (
                <div className={`research-step ${item.done ? 'research-step--done' : ''}`} key={item.label}>
                  {item.done ? <CheckCircle2 size={16} /> : <Info size={16} />}
                  <div>
                    <strong>{item.label}</strong>
                    <span>{item.detail}</span>
                  </div>
                </div>
              ))}
            </section>

            <section className={`species-safety-card species-safety-card--${safety.tone}`}>
              <div>
                <SafetyIcon size={18} />
                <span>{safety.level}</span>
              </div>
              <strong>{safety.title}</strong>
              <p>{safety.copy}</p>
            </section>

            <section className="species-study-card">
              <div>
                <Sparkles size={17} />
                <span>{entry.pendingReview ? '确认建议' : '继续研究'}</span>
              </div>
              <ul>
                {tips.map((tip) => (
                  <li key={tip}>{tip}</li>
                ))}
              </ul>
            </section>

            {similarCandidates.length > 0 && (
              <section className="similar-species">
                <div>
                  <Search size={16} />
                  <span>其他可能</span>
                </div>
                {similarCandidates.map((candidate) => (
                  <p key={`${candidate.name}-${candidate.confidence}`}>
                    <strong>{candidate.name}</strong>
                    <span>{candidate.confidence}%</span>
                  </p>
                ))}
              </section>
            )}
          </div>
        ) : (
          <div className="observation-timeline">
            <div className="observation-summary-note">
              <span>我的观察</span>
              <strong>{summary.total} 次记录，{confirmedObservations.length} 次已确认</strong>
              <p>这里只显示模糊场景和行为线索，不展示公开精确坐标。</p>
            </div>
            {sortedObservations.length ? (
              sortedObservations.map((record) => {
                const recordStatus = getRecordIdentificationStatus(record);
                return (
                <article className={recordStatus === 'uncertain' ? 'observation-timeline__item--pending' : ''} key={record.id}>
                  <PhotoThumb record={record} compact />
                  <div>
                    <time>{formatTime(record.createdAt)}</time>
                    <strong>{getSceneLabel(record.scene)} · {getHabitatForRecord(record).label}</strong>
                    <p>{record.note || record.aiSummary?.hint || '这次还没有补充行为记录。'}</p>
                    <div className="timeline-status-row">
                      <span>{recordStatus === 'uncertain' ? '待确认身份' : '已确认身份'}</span>
                      <span>{record.safeObservation ? '温柔观察' : '待补充安全状态'}</span>
                    </div>
                  </div>
                </article>
                );
              })
            ) : (
              <div className="empty-timeline">
                <LockKeyhole size={26} />
                <p>收录后会在这里看到照片、时间、模糊地点和观察行为。</p>
              </div>
            )}
          </div>
        )}
      </article>
    </div>
  );
}

function AtlasView({ records, onShareRecord, onShareMuseum }) {
  const [view, setView] = useState('cards');
  const [query, setQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [habitatFilter, setHabitatFilter] = useState('all');
  const [onlyUnknown, setOnlyUnknown] = useState(false);
  const [selectedEntry, setSelectedEntry] = useState(null);
  const [detailTab, setDetailTab] = useState('profile');

  const entries = useMemo(() => getAtlasEntries(records), [records]);
  const stats = useMemo(() => getMuseumStats(entries, records), [entries, records]);
  const categories = ['all', ...new Set(entries.map((entry) => normalizeCategory(entry.category)))];
  const filteredEntries = entries.filter((entry) => {
    const queryMatch = !query.trim() || `${entry.speciesName}${entry.latin}${entry.hint}`.toLowerCase().includes(query.trim().toLowerCase());
    const categoryMatch = categoryFilter === 'all' || normalizeCategory(entry.category) === categoryFilter;
    const habitatMatch = habitatFilter === 'all' || entry.habitat?.id === habitatFilter;
    const unknownMatch = !onlyUnknown || !entry.discovered;
    return queryMatch && categoryMatch && habitatMatch && unknownMatch;
  });

  function handleSelectEntry(entry) {
    setSelectedEntry(entry);
    setDetailTab('profile');
  }

  function handleShareMuseum() {
    onShareMuseum(entries, stats);
  }

  return (
    <main className="screen atlas-screen museum-screen">
      <MuseumStats stats={stats} onShareMuseum={handleShareMuseum} />

      <div className="museum-view-toggle" role="tablist" aria-label="自然馆视图">
        <button className={view === 'cards' ? 'active' : ''} onClick={() => setView('cards')}>
          <Grid2X2 size={17} />
          图鉴卡片
        </button>
        <button className={view === 'habitats' ? 'active' : ''} onClick={() => setView('habitats')}>
          <Map size={17} />
          栖息地展厅
        </button>
      </div>

      <section className="museum-filters" aria-label="图鉴筛选">
        <label className="museum-search">
          <Search size={16} />
          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="搜索名称、学名或线索" />
        </label>
        <div className="museum-filter-row">
          <Filter size={15} />
          <button className={categoryFilter === 'all' ? 'active' : ''} onClick={() => setCategoryFilter('all')}>全部</button>
          {categories.filter((category) => category !== 'all').map((category) => (
            <button className={categoryFilter === category ? 'active' : ''} key={category} onClick={() => setCategoryFilter(category)}>
              {category}
            </button>
          ))}
        </div>
        <div className="museum-filter-row">
          <MapPin size={15} />
          <button className={habitatFilter === 'all' ? 'active' : ''} onClick={() => setHabitatFilter('all')}>全部栖息地</button>
          {habitatTypes.map((habitat) => (
            <button className={habitatFilter === habitat.id ? 'active' : ''} key={habitat.id} onClick={() => setHabitatFilter(habitat.id)}>
              {habitat.label}
            </button>
          ))}
        </div>
        <button className={`unknown-toggle ${onlyUnknown ? 'active' : ''}`} onClick={() => setOnlyUnknown((current) => !current)}>
          <LockKeyhole size={15} />
          仅看未发现
        </button>
      </section>

      {view === 'cards' ? (
        <div className="museum-grid">
          {filteredEntries.map((entry) => (
            <AtlasSpeciesCard
              entry={entry}
              key={entry.id}
              onSelect={handleSelectEntry}
              onShareRecord={onShareRecord}
            />
          ))}
        </div>
      ) : (
        <HabitatExhibitView entries={entries} onSelect={handleSelectEntry} />
      )}

      <SpeciesDetailSheet
        entry={selectedEntry}
        tab={detailTab}
        setTab={setDetailTab}
        onClose={() => setSelectedEntry(null)}
        onShareRecord={onShareRecord}
      />
    </main>
  );
}

function getHistoryStatusProfile(entry) {
  if (entry?.status === 'collected') {
    return { label: '已收录', tone: 'collected', copy: '已经进入我的自然馆' };
  }
  if (entry?.status === 'candidate-selected') {
    return { label: '已选候选', tone: 'selected', copy: '已从可能种类中选过一次' };
  }
  return { label: '未确认', tone: 'pending', copy: '仅保存识别线索，不计入成长等级' };
}

function IdentifyHistoryCard({ entry, onOpen }) {
  const result = entry.result || entry;
  const trust = getTrustProfile(result.confidence);
  const status = getHistoryStatusProfile(entry);
  const candidates = getFilteredCandidates(result).slice(0, 2);
  const targetLabel = parentReviewLabels[entry.identifyTarget]?.label
    || identifyTargetOptions.find((option) => option.value === entry.identifyTarget)?.label
    || entry.identifyTarget
    || '自动';

  return (
    <article className={`history-card history-card--${status.tone}`}>
      <button className="history-card__main" type="button" onClick={() => onOpen(entry)}>
        <PhotoThumb
          record={{
            photo: entry.photo,
            speciesId: result.speciesId,
            speciesName: result.speciesName,
          }}
          compact
        />
        <div>
          <div className="history-card__topline">
            <span>{formatTime(entry.createdAt)}</span>
            <b>{status.label}</b>
          </div>
          <h3>{result.speciesName || '待确认自然观察'}</h3>
          <p>{result.latin || result.group || '待补充分类'}</p>
          <div className="history-card__meta">
            <span>{targetLabel}</span>
            <span>{getSceneLabel(entry.scene)}</span>
            <span>{trust.label}</span>
          </div>
          {candidates.length > 0 && (
            <div className="history-candidates">
              {candidates.map((candidate) => (
                <span key={`${entry.id}-${candidate.name}`}>{candidate.name}</span>
              ))}
            </div>
          )}
        </div>
      </button>
      <div className="history-card__footer">
        <span>{status.copy}</span>
        <button className="secondary-action" type="button" onClick={() => onOpen(entry)}>
          查看结果
        </button>
      </div>
    </article>
  );
}

function HistoryView({ history, onOpenHistory, onClearHistory }) {
  const sortedHistory = useMemo(() => sortIdentifyHistory(history), [history]);
  const collectedCount = sortedHistory.filter((entry) => entry.status === 'collected').length;
  const pendingCount = sortedHistory.length - collectedCount;

  return (
    <main className="screen history-screen">
      <section className="history-hero">
        <div>
          <span className="result-kicker">识别足迹</span>
          <h2>历史识别</h2>
          <p>每次 AI 分析成功都会先保存在这里。没有确认的结果也不会丢失，但不会计入成长等级。</p>
        </div>
        <div className="history-hero__stats">
          <strong>{sortedHistory.length}</strong>
          <span>最近识别</span>
        </div>
      </section>

      <section className="history-summary">
        <div>
          <span>未确认</span>
          <strong>{pendingCount}</strong>
        </div>
        <div>
          <span>已收录</span>
          <strong>{collectedCount}</strong>
        </div>
        <button
          className="secondary-action"
          type="button"
          onClick={onClearHistory}
          disabled={!sortedHistory.length}
        >
          清空历史
        </button>
      </section>

      <section className="history-list" aria-label="历史识别列表">
        {sortedHistory.length ? (
          sortedHistory.map((entry) => (
            <IdentifyHistoryCard entry={entry} key={entry.id} onOpen={onOpenHistory} />
          ))
        ) : (
          <div className="empty-state">
            <CalendarDays size={26} />
            <strong>还没有历史识别</strong>
            <p>拍照并开始识别后，即使暂时不确认，也会保存在这里。</p>
          </div>
        )}
      </section>
    </main>
  );
}

function GrowthRing({ growth }) {
  const next = growth.nextLevel || levels[levels.length - 1];
  const progress = growth.nextLevel
    ? Math.min(100, Math.round((growth.observedSpeciesCount / next.threshold) * 100))
    : 100;

  return (
    <section className="growth-summary">
      <div className="ring" style={{ '--progress': `${progress}%` }}>
        <div>
          <strong>{growth.observedSpeciesCount}</strong>
          <span>{growth.nextLevel ? `/${next.threshold}` : '完成'}</span>
        </div>
      </div>
      <div>
        <span className="eyebrow">成长进阶</span>
        <h2>{growth.currentLevel?.name || '初遇自然'}</h2>
        <p>{growth.currentLevel?.message || '完成第一次自然观察，开启自己的自然图鉴。'}</p>
      </div>
    </section>
  );
}

function GrowthView({ growth }) {
  const unlockedIds = new Set([
    ...growth.unlockedAchievements.map((item) => item.id),
    ...growth.unlockedLevels.map((item) => item.id),
    ...growth.unlockedBadges.map((item) => item.id),
  ]);
  const allBadges = [...achievements, ...levels, ...specialBadges];
  const unlockedCount = allBadges.filter((item) => unlockedIds.has(item.id)).length;

  return (
    <main className="screen growth-screen">
      <GrowthRing growth={growth} />

      <section className="title-ladder">
        <div className="section-title section-title--between">
          <span>
            <Trophy size={18} />
            <h2>称号升级</h2>
          </span>
          <strong>{growth.currentLevel?.name || '初遇自然'}</strong>
        </div>
        <div className="ladder-list">
          {levels.map((level) => {
            const unlocked = unlockedIds.has(level.id);
            const current = growth.currentLevel?.id === level.id;
            return (
              <article
                className={`ladder-item ${unlocked ? 'ladder-item--unlocked' : ''} ${current ? 'ladder-item--current' : ''}`}
                key={level.id}
              >
                <BadgeIcon item={level} locked={!unlocked} small />
                <div>
                  <h3>{level.name}</h3>
                  <p>{unlocked ? level.message : `发现 ${level.threshold} 种生物解锁`}</p>
                </div>
                {unlocked ? <CheckCircle2 size={18} /> : <Star size={18} />}
              </article>
            );
          })}
        </div>
      </section>

      <section className="badge-board">
        <div className="section-title section-title--between">
          <span>
            <Award size={18} />
            <h2>徽章墙</h2>
          </span>
          <strong>{unlockedCount}/{allBadges.length}</strong>
        </div>
        <div className="badge-grid">
          {allBadges.map((item) => {
            const locked = !unlockedIds.has(item.id);
            return (
              <article className={`badge-card ${locked ? 'badge-card--locked' : 'badge-card--unlocked'}`} key={item.id}>
                <BadgeIcon item={item} locked={locked} />
                <h3>{item.name}</h3>
                <p>{locked ? item.requirement || `${item.threshold} 种生物` : item.message || item.description}</p>
              </article>
            );
          })}
        </div>
      </section>
    </main>
  );
}

function SettingsView({ records, authUser, cloudSync, onReset, onToast }) {
  const exportRecords = useMemo(() => getRecentAtlasRecords(records), [records]);
  const exportDate = new Date().toISOString().slice(0, 10);
  const isRegistered = authUser?.kind === 'user';

  function exportAtlasWord() {
    const html = buildAtlasExportHtml(exportRecords, records);
    const blob = new Blob(['\ufeff', html], { type: 'application/msword;charset=utf-8' });
    downloadBlob(blob, `万物有灵-近期发现图鉴-${exportDate}.doc`);
    onToast?.('Word 图鉴已导出');
  }

  function exportAtlasPdf() {
    const html = buildAtlasExportHtml(exportRecords, records);
    const opened = openPrintableDocument(html);
    if (opened) {
      onToast?.('已打开打印页，可选择保存为 PDF');
      return;
    }

    const blob = new Blob(['\ufeff', html], { type: 'text/html;charset=utf-8' });
    downloadBlob(blob, `万物有灵-近期发现图鉴-${exportDate}.html`);
    onToast?.('浏览器阻止弹窗，已改为导出 HTML 打印页');
  }

  return (
    <main className="screen settings-screen">
      <div className="screen-heading">
        <h2>设置</h2>
        <p>查看识别额度、数据保存方式和手机使用说明。</p>
      </div>

      <section className="settings-list">
        <div className="settings-row">
          <Cloud size={22} />
          <div>
            <strong>云端 AI</strong>
            <span>默认自动选择识别方式。结果不确定时，可以在观察页展开“家长复核”。</span>
          </div>
        </div>
        <div className="settings-row">
          <UploadCloud size={22} />
          <div>
            <strong>数据保存</strong>
            <span>
              {isRegistered
                ? `${cloudSync?.message || '图鉴云同步已开启'}。识别历史暂时只保存在当前设备，最多保留 30 条。`
                : '游客的照片、图鉴和识别历史只保存在当前设备，清理浏览器数据后可能丢失。'}
            </span>
          </div>
        </div>
        <div className="settings-row">
          <Smartphone size={22} />
          <div>
            <strong>添加到手机桌面</strong>
            <span>在手机浏览器菜单中选择“添加到主屏幕”，下次可以像 App 一样直接打开。</span>
          </div>
        </div>
        <div className="settings-row">
          <MapPin size={22} />
          <div>
            <strong>隐私</strong>
            <span>默认不公开真实姓名、学校和精确位置；地点只保存为“家附近 / 公园 / 夜间”等模糊场景。</span>
          </div>
        </div>
      </section>

      <section className="export-panel">
        <div className="section-title section-title--between">
          <span>
            <Download size={18} />
            <h2>导出图鉴</h2>
          </span>
          <strong>近期 {exportRecords.length} 种</strong>
        </div>
        <p>整理最近发现的动植物，包含照片、图鉴编号、分类、观察时间、模糊位置、说明和安全观察状态。</p>
        <div className="export-actions">
          <button className="secondary-action" onClick={exportAtlasWord} disabled={!exportRecords.length}>
            <FileText size={18} />
            导出 Word
          </button>
          <button className="secondary-action" onClick={exportAtlasPdf} disabled={!exportRecords.length}>
            <Printer size={18} />
            导出 PDF
          </button>
        </div>
        <span className="export-note">PDF 会打开打印页，选择“保存为 PDF”即可。</span>
      </section>

      <div className="settings-actions settings-actions--single">
        <button className="danger-action" onClick={onReset} disabled={!records.length}>
          <RotateCcw size={18} />
          清空本地记录
        </button>
      </div>
    </main>
  );
}

function AdminApp({ auth, onAuthenticated }) {
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('');
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(false);
  const isAdmin = auth?.user?.role === 'admin';

  async function submitAdminLogin(event) {
    event.preventDefault();
    setLoading(true);
    setMessage('');
    try {
      const payload = await adminLogin({ username, password });
      onAuthenticated(payload);
    } catch (error) {
      setMessage(error.message);
    } finally {
      setLoading(false);
    }
  }

  if (!isAdmin) {
    return (
      <div className="app-shell auth-shell">
        <div className="app-background" />
        <main className="auth-card admin-login-card">
          <div className="auth-brand">
            <div className="brand-mark">
              <LockKeyhole size={24} />
            </div>
            <div>
              <h1>万物有灵后台</h1>
              <p>管理员账号为 admin，用于管理会员、邀请码和识别额度。</p>
            </div>
          </div>
          {message && (
            <div className="auth-message" role="alert">
              <Info size={16} />
              {message}
            </div>
          )}
          <form className="auth-form" onSubmit={submitAdminLogin}>
            <label>
              <span>管理员账号</span>
              <input
                value={username}
                onChange={(event) => setUsername(event.target.value)}
                type="text"
                placeholder="默认 admin"
                autoComplete="username"
              />
            </label>
            <label>
              <span>后台密码</span>
              <input
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                type="password"
                placeholder="输入后台密码"
                autoComplete="current-password"
              />
            </label>
            <button className="save-action" type="submit" disabled={loading}>
              {loading ? <Loader2 className="spin" size={18} /> : <KeyRound size={18} />}
              登录后台
            </button>
            <a className="auth-admin-link" href={getPublicAsset('')}>
              <ArrowLeft size={15} />
              返回会员登录
            </a>
          </form>
        </main>
      </div>
    );
  }

  return <AdminDashboard />;
}

function AdminSummary({ summary }) {
  if (!summary) {
    return (
      <section className="admin-summary-grid" aria-label="后台总览加载中">
        <div className="admin-summary-card">
          <Loader2 className="spin" size={18} />
          <span>正在读取今日用量</span>
        </div>
      </section>
    );
  }

  const latestIssueText = summary.latestIssue
    ? `${summary.latestIssue.nickname}：${summary.latestIssue.message || summary.latestIssue.status}`
    : '暂无异常';
  const budget = summary.budget || {};
  const hasBudgetGuard = Boolean(budget.dailyIdentifyLimit || budget.dailyCostLimitCny);
  const budgetText = hasBudgetGuard
    ? `余 ${budget.remainingIdentifies ?? '不限'} 次${budget.remainingCostCny !== null && budget.remainingCostCny !== undefined ? ` / ¥${budget.remainingCostCny}` : ''}`
    : '可配置 WANWU_DAILY_IDENTIFY_LIMIT / WANWU_DAILY_COST_LIMIT_CNY';

  return (
    <section className="admin-summary-grid" aria-label="后台总览">
      <article className="admin-summary-card admin-summary-card--blue">
        <Cloud size={22} />
        <div>
          <span>今日成功识别</span>
          <strong>{summary.today.success}</strong>
          <small>{formatRoleUsage(summary.today.byRole)}</small>
        </div>
      </article>
      <article className="admin-summary-card admin-summary-card--green">
        <User size={22} />
        <div>
          <span>注册会员</span>
          <strong>{summary.users.enabled}/{summary.users.total}</strong>
          <small>Plus {summary.users.plus} / Pro {summary.users.pro} / 特权 {summary.users.privileged || 0}</small>
        </div>
      </article>
      <article className="admin-summary-card admin-summary-card--gold">
        <Sparkles size={22} />
        <div>
          <span>今日预计成本</span>
          <strong>{formatCost(summary.today.estimatedCostCny)}</strong>
          <small>{summary.today.unitPriceCny ? `单次 ¥${summary.today.unitPriceCny} · ${budgetText}` : budgetText}</small>
        </div>
      </article>
      <article className={`admin-summary-card ${summary.today.failure || summary.today.blocked ? 'admin-summary-card--red' : ''}`}>
        <AlertTriangle size={22} />
        <div>
          <span>失败 / 拦截</span>
          <strong>{summary.today.failure}/{summary.today.blocked}</strong>
          <small>{latestIssueText}</small>
        </div>
      </article>
    </section>
  );
}

function AdminOperations({ summary }) {
  if (!summary) return null;
  const budget = summary.budget || {};
  const invites = summary.invites || {};
  const quotaWatch = summary.quotaWatch || [];
  const trend = summary.trend || [];
  const issues = summary.issues || [];
  const topInterests = summary.topInterests || [];
  const roleItems = [
    { role: 'free', count: summary.users?.free || 0 },
    { role: 'plus', count: summary.users?.plus || 0 },
    { role: 'pro', count: summary.users?.pro || 0 },
    { role: 'privileged', count: summary.users?.privileged || 0 },
    { role: 'admin', count: summary.users?.admin || 0 },
  ];
  const identifyPercent = budget.dailyIdentifyLimit
    ? Math.min(100, Math.round((summary.today.success / budget.dailyIdentifyLimit) * 100))
    : 0;
  const costPercent = budget.dailyCostLimitCny && summary.today.estimatedCostCny
    ? Math.min(100, Math.round((summary.today.estimatedCostCny / budget.dailyCostLimitCny) * 100))
    : 0;
  const trendMax = Math.max(1, ...trend.map((item) => item.success + item.failure + item.blocked));

  return (
    <section className="admin-ops-grid" aria-label="运营监控">
      <article className="admin-ops-card admin-ops-card--budget">
        <div className="admin-ops-head">
          <span>
            <Cloud size={17} />
            全站预算
          </span>
          <strong>{budget.dailyIdentifyLimit || budget.dailyCostLimitCny ? '已设上限' : '未设上限'}</strong>
        </div>
        <div className="admin-meter-list">
          <div>
            <span>今日次数</span>
            <b>{summary.today.success}/{budget.dailyIdentifyLimit || '不限'}</b>
            <em><i style={{ width: `${identifyPercent}%` }} /></em>
          </div>
          <div>
            <span>今日费用</span>
            <b>{formatCost(summary.today.estimatedCostCny)}/{budget.dailyCostLimitCny ? `¥${budget.dailyCostLimitCny}` : '不限'}</b>
            <em><i style={{ width: `${costPercent}%` }} /></em>
          </div>
        </div>
      </article>

      <article className="admin-ops-card">
        <div className="admin-ops-head">
          <span>
            <User size={17} />
            会员等级
          </span>
          <strong>禁用 {summary.users?.disabled || 0}</strong>
        </div>
        <div className="admin-role-list">
          {roleItems.map((item) => (
            <div key={item.role}>
              <span>{roleLabels[item.role]}</span>
              <b>{item.count}</b>
              <small>{roleQuotaLabels[item.role]}</small>
            </div>
          ))}
        </div>
      </article>

      <article className="admin-ops-card">
        <div className="admin-ops-head">
          <span>
            <KeyRound size={17} />
            邀请码状态
          </span>
          <strong>可用 {invites.available || 0}</strong>
        </div>
        <div className="admin-mini-stats">
          <span>总数 {invites.total || 0}</span>
          <span>停用 {invites.disabled || 0}</span>
          <span>用完 {invites.exhausted || 0}</span>
          <span>过期 {invites.expired || 0}</span>
        </div>
        <div className="admin-expiring-list">
          {(invites.expiringSoon || []).slice(0, 3).map((invite) => (
            <p key={invite.code}>
              <b>{invite.code}</b>
              <span>{invite.role} · {invite.usedCount}/{invite.maxUses} · {invite.expiresAt?.slice(0, 10)}</span>
            </p>
          ))}
          {!invites.expiringSoon?.length && <p>暂无即将过期的邀请码。</p>}
        </div>
      </article>

      <article className="admin-ops-card">
        <div className="admin-ops-head">
          <span>
            <CalendarDays size={17} />
            7 天识别趋势
          </span>
          <strong>{summary.today.total || 0} 今日</strong>
        </div>
        <div className="admin-trend-bars" aria-label="最近 7 天识别趋势">
          {trend.map((item) => {
            const total = item.success + item.failure + item.blocked;
            return (
              <div key={item.dateKey}>
                <em style={{ height: `${Math.max(8, Math.round((total / trendMax) * 72))}px` }}>
                  <i style={{ height: `${total ? Math.round((item.success / total) * 100) : 0}%` }} />
                </em>
                <span>{item.dateKey.slice(5)}</span>
              </div>
            );
          })}
        </div>
      </article>

      <article className="admin-ops-card admin-ops-card--wide">
        <div className="admin-ops-head">
          <span>
            <AlertTriangle size={17} />
            额度预警
          </span>
          <strong>{quotaWatch.filter((item) => getAdminUserQuotaTone(item) !== 'normal').length} 个需关注</strong>
        </div>
        <div className="quota-watch-list">
          {quotaWatch.slice(0, 6).map((user) => {
            const tone = getAdminUserQuotaTone(user);
            const ratio = user.dailyLimit ? Math.min(100, Math.round((user.todayCount / user.dailyLimit) * 100)) : 0;
            return (
              <div className={`quota-watch quota-watch--${tone}`} key={user.id}>
                <span>{user.nickname}</span>
                <b>{roleLabels[user.role]} · {user.todayCount}/{formatLimitValue(user.dailyLimit)}</b>
                <em><i style={{ width: `${ratio}%` }} /></em>
              </div>
            );
          })}
          {!quotaWatch.length && <p>暂无会员识别记录。</p>}
        </div>
      </article>

      <article className="admin-ops-card">
        <div className="admin-ops-head">
          <span>
            <Filter size={17} />
            关注点
          </span>
          <strong>{topInterests.length ? '问卷偏好' : '暂无问卷'}</strong>
        </div>
        <div className="admin-interest-list">
          {topInterests.map((item) => (
            <span key={item.label}>{item.label} · {item.count}</span>
          ))}
          {!topInterests.length && <span>还没有足够的注册问卷数据。</span>}
        </div>
        {issues.length > 0 && (
          <div className="admin-issue-list">
            {issues.map((issue) => (
              <p key={`${issue.status}-${issue.message}`}>
                <b>{issue.status === 'blocked' ? '拦截' : '失败'} {issue.count}</b>
                <span>{issue.message}</span>
              </p>
            ))}
          </div>
        )}
      </article>
    </section>
  );
}

function AdminUserDetail({ user, onClose, onExportRecords, onClearRecords }) {
  if (!user) {
    return (
      <article className="admin-card admin-detail-card admin-detail-card--empty">
        <div className="section-title">
          <span>
            <User size={18} />
            <h2>会员详情</h2>
          </span>
        </div>
        <p>点击会员行里的“详情”，可以查看问卷、今日额度和最近识别记录。</p>
      </article>
    );
  }

  const today = user.today || {};
  const total = user.total || {};
  const cloudRecords = user.cloudRecords || {};
  const cloudUpdatedAt = cloudRecords.updatedAt ? formatTime(cloudRecords.updatedAt) : '尚未同步';

  return (
    <article className="admin-card admin-detail-card">
      <div className="section-title section-title--between">
        <span>
          <User size={18} />
          <h2>会员详情</h2>
        </span>
        <button className="secondary-action admin-inline-button" onClick={onClose}>
          关闭
        </button>
      </div>
      <div className="admin-detail-head">
        <div>
          <strong>{user.nickname}</strong>
          <span>
            {roleLabels[user.role] || user.role} · {user.enabled ? '启用中' : '已禁用'}
          </span>
        </div>
        <div>
          <small>今日剩余</small>
          <b>{user.remainingToday === null ? '不限' : user.remainingToday}</b>
        </div>
      </div>
      <div className="admin-detail-stats">
        <span>今日成功 {today.success || 0}</span>
        <span>今日拦截 {today.blocked || 0}</span>
        <span>累计成功 {total.success || 0}</span>
        <span>累计失败 {total.failure || 0}</span>
      </div>
      <section className="admin-cloud-records">
        <div>
          <small>云端图鉴</small>
          <strong>{cloudRecords.recordCount || 0} 条</strong>
          <span>{formatBytes(cloudRecords.dataBytes || 0)} · {cloudUpdatedAt}</span>
        </div>
        <div>
          <button className="secondary-action" type="button" onClick={() => onExportRecords(user)} disabled={!cloudRecords.recordCount}>
            导出图鉴
          </button>
          <button className="danger-action" type="button" onClick={() => onClearRecords(user)} disabled={!cloudRecords.recordCount}>
            清空云端
          </button>
        </div>
      </section>
      <dl className="admin-profile-list">
        <div>
          <dt>年龄段</dt>
          <dd>{user.ageRange || '未填写'}</dd>
        </div>
        <div>
          <dt>使用方式</dt>
          <dd>{user.usageMode || '未填写'}</dd>
        </div>
        <div>
          <dt>最想观察</dt>
          <dd>{user.interests?.join('、') || '未填写'}</dd>
        </div>
        <div>
          <dt>常去场景</dt>
          <dd>{user.places?.join('、') || '未填写'}</dd>
        </div>
        <div>
          <dt>喜欢玩法</dt>
          <dd>{user.playStyles?.join('、') || '未填写'}</dd>
        </div>
      </dl>
      <div className="mini-log-list">
        <strong>最近识别</strong>
        {(user.recentLogs || []).slice(0, 6).map((log) => (
          <div className={`mini-log mini-log--${log.status}`} key={log.id}>
            <span>{formatTime(log.createdAt)}</span>
            <em>{log.speciesName || log.message || '未记录物种'}</em>
            <small>{log.status === 'success' ? '成功' : log.status === 'blocked' ? '已拦截' : '失败'}</small>
          </div>
        ))}
        {!user.recentLogs?.length && <p>还没有识别记录。</p>}
      </div>
    </article>
  );
}

function AdminBackupPanel({ backups, loading, onCreate, onDownload }) {
  const latest = backups[0];

  return (
    <article className="admin-card admin-backup-card">
      <div className="section-title section-title--between">
        <span>
          <Download size={18} />
          <h2>数据备份</h2>
        </span>
        <strong>{backups.length} 个</strong>
      </div>
      <div className="backup-summary">
        <div>
          <span>最近备份</span>
          <strong>{latest ? formatTime(latest.createdAt) : '还没有备份'}</strong>
          <small>{latest ? `${formatBytes(latest.sizeBytes)} · SQLite` : '建议在正式给孩子使用前先生成一次备份'}</small>
        </div>
        <button className="save-action" type="button" onClick={onCreate} disabled={loading}>
          {loading ? <Loader2 className="spin" size={16} /> : <Download size={16} />}
          生成备份
        </button>
      </div>
      <div className="backup-list">
        {backups.slice(0, 5).map((backup) => (
          <div className="backup-row" key={backup.filename}>
            <div>
              <strong>{formatTime(backup.createdAt)}</strong>
              <span>{formatBytes(backup.sizeBytes)} · {backup.filename}</span>
            </div>
            <button className="secondary-action" type="button" onClick={() => onDownload(backup.filename)}>
              下载
            </button>
          </div>
        ))}
        {!backups.length && <div className="empty-state">还没有服务器备份。</div>}
      </div>
      <p className="backup-note">备份包含会员、邀请码、识别日志等服务器数据，不包含孩子手机本地保存的照片图鉴。</p>
    </article>
  );
}

function AdminDashboard() {
  const [users, setUsers] = useState([]);
  const [invites, setInvites] = useState([]);
  const [logs, setLogs] = useState([]);
  const [backups, setBackups] = useState([]);
  const [summary, setSummary] = useState(null);
  const [query, setQuery] = useState('');
  const [logFilters, setLogFilters] = useState({ status: '', subjectType: '', dateKey: '', q: '', userId: '' });
  const [userDetail, setUserDetail] = useState(null);
  const [message, setMessage] = useState('');
  const [inviteDraft, setInviteDraft] = useState({ role: 'plus', maxUses: 1, expiresAt: '' });
  const [backupLoading, setBackupLoading] = useState(false);

  async function loadAdminData(search = query, filters = logFilters) {
    const [summaryPayload, userPayload, invitePayload, logPayload, backupPayload] = await Promise.all([
      fetchAdminSummary(),
      fetchAdminUsers(search),
      fetchAdminInvites(),
      fetchAdminLogs(filters),
      fetchAdminBackups(),
    ]);
    setSummary(summaryPayload.summary || null);
    setUsers(userPayload.users || []);
    setInvites(invitePayload.invites || []);
    setLogs(logPayload.logs || []);
    setBackups(backupPayload.backups || []);
  }

  useEffect(() => {
    loadAdminData().catch((error) => setMessage(error.message));
  }, []);

  async function changeUser(id, payload) {
    try {
      await updateAdminUser(id, payload);
      await loadAdminData();
      if (userDetail?.id === id) {
        const detailPayload = await fetchAdminUser(id);
        setUserDetail(detailPayload.user || null);
      }
      setMessage('会员已更新');
    } catch (error) {
      setMessage(error.message);
    }
  }

  async function openUserDetail(user) {
    try {
      const nextFilters = { ...logFilters, userId: user.id, q: '' };
      const [detailPayload, logPayload] = await Promise.all([fetchAdminUser(user.id), fetchAdminLogs(nextFilters)]);
      setUserDetail(detailPayload.user || null);
      setLogFilters(nextFilters);
      setLogs(logPayload.logs || []);
      setMessage(`正在查看 ${user.nickname} 的识别记录`);
    } catch (error) {
      setMessage(error.message);
    }
  }

  async function applyLogFilters(event) {
    event.preventDefault();
    try {
      const payload = await fetchAdminLogs(logFilters);
      setLogs(payload.logs || []);
      setMessage('日志筛选已更新');
    } catch (error) {
      setMessage(error.message);
    }
  }

  async function resetLogFilters() {
    const nextFilters = { status: '', subjectType: '', dateKey: '', q: '', userId: '' };
    try {
      const payload = await fetchAdminLogs(nextFilters);
      setLogFilters(nextFilters);
      setUserDetail(null);
      setLogs(payload.logs || []);
      setMessage('已显示全部最近日志');
    } catch (error) {
      setMessage(error.message);
    }
  }

  async function submitInvite(event) {
    event.preventDefault();
    try {
      const payload = await createAdminInvite(inviteDraft);
      if (payload.invite) {
        setInvites((current) => [payload.invite, ...current.filter((invite) => invite.code !== payload.invite.code)]);
        setSummary((current) => {
          if (!current?.invites) return current;
          return {
            ...current,
            invites: {
              ...current.invites,
              total: (current.invites.total || 0) + 1,
              enabled: (current.invites.enabled || 0) + 1,
              available: (current.invites.available || 0) + 1,
              [payload.invite.role]: (current.invites[payload.invite.role] || 0) + 1,
            },
          };
        });
      }
      await loadAdminData();
      setMessage(`邀请码已生成：${payload.invite.code}`);
    } catch (error) {
      setMessage(error.message);
    }
  }

  async function toggleInvite(invite) {
    try {
      await updateAdminInvite(invite.code, { enabled: !invite.enabled });
      await loadAdminData();
      setMessage(invite.enabled ? '邀请码已停用' : '邀请码已启用');
    } catch (error) {
      setMessage(error.message);
    }
  }

  function handleExportUserRecords(user) {
    window.location.href = getAdminUserRecordsExportUrl(user.id);
  }

  async function handleClearUserRecords(user) {
    const ok = window.confirm(`确认清空「${user.nickname}」的云端图鉴吗？这不会清理孩子手机本地记录。`);
    if (!ok) return;

    try {
      await clearAdminUserRecords(user.id);
      await loadAdminData();
      const detailPayload = await fetchAdminUser(user.id);
      setUserDetail(detailPayload.user || null);
      setMessage(`已清空 ${user.nickname} 的云端图鉴`);
    } catch (error) {
      setMessage(error.message);
    }
  }

  async function handleCreateBackup() {
    setBackupLoading(true);
    try {
      const payload = await createAdminBackup();
      await loadAdminData();
      setMessage(`备份已生成：${payload.backup.filename}`);
    } catch (error) {
      setMessage(error.message);
    } finally {
      setBackupLoading(false);
    }
  }

  function handleDownloadBackup(filename) {
    window.location.href = getAdminBackupDownloadUrl(filename);
  }

  return (
    <div className="admin-shell">
      <div className="admin-background" />
      <main className="admin-panel">
        <header className="admin-header">
          <div className="brand-lockup">
            <div className="brand-mark">
              <ShieldCheck size={23} />
            </div>
            <div>
              <h1>万物有灵后台</h1>
              <p>会员、配额和邀请码管理</p>
            </div>
          </div>
          <a className="admin-home-link" href={import.meta.env.BASE_URL || '/'}>
            返回应用
          </a>
        </header>

        {message && (
          <div className="admin-message">
            <Info size={16} />
            {message}
          </div>
        )}

        <AdminSummary summary={summary} />
        <AdminOperations summary={summary} />

        <section className="admin-grid">
          <article className="admin-card">
            <div className="section-title section-title--between">
              <span>
                <User size={18} />
                <h2>会员列表</h2>
              </span>
              <strong>{users.length} 人</strong>
            </div>
            <form
              className="admin-search"
              onSubmit={(event) => {
                event.preventDefault();
                loadAdminData(query).catch((error) => setMessage(error.message));
              }}
            >
              <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="搜索昵称" />
              <button className="secondary-action" type="submit">
                搜索
              </button>
            </form>
            <div className="admin-table">
              {users.map((user) => {
                const tone = getAdminUserQuotaTone(user);
                const ratio = user.dailyLimit ? Math.min(100, Math.round((user.todayCount / user.dailyLimit) * 100)) : 0;
                return (
                  <div className={`admin-user-row admin-user-row--${tone}`} key={user.id}>
                    <div>
                      <strong>{user.nickname}</strong>
                      <span>
                        {roleLabels[user.role]} · {roleQuotaLabels[user.role] || user.role} · {user.ageRange || '未填年龄'}
                      </span>
                      <small>
                        兴趣：{user.interests?.join('、') || '未填写'} ｜ 总识别 {user.totalCount} ｜ 云图鉴 {user.cloudRecords?.recordCount || 0} 条
                      </small>
                      <small>
                        云端占用 {formatBytes(user.cloudRecords?.dataBytes || 0)}
                        {user.cloudRecords?.updatedAt ? ` ｜ ${formatTime(user.cloudRecords.updatedAt)}` : ''}
                      </small>
                      <div className="admin-user-quota">
                        <b>今日 {user.todayCount}/{formatLimitValue(user.dailyLimit)}</b>
                        <em><i style={{ width: `${ratio}%` }} /></em>
                      </div>
                    </div>
                    <div className="admin-row-actions">
                      <button className="secondary-action" onClick={() => openUserDetail(user)}>
                        详情
                      </button>
                      <select value={user.role} onChange={(event) => changeUser(user.id, { role: event.target.value })}>
                        <option value="free">free</option>
                        <option value="plus">plus</option>
                        <option value="pro">pro</option>
                        <option value="privileged">特权账户</option>
                        <option value="admin">admin</option>
                      </select>
                      <button
                        className={user.enabled ? 'secondary-action' : 'save-action'}
                        onClick={() => changeUser(user.id, { enabled: !user.enabled })}
                      >
                        {user.enabled ? '禁用' : '启用'}
                      </button>
                    </div>
                  </div>
                );
              })}
              {!users.length && <div className="empty-state">暂时没有符合条件的会员。</div>}
            </div>
          </article>

          <AdminUserDetail
            user={userDetail}
            onClose={resetLogFilters}
            onExportRecords={handleExportUserRecords}
            onClearRecords={handleClearUserRecords}
          />

          <AdminBackupPanel
            backups={backups}
            loading={backupLoading}
            onCreate={handleCreateBackup}
            onDownload={handleDownloadBackup}
          />

          <article className="admin-card">
            <div className="section-title">
              <span>
                <KeyRound size={18} />
                <h2>邀请码</h2>
              </span>
            </div>
            <form className="invite-form" onSubmit={submitInvite}>
              <select
                value={inviteDraft.role}
                onChange={(event) => setInviteDraft((current) => ({ ...current, role: event.target.value }))}
              >
                <option value="plus">Plus：每日 50 次</option>
                <option value="pro">Pro：每日 200 次</option>
                <option value="privileged">特权账户：每日 1000 次</option>
              </select>
              <input
                type="number"
                min="1"
                max="999"
                value={inviteDraft.maxUses}
                onChange={(event) => setInviteDraft((current) => ({ ...current, maxUses: event.target.value }))}
                placeholder="可使用次数"
              />
              <input
                type="date"
                value={inviteDraft.expiresAt}
                onChange={(event) => setInviteDraft((current) => ({ ...current, expiresAt: event.target.value }))}
              />
              <button className="save-action" type="submit">
                生成邀请码
              </button>
            </form>
            <div className="invite-list">
              {invites.map((invite) => {
                const expired = invite.expiresAt && new Date(invite.expiresAt).getTime() <= Date.now();
                const exhausted = invite.usedCount >= invite.maxUses;
                const statusLabel = !invite.enabled ? '已停用' : expired ? '已过期' : exhausted ? '已用完' : '可使用';
                const tone = !invite.enabled ? 'disabled' : expired || exhausted ? 'warning' : 'active';
                return (
                  <div className={`invite-row invite-row--${tone}`} key={invite.code}>
                    <div>
                      <strong>{invite.code}</strong>
                      <span>
                        {roleLabels[invite.role] || invite.role} · {invite.usedCount}/{invite.maxUses} · {invite.expiresAt ? invite.expiresAt.slice(0, 10) : '不过期'}
                      </span>
                      <small>{statusLabel}</small>
                    </div>
                    <button className="secondary-action" onClick={() => toggleInvite(invite)}>
                      {invite.enabled ? '停用' : '启用'}
                    </button>
                  </div>
                );
              })}
              {!invites.length && <div className="empty-state">还没有邀请码，可以先生成 Plus 或 Pro 邀请码。</div>}
            </div>
          </article>
        </section>

        <section className="admin-card">
          <div className="section-title section-title--between">
            <span>
              <Search size={18} />
              <h2>最近识别日志</h2>
            </span>
            <strong>{logs.length} 条</strong>
          </div>
          <form className="admin-log-filters" onSubmit={applyLogFilters}>
            <select
              value={logFilters.status}
              onChange={(event) => setLogFilters((current) => ({ ...current, status: event.target.value }))}
              aria-label="日志状态"
            >
              <option value="">全部状态</option>
              <option value="success">成功</option>
              <option value="blocked">已拦截</option>
              <option value="failure">失败</option>
            </select>
            <select
              value={logFilters.subjectType}
              onChange={(event) => setLogFilters((current) => ({ ...current, subjectType: event.target.value }))}
              aria-label="用户类型"
            >
              <option value="">全部用户</option>
              <option value="user">注册会员</option>
              <option value="guest">游客</option>
              <option value="admin">管理员</option>
            </select>
            <input
              type="date"
              value={logFilters.dateKey}
              onChange={(event) => setLogFilters((current) => ({ ...current, dateKey: event.target.value }))}
              aria-label="日志日期"
            />
            <input
              value={logFilters.q}
              onChange={(event) => setLogFilters((current) => ({ ...current, q: event.target.value }))}
              placeholder={logFilters.userId ? '当前仅看该会员' : '搜索昵称 / 物种 / 错误'}
            />
            <button className="secondary-action" type="submit">
              筛选
            </button>
            <button className="secondary-action" type="button" onClick={resetLogFilters}>
              重置
            </button>
          </form>
          {logFilters.userId && userDetail && <p className="admin-filter-note">当前仅显示「{userDetail.nickname}」的识别日志。</p>}
          <div className="log-list">
            {logs.map((log) => (
              <div className={`log-row log-row--${log.status}`} key={log.id}>
                <span>{new Date(log.createdAt).toLocaleString('zh-CN')}</span>
                <strong>{log.nickname}</strong>
                <em>{log.speciesName || log.message || '未记录物种'}</em>
                <small>{log.status === 'success' ? '成功' : log.status === 'blocked' ? '已拦截' : '失败'}</small>
              </div>
            ))}
            {!logs.length && <div className="empty-state">没有符合条件的识别日志。</div>}
          </div>
        </section>
      </main>
    </div>
  );
}

function UnlockCelebration({ item, onClose }) {
  if (!item) return null;

  return (
    <div className="celebration-layer" role="dialog" aria-modal="true" aria-label={`解锁 ${item.name}`}>
      <div className="celebration-card">
        <button className="celebration-close" onClick={onClose} aria-label="关闭">
          <X size={18} />
        </button>
        <div className="celebration-rays" aria-hidden="true" />
        <BadgeIcon item={item} />
        <span>成长进阶</span>
        <h2>解锁「{item.name}」</h2>
        <p>{item.message || item.description || item.requirement}</p>
        <button className="save-action" onClick={onClose}>
          收下徽章
        </button>
      </div>
    </div>
  );
}

function BottomNav({ activeTab, setActiveTab }) {
  return (
    <nav className="bottom-nav" aria-label="主导航">
      {tabs.map((tab) => {
        const Icon = tab.icon;
        return (
          <button
            key={tab.id}
            className={activeTab === tab.id ? 'active' : ''}
            onClick={() => setActiveTab(tab.id)}
          >
            <Icon size={21} strokeWidth={2.15} />
            <span>{tab.label}</span>
          </button>
        );
      })}
    </nav>
  );
}

export default function App() {
  const [auth, setAuth] = useState({ loading: true, user: null, quota: null });
  const [authInitialMode, setAuthInitialMode] = useState('login');
  const [quotaNotice, setQuotaNotice] = useState(false);
  const [records, setRecords] = useState([]);
  const [identifyHistory, setIdentifyHistory] = useState([]);
  const [activeTab, setActiveTab] = useState('capture');
  const [draft, setDraft] = useState(defaultDraft);
  const [result, setResult] = useState(null);
  const [isIdentifying, setIsIdentifying] = useState(false);
  const [identifyProgress, setIdentifyProgress] = useState(null);
  const [toast, setToast] = useState('');
  const [unlockCelebration, setUnlockCelebration] = useState(null);
  const [collectionNotice, setCollectionNotice] = useState(null);
  const [collectionSupplementOpen, setCollectionSupplementOpen] = useState(false);
  const [collectionStatus, setCollectionStatus] = useState('confirmed');
  const [selectedLocalGuideId, setSelectedLocalGuideId] = useState('generic');
  const [locationStatus, setLocationStatus] = useState('');
  const [cloudSync, setCloudSync] = useState({ status: 'local', message: '本地保存' });
  const resultRef = useRef(null);
  const cloudSyncUserRef = useRef('');
  const cloudSyncPausedRef = useRef(false);
  const cloudSyncLastJsonRef = useRef('');
  const cloudSyncTimerRef = useRef(null);
  const storageScopeRef = useRef('anonymous');
  const isAdminRoute =
    typeof window !== 'undefined' && window.location.pathname.replace(/\/+$/, '').endsWith('/admin');

  const growth = useMemo(() => calculateGrowth(records), [records]);
  const todayTasks = useMemo(() => getTodayTaskStates(records), [records]);
  const seasonGuide = useMemo(() => getCurrentSeasonGuide(), []);
  const localGuide = useMemo(() => getLocalGuideById(selectedLocalGuideId), [selectedLocalGuideId]);

  useEffect(() => {
    if (auth.loading || !auth.user || isAdminRoute) return;
    const saved = saveRecords(records, storageScopeRef.current);
    if (!saved && records.length) {
      setToast('本机存储空间不足，建议先导出或清理旧记录。');
    }
  }, [records, auth.loading, auth.user, isAdminRoute]);

  useEffect(() => {
    if (auth.loading || !auth.user || isAdminRoute) return;
    const saved = saveIdentifyHistory(identifyHistory, storageScopeRef.current);
    if (!saved && identifyHistory.length) {
      setToast('历史识别保存失败，建议清理旧历史或导出图鉴。');
    }
  }, [identifyHistory, auth.loading, auth.user, isAdminRoute]);

  useEffect(() => {
    getAuthState()
      .then((payload) => {
        const scope = getStorageScope(payload.user);
        storageScopeRef.current = scope;
        setRecords(loadRecords(scope));
        setIdentifyHistory(loadIdentifyHistory(scope));
        setAuth({ loading: false, user: payload.user, quota: payload.quota });
      })
      .catch(() => {
        setAuth({ loading: false, user: null, quota: null });
      });
  }, []);

  useEffect(() => {
    const user = auth.user;
    const userKey = user?.kind === 'user' ? user.id || user.nickname : '';

    if (!userKey || isAdminRoute) {
      cloudSyncUserRef.current = '';
      cloudSyncLastJsonRef.current = '';
      cloudSyncPausedRef.current = false;
      if (cloudSyncTimerRef.current) window.clearTimeout(cloudSyncTimerRef.current);
      setCloudSync({ status: user?.kind === 'guest' ? 'local' : 'local', message: user?.kind === 'guest' ? '游客本地保存' : '本地保存' });
      return undefined;
    }

    if (cloudSyncUserRef.current === userKey) return undefined;

    let cancelled = false;
    cloudSyncPausedRef.current = true;
    setCloudSync({ status: 'syncing', message: '正在同步图鉴' });

    async function syncInitialRecords() {
      try {
        const payload = await fetchCloudRecords();
        if (cancelled) return;
        const cloudRecords = Array.isArray(payload.records) ? payload.records : [];
        const localRecords = loadRecords(storageScopeRef.current);
        const mergedRecords = mergeObservationRecords(localRecords, cloudRecords);
        const mergedJson = JSON.stringify(mergedRecords);
        const cloudJson = JSON.stringify(sortRecords(cloudRecords));

        if (JSON.stringify(sortRecords(localRecords)) !== mergedJson) {
          setRecords(mergedRecords);
          saveRecords(mergedRecords, storageScopeRef.current);
        }

        if (mergedJson !== cloudJson) {
          await saveCloudRecords(mergedRecords);
        }

        if (cancelled) return;
        cloudSyncUserRef.current = userKey;
        cloudSyncLastJsonRef.current = mergedJson;
        setCloudSync({
          status: 'synced',
          message: mergedRecords.length ? `云端已同步 ${mergedRecords.length} 条` : '云端同步已开启',
        });
      } catch (error) {
        if (!cancelled) {
          setCloudSync({ status: 'error', message: error.message || '云同步失败' });
          setToast(error.message || '云同步失败，本地记录仍会保留');
        }
      } finally {
        if (!cancelled) cloudSyncPausedRef.current = false;
      }
    }

    syncInitialRecords();

    return () => {
      cancelled = true;
    };
  }, [auth.user, isAdminRoute]);

  useEffect(() => {
    const user = auth.user;
    const userKey = user?.kind === 'user' ? user.id || user.nickname : '';
    if (!userKey || cloudSyncUserRef.current !== userKey || cloudSyncPausedRef.current || isAdminRoute) return undefined;

    const recordsJson = JSON.stringify(sortRecords(records));
    if (recordsJson === cloudSyncLastJsonRef.current) return undefined;

    if (cloudSyncTimerRef.current) window.clearTimeout(cloudSyncTimerRef.current);
    setCloudSync({ status: 'syncing', message: '正在保存到云端' });

    cloudSyncTimerRef.current = window.setTimeout(async () => {
      try {
        await saveCloudRecords(sortRecords(records));
        cloudSyncLastJsonRef.current = recordsJson;
        setCloudSync({ status: 'synced', message: records.length ? `云端已同步 ${records.length} 条` : '云端同步已开启' });
      } catch (error) {
        setCloudSync({ status: 'error', message: error.message || '云同步失败' });
        setToast(error.message || '云同步失败，本地记录仍会保留');
      }
    }, 1200);

    return () => {
      if (cloudSyncTimerRef.current) window.clearTimeout(cloudSyncTimerRef.current);
    };
  }, [records, auth.user, isAdminRoute]);

  useEffect(() => {
    if (!toast) return undefined;
    const timer = window.setTimeout(() => setToast(''), 3200);
    return () => window.clearTimeout(timer);
  }, [toast]);

  async function handleIdentify() {
    let identifyItems = getDraftImageQueue(draft);
    if (!identifyItems.length) {
      setToast('先拍照或从相册选择照片');
      return;
    }
    if (auth.quota?.limit !== null && auth.quota?.remaining <= 0) {
      setQuotaNotice(true);
      setToast(auth.user?.role === 'guest' ? '游客体验次数已用完' : '今日识别次数已用完');
      return;
    }

    if (auth.quota?.limit !== null && Number(auth.quota?.remaining ?? identifyItems.length) < identifyItems.length) {
      const allowedCount = Math.max(0, Number(auth.quota?.remaining || 0));
      identifyItems = identifyItems.slice(0, allowedCount);
      setToast(`剩余次数只够识别 ${allowedCount} 张，后面的照片先保留。`);
    }

    setIsIdentifying(true);
    setCollectionSupplementOpen(false);
    setCollectionStatus('confirmed');
    let successCount = 0;
    let failedCount = 0;

    try {
      for (let index = 0; index < identifyItems.length; index += 1) {
        const item = identifyItems[index];
        const itemDraft = {
          ...draft,
          imageDataUrl: item.imageDataUrl,
          fileName: item.fileName,
        };
        setIdentifyProgress({
          index: index + 1,
          total: identifyItems.length,
          fileName: item.fileName,
        });

        try {
          const aiResult = await identifyObservation({
            imageDataUrl: item.imageDataUrl,
            fileName: item.fileName,
            scene: draft.scene,
            identifyTarget: draft.identifyTarget,
          });
          const historyEntry = createIdentifyHistoryEntry(aiResult, itemDraft);
          const resultWithHistory = { ...aiResult, historyId: historyEntry.id };
          const savedHistoryEntry = {
            ...historyEntry,
            result: createIdentifyHistoryResult(resultWithHistory),
          };

          successCount += 1;
          setIdentifyHistory((current) => [savedHistoryEntry, ...current].slice(0, identifyHistoryLimit));
          // Keep the result photo and the AI response in one state transition.
          // This prevents a later failed item in a multi-photo queue from leaving
          // the previous result paired with the wrong preview image.
          setDraft(itemDraft);
          setResult(resultWithHistory);
          window.requestAnimationFrame(() => window.scrollTo({ top: 0, behavior: 'smooth' }));
          if (aiResult.quota) setAuth((current) => ({ ...current, quota: aiResult.quota }));
        } catch (error) {
          failedCount += 1;
          setToast(getFriendlyIdentifyError(error));
          if (['AUTH_REQUIRED', 'QUOTA_EXCEEDED', 'DAILY_LIMIT_EXCEEDED', 'DAILY_BUDGET_EXCEEDED'].includes(error?.code)) {
            setQuotaNotice(true);
            if (error.quota) setAuth((current) => ({ ...current, quota: error.quota }));
            break;
          }
        }
      }

      if (successCount > 1) {
        setToast(`已识别 ${successCount} 张，未确认结果都已保存到历史。`);
      } else if (successCount === 1 && failedCount === 0) {
        setToast('识别结果已先保存到历史，确认后再点亮图鉴。');
      }
    } catch (error) {
      setToast(getFriendlyIdentifyError(error));
      if (['AUTH_REQUIRED', 'QUOTA_EXCEEDED', 'DAILY_LIMIT_EXCEEDED', 'DAILY_BUDGET_EXCEEDED'].includes(error?.code)) {
        setQuotaNotice(true);
        if (error.quota) setAuth((current) => ({ ...current, quota: error.quota }));
      }
    } finally {
      setIsIdentifying(false);
      setIdentifyProgress(null);
    }
  }

  function handleSelectCandidate(candidate, referenceImage) {
    setResult((current) => {
      const nextResult = applyCandidateSelection(current, candidate, referenceImage);
      if (nextResult?.historyId) {
        setIdentifyHistory((currentHistory) => (
          updateIdentifyHistoryWithResult(currentHistory, nextResult.historyId, nextResult, { status: 'candidate-selected' })
        ));
      }
      return nextResult;
    });
  }

  function handlePrepareCollection(status = 'confirmed') {
    if (!result) return;
    setCollectionStatus(status === 'uncertain' ? 'uncertain' : 'confirmed');
    setCollectionSupplementOpen(true);
  }

  function handleDeferResult() {
    setResult(null);
    setCollectionSupplementOpen(false);
    setToast('识别结果已保存在历史');
    window.requestAnimationFrame(() => window.scrollTo({ top: 0, behavior: 'smooth' }));
  }

  function handleBackFromResult() {
    setResult(null);
    setCollectionSupplementOpen(false);
    setCollectionStatus('confirmed');
    window.requestAnimationFrame(() => window.scrollTo({ top: 0, behavior: 'smooth' }));
  }

  function handleSave() {
    if (!result) return;
    const previousGrowth = calculateGrowth(records);
    const nextRecord = {
      id: createRecordId(),
      speciesId: result.speciesId,
      speciesName: result.speciesName,
      latin: result.latin,
      category: result.category,
      group: result.group,
      confidence: result.confidence,
      identificationStatus: collectionStatus,
      safeObservation: Boolean(draft.safeObservation),
      scene: draft.scene,
      identifyTarget: draft.identifyTarget,
      note: draft.note,
      photo: draft.imageDataUrl,
      aiSummary: {
        intro: result.intro,
        safety: result.safety,
        fact: result.fact,
        hint: result.hint,
        source: result.source,
        engineLabel: result.engineLabel || '',
        engineNote: result.engineNote || '',
        identifyTarget: result.identifyTarget || draft.identifyTarget || 'auto',
        referenceImage: result.referenceImage || '',
        baikeUrl: result.baikeUrl || '',
        candidates: result.candidates || [],
      },
      createdAt: new Date().toISOString(),
    };
    const nextRecords = [nextRecord, ...records];
    const nextGrowth = calculateGrowth(nextRecords);
    const habitat = getHabitatForRecord(nextRecord);
    const habitatProgress = getHabitatProgress(getAtlasEntries(nextRecords), habitat.id);
    const previousUnlocked = new Set([
      ...previousGrowth.unlockedAchievements.map((item) => item.id),
      ...previousGrowth.unlockedLevels.map((item) => item.id),
      ...previousGrowth.unlockedBadges.map((item) => item.id),
    ]);
    const newUnlock = [
      ...nextGrowth.unlockedAchievements,
      ...nextGrowth.unlockedLevels,
      ...nextGrowth.unlockedBadges,
    ].find((item) => !previousUnlocked.has(item.id));

    setRecords(nextRecords);
    if (result.historyId) {
      setIdentifyHistory((currentHistory) => (
        updateIdentifyHistoryWithResult(currentHistory, result.historyId, result, {
          status: 'collected',
          recordId: nextRecord.id,
          collectionStatus: nextRecord.identificationStatus,
        })
      ));
    }
    setDraft(defaultDraft);
    setResult(null);
    setCollectionSupplementOpen(false);
    setCollectionStatus('confirmed');
    setCollectionNotice({
      record: nextRecord,
      researchValue: nextRecord.identificationStatus === 'uncertain' ? 3 : 12 + (nextRecord.safeObservation ? 3 : 0),
      safeObservationCount: nextGrowth.safeObservationCount,
      habitat,
      habitatProgress,
    });
    setToast(
      newUnlock
        ? `解锁「${newUnlock.name}」`
        : nextRecord.identificationStatus === 'uncertain'
          ? '已保存为待确认观察'
          : '已记录到图鉴',
    );
    if (newUnlock) setUnlockCelebration(newUnlock);

    window.setTimeout(() => {
      setActiveTab('atlas');
      setCollectionNotice(null);
    }, 1900);
  }

  function handleOpenHistoryEntry(entry) {
    if (!entry?.result) return;
    setDraft({
      ...defaultDraft,
      scene: entry.scene || defaultDraft.scene,
      identifyTarget: entry.identifyTarget || entry.result.identifyTarget || defaultDraft.identifyTarget,
      note: entry.note || '',
      imageDataUrl: entry.photo || '',
      fileName: entry.fileName || '',
    });
    setResult({ ...entry.result, historyId: entry.id });
    setCollectionSupplementOpen(false);
    setCollectionStatus(entry.collectionStatus === 'uncertain' ? 'uncertain' : 'confirmed');
    setActiveTab('capture');
    setToast('已打开历史识别结果');
  }

  function handleClearHistory() {
    const ok = window.confirm('确认清空本机历史识别吗？这不会删除已经收录到图鉴的记录。');
    if (!ok) return;
    clearIdentifyHistory(storageScopeRef.current);
    setIdentifyHistory([]);
    setToast('历史识别已清空');
  }

  function handleSelectLocalGuide(id) {
    const nextGuide = getLocalGuideById(id);
    setSelectedLocalGuideId(nextGuide.id);
    setLocationStatus(`已切换到${nextGuide.regionLabel}推荐。`);
  }

  function handleUseLocation() {
    if (!navigator.geolocation || !window.isSecureContext) {
      setLocationStatus('自动定位需要 HTTPS。当前可以先手动选择地区，推荐内容不会影响识别。');
      setToast('自动定位需要 HTTPS，先用手动地区推荐');
      return;
    }

    setLocationStatus('正在读取大致位置，只用于推荐本地常见生物。');
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        const nextId = getLocalGuideIdByCoordinates(coords.latitude, coords.longitude);
        const nextGuide = getLocalGuideById(nextId);
        setSelectedLocalGuideId(nextGuide.id);
        setLocationStatus(`已按${nextGuide.regionLabel}推荐，不保存精确位置。`);
        setToast(`已切换到${nextGuide.regionLabel}推荐`);
      },
      () => {
        setLocationStatus('没有获得定位权限，继续使用手动地区推荐。');
        setToast('未开启定位，继续使用手动推荐');
      },
      { enableHighAccuracy: false, timeout: 8000, maximumAge: 1000 * 60 * 30 },
    );
  }

  async function handleShareRecord(record) {
    try {
      const blob = await createShareCardBlob(record, growth);
      const fileName = `万物有灵-${sanitizeFileName(record.speciesName)}.png`;
      const file = new File([blob], fileName, { type: 'image/png' });

      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({
          title: `万物有灵：${record.speciesName}`,
          text: getShareCardText(record),
          files: [file],
        });
        setToast('分享卡片已打开');
        return;
      }

      downloadBlob(blob, fileName);
      setToast('分享卡片已生成');
    } catch (error) {
      if (error?.name === 'AbortError') return;
      console.warn('Failed to create share card', error);
      setToast('分享卡片生成失败');
    }
  }

  async function handleShareMuseum(entries, stats) {
    try {
      const blob = await createMuseumShareBlob(entries, stats);
      const fileName = `万物有灵-我的自然馆-${new Date().toISOString().slice(0, 10)}.png`;
      const file = new File([blob], fileName, { type: 'image/png' });

      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({
          title: '万物有灵：我的自然馆',
          text: `我的自然馆已经发现 ${stats.discoveredCount} 种生物。`,
          files: [file],
        });
        setToast('分享图鉴已打开');
        return;
      }

      downloadBlob(blob, fileName);
      setToast('分享图鉴已生成');
    } catch (error) {
      if (error?.name === 'AbortError') return;
      console.warn('Failed to create museum share card', error);
      setToast('分享图鉴生成失败');
    }
  }

  function handleReset() {
    clearRecords(storageScopeRef.current);
    setRecords([]);
    setResult(null);
    setDraft(defaultDraft);
    setCollectionSupplementOpen(false);
    setCollectionStatus('confirmed');
    setToast('本地记录已清空');
  }

  function handleAuthenticated(payload) {
    const scope = getStorageScope(payload.user);
    storageScopeRef.current = scope;
    setRecords(loadRecords(scope));
    setIdentifyHistory(loadIdentifyHistory(scope));
    setAuth({ loading: false, user: payload.user, quota: payload.quota });
    setToast(payload.user?.role === 'guest' ? '游客体验已开启' : '已登录自然观察档案');
  }

  async function handleLogout() {
    try {
      await logoutAccount();
    } catch {
      // 本地也清理登录状态，避免网络短暂失败卡住入口。
    }
    setAuth({ loading: false, user: null, quota: null });
    setAuthInitialMode('login');
    setToast('已退出登录');
  }

  async function handleRegisterFromQuota() {
    setQuotaNotice(false);
    await handleLogout();
    setAuthInitialMode('register');
  }

  if (auth.loading) {
    return (
      <div className="app-shell auth-shell">
        <div className="app-background" />
        <main className="auth-card auth-loading">
          <Loader2 className="spin" size={28} />
          <strong>正在进入自然馆</strong>
        </main>
      </div>
    );
  }

  if (isAdminRoute) {
    return <AdminApp auth={auth} onAuthenticated={handleAuthenticated} />;
  }

  if (!auth.user) {
    return <AuthView initialMode={authInitialMode} onAuthenticated={handleAuthenticated} />;
  }

  return (
    <div className={`app-shell ${activeTab === 'capture' && (result || collectionSupplementOpen || isIdentifying) ? 'app-shell--route' : ''}`}>
      <div className="app-background" />
      <div className={`phone-shell ${activeTab === 'capture' && (result || collectionSupplementOpen || isIdentifying) ? 'phone-shell--route' : ''}`}>
        {activeTab === 'capture' && !result && !collectionSupplementOpen && !isIdentifying ? (
          <PocketHomeHeader growth={growth} quota={auth.quota} records={records} />
        ) : activeTab !== 'capture' ? (
          <TopBar
            growth={growth}
            compact
            authUser={auth.user}
            quota={auth.quota}
            cloudSync={cloudSync}
            onLogout={handleLogout}
          />
        ) : null}

        {activeTab === 'capture' && isIdentifying ? (
          <IdentifyingRoute draft={draft} progress={identifyProgress} />
        ) : collectionSupplementOpen && result ? (
          <CollectionSupplementModal
            result={result}
            draft={draft}
            setDraft={setDraft}
            status={collectionStatus}
            onConfirm={handleSave}
            onClose={() => setCollectionSupplementOpen(false)}
          />
        ) : activeTab === 'capture' && (
          <CaptureView
            draft={draft}
            setDraft={setDraft}
            result={result}
            setResult={setResult}
            isIdentifying={isIdentifying}
            identifyProgress={identifyProgress}
            authUser={auth.user}
            quota={auth.quota}
            onIdentify={handleIdentify}
            onSave={handlePrepareCollection}
            onDefer={handleDeferResult}
            onSelectCandidate={handleSelectCandidate}
            onBackFromResult={handleBackFromResult}
            onOpenAtlas={() => setActiveTab('atlas')}
            records={records}
            todayTasks={todayTasks}
            seasonGuide={seasonGuide}
            localGuide={localGuide}
            localGuides={localNatureGuides}
            selectedLocalGuideId={selectedLocalGuideId}
            locationStatus={locationStatus}
            onUseLocation={handleUseLocation}
            onSelectLocalGuide={handleSelectLocalGuide}
            resultRef={resultRef}
          />
        )}
        {activeTab === 'atlas' && (
          <AtlasView
            records={records}
            onShareRecord={handleShareRecord}
            onShareMuseum={handleShareMuseum}
          />
        )}
        {activeTab === 'history' && (
          <HistoryView
            history={identifyHistory}
            onOpenHistory={handleOpenHistoryEntry}
            onClearHistory={handleClearHistory}
          />
        )}
        {activeTab === 'growth' && <GrowthView growth={growth} />}
        {activeTab === 'settings' && (
          <SettingsView
            records={records}
            authUser={auth.user}
            cloudSync={cloudSync}
            onReset={handleReset}
            onToast={setToast}
          />
        )}

      </div>

      {!(activeTab === 'capture' && (result || collectionSupplementOpen || isIdentifying)) && <BottomNav activeTab={activeTab} setActiveTab={setActiveTab} />}

      {toast && (
        <div className="toast" role="status">
          <Sparkles size={18} />
          {toast}
        </div>
      )}

      <CollectionAnimation notice={collectionNotice} />
      {quotaNotice && <QuotaNotice onRegister={handleRegisterFromQuota} onClose={() => setQuotaNotice(false)} />}
      <UnlockCelebration item={unlockCelebration} onClose={() => setUnlockCelebration(null)} />
    </div>
  );
}
