import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { identifyObservation } from './identify.js';
import { loadLocalEnv } from './env.js';
import { findReferenceImages } from './referenceImages.js';
import {
  adminLogin,
  assertCanIdentify,
  clearSessionCookie,
  createDatabaseBackup,
  createInvite,
  getDatabaseBackupFile,
  clearAdminObservationSnapshot,
  getAuthContext,
  getAdminSummary,
  getCurrentAuth,
  getAdminObservationSnapshot,
  getObservationSnapshot,
  getQuota,
  getUserDetail,
  listDatabaseBackups,
  listInvites,
  listUsageLogs,
  listUsers,
  loginUser,
  logout,
  recordIdentifyUsage,
  registerUser,
  requireAdmin,
  saveObservationSnapshot,
  startGuestSession,
  updateInvite,
  updateUser,
} from './auth.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

loadLocalEnv(rootDir);

const mimeTypes = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
};

function setStaticCacheHeaders(res, filePath) {
  const fileName = path.basename(filePath);
  const normalizedPath = filePath.split(path.sep).join('/');

  if (fileName === 'index.html' || fileName === 'sw.js' || fileName === 'manifest.webmanifest') {
    res.setHeader('Cache-Control', 'no-cache, max-age=0, must-revalidate');
    return;
  }

  if (normalizedPath.includes('/assets/')) {
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    return;
  }

  res.setHeader('Cache-Control', 'public, max-age=3600');
}

export function sendJson(res, statusCode, data) {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.end(JSON.stringify(data));
}

export function isBaiduConfigured() {
  return Boolean(process.env.BAIDU_ACCESS_TOKEN || (process.env.BAIDU_API_KEY && process.env.BAIDU_SECRET_KEY));
}

export function healthRequestHandler(req, res) {
  if (req.method !== 'GET') {
    sendJson(res, 405, { error: 'METHOD_NOT_ALLOWED', message: '只支持 GET 请求' });
    return;
  }

  sendJson(res, 200, {
    ok: true,
    baiduConfigured: isBaiduConfigured(),
  });
}

function sendError(res, error) {
  sendJson(res, error.statusCode || 500, {
    error: error.code || 'SERVER_ERROR',
    message: error.message || '请求失败',
    quota: error.quota || undefined,
    budget: error.budget || undefined,
  });
}

function sendDownload(res, file) {
  res.statusCode = 200;
  res.setHeader('Content-Type', 'application/vnd.sqlite3');
  res.setHeader('Content-Length', String(file.info.sizeBytes));
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.setHeader('Content-Disposition', `attachment; filename="${file.info.filename}"`);
  fs.createReadStream(file.path).pipe(res);
}

function sendJsonDownload(res, filename, data) {
  const body = JSON.stringify(data, null, 2);
  const buffer = Buffer.from(body, 'utf8');
  const fallbackFilename = filename.replace(/[^\w.-]+/g, '-');
  res.statusCode = 200;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Length', String(buffer.length));
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="${fallbackFilename}"; filename*=UTF-8''${encodeURIComponent(filename)}`,
  );
  res.end(buffer);
}

export function readJsonBody(req, maxBytes = 7 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];

    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        const error = new Error('图片太大，请压缩后再试');
        error.statusCode = 413;
        reject(error);
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        const error = new Error('请求格式不是有效 JSON');
        error.statusCode = 400;
        reject(error);
      }
    });

    req.on('error', reject);
  });
}

export async function identifyRequestHandler(req, res) {
  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'METHOD_NOT_ALLOWED', message: '只支持 POST 请求' });
    return;
  }

  let context = null;
  try {
    context = getAuthContext(req);
    assertCanIdentify(context, req);
    const payload = await readJsonBody(req);
    const result = await identifyObservation(payload);
    recordIdentifyUsage(context, req, result);
    result.quota = getQuota(context, req);
    sendJson(res, 200, result);
  } catch (error) {
    const statusCode =
      error.statusCode ||
      (error.code === 'BAIDU_CONFIG_MISSING' ? 503 : error.code === 'IMAGE_REQUIRED' ? 400 : 502);
    const status = statusCode === 401 || statusCode === 403 || statusCode === 429 ? 'blocked' : 'failure';
    if (context) {
      recordIdentifyUsage(context, req, null, status, error.message || error.code || '识别失败');
    }

    sendJson(res, statusCode, {
      error: error.code || 'IDENTIFY_FAILED',
      message: error.message || '识别失败',
      quota: error.quota || undefined,
      budget: error.budget || undefined,
    });
  }
}

export async function apiRequestHandler(req, res) {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const pathname = url.pathname;

  try {
    if (pathname === '/api/identify') {
      await identifyRequestHandler(req, res);
      return true;
    }

    if (pathname === '/api/health') {
      healthRequestHandler(req, res);
      return true;
    }

    if (pathname === '/api/reference-images' && req.method === 'GET') {
      sendJson(res, 200, await findReferenceImages({
        name: url.searchParams.get('name') || '',
        latin: url.searchParams.get('latin') || '',
        limit: url.searchParams.get('limit') || 3,
      }));
      return true;
    }

    if (pathname === '/api/auth/me' && req.method === 'GET') {
      sendJson(res, 200, getCurrentAuth(req));
      return true;
    }

    if (pathname === '/api/quota' && req.method === 'GET') {
      const context = getAuthContext(req);
      sendJson(res, context ? 200 : 401, context ? { quota: getQuota(context, req) } : { error: 'AUTH_REQUIRED', message: '请先登录。' });
      return true;
    }

    if (pathname === '/api/auth/register' && req.method === 'POST') {
      sendJson(res, 200, registerUser(await readJsonBody(req, 128 * 1024), req, res));
      return true;
    }

    if (pathname === '/api/auth/login' && req.method === 'POST') {
      sendJson(res, 200, loginUser(await readJsonBody(req, 64 * 1024), req, res));
      return true;
    }

    if (pathname === '/api/auth/guest' && req.method === 'POST') {
      sendJson(res, 200, startGuestSession(req, res));
      return true;
    }

    if (pathname === '/api/auth/logout' && req.method === 'POST') {
      sendJson(res, 200, logout(req, res));
      return true;
    }

    if (pathname === '/api/records/sync' && req.method === 'GET') {
      sendJson(res, 200, getObservationSnapshot(getAuthContext(req)));
      return true;
    }

    if (pathname === '/api/records/sync' && req.method === 'PUT') {
      sendJson(res, 200, saveObservationSnapshot(getAuthContext(req), await readJsonBody(req, 10 * 1024 * 1024)));
      return true;
    }

    if (pathname === '/api/admin/login' && req.method === 'POST') {
      sendJson(res, 200, adminLogin(await readJsonBody(req, 64 * 1024), req, res));
      return true;
    }

    if (pathname === '/api/admin/logout' && req.method === 'POST') {
      clearSessionCookie(res, req);
      sendJson(res, 200, logout(req, res));
      return true;
    }

    if (pathname === '/api/admin/users' && req.method === 'GET') {
      requireAdmin(req);
      sendJson(res, 200, { users: listUsers(url.searchParams.get('q') || '') });
      return true;
    }

    if (pathname === '/api/admin/summary' && req.method === 'GET') {
      requireAdmin(req);
      sendJson(res, 200, { summary: getAdminSummary() });
      return true;
    }

    const userMatch = pathname.match(/^\/api\/admin\/users\/([^/]+)$/);
    if (userMatch && req.method === 'GET') {
      requireAdmin(req);
      sendJson(res, 200, { user: getUserDetail(decodeURIComponent(userMatch[1])) });
      return true;
    }

    if (userMatch && req.method === 'PATCH') {
      requireAdmin(req);
      sendJson(res, 200, { user: updateUser(decodeURIComponent(userMatch[1]), await readJsonBody(req, 64 * 1024)) });
      return true;
    }

    const userRecordsMatch = pathname.match(/^\/api\/admin\/users\/([^/]+)\/records$/);
    if (userRecordsMatch && req.method === 'GET') {
      requireAdmin(req);
      sendJson(res, 200, { snapshot: getAdminObservationSnapshot(decodeURIComponent(userRecordsMatch[1])) });
      return true;
    }

    if (userRecordsMatch && req.method === 'DELETE') {
      requireAdmin(req);
      sendJson(res, 200, { snapshot: clearAdminObservationSnapshot(decodeURIComponent(userRecordsMatch[1])) });
      return true;
    }

    const userRecordsExportMatch = pathname.match(/^\/api\/admin\/users\/([^/]+)\/records\/export$/);
    if (userRecordsExportMatch && req.method === 'GET') {
      requireAdmin(req);
      const snapshot = getAdminObservationSnapshot(decodeURIComponent(userRecordsExportMatch[1]));
      const safeNickname = `${snapshot.user.nickname || snapshot.user.id}`.replace(/[^\w\u4e00-\u9fa5-]+/g, '-');
      sendJsonDownload(res, `wanwu-records-${safeNickname}.json`, {
        exportedAt: new Date().toISOString(),
        user: snapshot.user,
        recordCount: snapshot.recordCount,
        dataBytes: snapshot.dataBytes,
        updatedAt: snapshot.updatedAt,
        records: snapshot.records,
      });
      return true;
    }

    if (pathname === '/api/admin/invites' && req.method === 'GET') {
      requireAdmin(req);
      sendJson(res, 200, { invites: listInvites() });
      return true;
    }

    if (pathname === '/api/admin/invites' && req.method === 'POST') {
      requireAdmin(req);
      sendJson(res, 200, { invite: createInvite(await readJsonBody(req, 64 * 1024)) });
      return true;
    }

    const inviteMatch = pathname.match(/^\/api\/admin\/invites\/([^/]+)$/);
    if (inviteMatch && req.method === 'PATCH') {
      requireAdmin(req);
      sendJson(res, 200, { invite: updateInvite(decodeURIComponent(inviteMatch[1]), await readJsonBody(req, 64 * 1024)) });
      return true;
    }

    if (pathname === '/api/admin/logs' && req.method === 'GET') {
      requireAdmin(req);
      sendJson(res, 200, { logs: listUsageLogs(Object.fromEntries(url.searchParams)) });
      return true;
    }

    if (pathname === '/api/admin/backups' && req.method === 'GET') {
      requireAdmin(req);
      sendJson(res, 200, { backups: listDatabaseBackups() });
      return true;
    }

    if (pathname === '/api/admin/backups' && req.method === 'POST') {
      requireAdmin(req);
      sendJson(res, 200, { backup: createDatabaseBackup() });
      return true;
    }

    const backupMatch = pathname.match(/^\/api\/admin\/backups\/([^/]+)$/);
    if (backupMatch && req.method === 'GET') {
      requireAdmin(req);
      sendDownload(res, getDatabaseBackupFile(decodeURIComponent(backupMatch[1])));
      return true;
    }

    if (pathname.startsWith('/api/')) {
      sendJson(res, 404, { error: 'NOT_FOUND', message: '接口不存在' });
      return true;
    }
  } catch (error) {
    sendError(res, error);
    return true;
  }

  return false;
}

export function serveStatic(req, res) {
  const distDir = path.join(rootDir, 'dist');
  const requestUrl = new URL(req.url, 'http://localhost');
  const safePath = decodeURIComponent(requestUrl.pathname).replace(/^\/+/, '');
  const candidate = path.normalize(path.join(distDir, safePath || 'index.html'));

  if (!candidate.startsWith(distDir)) {
    res.statusCode = 403;
    res.end('Forbidden');
    return;
  }

  const filePath = fs.existsSync(candidate) && fs.statSync(candidate).isFile()
    ? candidate
    : path.join(distDir, 'index.html');

  if (!fs.existsSync(filePath)) {
    res.statusCode = 404;
    res.end('Build output not found. Run npm run build first.');
    return;
  }

  res.statusCode = 200;
  res.setHeader('Content-Type', mimeTypes[path.extname(filePath)] || 'application/octet-stream');
  setStaticCacheHeaders(res, filePath);
  fs.createReadStream(filePath).pipe(res);
}
