import { readFileSync } from "node:fs";
import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";
import * as oidc from "openid-client";

const transactionLifetimeSeconds = 600;
const discoveryCache = new Map();

export function loadAdminSsoConfig(filename = process.env.ADMIN_SSO_CONFIG) {
  if (!filename) throw new Error("管理员统一登录尚未配置");
  const config = JSON.parse(readFileSync(filename, "utf8"));
  for (const name of [
    "issuer",
    "clientId",
    "clientSecret",
    "cookieSecret",
    "cookieName",
    "cookiePath",
    "redirectUri",
    "landingUri",
    "subject",
  ]) {
    if (typeof config[name] !== "string" || !config[name]) {
      throw new Error("管理员统一登录配置不完整");
    }
  }
  for (const name of ["issuer", "redirectUri", "landingUri"]) {
    if (new URL(config[name]).protocol !== "https:") {
      throw new Error("管理员统一登录需要 HTTPS");
    }
  }
  if (Buffer.from(config.cookieSecret, "base64").length !== 32) {
    throw new Error("管理员统一登录事务密钥无效");
  }
  if (!/^[A-Za-z0-9_-]+$/.test(config.cookieName)) {
    throw new Error("管理员统一登录 Cookie 名称无效");
  }
  if (!/^\/[A-Za-z0-9_/-]*$/.test(config.cookiePath)) {
    throw new Error("管理员统一登录 Cookie 路径无效");
  }
  return config;
}

export function sealTransaction(config, transaction) {
  const initializationVector = randomBytes(12);
  const cipher = createCipheriv(
    "aes-256-gcm",
    Buffer.from(config.cookieSecret, "base64"),
    initializationVector,
  );
  cipher.setAAD(Buffer.from(config.clientId));
  const encrypted = Buffer.concat([
    cipher.update(JSON.stringify(transaction), "utf8"),
    cipher.final(),
  ]);
  return Buffer.concat([
    initializationVector,
    cipher.getAuthTag(),
    encrypted,
  ]).toString("base64url");
}

export function openTransaction(config, value, now = Date.now()) {
  if (typeof value !== "string" || value.length > 4096) {
    throw new Error("登录事务无效，请重新开始登录");
  }
  const bytes = Buffer.from(value, "base64url");
  if (bytes.length < 29) throw new Error("登录事务无效，请重新开始登录");
  const decipher = createDecipheriv(
    "aes-256-gcm",
    Buffer.from(config.cookieSecret, "base64"),
    bytes.subarray(0, 12),
  );
  decipher.setAAD(Buffer.from(config.clientId));
  decipher.setAuthTag(bytes.subarray(12, 28));
  const decoded = Buffer.concat([
    decipher.update(bytes.subarray(28)),
    decipher.final(),
  ]);
  const transaction = JSON.parse(decoded.toString("utf8"));
  if (
    !Number.isFinite(transaction.createdAt) ||
    transaction.createdAt > now + 30_000 ||
    now - transaction.createdAt > transactionLifetimeSeconds * 1000 ||
    !transaction.state ||
    !transaction.nonce ||
    !transaction.verifier
  ) {
    throw new Error("登录事务已过期，请重新开始登录");
  }
  return transaction;
}

export function readTransactionCookie(config, cookieHeader = "") {
  const matches = cookieHeader
    .split(";")
    .map((part) => part.trim())
    .filter((part) => part.startsWith(config.cookieName + "="));
  if (matches.length !== 1) throw new Error("请从本程序重新开始统一登录");
  return matches[0].slice(config.cookieName.length + 1);
}

export function transactionCookie(config, value, clear = false) {
  const age = clear ? 0 : transactionLifetimeSeconds;
  return `${config.cookieName}=${value}; Path=${config.cookiePath}; Max-Age=${age}; HttpOnly; Secure; SameSite=Lax`;
}

async function clientConfiguration(config) {
  const cacheKey = config.issuer + "\n" + config.clientId;
  const cached = discoveryCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) return cached.client;
  const client = await oidc.discovery(
    new URL(config.issuer),
    config.clientId,
    { client_secret: config.clientSecret },
    oidc.ClientSecretBasic(config.clientSecret),
    { timeout: 10 },
  );
  discoveryCache.set(cacheKey, {
    client,
    expiresAt: Date.now() + 15 * 60 * 1000,
  });
  return client;
}

export async function beginAdminSso(config) {
  const client = await clientConfiguration(config);
  const transaction = {
    state: oidc.randomState(),
    nonce: oidc.randomNonce(),
    verifier: oidc.randomPKCECodeVerifier(),
    createdAt: Date.now(),
  };
  const url = oidc.buildAuthorizationUrl(client, {
    redirect_uri: config.redirectUri,
    scope: "openid profile email",
    response_type: "code",
    state: transaction.state,
    nonce: transaction.nonce,
    code_challenge: await oidc.calculatePKCECodeChallenge(transaction.verifier),
    code_challenge_method: "S256",
  });
  return {
    location: url.toString(),
    cookie: transactionCookie(config, sealTransaction(config, transaction)),
  };
}

export function validateCallbackState(transaction, url) {
  for (const name of ["code", "state", "iss", "error"]) {
    if (url.searchParams.getAll(name).length > 1) {
      throw new Error("统一登录回调参数无效");
    }
  }
  const state = url.searchParams.get("state") || "";
  const expected = Buffer.from(transaction.state);
  const actual = Buffer.from(state);
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
    throw new Error("统一登录回调与本次登录不匹配");
  }
}

export function requireBoundSubject(config, claims) {
  if (!claims || claims.sub !== config.subject || claims.iss !== config.issuer) {
    throw new Error("此统一身份未绑定本程序的管理员");
  }
  return claims;
}

export async function finishAdminSso(config, incomingUrl, cookieHeader) {
  const transaction = openTransaction(
    config,
    readTransactionCookie(config, cookieHeader),
  );
  const url = new URL(config.redirectUri);
  url.search = new URL(incomingUrl, config.redirectUri).search;
  validateCallbackState(transaction, url);
  const client = await clientConfiguration(config);
  const tokens = await oidc.authorizationCodeGrant(client, url, {
    pkceCodeVerifier: transaction.verifier,
    expectedState: transaction.state,
    expectedNonce: transaction.nonce,
    idTokenExpected: true,
  });
  return requireBoundSubject(config, tokens.claims());
}
