import {
  beginAdminSso,
  finishAdminSso,
  loadAdminSsoConfig,
  transactionCookie,
} from "./admin-sso.mjs";

const startPath = "/api/auth/admin-sso/start";
const callbackPath = "/api/auth/admin-sso/callback";

export function installExpressAdminSso(app, { findAdministrator, createSession }) {
  app.get(startPath, async (request, response) => {
    try {
      const config = loadAdminSsoConfig();
      const result = await beginAdminSso(config);
      response.set("Cache-Control", "no-store, private");
      response.append("Set-Cookie", result.cookie);
      response.redirect(302, result.location);
    } catch (error) {
      console.error("[admin-sso] start failed", error.constructor.name);
      response.status(503).type("text").send("统一管理员登录暂时不可用，请稍后重试。");
    }
  });
  app.get(callbackPath, async (request, response) => {
    let config;
    try {
      config = loadAdminSsoConfig();
      await finishAdminSso(config, request.originalUrl, request.headers.cookie);
      const administrator = await findAdministrator(config);
      if (!administrator) throw new Error("Bound administrator unavailable");
      await createSession(response, administrator);
      response.append("Set-Cookie", transactionCookie(config, "", true));
      response.set("Cache-Control", "no-store, private");
      response.redirect(302, config.landingUri);
    } catch (error) {
      if (config) response.append("Set-Cookie", transactionCookie(config, "", true));
      console.error("[admin-sso] callback rejected", error.constructor.name);
      response.status(403).type("text").send("统一管理员登录未完成，请从管理员工作台重新进入。");
    }
  });
}

export async function handleNodeAdminSso(request, response, createSession) {
  const pathname = new URL(request.url, "http://localhost").pathname;
  if (![startPath, callbackPath].includes(pathname)) return false;
  response.setHeader("Cache-Control", "no-store, private");
  response.setHeader("Referrer-Policy", "no-referrer");
  if (request.method !== "GET") {
    response.writeHead(405, { Allow: "GET" });
    response.end();
    return true;
  }
  let config;
  try {
    config = loadAdminSsoConfig();
    if (pathname === startPath) {
      const result = await beginAdminSso(config);
      response.writeHead(302, { Location: result.location, "Set-Cookie": result.cookie });
      response.end();
      return true;
    }
    await finishAdminSso(config, request.url, request.headers.cookie);
    await createSession(request, response, config);
    const cookies = response.getHeader("Set-Cookie") || [];
    response.setHeader("Set-Cookie", [
      ...(Array.isArray(cookies) ? cookies : [cookies]),
      transactionCookie(config, "", true),
    ]);
    response.writeHead(302, { Location: config.landingUri });
    response.end();
  } catch (error) {
    if (config) response.setHeader("Set-Cookie", transactionCookie(config, "", true));
    console.error("[admin-sso] login rejected", error.constructor.name);
    response.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" });
    response.end("统一管理员登录未完成，请从管理员工作台重新进入。");
  }
  return true;
}
