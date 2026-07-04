function getApiEndpoint(path) {
  const base = import.meta.env.BASE_URL || '/';
  const normalizedBase = base.endsWith('/') ? base : `${base}/`;
  return `${normalizedBase}${path.replace(/^\/+/, '')}`;
}

async function request(path, options = {}) {
  const method = options.method || 'GET';
  const endpoint = getApiEndpoint(path);
  const cacheSafeEndpoint =
    method.toUpperCase() === 'GET'
      ? `${endpoint}${endpoint.includes('?') ? '&' : '?'}_=${Date.now()}`
      : endpoint;
  const response = await fetch(cacheSafeEndpoint, {
    cache: 'no-store',
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(payload.message || '请求失败');
    error.status = response.status;
    error.code = payload.error;
    error.quota = payload.quota;
    error.budget = payload.budget;
    throw error;
  }
  return payload;
}

export function getAuthState() {
  return request('/api/auth/me', { method: 'GET' });
}

export function registerAccount(payload) {
  return request('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function loginAccount(payload) {
  return request('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function startGuestAccount() {
  return request('/api/auth/guest', {
    method: 'POST',
    body: JSON.stringify({}),
  });
}

export function logoutAccount() {
  return request('/api/auth/logout', {
    method: 'POST',
    body: JSON.stringify({}),
  });
}

export function adminLogin(payload) {
  return request('/api/admin/login', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function fetchQuota() {
  return request('/api/quota', { method: 'GET' });
}

export function fetchCloudRecords() {
  return request('/api/records/sync', { method: 'GET' });
}

export function saveCloudRecords(records) {
  return request('/api/records/sync', {
    method: 'PUT',
    body: JSON.stringify({ records }),
  });
}

export function fetchAdminUsers(query = '') {
  const search = query ? `?q=${encodeURIComponent(query)}` : '';
  return request(`/api/admin/users${search}`, { method: 'GET' });
}

export function fetchAdminUser(id) {
  return request(`/api/admin/users/${encodeURIComponent(id)}`, { method: 'GET' });
}

export function fetchAdminSummary() {
  return request('/api/admin/summary', { method: 'GET' });
}

export function updateAdminUser(id, payload) {
  return request(`/api/admin/users/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export function clearAdminUserRecords(id) {
  return request(`/api/admin/users/${encodeURIComponent(id)}/records`, {
    method: 'DELETE',
  });
}

export function getAdminUserRecordsExportUrl(id) {
  return getApiEndpoint(`/api/admin/users/${encodeURIComponent(id)}/records/export`);
}

export function fetchAdminInvites() {
  return request('/api/admin/invites', { method: 'GET' });
}

export function createAdminInvite(payload) {
  return request('/api/admin/invites', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function updateAdminInvite(code, payload) {
  return request(`/api/admin/invites/${encodeURIComponent(code)}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export function fetchAdminLogs(filters = {}) {
  const params = new URLSearchParams();
  Object.entries(filters).forEach(([key, value]) => {
    if (value !== undefined && value !== null && `${value}`.trim()) params.set(key, value);
  });
  const search = params.toString();
  return request(`/api/admin/logs${search ? `?${search}` : ''}`, { method: 'GET' });
}

export function fetchAdminBackups() {
  return request('/api/admin/backups', { method: 'GET' });
}

export function createAdminBackup() {
  return request('/api/admin/backups', {
    method: 'POST',
    body: JSON.stringify({}),
  });
}

export function getAdminBackupDownloadUrl(filename) {
  return getApiEndpoint(`/api/admin/backups/${encodeURIComponent(filename)}`);
}
