const STORAGE_KEY = 'wanwu-youling-observations-v1';
const IDENTIFY_HISTORY_KEY = 'wanwu-youling-identify-history-v1';

const GUEST_SCOPE_KEY = 'wanwu-youling-guest-scope-v1';

function getGuestScope() {
  try {
    const existing = sessionStorage.getItem(GUEST_SCOPE_KEY);
    if (existing) return existing;
    const next = `guest-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    sessionStorage.setItem(GUEST_SCOPE_KEY, next);
    return next;
  } catch {
    return 'guest-session';
  }
}

export function getStorageScope(user = null) {
  if (user?.kind === 'user' && user.id) return `user-${user.id}`;
  if (user?.kind === 'guest') return getGuestScope();
  return 'anonymous';
}

function scopedKey(key, scope = 'anonymous') {
  return `${key}:${scope}`;
}

export function loadRecords(scope = 'anonymous') {
  try {
    const raw = localStorage.getItem(scopedKey(STORAGE_KEY, scope));
    return raw ? JSON.parse(raw) : [];
  } catch (error) {
    console.warn('Failed to load observation records', error);
    return [];
  }
}

export function saveRecords(records, scope = 'anonymous') {
  try {
    localStorage.setItem(scopedKey(STORAGE_KEY, scope), JSON.stringify(records));
    return true;
  } catch (error) {
    console.warn('Failed to save observation records', error);
    return false;
  }
}

export function clearRecords(scope = 'anonymous') {
  try {
    localStorage.removeItem(scopedKey(STORAGE_KEY, scope));
  } catch (error) {
    console.warn('Failed to clear observation records', error);
  }
}

export function loadIdentifyHistory(scope = 'anonymous') {
  try {
    const raw = localStorage.getItem(scopedKey(IDENTIFY_HISTORY_KEY, scope));
    return raw ? JSON.parse(raw) : [];
  } catch (error) {
    console.warn('Failed to load identify history', error);
    return [];
  }
}

export function saveIdentifyHistory(history, scope = 'anonymous') {
  try {
    localStorage.setItem(scopedKey(IDENTIFY_HISTORY_KEY, scope), JSON.stringify(history));
    return true;
  } catch (error) {
    console.warn('Failed to save identify history', error);
    return false;
  }
}

export function clearIdentifyHistory(scope = 'anonymous') {
  try {
    localStorage.removeItem(scopedKey(IDENTIFY_HISTORY_KEY, scope));
  } catch (error) {
    console.warn('Failed to clear identify history', error);
  }
}
