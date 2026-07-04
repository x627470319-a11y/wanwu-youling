const STORAGE_KEY = 'wanwu-youling-observations-v1';
const IDENTIFY_HISTORY_KEY = 'wanwu-youling-identify-history-v1';

export function loadRecords() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch (error) {
    console.warn('Failed to load observation records', error);
    return [];
  }
}

export function saveRecords(records) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(records));
    return true;
  } catch (error) {
    console.warn('Failed to save observation records', error);
    return false;
  }
}

export function clearRecords() {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch (error) {
    console.warn('Failed to clear observation records', error);
  }
}

export function loadIdentifyHistory() {
  try {
    const raw = localStorage.getItem(IDENTIFY_HISTORY_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch (error) {
    console.warn('Failed to load identify history', error);
    return [];
  }
}

export function saveIdentifyHistory(history) {
  try {
    localStorage.setItem(IDENTIFY_HISTORY_KEY, JSON.stringify(history));
    return true;
  } catch (error) {
    console.warn('Failed to save identify history', error);
    return false;
  }
}

export function clearIdentifyHistory() {
  try {
    localStorage.removeItem(IDENTIFY_HISTORY_KEY);
  } catch (error) {
    console.warn('Failed to clear identify history', error);
  }
}
