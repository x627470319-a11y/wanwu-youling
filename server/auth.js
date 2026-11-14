import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const dataDir = process.env.WANWU_DATA_DIR || path.join(rootDir, 'data');
const dbPath = process.env.WANWU_DB_PATH || path.join(dataDir, 'wanwu-youling.sqlite');
const backupDir = process.env.WANWU_BACKUP_DIR || path.join(dataDir, 'backups');
const sessionCookieName = 'wy_session';
const oneDaySeconds = 60 * 60 * 24;
const userSessionSeconds = oneDaySeconds * 30;
const adminSessionSeconds = oneDaySeconds;
const backupFilePattern = /^wanwu-youling-backup-\d{8}-\d{6}\.sqlite$/;
const maxObservationSyncBytes = 9 * 1024 * 1024;
const maxObservationSyncRecords = 500;

const roleLimits = {
  guest: 5,
  free: 30,
  plus: 50,
  pro: 200,
  privileged: 1000,
  admin: null,
};

const validRoles = new Set(['free', 'plus', 'pro', 'privileged', 'admin']);
const inviteRoles = new Set(['plus', 'pro', 'privileged']);

fs.mkdirSync(dataDir, { recursive: true });
fs.mkdirSync(backupDir, { recursive: true });

const db = new DatabaseSync(dbPath);
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');
db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    nickname TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'free',
    age_range TEXT NOT NULL DEFAULT '',
    usage_mode TEXT NOT NULL DEFAULT '',
    interests_json TEXT NOT NULL DEFAULT '[]',
    places_json TEXT NOT NULL DEFAULT '[]',
    play_styles_json TEXT NOT NULL DEFAULT '[]',
    experience TEXT NOT NULL DEFAULT '',
    safety_confirmed INTEGER NOT NULL DEFAULT 0,
    invite_code TEXT,
    enabled INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY,
    kind TEXT NOT NULL,
    user_id TEXT,
    guest_id TEXT,
    ip_hash TEXT,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS invite_codes (
    code TEXT PRIMARY KEY,
    role TEXT NOT NULL,
    max_uses INTEGER NOT NULL DEFAULT 1,
    used_count INTEGER NOT NULL DEFAULT 0,
    expires_at TEXT,
    enabled INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS usage_events (
    id TEXT PRIMARY KEY,
    subject_type TEXT NOT NULL,
    subject_id TEXT NOT NULL,
    user_id TEXT,
    ip_hash TEXT,
    date_key TEXT NOT NULL,
    endpoint TEXT NOT NULL,
    status TEXT NOT NULL,
    species_name TEXT,
    message TEXT,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS observation_snapshots (
    user_id TEXT PRIMARY KEY,
    records_json TEXT NOT NULL DEFAULT '[]',
    record_count INTEGER NOT NULL DEFAULT 0,
    data_bytes INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL,
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_usage_subject ON usage_events(subject_type, subject_id, date_key);
  CREATE INDEX IF NOT EXISTS idx_usage_ip ON usage_events(ip_hash, date_key);
  CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);
`);

function nowIso() {
  return new Date().toISOString();
}

function addSeconds(seconds) {
  return new Date(Date.now() + seconds * 1000).toISOString();
}

function todayKey() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai' }).format(new Date());
}

function dateKeyFromOffset(offsetDays = 0) {
  const date = new Date(Date.now() + offsetDays * oneDaySeconds * 1000);
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai' }).format(date);
}

function parsePositiveNumber(value, fallback = 0) {
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric > 0 ? numeric : fallback;
}

function assertUserSyncContext(context) {
  if (!context) {
    const error = new Error('请先登录自然观察档案。');
    error.statusCode = 401;
    error.code = 'AUTH_REQUIRED';
    throw error;
  }

  if (context.kind !== 'user' || !context.userId) {
    const error = new Error('只有注册会员可以同步图鉴记录。');
    error.statusCode = 403;
    error.code = 'SYNC_NOT_AVAILABLE';
    throw error;
  }

  if (!context.enabled) {
    const error = new Error('这个账号已被暂停使用，请联系管理员。');
    error.statusCode = 403;
    error.code = 'USER_DISABLED';
    throw error;
  }
}

function normalizeSnapshotRecords(records) {
  if (!Array.isArray(records)) {
    const error = new Error('同步数据格式不正确。');
    error.statusCode = 400;
    error.code = 'INVALID_RECORDS';
    throw error;
  }

  if (records.length > maxObservationSyncRecords) {
    const error = new Error(`云端同步最多保存 ${maxObservationSyncRecords} 条观察记录。`);
    error.statusCode = 413;
    error.code = 'SYNC_RECORD_LIMIT';
    throw error;
  }

  const json = JSON.stringify(records);
  const dataBytes = Buffer.byteLength(json, 'utf8');
  if (dataBytes > maxObservationSyncBytes) {
    const error = new Error('云端同步数据太大，请先导出或清理旧照片记录。');
    error.statusCode = 413;
    error.code = 'SYNC_SIZE_LIMIT';
    throw error;
  }

  return { records, json, dataBytes };
}

export function getObservationSnapshot(context) {
  assertUserSyncContext(context);
  const row = db.prepare('SELECT * FROM observation_snapshots WHERE user_id = ?').get(context.userId);
  return getSnapshotPayload(row);
}

function getSnapshotPayload(row) {
  if (!row) {
    return {
      records: [],
      recordCount: 0,
      dataBytes: 0,
      updatedAt: null,
      limitBytes: maxObservationSyncBytes,
      limitRecords: maxObservationSyncRecords,
    };
  }
  return {
    records: JSON.parse(row.records_json || '[]'),
    recordCount: Number(row.record_count || 0),
    dataBytes: Number(row.data_bytes || 0),
    updatedAt: row.updated_at,
    limitBytes: maxObservationSyncBytes,
    limitRecords: maxObservationSyncRecords,
  };
}

function getSnapshotSummary(row) {
  return {
    recordCount: Number(row?.record_count || 0),
    dataBytes: Number(row?.data_bytes || 0),
    updatedAt: row?.updated_at || null,
    limitBytes: maxObservationSyncBytes,
    limitRecords: maxObservationSyncRecords,
  };
}

export function saveObservationSnapshot(context, payload) {
  assertUserSyncContext(context);
  const { records, json, dataBytes } = normalizeSnapshotRecords(payload?.records);
  const timestamp = nowIso();

  db.prepare(
    `INSERT INTO observation_snapshots (user_id, records_json, record_count, data_bytes, updated_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET
       records_json = excluded.records_json,
       record_count = excluded.record_count,
       data_bytes = excluded.data_bytes,
       updated_at = excluded.updated_at`,
  ).run(context.userId, json, records.length, dataBytes, timestamp);

  return {
    ok: true,
    recordCount: records.length,
    dataBytes,
    updatedAt: timestamp,
    limitBytes: maxObservationSyncBytes,
    limitRecords: maxObservationSyncRecords,
  };
}

export function getAdminObservationSnapshot(userId) {
  const user = normalizeUser(db.prepare('SELECT * FROM users WHERE id = ?').get(userId));
  if (!user) {
    const error = new Error('会员不存在。');
    error.statusCode = 404;
    error.code = 'USER_NOT_FOUND';
    throw error;
  }

  const row = db.prepare('SELECT * FROM observation_snapshots WHERE user_id = ?').get(userId);
  return {
    user,
    ...getSnapshotPayload(row),
  };
}

export function clearAdminObservationSnapshot(userId) {
  const user = normalizeUser(db.prepare('SELECT * FROM users WHERE id = ?').get(userId));
  if (!user) {
    const error = new Error('会员不存在。');
    error.statusCode = 404;
    error.code = 'USER_NOT_FOUND';
    throw error;
  }

  db.prepare('DELETE FROM observation_snapshots WHERE user_id = ?').run(userId);
  return {
    ok: true,
    userId,
    recordCount: 0,
    dataBytes: 0,
    updatedAt: null,
  };
}

function formatBackupStamp(date = new Date()) {
  const pad = (value) => String(value).padStart(2, '0');
  return [
    date.getFullYear(),
    pad(date.getMonth() + 1),
    pad(date.getDate()),
    '-',
    pad(date.getHours()),
    pad(date.getMinutes()),
    pad(date.getSeconds()),
  ].join('');
}

function escapeSqlString(value) {
  return `${value}`.replace(/'/g, "''");
}

function getBackupInfo(filename) {
  const filePath = path.join(backupDir, filename);
  const stat = fs.statSync(filePath);
  return {
    filename,
    sizeBytes: stat.size,
    createdAt: stat.mtime.toISOString(),
  };
}

function pruneOldDatabaseBackups(maxCount = 20) {
  const backups = listDatabaseBackups();
  backups.slice(maxCount).forEach((backup) => {
    try {
      fs.unlinkSync(path.join(backupDir, backup.filename));
    } catch (error) {
      console.warn('Failed to prune old database backup', error);
    }
  });
}

export function listDatabaseBackups() {
  fs.mkdirSync(backupDir, { recursive: true });
  return fs
    .readdirSync(backupDir)
    .filter((filename) => backupFilePattern.test(filename))
    .map(getBackupInfo)
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
}

export function createDatabaseBackup() {
  fs.mkdirSync(backupDir, { recursive: true });
  db.exec('PRAGMA wal_checkpoint(FULL);');
  const filename = `wanwu-youling-backup-${formatBackupStamp()}.sqlite`;
  const filePath = path.join(backupDir, filename);
  db.exec(`VACUUM INTO '${escapeSqlString(filePath)}'`);
  const backup = getBackupInfo(filename);
  pruneOldDatabaseBackups();
  return backup;
}

export function getDatabaseBackupFile(filename) {
  if (!backupFilePattern.test(filename || '')) {
    const error = new Error('备份文件名无效。');
    error.statusCode = 400;
    error.code = 'INVALID_BACKUP_NAME';
    throw error;
  }

  const filePath = path.join(backupDir, filename);
  if (!fs.existsSync(filePath)) {
    const error = new Error('备份文件不存在。');
    error.statusCode = 404;
    error.code = 'BACKUP_NOT_FOUND';
    throw error;
  }

  return {
    path: filePath,
    info: getBackupInfo(filename),
  };
}

export function ensureRecentDatabaseBackup(maxAgeHours = 24) {
  const maxAgeMs = Math.max(0, Number(maxAgeHours || 0)) * 60 * 60 * 1000;
  if (!maxAgeMs) return null;

  const latest = listDatabaseBackups()[0];
  if (latest && Date.now() - new Date(latest.createdAt).getTime() < maxAgeMs) {
    return latest;
  }

  return createDatabaseBackup();
}

export function scheduleDatabaseBackups() {
  const configuredHours = process.env.WANWU_AUTO_BACKUP_HOURS;
  const intervalHours = configuredHours === undefined ? 24 : Number(configuredHours);
  if (!Number.isFinite(intervalHours) || intervalHours <= 0) return;

  const runBackupCheck = () => {
    try {
      const backup = ensureRecentDatabaseBackup(intervalHours);
      if (backup) console.log(`数据库备份已就绪：${backup.filename}`);
    } catch (error) {
      console.error('自动数据库备份失败', error);
    }
  };

  const startupTimer = setTimeout(runBackupCheck, 15_000);
  const intervalTimer = setInterval(runBackupCheck, Math.max(1, intervalHours) * 60 * 60 * 1000);
  startupTimer.unref?.();
  intervalTimer.unref?.();
}

function getUnitPriceCny() {
  return parsePositiveNumber(process.env.WANWU_IDENTIFY_UNIT_PRICE_CNY || process.env.BAIDU_IDENTIFY_UNIT_PRICE_CNY, 0);
}

function getDailyIdentifyLimit() {
  return Math.floor(parsePositiveNumber(process.env.WANWU_DAILY_IDENTIFY_LIMIT || process.env.WANWU_DAILY_SUCCESS_LIMIT, 0));
}

function getDailyCostLimitCny() {
  return parsePositiveNumber(process.env.WANWU_DAILY_COST_LIMIT_CNY || process.env.BAIDU_DAILY_COST_LIMIT_CNY, 0);
}

function getTodaySuccessCount(dateKey = todayKey()) {
  return Number(
    db.prepare("SELECT COUNT(*) AS count FROM usage_events WHERE date_key = ? AND endpoint = 'identify' AND status = 'success'").get(dateKey)
      .count || 0,
  );
}

export function getDailyBudgetStatus() {
  const dateKey = todayKey();
  const success = getTodaySuccessCount(dateKey);
  const unitPriceCny = getUnitPriceCny();
  const dailyIdentifyLimit = getDailyIdentifyLimit();
  const dailyCostLimitCny = getDailyCostLimitCny();
  const estimatedCostCny = Number((success * unitPriceCny).toFixed(4));
  const hasCostGuard = Boolean(dailyCostLimitCny && unitPriceCny);

  return {
    dateKey,
    success,
    unitPriceCny,
    estimatedCostCny,
    dailyIdentifyLimit: dailyIdentifyLimit || null,
    dailyCostLimitCny: dailyCostLimitCny || null,
    remainingIdentifies: dailyIdentifyLimit ? Math.max(0, dailyIdentifyLimit - success) : null,
    remainingCostCny: hasCostGuard ? Number(Math.max(0, dailyCostLimitCny - estimatedCostCny).toFixed(4)) : null,
    identifyLimited: Boolean(dailyIdentifyLimit && success >= dailyIdentifyLimit),
    costLimited: Boolean(hasCostGuard && estimatedCostCny >= dailyCostLimitCny),
    costGuardReady: hasCostGuard,
  };
}

function createId(prefix) {
  return `${prefix}_${crypto.randomBytes(12).toString('hex')}`;
}

function createToken() {
  return crypto.randomBytes(32).toString('base64url');
}

function parseCookies(req) {
  const header = req.headers.cookie || '';
  return Object.fromEntries(
    header
      .split(';')
      .map((part) => part.trim())
      .filter(Boolean)
      .map((part) => {
        const index = part.indexOf('=');
        if (index === -1) return [part, ''];
        return [part.slice(0, index), decodeURIComponent(part.slice(index + 1))];
      }),
  );
}

function getClientIp(req) {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) return forwarded.split(',')[0].trim();
  return req.socket.remoteAddress || 'unknown';
}

function hashIp(req) {
  const secret = process.env.IP_HASH_SECRET || getAdminPassword() || 'wanwu-youling-ip';
  return crypto.createHash('sha256').update(`${secret}:${getClientIp(req)}`).digest('hex');
}

function getAdminUsername() {
  return `${process.env.ADMIN_USERNAME || process.env.WANWU_ADMIN_USERNAME || 'admin'}`.trim();
}

function getAdminPassword() {
  return process.env.ADMIN_PASSWORD || process.env.WANWU_ADMIN_PASSWORD || '';
}

function constantTimeEquals(left, right) {
  const leftBuffer = Buffer.from(`${left || ''}`);
  const rightBuffer = Buffer.from(`${right || ''}`);
  return leftBuffer.length === rightBuffer.length && crypto.timingSafeEqual(leftBuffer, rightBuffer);
}

function isHttpsRequest(req) {
  const forwardedProto = `${req?.headers?.['x-forwarded-proto'] || ''}`.toLowerCase();
  return (
    req?.socket?.encrypted ||
    forwardedProto.split(',').map((item) => item.trim()).includes('https') ||
    process.env.WANWU_COOKIE_SECURE === '1'
  );
}

function getCookieAttributes(req, maxAgeSeconds) {
  const attributes = ['HttpOnly', 'SameSite=Lax', 'Path=/', `Max-Age=${maxAgeSeconds}`];
  if (isHttpsRequest(req)) attributes.push('Secure');
  return attributes.join('; ');
}

function setCookie(res, req, token, maxAgeSeconds) {
  res.setHeader(
    'Set-Cookie',
    `${sessionCookieName}=${encodeURIComponent(token)}; ${getCookieAttributes(req, maxAgeSeconds)}`,
  );
}

export function clearSessionCookie(res, req) {
  res.setHeader('Set-Cookie', `${sessionCookieName}=; ${getCookieAttributes(req, 0)}`);
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

function verifyPassword(password, stored) {
  const [salt, hash] = `${stored || ''}`.split(':');
  if (!salt || !hash) return false;
  const candidate = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(hash, 'hex');
  return expected.length === candidate.length && crypto.timingSafeEqual(expected, candidate);
}

function asArray(value) {
  return Array.isArray(value) ? value.map((item) => String(item).trim()).filter(Boolean).slice(0, 12) : [];
}

function normalizeUser(row) {
  if (!row) return null;
  return {
    id: row.id,
    nickname: row.nickname,
    role: row.role,
    ageRange: row.age_range,
    usageMode: row.usage_mode,
    interests: JSON.parse(row.interests_json || '[]'),
    places: JSON.parse(row.places_json || '[]'),
    playStyles: JSON.parse(row.play_styles_json || '[]'),
    experience: row.experience,
    safetyConfirmed: Boolean(row.safety_confirmed),
    inviteCode: row.invite_code || '',
    enabled: Boolean(row.enabled),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function getSessionToken(req) {
  return parseCookies(req)[sessionCookieName] || '';
}

function createSession({ req, res, kind, userId = null, guestId = null, ipHash = '', seconds = userSessionSeconds }) {
  const token = createToken();
  const createdAt = nowIso();
  const expiresAt = addSeconds(seconds);
  db.prepare(
    `INSERT INTO sessions (token, kind, user_id, guest_id, ip_hash, created_at, expires_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run(token, kind, userId, guestId, ipHash, createdAt, expiresAt);
  setCookie(res, req, token, seconds);
  return token;
}

function getAuthContextByToken(token) {
  if (!token) return null;

  const row = db.prepare('SELECT * FROM sessions WHERE token = ? AND expires_at > ?').get(token, nowIso());
  if (!row) return null;

  if (row.kind === 'guest') {
    return {
      kind: 'guest',
      role: 'guest',
      token,
      guestId: row.guest_id,
      ipHash: row.ip_hash,
      enabled: true,
      limit: roleLimits.guest,
    };
  }

  if (row.kind === 'admin') {
    return {
      kind: 'admin',
      role: 'admin',
      token,
      enabled: true,
      limit: roleLimits.admin,
    };
  }

  const user = normalizeUser(db.prepare('SELECT * FROM users WHERE id = ?').get(row.user_id));
  if (!user) return null;

  return {
    kind: 'user',
    role: user.role,
    token,
    user,
    userId: user.id,
    enabled: user.enabled,
    limit: roleLimits[user.role] ?? roleLimits.free,
  };
}

export function getAuthContext(req) {
  return getAuthContextByToken(getSessionToken(req));
}

export function getQuota(context, req) {
  if (!context) return null;

  if (context.role === 'admin') {
    return { role: 'admin', limit: null, used: 0, remaining: null, reset: '不限制' };
  }

  if (context.kind === 'guest') {
    const ipHash = hashIp(req);
    const used = db.prepare(
      `SELECT COUNT(*) AS count FROM usage_events
       WHERE subject_type = 'guest' AND status = 'success' AND (subject_id = ? OR ip_hash = ?)`,
    ).get(context.guestId, ipHash).count;
    return {
      role: 'guest',
      limit: roleLimits.guest,
      used,
      remaining: Math.max(0, roleLimits.guest - used),
      reset: '累计 5 次',
    };
  }

  const dateKey = todayKey();
  const used = db.prepare(
    `SELECT COUNT(*) AS count FROM usage_events
     WHERE subject_type = 'user' AND subject_id = ? AND date_key = ? AND status = 'success'`,
  ).get(context.userId, dateKey).count;
  const limit = roleLimits[context.role] ?? roleLimits.free;
  return {
    role: context.role,
    limit,
    used,
    remaining: Math.max(0, limit - used),
    reset: '每日 0 点',
  };
}

export function assertCanIdentify(context, req) {
  const error = new Error();
  if (!context) {
    error.statusCode = 401;
    error.code = 'AUTH_REQUIRED';
    error.message = '请先登录或选择游客体验后再识别。';
    throw error;
  }

  if (!context.enabled) {
    error.statusCode = 403;
    error.code = 'USER_DISABLED';
    error.message = '这个账号已被暂停使用，请联系管理员。';
    throw error;
  }

  const quota = getQuota(context, req);
  if (quota?.remaining === 0) {
    error.statusCode = 429;
    error.code = 'QUOTA_EXCEEDED';
    error.message =
      context.kind === 'guest'
        ? '游客体验次数已用完，请创建自然观察档案后继续识别。'
        : '今日 AI 识别次数已用完，请明天再试或联系管理员提升权限。';
    error.quota = quota;
    throw error;
  }

  if (context.role !== 'admin') {
    const budget = getDailyBudgetStatus();
    if (budget.identifyLimited || budget.costLimited) {
      error.statusCode = 429;
      error.code = budget.costLimited ? 'DAILY_BUDGET_EXCEEDED' : 'DAILY_LIMIT_EXCEEDED';
      error.message = budget.costLimited
        ? '今日 AI 识别预算已达到后台设置上限，请明天再试。'
        : '今日全站 AI 识别次数已达到后台设置上限，请明天再试。';
      error.quota = quota;
      error.budget = budget;
      throw error;
    }
  }

  return quota;
}

export function recordIdentifyUsage(context, req, result, status = 'success', message = '') {
  if (!context) return;
  const subjectType = context.kind === 'guest' ? 'guest' : context.role === 'admin' ? 'admin' : 'user';
  const subjectId = context.kind === 'guest' ? context.guestId : context.role === 'admin' ? 'admin' : context.userId;
  db.prepare(
    `INSERT INTO usage_events
      (id, subject_type, subject_id, user_id, ip_hash, date_key, endpoint, status, species_name, message, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    createId('use'),
    subjectType,
    subjectId,
    context.userId || null,
    hashIp(req),
    todayKey(),
    'identify',
    status,
    result?.speciesName || '',
    message || '',
    nowIso(),
  );
}

export function getAdminSummary() {
  const dateKey = todayKey();
  const budget = getDailyBudgetStatus();
  const recentDateKeys = Array.from({ length: 7 }, (_, index) => dateKeyFromOffset(index - 6));
  const statusRows = db.prepare(
    `SELECT status, COUNT(*) AS count
     FROM usage_events
     WHERE date_key = ?
     GROUP BY status`,
  ).all(dateKey);
  const statusCounts = Object.fromEntries(statusRows.map((row) => [row.status, row.count]));
  const successCount = Number(statusCounts.success || 0);
  const failureCount = Number(statusCounts.failure || 0);
  const blockedCount = Number(statusCounts.blocked || 0);
  const roleRows = db.prepare(
    `SELECT
       CASE
         WHEN e.subject_type = 'guest' THEN 'guest'
         WHEN e.subject_type = 'admin' THEN 'admin'
         ELSE COALESCE(u.role, 'free')
       END AS role,
       COUNT(*) AS count
     FROM usage_events e
     LEFT JOIN users u ON u.id = e.user_id
     WHERE e.date_key = ? AND e.status = 'success'
     GROUP BY role
     ORDER BY count DESC`,
  ).all(dateKey);

  const latestError = db.prepare(
    `SELECT e.*, u.nickname
     FROM usage_events e
     LEFT JOIN users u ON u.id = e.user_id
     WHERE e.status <> 'success'
     ORDER BY e.created_at DESC
     LIMIT 1`,
  ).get();

  const userStats = db.prepare(
    `SELECT
       COUNT(*) AS total,
       SUM(CASE WHEN enabled = 1 THEN 1 ELSE 0 END) AS enabled,
       SUM(CASE WHEN enabled = 0 THEN 1 ELSE 0 END) AS disabled,
       SUM(CASE WHEN role = 'free' THEN 1 ELSE 0 END) AS free_count,
       SUM(CASE WHEN role = 'plus' THEN 1 ELSE 0 END) AS plus_count,
       SUM(CASE WHEN role = 'pro' THEN 1 ELSE 0 END) AS pro_count,
       SUM(CASE WHEN role = 'privileged' THEN 1 ELSE 0 END) AS privileged_count,
       SUM(CASE WHEN role = 'admin' THEN 1 ELSE 0 END) AS admin_count
     FROM users`,
  ).get();
  const inviteStats = db.prepare(
    `SELECT
       COUNT(*) AS total,
       SUM(CASE WHEN enabled = 1 THEN 1 ELSE 0 END) AS enabled,
       SUM(CASE WHEN enabled = 0 THEN 1 ELSE 0 END) AS disabled,
       SUM(CASE WHEN enabled = 1 AND used_count < max_uses AND (expires_at IS NULL OR expires_at > ?) THEN 1 ELSE 0 END) AS available,
       SUM(CASE WHEN used_count >= max_uses THEN 1 ELSE 0 END) AS exhausted,
       SUM(CASE WHEN expires_at IS NOT NULL AND expires_at <= ? THEN 1 ELSE 0 END) AS expired,
       SUM(CASE WHEN role = 'plus' THEN 1 ELSE 0 END) AS plus_count,
       SUM(CASE WHEN role = 'pro' THEN 1 ELSE 0 END) AS pro_count,
       SUM(CASE WHEN role = 'privileged' THEN 1 ELSE 0 END) AS privileged_count
     FROM invite_codes`,
  ).get(nowIso(), nowIso());
  const expiringInvites = db.prepare(
    `SELECT code, role, max_uses, used_count, expires_at, enabled
     FROM invite_codes
     WHERE enabled = 1
       AND used_count < max_uses
       AND expires_at IS NOT NULL
       AND expires_at > ?
     ORDER BY expires_at ASC
     LIMIT 5`,
  ).all(nowIso());
  const quotaWatchRows = db.prepare(
    `SELECT
       u.id,
       u.nickname,
       u.role,
       u.enabled,
       COALESCE(today.count, 0) AS today_count,
       COALESCE(total.count, 0) AS total_count
     FROM users u
     LEFT JOIN (
       SELECT subject_id, COUNT(*) AS count
       FROM usage_events
       WHERE subject_type = 'user' AND date_key = ? AND status = 'success'
       GROUP BY subject_id
     ) today ON today.subject_id = u.id
     LEFT JOIN (
       SELECT subject_id, COUNT(*) AS count
       FROM usage_events
       WHERE subject_type = 'user' AND status = 'success'
       GROUP BY subject_id
     ) total ON total.subject_id = u.id
     WHERE u.enabled = 1
     ORDER BY today_count DESC, total_count DESC, u.created_at DESC
     LIMIT 8`,
  ).all(dateKey);
  const trendRows = db.prepare(
    `SELECT date_key, status, COUNT(*) AS count
     FROM usage_events
     WHERE date_key IN (${recentDateKeys.map(() => '?').join(',')})
     GROUP BY date_key, status`,
  ).all(...recentDateKeys);
  const issueRows = db.prepare(
    `SELECT status, COALESCE(NULLIF(message, ''), status) AS message, COUNT(*) AS count
     FROM usage_events
     WHERE date_key = ? AND status <> 'success'
     GROUP BY status, message
     ORDER BY count DESC
     LIMIT 5`,
  ).all(dateKey);
  const interestRows = db.prepare(
    `SELECT interests_json
     FROM users
     WHERE enabled = 1
     ORDER BY created_at DESC
     LIMIT 500`,
  ).all();
  const interestCounts = new Map();
  interestRows.forEach((row) => {
    try {
      JSON.parse(row.interests_json || '[]').forEach((interest) => {
        const key = `${interest || ''}`.trim();
        if (key) interestCounts.set(key, (interestCounts.get(key) || 0) + 1);
      });
    } catch {
      // Ignore malformed legacy rows; registration writes valid JSON.
    }
  });
  const trendIndex = new Map(trendRows.map((row) => [`${row.date_key}:${row.status}`, Number(row.count || 0)]));

  return {
    dateKey,
    users: {
      total: Number(userStats.total || 0),
      enabled: Number(userStats.enabled || 0),
      disabled: Number(userStats.disabled || 0),
      free: Number(userStats.free_count || 0),
      plus: Number(userStats.plus_count || 0),
      pro: Number(userStats.pro_count || 0),
      privileged: Number(userStats.privileged_count || 0),
      admin: Number(userStats.admin_count || 0),
    },
    today: {
      success: successCount,
      failure: failureCount,
      blocked: blockedCount,
      total: successCount + failureCount + blockedCount,
      estimatedCostCny: budget.estimatedCostCny,
      unitPriceCny: budget.unitPriceCny,
      byRole: roleRows.map((row) => ({
        role: row.role,
        count: Number(row.count || 0),
        limit: roleLimits[row.role] ?? null,
      })),
    },
    invites: {
      total: Number(inviteStats.total || 0),
      enabled: Number(inviteStats.enabled || 0),
      disabled: Number(inviteStats.disabled || 0),
      available: Number(inviteStats.available || 0),
      exhausted: Number(inviteStats.exhausted || 0),
      expired: Number(inviteStats.expired || 0),
      plus: Number(inviteStats.plus_count || 0),
      pro: Number(inviteStats.pro_count || 0),
      privileged: Number(inviteStats.privileged_count || 0),
      expiringSoon: expiringInvites.map((row) => ({
        code: row.code,
        role: row.role,
        maxUses: Number(row.max_uses || 0),
        usedCount: Number(row.used_count || 0),
        expiresAt: row.expires_at,
        enabled: Boolean(row.enabled),
      })),
    },
    quotaWatch: quotaWatchRows.map((row) => {
      const limit = roleLimits[row.role] ?? roleLimits.free;
      const todayCount = Number(row.today_count || 0);
      return {
        id: row.id,
        nickname: row.nickname,
        role: row.role,
        enabled: Boolean(row.enabled),
        todayCount,
        totalCount: Number(row.total_count || 0),
        dailyLimit: limit,
        remainingToday: limit === null ? null : Math.max(0, limit - todayCount),
        usageRatio: limit === null ? 0 : Math.min(1, todayCount / limit),
      };
    }),
    trend: recentDateKeys.map((key) => ({
      dateKey: key,
      success: trendIndex.get(`${key}:success`) || 0,
      failure: trendIndex.get(`${key}:failure`) || 0,
      blocked: trendIndex.get(`${key}:blocked`) || 0,
    })),
    issues: issueRows.map((row) => ({
      status: row.status,
      message: row.message,
      count: Number(row.count || 0),
    })),
    topInterests: [...interestCounts.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'zh-CN'))
      .slice(0, 6)
      .map(([label, count]) => ({ label, count })),
    latestIssue: latestError
      ? {
          nickname:
            latestError.nickname ||
            (latestError.subject_type === 'guest' ? '游客' : latestError.subject_type === 'admin' ? '管理员' : '未知会员'),
          status: latestError.status,
          message: latestError.message || '',
          createdAt: latestError.created_at,
        }
      : null,
    budget,
  };
}

function publicAuthPayload(context, req) {
  if (!context) return { authenticated: false, user: null, quota: null };
  const quota = getQuota(context, req);
  if (context.kind === 'guest') {
    return {
      authenticated: true,
      user: { kind: 'guest', role: 'guest', nickname: '游客体验', enabled: true },
      quota,
    };
  }
  if (context.role === 'admin') {
    return {
      authenticated: true,
      user: { kind: 'admin', role: 'admin', nickname: '管理员', enabled: true },
      quota,
    };
  }
  return {
    authenticated: true,
    user: { kind: 'user', ...context.user },
    quota,
  };
}

export function getCurrentAuth(req) {
  return publicAuthPayload(getAuthContext(req), req);
}

export function registerUser(payload, req, res) {
  const nickname = `${payload.nickname || ''}`.trim();
  const password = `${payload.password || ''}`;
  const safetyConfirmed = Boolean(payload.safetyConfirmed);

  if (nickname.length < 2 || nickname.length > 24) {
    const error = new Error('昵称需要 2-24 个字。');
    error.statusCode = 400;
    error.code = 'INVALID_NICKNAME';
    throw error;
  }
  if (password.length < 6 || password.length > 64) {
    const error = new Error('密码至少需要 6 位。');
    error.statusCode = 400;
    error.code = 'INVALID_PASSWORD';
    throw error;
  }
  if (!safetyConfirmed) {
    const error = new Error('请先确认安全观察约定。');
    error.statusCode = 400;
    error.code = 'SAFETY_REQUIRED';
    throw error;
  }

  const inviteCode = `${payload.inviteCode || ''}`.trim().toUpperCase();
  let role = 'free';

  db.exec('BEGIN IMMEDIATE');
  try {
    if (inviteCode) {
      const invite = db.prepare('SELECT * FROM invite_codes WHERE code = ?').get(inviteCode);
      const expired = invite?.expires_at && new Date(invite.expires_at).getTime() < Date.now();
      if (!invite || !invite.enabled || expired || invite.used_count >= invite.max_uses || !inviteRoles.has(invite.role)) {
        const error = new Error('邀请码无效、已过期或次数已用完。');
        error.statusCode = 400;
        error.code = 'INVALID_INVITE';
        throw error;
      }
      role = invite.role;
      db.prepare('UPDATE invite_codes SET used_count = used_count + 1 WHERE code = ?').run(inviteCode);
    }

    const id = createId('usr');
    const timestamp = nowIso();
    db.prepare(
      `INSERT INTO users
        (id, nickname, password_hash, role, age_range, usage_mode, interests_json, places_json, play_styles_json,
         experience, safety_confirmed, invite_code, enabled, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
    ).run(
      id,
      nickname,
      hashPassword(password),
      role,
      `${payload.ageRange || ''}`.trim(),
      `${payload.usageMode || ''}`.trim(),
      JSON.stringify(asArray(payload.interests)),
      JSON.stringify(asArray(payload.places)),
      JSON.stringify(asArray(payload.playStyles)),
      `${payload.experience || ''}`.trim(),
      safetyConfirmed ? 1 : 0,
      inviteCode || null,
      timestamp,
      timestamp,
    );

    const token = createSession({ req, res, kind: 'user', userId: id, ipHash: hashIp(req) });
    db.exec('COMMIT');
    return publicAuthPayload(getAuthContextByToken(token), req);
  } catch (error) {
    db.exec('ROLLBACK');
    if (String(error.message || '').includes('UNIQUE')) {
      const duplicate = new Error('这个昵称已经被使用，请换一个。');
      duplicate.statusCode = 409;
      duplicate.code = 'NICKNAME_TAKEN';
      throw duplicate;
    }
    throw error;
  }
}

export function loginUser(payload, req, res) {
  const nickname = `${payload.nickname || ''}`.trim();
  const password = `${payload.password || ''}`;
  const row = db.prepare('SELECT * FROM users WHERE nickname = ?').get(nickname);

  if (!row || !verifyPassword(password, row.password_hash)) {
    const error = new Error('昵称或密码不正确。');
    error.statusCode = 401;
    error.code = 'LOGIN_FAILED';
    throw error;
  }
  if (!row.enabled) {
    const error = new Error('这个账号已被暂停使用，请联系管理员。');
    error.statusCode = 403;
    error.code = 'USER_DISABLED';
    throw error;
  }

  const token = createSession({ req, res, kind: 'user', userId: row.id, ipHash: hashIp(req) });
  return publicAuthPayload(getAuthContextByToken(token), req);
}

export function startGuestSession(req, res) {
  const current = getAuthContext(req);
  if (current?.kind === 'guest') return publicAuthPayload(current, req);
  const guestId = createId('gst');
  const token = createSession({ req, res, kind: 'guest', guestId, ipHash: hashIp(req), seconds: userSessionSeconds });
  return publicAuthPayload(getAuthContextByToken(token), req);
}

export function logout(req, res) {
  const token = getSessionToken(req);
  if (token) db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
  clearSessionCookie(res, req);
  return { ok: true };
}

export function adminLogin(payload, req, res) {
  const configuredUsername = getAdminUsername();
  const configuredPassword = getAdminPassword();
  if (!configuredPassword) {
    const error = new Error('后台密码未配置，请先设置 ADMIN_PASSWORD。');
    error.statusCode = 503;
    error.code = 'ADMIN_NOT_CONFIGURED';
    throw error;
  }

  const username = `${payload.username || ''}`.trim();
  const password = `${payload.password || ''}`;
  const usernameMatches = constantTimeEquals(username, configuredUsername);
  const passwordMatches = constantTimeEquals(password, configuredPassword);
  if (!usernameMatches || !passwordMatches) {
    const error = new Error('管理员账号或密码不正确。');
    error.statusCode = 401;
    error.code = 'ADMIN_LOGIN_FAILED';
    throw error;
  }

  const token = createSession({ req, res, kind: 'admin', ipHash: hashIp(req), seconds: adminSessionSeconds });
  return publicAuthPayload(getAuthContextByToken(token), req);
}

export function requireAdmin(req) {
  const context = getAuthContext(req);
  if (context?.role === 'admin') return context;
  const error = new Error('需要管理员登录。');
  error.statusCode = 401;
  error.code = 'ADMIN_REQUIRED';
  throw error;
}

export function listUsers(query = '') {
  const q = `%${String(query || '').trim()}%`;
  const rows = db.prepare(
    `SELECT
      u.*,
      COALESCE(today.count, 0) AS today_count,
      COALESCE(total.count, 0) AS total_count,
      s.record_count AS sync_record_count,
      s.data_bytes AS sync_data_bytes,
      s.updated_at AS sync_updated_at
    FROM users u
    LEFT JOIN observation_snapshots s ON s.user_id = u.id
    LEFT JOIN (
      SELECT subject_id, COUNT(*) AS count
      FROM usage_events
      WHERE subject_type = 'user' AND date_key = ? AND status = 'success'
      GROUP BY subject_id
    ) today ON today.subject_id = u.id
    LEFT JOIN (
      SELECT subject_id, COUNT(*) AS count
      FROM usage_events
      WHERE subject_type = 'user' AND status = 'success'
      GROUP BY subject_id
    ) total ON total.subject_id = u.id
    WHERE (? = '%%' OR u.nickname LIKE ?)
    ORDER BY u.created_at DESC
    LIMIT 200`,
  ).all(todayKey(), q, q);

  return rows.map((row) => ({
    ...normalizeUser(row),
    todayCount: row.today_count,
    totalCount: row.total_count,
    dailyLimit: roleLimits[row.role] ?? roleLimits.free,
    cloudRecords: getSnapshotSummary({
      record_count: row.sync_record_count,
      data_bytes: row.sync_data_bytes,
      updated_at: row.sync_updated_at,
    }),
  }));
}

export function getUserDetail(id) {
  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  if (!row) {
    const error = new Error('会员不存在。');
    error.statusCode = 404;
    error.code = 'USER_NOT_FOUND';
    throw error;
  }

  const dateKey = todayKey();
  const todayStats = db.prepare(
    `SELECT status, COUNT(*) AS count
     FROM usage_events
     WHERE subject_type = 'user' AND subject_id = ? AND date_key = ?
     GROUP BY status`,
  ).all(id, dateKey);
  const totalStats = db.prepare(
    `SELECT status, COUNT(*) AS count
     FROM usage_events
     WHERE subject_type = 'user' AND subject_id = ?
     GROUP BY status`,
  ).all(id);
  const toCounts = (rows) => Object.fromEntries(rows.map((item) => [item.status, Number(item.count || 0)]));
  const today = toCounts(todayStats);
  const total = toCounts(totalStats);
  const user = normalizeUser(row);
  const dailyLimit = roleLimits[user.role] ?? roleLimits.free;
  const snapshot = db.prepare('SELECT * FROM observation_snapshots WHERE user_id = ?').get(id);

  return {
    ...user,
    dailyLimit,
    todayCount: Number(today.success || 0),
    totalCount: Number(total.success || 0),
    remainingToday: dailyLimit === null ? null : Math.max(0, dailyLimit - Number(today.success || 0)),
    today,
    total,
    cloudRecords: getSnapshotSummary(snapshot),
    recentLogs: listUsageLogs({ userId: id, limit: 30 }),
  };
}

export function updateUser(id, payload) {
  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  if (!row) {
    const error = new Error('会员不存在。');
    error.statusCode = 404;
    error.code = 'USER_NOT_FOUND';
    throw error;
  }

  const nextRole = validRoles.has(payload.role) ? payload.role : row.role;
  const nextEnabled = payload.enabled === undefined ? row.enabled : payload.enabled ? 1 : 0;
  db.prepare('UPDATE users SET role = ?, enabled = ?, updated_at = ? WHERE id = ?').run(nextRole, nextEnabled, nowIso(), id);
  return normalizeUser(db.prepare('SELECT * FROM users WHERE id = ?').get(id));
}

export function listInvites() {
  return db.prepare('SELECT * FROM invite_codes ORDER BY created_at DESC LIMIT 200').all().map((row) => ({
    code: row.code,
    role: row.role,
    maxUses: row.max_uses,
    usedCount: row.used_count,
    expiresAt: row.expires_at || '',
    enabled: Boolean(row.enabled),
    createdAt: row.created_at,
  }));
}

export function createInvite(payload = {}) {
  const code = `${payload.code || crypto.randomBytes(5).toString('hex')}`.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 18);
  const role = inviteRoles.has(payload.role) ? payload.role : 'plus';
  const maxUses = Math.max(1, Math.min(999, Number(payload.maxUses || 1)));
  const expiresAt = payload.expiresAt ? new Date(payload.expiresAt).toISOString() : null;

  db.prepare(
    `INSERT INTO invite_codes (code, role, max_uses, used_count, expires_at, enabled, created_at)
     VALUES (?, ?, ?, 0, ?, 1, ?)`,
  ).run(code, role, maxUses, expiresAt, nowIso());

  return listInvites().find((invite) => invite.code === code);
}

export function updateInvite(code, payload) {
  const row = db.prepare('SELECT * FROM invite_codes WHERE code = ?').get(code);
  if (!row) {
    const error = new Error('邀请码不存在。');
    error.statusCode = 404;
    error.code = 'INVITE_NOT_FOUND';
    throw error;
  }

  const role = inviteRoles.has(payload.role) ? payload.role : row.role;
  const maxUses = payload.maxUses === undefined ? row.max_uses : Math.max(row.used_count, Number(payload.maxUses || row.max_uses));
  const expiresAt = payload.expiresAt === undefined ? row.expires_at : payload.expiresAt ? new Date(payload.expiresAt).toISOString() : null;
  const enabled = payload.enabled === undefined ? row.enabled : payload.enabled ? 1 : 0;

  db.prepare('UPDATE invite_codes SET role = ?, max_uses = ?, expires_at = ?, enabled = ? WHERE code = ?').run(
    role,
    maxUses,
    expiresAt,
    enabled,
    code,
  );
  return listInvites().find((invite) => invite.code === code);
}

export function listUsageLogs(filters = {}) {
  const statusSet = new Set(['success', 'failure', 'blocked']);
  const subjectSet = new Set(['guest', 'user', 'admin']);
  const conditions = [];
  const params = [];

  const status = `${filters.status || ''}`.trim();
  if (statusSet.has(status)) {
    conditions.push('e.status = ?');
    params.push(status);
  }

  const subjectType = `${filters.subjectType || ''}`.trim();
  if (subjectSet.has(subjectType)) {
    conditions.push('e.subject_type = ?');
    params.push(subjectType);
  }

  const userId = `${filters.userId || ''}`.trim();
  if (userId) {
    conditions.push('e.user_id = ?');
    params.push(userId);
  }

  const dateKey = `${filters.dateKey || ''}`.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) {
    conditions.push('e.date_key = ?');
    params.push(dateKey);
  }

  const q = `${filters.q || ''}`.trim();
  if (q) {
    conditions.push('(u.nickname LIKE ? OR e.species_name LIKE ? OR e.message LIKE ? OR e.subject_id LIKE ?)');
    const like = `%${q}%`;
    params.push(like, like, like, like);
  }

  const limit = Math.max(10, Math.min(500, Number(filters.limit || 100) || 100));
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

  return db.prepare(
    `SELECT e.*, u.nickname
     FROM usage_events e
     LEFT JOIN users u ON u.id = e.user_id
     ${where}
     ORDER BY e.created_at DESC
     LIMIT ?`,
  ).all(...params, limit).map((row) => ({
    id: row.id,
    subjectType: row.subject_type,
    subjectId: row.subject_id,
    userId: row.user_id || '',
    nickname: row.nickname || (row.subject_type === 'guest' ? '游客' : row.subject_type === 'admin' ? '管理员' : '未知会员'),
    dateKey: row.date_key,
    endpoint: row.endpoint,
    status: row.status,
    speciesName: row.species_name || '',
    message: row.message || '',
    createdAt: row.created_at,
  }));
}


export function createAdminSsoSession(req, res, config) {
  if (config.localUsername !== getAdminUsername()) {
    throw new Error('Bound administrator does not match the configured administrator');
  }
  createSession({ req, res, kind: 'admin', ipHash: hashIp(req), seconds: adminSessionSeconds });
}
