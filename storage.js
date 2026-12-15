"use strict";
// Zero-dependency Google Drive storage for MechJourney.
// Set GDRIVE_CLIENT_ID, GDRIVE_CLIENT_SECRET and GDRIVE_REFRESH_TOKEN to turn it on.
// If they are not set, `enabled` is false and the server falls back to the local
// disk (data/ and uploads/ folders).

const https = require("https");
const http = require("http");

function readAll(res) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    res.on("data", (c) => chunks.push(c));
    res.on("end", () => resolve(Buffer.concat(chunks)));
    res.on("error", reject);
  });
}

// ==================== GOOGLE DRIVE STORAGE (OAuth refresh token) ====================
// Files are stored flat inside one folder (default "MechJourney-Storage") that the
// app creates itself in the owner's Drive. The file NAME is the full storage key,
// e.g. "uploads/sem-3/sub_x/mat_y_notes.pdf" or "db/mechjourney_db.json".
const GD_CLIENT_ID = process.env.GDRIVE_CLIENT_ID || "";
const GD_CLIENT_SECRET = process.env.GDRIVE_CLIENT_SECRET || "";
const GD_REFRESH_TOKEN = process.env.GDRIVE_REFRESH_TOKEN || "";
const GD_FOLDER_NAME = process.env.GDRIVE_FOLDER_NAME || "MechJourney-Storage";
const GD_API = (process.env.GDRIVE_API_BASE || "https://www.googleapis.com").replace(/\/+$/, "");
const GD_TOKEN_URL = process.env.GDRIVE_TOKEN_URL || "https://oauth2.googleapis.com/token";
const gdEnabled = Boolean(GD_CLIENT_ID && GD_CLIENT_SECRET && GD_REFRESH_TOKEN);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function rawRequest(urlStr, method, headers, body) {
  return new Promise((resolve, reject) => {
    const u = new URL(urlStr);
    const lib = u.protocol === "http:" ? http : https;
    const h = { ...headers };
    if (body != null) h["Content-Length"] = Buffer.byteLength(body);
    const req = lib.request({
      protocol: u.protocol, hostname: u.hostname, port: u.port || (u.protocol === "http:" ? 80 : 443),
      method, path: u.pathname + u.search, headers: h,
    }, resolve);
    req.on("error", reject);
    req.setTimeout(120000, () => req.destroy(new Error("Google request timed out")));
    if (body != null) req.write(body);
    req.end();
  });
}

let gdToken = null;
let gdTokenExp = 0;
let gdTokenPromise = null;

function gdAccessToken(force) {
  if (!force && gdToken && Date.now() < gdTokenExp - 60000) return Promise.resolve(gdToken);
  if (gdTokenPromise) return gdTokenPromise;
  gdTokenPromise = (async () => {
    try {
      const body = new URLSearchParams({
        client_id: GD_CLIENT_ID, client_secret: GD_CLIENT_SECRET,
        refresh_token: GD_REFRESH_TOKEN, grant_type: "refresh_token",
      }).toString();
      const res = await rawRequest(GD_TOKEN_URL, "POST", { "Content-Type": "application/x-www-form-urlencoded" }, body);
      const text = (await readAll(res)).toString("utf8");
      if (res.statusCode !== 200) throw new Error(`Google login (token refresh) failed: ${res.statusCode} ${text.slice(0, 300)}`);
      const j = JSON.parse(text);
      gdToken = j.access_token;
      gdTokenExp = Date.now() + (Number(j.expires_in) || 3600) * 1000;
      return gdToken;
    } finally {
      gdTokenPromise = null;
    }
  })();
  return gdTokenPromise;
}

// Authorized request with automatic token refresh (on 401) and retries (429 / 5xx / network).
async function gdRequest(url, method, headers, body) {
  let attempt = 0;
  let refreshed = false;
  for (;;) {
    const token = await gdAccessToken(false);
    let res;
    try {
      res = await rawRequest(url, method, { ...(headers || {}), Authorization: "Bearer " + token }, body);
    } catch (e) {
      if (++attempt < 4) { await sleep(400 * 2 ** attempt); continue; }
      throw e;
    }
    if (res.statusCode === 401 && !refreshed) {
      await readAll(res);
      refreshed = true;
      await gdAccessToken(true);
      continue;
    }
    if ([429, 500, 502, 503, 504].includes(res.statusCode) && ++attempt < 4) {
      await readAll(res);
      await sleep(400 * 2 ** attempt);
      continue;
    }
    return res;
  }
}

async function gdJson(url, method, headers, body, what) {
  const res = await gdRequest(url, method, headers, body);
  const text = (await readAll(res)).toString("utf8");
  if (res.statusCode < 200 || res.statusCode >= 300) throw new Error(`Google Drive ${what} failed: ${res.statusCode} ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : {};
}

function gdEsc(s) {
  return String(s).replace(/\\/g, "\\\\").replace(/'/g, "\\'");
}

async function gdList(q, orderBy) {
  const qs = new URLSearchParams({ q, fields: "files(id,name,modifiedTime,size)", orderBy, pageSize: "10", spaces: "drive" });
  const j = await gdJson(`${GD_API}/drive/v3/files?${qs}`, "GET", {}, null, "search");
  return Array.isArray(j.files) ? j.files : [];
}

let gdFolderId = null;
let gdFolderPromise = null;
function gdFolder() {
  if (gdFolderId) return Promise.resolve(gdFolderId);
  if (gdFolderPromise) return gdFolderPromise;
  gdFolderPromise = (async () => {
    try {
      const q = `mimeType = 'application/vnd.google-apps.folder' and name = '${gdEsc(GD_FOLDER_NAME)}' and trashed = false`;
      const found = await gdList(q, "createdTime");
      if (found.length) {
        gdFolderId = found[0].id;
      } else {
        const made = await gdJson(`${GD_API}/drive/v3/files?fields=id`, "POST",
          { "Content-Type": "application/json; charset=UTF-8" },
          JSON.stringify({ name: GD_FOLDER_NAME, mimeType: "application/vnd.google-apps.folder" }), "create folder");
        gdFolderId = made.id;
      }
      return gdFolderId;
    } finally {
      gdFolderPromise = null;
    }
  })();
  return gdFolderPromise;
}

const gdIds = new Map(); // storage key -> Drive file id (cache)

async function gdFindId(key) {
  if (gdIds.has(key)) return gdIds.get(key);
  const folder = await gdFolder();
  const q = `name = '${gdEsc(key)}' and '${folder}' in parents and trashed = false`;
  const files = await gdList(q, "modifiedTime desc");
  const id = files.length ? files[0].id : null;
  if (id) gdIds.set(key, id);
  return id;
}

async function gdPut(key, buffer, contentType, isRetry) {
  const folder = await gdFolder();
  const id = await gdFindId(key);
  const mime = contentType || "application/octet-stream";
  const initUrl = id
    ? `${GD_API}/upload/drive/v3/files/${encodeURIComponent(id)}?uploadType=resumable&fields=id`
    : `${GD_API}/upload/drive/v3/files?uploadType=resumable&fields=id`;
  const meta = id ? {} : { name: key, parents: [folder], mimeType: mime };
  const init = await gdRequest(initUrl, id ? "PATCH" : "POST", {
    "Content-Type": "application/json; charset=UTF-8",
    "X-Upload-Content-Type": mime,
    "X-Upload-Content-Length": buffer.length,
  }, JSON.stringify(meta));
  const initText = (await readAll(init)).toString("utf8");
  if (id && init.statusCode === 404 && !isRetry) { // file was deleted from Drive by hand: create it again
    gdIds.delete(key);
    return gdPut(key, buffer, contentType, true);
  }
  if (init.statusCode !== 200 || !init.headers.location) {
    throw new Error(`Google Drive upload start failed for ${key}: ${init.statusCode} ${initText.slice(0, 300)}`);
  }
  const up = await gdRequest(init.headers.location, "PUT", { "Content-Type": mime }, buffer);
  const upText = (await readAll(up)).toString("utf8");
  if (up.statusCode !== 200 && up.statusCode !== 201) {
    throw new Error(`Google Drive upload failed for ${key}: ${up.statusCode} ${upText.slice(0, 300)}`);
  }
  try { const j = JSON.parse(upText); if (j.id) gdIds.set(key, j.id); } catch {}
}

async function gdOpen(key) {
  const id = await gdFindId(key);
  if (!id) return null;
  const res = await gdRequest(`${GD_API}/drive/v3/files/${encodeURIComponent(id)}?alt=media`, "GET", {}, null);
  if (res.statusCode === 404) { await readAll(res); gdIds.delete(key); return null; }
  if (res.statusCode !== 200) {
    const t = (await readAll(res)).toString("utf8");
    throw new Error(`Google Drive download failed for ${key}: ${res.statusCode} ${t.slice(0, 300)}`);
  }
  return res;
}

async function gdGetBuffer(key) {
  const res = await gdOpen(key);
  return res ? readAll(res) : null;
}

async function gdGetStream(key) {
  const res = await gdOpen(key);
  return res ? { size: Number(res.headers["content-length"] || 0), stream: res } : null;
}

async function gdDelete(key) {
  const id = await gdFindId(key);
  if (!id) return;
  const res = await gdRequest(`${GD_API}/drive/v3/files/${encodeURIComponent(id)}`, "DELETE", {}, null);
  await readAll(res);
  gdIds.delete(key);
  if (![200, 204, 404].includes(res.statusCode)) throw new Error(`Google Drive delete failed for ${key}: ${res.statusCode}`);
}

async function gdExists(key) {
  return Boolean(await gdFindId(key));
}

const gdrive = {
  name: "Google Drive", enabled: gdEnabled,
  putObject: (key, buf, ct) => gdPut(key, buf, ct, false),
  getBuffer: gdGetBuffer, getStream: gdGetStream, deleteObject: gdDelete, exists: gdExists,
};

module.exports = gdrive;
