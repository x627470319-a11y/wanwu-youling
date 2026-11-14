import { handleNodeAdminSso } from './admin-sso/http-handlers.mjs';
import http from 'node:http';
import { apiRequestHandler, serveStatic } from './http.js';
import { scheduleDatabaseBackups, createAdminSsoSession } from './auth.js';

const port = Number(process.env.PORT || 8787);
const host = process.env.HOST || '0.0.0.0';

const server = http.createServer(async (req, res) => {
  if (await handleNodeAdminSso(req, res, createAdminSsoSession)) return;
  if (await apiRequestHandler(req, res)) return;
  serveStatic(req, res);
});

server.listen(port, host, () => {
  console.log(`万物有灵服务已启动：http://${host}:${port}`);
  scheduleDatabaseBackups();
});
