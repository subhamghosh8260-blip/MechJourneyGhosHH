"use strict";

const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const net = require("net");
const tls = require("tls");
const storage = require("./storage");

const PORT = Number(process.env.PORT || process.env.MECHJOURNEY_PORT || 8080);
const ROOT_DIR = __dirname;
const PUBLIC_DIR = path.join(ROOT_DIR, "public");
const DATA_DIR = process.env.MECHJOURNEY_DATA_DIR || path.join(ROOT_DIR, "data");
const UPLOADS_DIR = process.env.MECHJOURNEY_UPLOADS_DIR || path.join(ROOT_DIR, "uploads");
const DB_PATH = path.join(DATA_DIR, "mechjourney_db.json");
const DB_KEY = "db/mechjourney_db.json";

const USER_COOKIE = "mj_user_session";
const ADMIN_COOKIE = "mj_admin_session";
const VISITOR_COOKIE = "mj_visitor_id";
const MAX_PDF_BYTES = 80 * 1024 * 1024;
const MAX_PDF_REQUEST_BYTES = MAX_PDF_BYTES + 2 * 1024 * 1024;
const MAX_AUDIO_BYTES = 5 * 1024 * 1024;
const VALID_CATEGORIES = new Set(["mid_sem", "end_sem", "lab_record", "class_notes", "youtube", "project"]);

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".pdf": "application/pdf",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
};

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(UPLOADS_DIR, { recursive: true });

// ==================== SECURITY (Compatible with Security.cs) ====================
function toB64Url(buf) {
  return buf.toString("base64").replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
}

function fromB64Url(str) {
  let s = str.replace(/-/g, "+").replace(/_/g, "/");
  while (s.length % 4) s += "=";
  return Buffer.from(s, "base64");
}

function generateToken(bytes = 24) {
  return toB64Url(crypto.randomBytes(bytes));
}

function hashPassword(password) {
  const iterations = 100000;
  const salt = crypto.randomBytes(16);
  const hash = crypto.pbkdf2Sync(password, salt, iterations, 32, "sha256");
  return `pbkdf2_sha256$${iterations}$${salt.toString("base64")}$${hash.toString("base64")}`;
}

function verifyPassword(password, storedHash) {
  if (!password || !storedHash) return false;
  const parts = storedHash.split("$");
  if (parts.length !== 4 || parts[0] !== "pbkdf2_sha256") return false;
  const iterations = Number(parts[1]);
  if (!Number.isFinite(iterations) || iterations < 1000) return false;
  try {
    const salt = Buffer.from(parts[2], "base64");
    const expected = Buffer.from(parts[3], "base64");
    const actual = crypto.pbkdf2Sync(password, salt, iterations, expected.length, "sha256");
    return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

function signSessionToken(tokenId, role, secret) {
  const payload = `${tokenId}.${role}`;
  const sig = crypto.createHmac("sha256", secret).update(payload, "utf8").digest();
  return `${payload}.${toB64Url(sig)}`;
}

function verifySignedToken(signed, expectedRole, secret) {
  if (!signed || typeof signed !== "string") return null;
  const parts = signed.split(".");
  if (parts.length !== 3 || parts[1] !== expectedRole) return null;
  const payload = `${parts[0]}.${parts[1]}`;
  const expectedSig = crypto.createHmac("sha256", secret).update(payload, "utf8").digest();
  try {
    const actualSig = fromB64Url(parts[2]);
    if (actualSig.length !== expectedSig.length || !crypto.timingSafeEqual(actualSig, expectedSig)) return null;
    return parts[0];
  } catch {
    return null;
  }
}

function isValidPdf(buf) {
  return buf && buf.length >= 5 && buf[0] === 0x25 && buf[1] === 0x50 && buf[2] === 0x44 && buf[3] === 0x46 && buf[4] === 0x2d;
}

function sanitizeFileName(name) {
  let cleaned = String(name || "document.pdf").replace(/[^a-zA-Z0-9._-]/g, (ch) => (ch === " " ? "_" : "")).replace(/^\.+|\.+$/g, "");
  if (!cleaned) cleaned = "document";
  if (!cleaned.toLowerCase().endsWith(".pdf")) cleaned += ".pdf";
  return cleaned;
}

function nowIso() {
  return new Date().toISOString();
}

function todayKey() {
  return new Date().toISOString().slice(0, 10);
}

// ==================== DATABASE ====================
function loadDb(rawFromRemote, forceSave) {
  let state = null;
  if (typeof rawFromRemote === "string") {
    // Database came from cloud storage. If it cannot be parsed we must STOP,
    // otherwise we would overwrite the real data with an empty default database.
    state = JSON.parse(rawFromRemote.replace(/^\uFEFF/, ""));
  } else if (fs.existsSync(DB_PATH)) {
    try {
      const raw = fs.readFileSync(DB_PATH, "utf8").replace(/^\uFEFF/, "");
      if (raw.trim()) state = JSON.parse(raw);
    } catch (e) {
      console.error("[DB Load Error]", e);
    }
  }
  if (!state || typeof state !== "object") state = {};
  let changed = false;

  if (!state.SessionSecret) { state.SessionSecret = generateToken(48); changed = true; }
  if (!state.Admin) {
    const pass = process.env.MECHJOURNEY_ADMIN_PASSWORD || "Subham@123";
    state.Admin = {
      Id: "admin-subham",
      Name: "Subham Ghosh",
      Email: "subhamghosh8260@gmail.com",
      Username: "admin",
      PasswordHash: hashPassword(pass),
      UpdatedAt: nowIso(),
    };
    changed = true;
  } else if (String(state.Admin.Email).toLowerCase() === "subham@mechjourney.edu") {
    state.Admin.Email = "subhamghosh8260@gmail.com";
    state.Admin.PasswordHash = hashPassword("Subham@123");
    state.Admin.UpdatedAt = nowIso();
    if (Array.isArray(state.Sessions)) state.Sessions = state.Sessions.filter((s) => s.Role !== "admin");
    changed = true;
  }

  if (!state.MotivationNote) {
    state.MotivationNote = {
      Title: "Quick Note",
      Message: "Every equation solved and every lab completed brings you one step closer to becoming a great Mechanical Engineer. Keep going!",
      Author: "Subham Ghosh",
      UpdatedAt: nowIso(),
    };
    changed = true;
  }

  for (const k of ["Users", "Subjects", "Materials", "Sessions", "ChatMessages", "PasswordResets", "Notifications", "CommunityGroups", "CommunityMessages"]) {
    if (!Array.isArray(state[k])) { state[k] = []; changed = true; }
  }
  if (!state.Analytics) { state.Analytics = { TotalVisits: 0, UniqueVisitorIds: [], DailyVisits: {} }; changed = true; }
  if (!Array.isArray(state.Analytics.UniqueVisitorIds)) { state.Analytics.UniqueVisitorIds = []; changed = true; }
  if (!state.Analytics.DailyVisits) { state.Analytics.DailyVisits = {}; changed = true; }
  if (!state.Smtp) { state.Smtp = { Host: "smtp.gmail.com", Port: 587, Username: "", Password: "", FromEmail: "", Enabled: false }; changed = true; }

  const defaults = [
    { Id: 1, Title: "Semester 1", Subtitle: "Year 1 • Engineering Foundations", Status: "Completed", Description: "First semester academic archive covering foundational engineering courses, notes, question papers, and labs." },
    { Id: 2, Title: "Semester 2", Subtitle: "Year 1 • Core Engineering Basics", Status: "Completed", Description: "Second semester academic archive with core science, workshop, and mechanical fundamentals." },
    { Id: 3, Title: "Semester 3", Subtitle: "Year 2 • Mechanical Core I", Status: "Completed", Description: "Third semester mechanical engineering core subjects, laboratory records, and exam archives." },
    { Id: 4, Title: "Semester 4", Subtitle: "Year 2 • Active Semester", Status: "Current", Description: "Currently pursuing Semester 4 — live study notes, question papers, lab manuals, and project documents." },
    { Id: 5, Title: "Semester 5", Subtitle: "Year 3 • Mechanical Core II", Status: "Upcoming", Description: "Fifth semester workspace prepared for upcoming advanced mechanical engineering coursework." },
    { Id: 6, Title: "Semester 6", Subtitle: "Year 3 • Applied Engineering", Status: "Upcoming", Description: "Sixth semester workspace prepared for design, thermal, and manufacturing specializations." },
    { Id: 7, Title: "Semester 7", Subtitle: "Year 4 • Specialization & Labs", Status: "Upcoming", Description: "Seventh semester workspace prepared for electives, seminars, and project phase I." },
    { Id: 8, Title: "Semester 8", Subtitle: "Year 4 • Capstone & Thesis", Status: "Upcoming", Description: "Final semester workspace prepared for B.Tech capstone project, viva resources, and final papers." },
  ];
  if (!Array.isArray(state.Semesters)) { state.Semesters = []; changed = true; }
  for (const d of defaults) {
    if (!state.Semesters.some((s) => s.Id === d.Id)) {
      state.Semesters.push({ ...d, ViewCount: 0 });
      changed = true;
    }
  }
  state.Semesters.sort((a, b) => a.Id - b.Id);
  if (changed || forceSave || (!storage.enabled && !fs.existsSync(DB_PATH))) saveDb(state);
  return state;
}

let pendingRemoteJson = null;
let remoteTimer = null;
let remoteBusy = null;
let lastRemoteJson = null;
let lastBackupDay = "";

function saveDb(state) {
  const json = JSON.stringify(state);
  const tmp = DB_PATH + ".tmp";
  try {
    fs.writeFileSync(tmp, json, "utf8");
    fs.renameSync(tmp, DB_PATH);
  } catch (e) {
    if (!storage.enabled) throw e;
    console.error("[Local DB cache write failed]", e.message);
  }
  if (storage.enabled) scheduleRemoteSave(json);
}

function scheduleRemoteSave(json) {
  pendingRemoteJson = json;
  if (remoteTimer) return;
  remoteTimer = setTimeout(() => {
    remoteTimer = null;
    flushRemoteDb().catch(() => {});
  }, 3000);
}

async function flushRemoteDb() {
  if (remoteTimer) { clearTimeout(remoteTimer); remoteTimer = null; }
  while (remoteBusy) { try { await remoteBusy; } catch {} }
  if (pendingRemoteJson == null || pendingRemoteJson === lastRemoteJson) { pendingRemoteJson = null; return; }
  const json = pendingRemoteJson;
  pendingRemoteJson = null;
  remoteBusy = (async () => {
    try {
      await storage.putObject(DB_KEY, Buffer.from(json, "utf8"), "application/json");
      lastRemoteJson = json;
      const day = todayKey();
      if (day !== lastBackupDay) {
        await storage.putObject(`db-backup/mechjourney_db_${day}.json`, Buffer.from(json, "utf8"), "application/json");
        lastBackupDay = day;
      }
    } catch (e) {
      console.error("[Cloud DB save failed - will retry]", e.message);
      scheduleRemoteSave(pendingRemoteJson != null ? pendingRemoteJson : json);
    } finally {
      remoteBusy = null;
    }
  })();
  await remoteBusy;
}

// ==================== UPLOAD STORAGE (Google Drive or local disk) ====================
function validRel(rel) {
  const parts = String(rel || "").replace(/\\/g, "/").split("/").filter(Boolean);
  return parts.length > 0 && !parts.some((p) => p === ".." || p === ".");
}
function relToKey(rel) {
  return "uploads/" + String(rel).replace(/\\/g, "/").replace(/^\/+/, "");
}
function localUploadPath(rel) {
  const root = path.resolve(UPLOADS_DIR);
  const full = path.resolve(root, String(rel).replace(/\\/g, "/"));
  return full.startsWith(root + path.sep) ? full : null;
}
async function storeUpload(rel, buffer, contentType) {
  if (!validRel(rel)) throw new Error("Invalid upload path.");
  if (storage.enabled) { await storage.putObject(relToKey(rel), buffer, contentType); return; }
  const full = localUploadPath(rel);
  if (!full) throw new Error("Invalid upload path.");
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, buffer);
}
async function openUpload(rel) {
  if (!validRel(rel)) return null;
  if (storage.enabled) return storage.getStream(relToKey(rel));
  const full = localUploadPath(rel);
  if (!full || !fs.existsSync(full) || fs.statSync(full).isDirectory()) return null;
  return { size: fs.statSync(full).size, stream: fs.createReadStream(full) };
}
async function readUpload(rel) {
  if (!validRel(rel)) return null;
  if (storage.enabled) return storage.getBuffer(relToKey(rel));
  const full = localUploadPath(rel);
  if (!full || !fs.existsSync(full) || fs.statSync(full).isDirectory()) return null;
  return fs.readFileSync(full);
}
function deleteUpload(rel) {
  if (!rel || !validRel(rel)) return;
  if (storage.enabled) {
    storage.deleteObject(relToKey(rel)).catch((e) => console.error("[Cloud delete failed]", e.message));
    return;
  }
  const full = localUploadPath(rel);
  if (full) { try { fs.unlinkSync(full); } catch {} }
}

let dbState = null; // filled in by bootstrap() before the server starts listening

// ==================== ZERO-DEP SMTP CLIENT ====================
function getEffectiveSmtp() {
  if (process.env.MECHJOURNEY_SMTP_HOST && process.env.MECHJOURNEY_SMTP_USER && process.env.MECHJOURNEY_SMTP_PASS) {
    return {
      Host: process.env.MECHJOURNEY_SMTP_HOST,
      Port: Number(process.env.MECHJOURNEY_SMTP_PORT || 587),
      Username: process.env.MECHJOURNEY_SMTP_USER,
      Password: process.env.MECHJOURNEY_SMTP_PASS,
      FromEmail: process.env.MECHJOURNEY_SMTP_FROM || process.env.MECHJOURNEY_SMTP_USER,
      Enabled: true,
    };
  }
  return dbState.Smtp;
}

function sendSmtpEmail(cfg, toEmail, subject, bodyText) {
  return new Promise((resolve, reject) => {
    const port = Number(cfg.Port || 587);
    const from = cfg.FromEmail || cfg.Username;
    const useImplicitTls = port === 465;

    let socket = useImplicitTls
      ? tls.connect(port, cfg.Host, { servername: cfg.Host })
      : net.connect(port, cfg.Host);

    let buffer = "";
    let step = 0;
    let settled = false;

    const finish = (err) => {
      if (settled) return;
      settled = true;
      try { socket.destroy(); } catch {}
      if (err) reject(err); else resolve();
    };

    socket.setTimeout(15000, () => finish(new Error("SMTP connection timed out.")));
    socket.on("error", finish);

    const writeCmd = (cmd) => socket.write(cmd + "\r\n");

    const onData = (chunk) => {
      buffer += chunk.toString("utf8");
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() || "";
      for (const line of lines) {
        if (!line || /^\d{3}-/.test(line)) continue;
        const code = parseInt(line.slice(0, 3), 10);
        if (code >= 400) return finish(new Error("SMTP error: " + line));

        if (step === 0 && code === 220) {
          step = 1;
          writeCmd("EHLO mechjourney.local");
        } else if (step === 1 && code === 250) {
          if (!useImplicitTls) {
            step = 2;
            writeCmd("STARTTLS");
          } else {
            step = 4;
            writeCmd("AUTH LOGIN");
          }
        } else if (step === 2 && code === 220) {
          step = 3;
          const tlsSock = tls.connect({ socket, servername: cfg.Host }, () => {
            writeCmd("EHLO mechjourney.local");
          });
          tlsSock.on("error", finish);
          tlsSock.on("data", onData);
          socket = tlsSock;
        } else if (step === 3 && code === 250) {
          step = 4;
          writeCmd("AUTH LOGIN");
        } else if (step === 4 && code === 334) {
          step = 5;
          writeCmd(Buffer.from(cfg.Username, "utf8").toString("base64"));
        } else if (step === 5 && code === 334) {
          step = 6;
          writeCmd(Buffer.from(cfg.Password, "utf8").toString("base64"));
        } else if (step === 6 && code === 235) {
          step = 7;
          writeCmd(`MAIL FROM:<${from}>`);
        } else if (step === 7 && code === 250) {
          step = 8;
          writeCmd(`RCPT TO:<${toEmail}>`);
        } else if (step === 8 && code === 250) {
          step = 9;
          writeCmd("DATA");
        } else if (step === 9 && code === 354) {
          step = 10;
          const msg = [
            `From: MechJourney <${from}>`,
            `To: <${toEmail}>`,
            `Subject: ${subject}`,
            "MIME-Version: 1.0",
            "Content-Type: text/plain; charset=utf-8",
            "",
            bodyText.replace(/\r?\n/g, "\r\n"),
            ".",
          ].join("\r\n");
          writeCmd(msg);
        } else if (step === 10 && code === 250) {
          step = 11;
          writeCmd("QUIT");
          finish(null);
        }
      }
    };

    socket.on("data", onData);
  });
}

// ==================== CALL SIGNALING (In-memory) ====================
const callsByUser = new Map();
function cleanupCalls() {
  const now = Date.now();
  for (const [uid, c] of callsByUser.entries()) {
    if (((c.status === "ended" || c.status === "declined") && now - c.updatedMs > 20000) ||
        (c.status === "ringing" && now - c.updatedMs > 120000)) {
      callsByUser.delete(uid);
    }
  }
}

// ==================== HTTP HELPERS ====================
function parseCookies(req) {
  const out = {};
  const header = req.headers.cookie || "";
  for (const part of header.split(";")) {
    const eq = part.indexOf("=");
    if (eq > 0) out[part.slice(0, eq).trim()] = part.slice(eq + 1).trim();
  }
  return out;
}

function appendCookie(res, name, val, maxAgeSec) {
  const prev = res.getHeader("Set-Cookie");
  const next = `${name}=${val}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}`;
  if (!prev) res.setHeader("Set-Cookie", [next]);
  else if (Array.isArray(prev)) res.setHeader("Set-Cookie", [...prev, next]);
  else res.setHeader("Set-Cookie", [prev, next]);
}

function sendJson(res, status, data) {
  const body = Buffer.from(JSON.stringify(data), "utf8");
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": body.length,
    "Cache-Control": "no-store",
  });
  res.end(body);
}

function readBodyBuffer(req, maxBytes, limitMb) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    let done = false;
    const shownMb = limitMb || Math.round(maxBytes / (1024 * 1024));
    req.on("data", (c) => {
      if (done) return;
      total += c.length;
      if (total > maxBytes) {
        done = true;
        req.destroy();
        return reject(new Error(`Payload exceeds ${shownMb} MB limit.`));
      }
      chunks.push(c);
    });
    req.on("end", () => {
      if (!done) {
        done = true;
        resolve(Buffer.concat(chunks));
      }
    });
    req.on("error", (err) => {
      if (!done) {
        done = true;
        reject(err);
      }
    });
  });
}

async function readJson(req) {
  const buf = await readBodyBuffer(req, 2 * 1024 * 1024);
  const raw = buf.toString("utf8").trim();
  return raw ? JSON.parse(raw) : {};
}

function parseMultipart(buf, contentType) {
  const m = /boundary=(?:"([^"]+)"|([^;\s]+))/i.exec(contentType || "");
  if (!m) throw new Error("Missing multipart boundary.");
  const boundary = Buffer.from("--" + (m[1] || m[2]), "ascii");
  const fields = {};
  const files = {};

  let pos = buf.indexOf(boundary);
  while (pos >= 0) {
    let partStart = pos + boundary.length;
    if (buf[partStart] === 45 && buf[partStart + 1] === 45) break;
    if (buf[partStart] === 13 && buf[partStart + 1] === 10) partStart += 2;
    else if (buf[partStart] === 10) partStart += 1;

    const next = buf.indexOf(boundary, partStart);
    if (next < 0) break;
    let partEnd = next;
    if (buf[partEnd - 2] === 13 && buf[partEnd - 1] === 10) partEnd -= 2;
    else if (buf[partEnd - 1] === 10) partEnd -= 1;

    let hEnd = buf.indexOf("\r\n\r\n", partStart);
    let dLen = 4;
    if (hEnd < 0 || hEnd >= partEnd) { hEnd = buf.indexOf("\n\n", partStart); dLen = 2; }
    if (hEnd >= 0 && hEnd < partEnd) {
      const hText = buf.slice(partStart, hEnd).toString("utf8");
      const dataBuf = buf.slice(hEnd + dLen, partEnd);
      const nameM = /name="([^"]+)"/i.exec(hText);
      const fileM = /filename="([^"]*)"/i.exec(hText);
      const ctM = /Content-Type:\s*([^\r\n]+)/i.exec(hText);
      if (nameM) {
        const key = nameM[1];
        if (fileM) {
          files[key] = {
            fileName: path.basename(fileM[1]),
            contentType: ctM ? ctM[1].trim() : "application/octet-stream",
            data: dataBuf,
          };
        } else {
          fields[key] = dataBuf.toString("utf8");
        }
      }
    }
    pos = next;
  }
  return { fields, files };
}

function getActiveSession(req, cookieName, expectedRole) {
  const cookies = parseCookies(req);
  const tokenId = verifySignedToken(cookies[cookieName], expectedRole, dbState.SessionSecret);
  if (!tokenId) return null;

  const now = Date.now();
  dbState.Sessions = dbState.Sessions.filter((s) => Date.parse(s.ExpiresAt) > now);
  const sess = dbState.Sessions.find((s) => s.TokenId === tokenId && s.Role === expectedRole);
  if (!sess) return null;
  sess.LastSeenAt = nowIso();
  saveDb(dbState);
  return sess;
}

function isAdminOnline() {
  const now = Date.now();
  return dbState.Sessions.some(
    (s) => s.Role === "admin" && Date.parse(s.ExpiresAt) > now && now - Date.parse(s.LastSeenAt) <= 40000
  );
}

function isUserOnline(userId) {
  const now = Date.now();
  return dbState.Sessions.some(
    (s) => s.Role === "user" && s.AccountId === userId && Date.parse(s.ExpiresAt) > now && now - Date.parse(s.LastSeenAt) <= 40000
  );
}

function extractYoutubeId(url) {
  const m = /(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/|live\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/i.exec((url || "").trim());
  return m ? m[1] : null;
}

function isValidEmail(email) {
  return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email || "");
}

function formatMaterialDto(m, canAccess) {
  return {
    id: m.Id,
    semesterId: m.SemesterId,
    subjectId: m.SubjectId,
    category: m.Category,
    title: m.Title,
    description: m.Description,
    tag: m.Tag,
    fileName: m.FileName,
    fileSizeBytes: m.FileSizeBytes || 0,
    youtubeUrl: canAccess ? m.YoutubeUrl : null,
    youtubeVideoId: canAccess ? m.YoutubeVideoId : null,
    fileUrl: canAccess && m.Category !== "youtube" ? `/api/materials/${m.Id}/file` : null,
    locked: !canAccess,
    viewCount: m.ViewCount || 0,
    createdAt: m.CreatedAt,
    updatedAt: m.UpdatedAt,
  };
}

function formatChatDto(m, adminName, userName) {
  const mType = m.MessageType || "text";
  return {
    id: m.Id,
    senderRole: m.SenderRole,
    senderName: m.SenderRole === "admin" ? adminName : userName,
    messageType: mType,
    text: m.Text,
    audioUrl: mType === "voice" ? `/api/chat/voice/${m.Id}` : null,
    durationSeconds: m.DurationSeconds || 0,
    createdAt: m.CreatedAt,
  };
}

function broadcastMaterialNotification(sub, mat) {
  const labels = {
    mid_sem: "Mid-Sem Question Paper",
    end_sem: "End-Sem Question Paper",
    lab_record: "Lab Record",
    class_notes: "Class Notes",
    youtube: "YouTube Study Video",
    project: "Project PDF",
  };
  const catLabel = labels[mat.Category] || "Study Material";
  const title = `New ${catLabel} Uploaded`;
  const message = `Semester ${sub.SemesterId} • ${sub.Name} (${sub.Code}): "${mat.Title}" is now available on MechJourney.`;

  dbState.Notifications.unshift({
    Id: "notif_" + crypto.randomBytes(5).toString("hex"),
    Title: title,
    Message: message,
    SemesterId: sub.SemesterId,
    SubjectId: sub.Id,
    Category: mat.Category,
    CreatedAt: nowIso(),
  });
  if (dbState.Notifications.length > 50) dbState.Notifications = dbState.Notifications.slice(0, 50);
  saveDb(dbState);

  const smtp = getEffectiveSmtp();
  if (smtp && smtp.Enabled && smtp.Host && smtp.Username && smtp.Password && dbState.Users.length > 0) {
    const usersCopy = dbState.Users.map((u) => ({ Name: u.Name, Email: u.Email }));
    setImmediate(async () => {
      for (const u of usersCopy) {
        try {
          await sendSmtpEmail(
            smtp,
            u.Email,
            `MechJourney: ${title} — ${sub.Name}`,
            `Hi ${u.Name},\n\n${message}\n\nLog in to MechJourney to view or download this study material.\n\n- Subham Ghosh (MechJourney)`
          );
        } catch (err) {
          console.error("[Notify Email Error]", u.Email, err.message);
        }
      }
    });
  }
}

// ==================== REQUEST ROUTER ====================
const server = http.createServer(async (req, res) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "SAMEORIGIN");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");

  const urlObj = new URL(req.url, `http://${req.headers.host || "localhost"}`);
  const reqPath = decodeURIComponent(urlObj.pathname);
  const method = req.method.toUpperCase();

  try {
    if (!reqPath.startsWith("/api/")) {
      return serveStatic(reqPath, res);
    }

    // ---- USER AUTH ----
    if (reqPath === "/api/auth/register" && method === "POST") {
      const b = await readJson(req);
      const name = String(b.name || "").trim();
      const email = String(b.email || "").trim().toLowerCase();
      const password = String(b.password || "");
      if (name.length < 2) return sendJson(res, 400, { error: "Please enter your full name (at least 2 characters)." });
      if (!isValidEmail(email)) return sendJson(res, 400, { error: "Please enter a valid email address." });
      if (password.length < 6) return sendJson(res, 400, { error: "Password must be at least 6 characters long." });
      if (email === dbState.Admin.Email.toLowerCase()) return sendJson(res, 409, { error: "This email is reserved for the administrator account." });
      if (dbState.Users.some((u) => u.Email.toLowerCase() === email)) return sendJson(res, 409, { error: "An account with this email already exists." });

      const now = nowIso();
      const user = { Id: "usr_" + crypto.randomBytes(6).toString("hex"), Name: name, Email: email, PasswordHash: hashPassword(password), CreatedAt: now, LastLoginAt: now };
      dbState.Users.push(user);
      const tokenId = generateToken(24);
      dbState.Sessions.push({ TokenId: tokenId, Role: "user", AccountId: user.Id, AccountName: user.Name, AccountEmail: user.Email, CreatedAt: now, LastSeenAt: now, ExpiresAt: new Date(Date.now() + 7 * 86400000).toISOString() });
      saveDb(dbState);
      appendCookie(res, USER_COOKIE, signSessionToken(tokenId, "user", dbState.SessionSecret), 7 * 86400);
      return sendJson(res, 201, { user: { id: user.Id, name: user.Name, email: user.Email, role: "user" } });
    }

    if (reqPath === "/api/auth/login" && method === "POST") {
      const b = await readJson(req);
      const email = String(b.email || "").trim().toLowerCase();
      const password = String(b.password || "");
      const user = dbState.Users.find((u) => u.Email.toLowerCase() === email);
      if (!user || !verifyPassword(password, user.PasswordHash)) return sendJson(res, 401, { error: "Invalid email or password." });
      const now = nowIso();
      user.LastLoginAt = now;
      const tokenId = generateToken(24);
      dbState.Sessions.push({ TokenId: tokenId, Role: "user", AccountId: user.Id, AccountName: user.Name, AccountEmail: user.Email, CreatedAt: now, LastSeenAt: now, ExpiresAt: new Date(Date.now() + 7 * 86400000).toISOString() });
      saveDb(dbState);
      appendCookie(res, USER_COOKIE, signSessionToken(tokenId, "user", dbState.SessionSecret), 7 * 86400);
      return sendJson(res, 200, { user: { id: user.Id, name: user.Name, email: user.Email, role: "user" } });
    }

    if (reqPath === "/api/auth/logout" && method === "POST") {
      const tid = verifySignedToken(parseCookies(req)[USER_COOKIE], "user", dbState.SessionSecret);
      if (tid) { dbState.Sessions = dbState.Sessions.filter((s) => !(s.TokenId === tid && s.Role === "user")); saveDb(dbState); }
      appendCookie(res, USER_COOKIE, "", 0);
      return sendJson(res, 200, { ok: true });
    }

    if (reqPath === "/api/auth/me" && method === "GET") {
      const s = getActiveSession(req, USER_COOKIE, "user");
      return sendJson(res, 200, s ? { authenticated: true, user: { id: s.AccountId, name: s.AccountName, email: s.AccountEmail, role: "user" } } : { authenticated: false, user: null });
    }

    if (reqPath === "/api/auth/forgot-password" && method === "POST") {
      const b = await readJson(req);
      const email = String(b.email || "").trim().toLowerCase();
      const user = dbState.Users.find((u) => u.Email.toLowerCase() === email);
      if (!user) return sendJson(res, 404, { error: "No student account found with this email address." });

      const code = String(crypto.randomInt(100000, 1000000));
      dbState.PasswordResets = dbState.PasswordResets.filter((r) => r.Email.toLowerCase() !== email);
      dbState.PasswordResets.push({ Email: email, Code: code, ExpiresAt: new Date(Date.now() + 15 * 60000).toISOString(), Attempts: 0 });
      saveDb(dbState);

      const smtp = getEffectiveSmtp();
      if (smtp && smtp.Enabled && smtp.Host && smtp.Username && smtp.Password) {
        await sendSmtpEmail(smtp, email, "MechJourney Password Recovery Code", `Hi ${user.Name},\n\nYour MechJourney password recovery code is: ${code}\n\nThis code expires in 15 minutes.\n\n- MechJourney (Subham Ghosh)`);
        return sendJson(res, 200, { ok: true, emailSent: true, message: `A 6-digit recovery code has been sent to ${email}.` });
      }
      return sendJson(res, 200, { ok: true, emailSent: false, devCode: code, message: `Recovery code generated for ${email} (SMTP not enabled yet).` });
    }

    if (reqPath === "/api/auth/reset-password" && method === "POST") {
      const b = await readJson(req);
      const email = String(b.email || "").trim().toLowerCase();
      const code = String(b.code || "").trim();
      const newPassword = String(b.newPassword || "");
      if (!isValidEmail(email) || !code || newPassword.length < 6) return sendJson(res, 400, { error: "Valid email, code, and password (min 6 chars) required." });

      const reset = dbState.PasswordResets.find((r) => r.Email.toLowerCase() === email);
      if (!reset) return sendJson(res, 400, { error: "No active recovery request found." });
      if (Date.parse(reset.ExpiresAt) <= Date.now()) {
        dbState.PasswordResets = dbState.PasswordResets.filter((r) => r !== reset);
        saveDb(dbState);
        return sendJson(res, 400, { error: "Recovery code has expired." });
      }
      if (reset.Attempts >= 5) return sendJson(res, 400, { error: "Too many invalid attempts." });
      if (reset.Code !== code) { reset.Attempts++; saveDb(dbState); return sendJson(res, 400, { error: "Invalid recovery code." }); }

      const user = dbState.Users.find((u) => u.Email.toLowerCase() === email);
      if (!user) return sendJson(res, 404, { error: "Student account not found." });
      user.PasswordHash = hashPassword(newPassword);
      dbState.PasswordResets = dbState.PasswordResets.filter((r) => r !== reset);
      dbState.Sessions = dbState.Sessions.filter((s) => !(s.Role === "user" && s.AccountId === user.Id));
      saveDb(dbState);
      return sendJson(res, 200, { ok: true, message: "Password updated! You can now sign in." });
    }

    // ---- ADMIN AUTH ----
    if (reqPath === "/api/admin/login" && method === "POST") {
      const b = await readJson(req);
      const id = String(b.identifier || b.email || "").trim().toLowerCase();
      const password = String(b.password || "");
      const adm = dbState.Admin;
      const match = id === adm.Email.toLowerCase() || id === adm.Username.toLowerCase();
      if (!match || !verifyPassword(password, adm.PasswordHash)) return sendJson(res, 401, { error: "Invalid administrator credentials." });

      const now = nowIso();
      const tokenId = generateToken(24);
      dbState.Sessions.push({ TokenId: tokenId, Role: "admin", AccountId: adm.Id, AccountName: adm.Name, AccountEmail: adm.Email, CreatedAt: now, LastSeenAt: now, ExpiresAt: new Date(Date.now() + 3 * 86400000).toISOString() });
      saveDb(dbState);
      appendCookie(res, ADMIN_COOKIE, signSessionToken(tokenId, "admin", dbState.SessionSecret), 3 * 86400);
      return sendJson(res, 200, { admin: { id: adm.Id, name: adm.Name, email: adm.Email, username: adm.Username, role: "admin" } });
    }

    if (reqPath === "/api/admin/logout" && method === "POST") {
      const tid = verifySignedToken(parseCookies(req)[ADMIN_COOKIE], "admin", dbState.SessionSecret);
      if (tid) { dbState.Sessions = dbState.Sessions.filter((s) => !(s.TokenId === tid && s.Role === "admin")); saveDb(dbState); }
      appendCookie(res, ADMIN_COOKIE, "", 0);
      return sendJson(res, 200, { ok: true });
    }

    if (reqPath === "/api/admin/me" && method === "GET") {
      const s = getActiveSession(req, ADMIN_COOKIE, "admin");
      return sendJson(res, 200, s ? { authenticated: true, admin: { id: s.AccountId, name: s.AccountName, email: s.AccountEmail, role: "admin" } } : { authenticated: false, admin: null });
    }

    if (reqPath === "/api/admin/change-password" && method === "POST") {
      if (!getActiveSession(req, ADMIN_COOKIE, "admin")) return sendJson(res, 401, { error: "Administrator authentication required." });
      const b = await readJson(req);
      if (!verifyPassword(b.currentPassword, dbState.Admin.PasswordHash)) return sendJson(res, 401, { error: "Current password is incorrect." });
      if (!b.newPassword || String(b.newPassword).length < 8) return sendJson(res, 400, { error: "New password must be at least 8 characters." });
      dbState.Admin.PasswordHash = hashPassword(String(b.newPassword));
      dbState.Admin.UpdatedAt = nowIso();
      saveDb(dbState);
      return sendJson(res, 200, { ok: true, message: "Administrator password updated successfully." });
    }

    // ---- CATALOG & OVERVIEW ----
    if (reqPath === "/api/overview" && method === "GET") {
      const userSess = getActiveSession(req, USER_COOKIE, "user");
      const adminSess = getActiveSession(req, ADMIN_COOKIE, "admin");
      const ordered = [...dbState.Semesters].sort((a, b) => a.Id - b.Id);
      const currObj = ordered.find((s) => s.Status === "Current");
      const compCount = ordered.filter((s) => s.Status === "Completed").length;
      const currId = currObj ? currObj.Id : compCount > 0 ? Math.max(...ordered.filter((s) => s.Status === "Completed").map((s) => s.Id)) : 1;
      const pct = currObj ? Math.round((currObj.Id / 8) * 100) : Math.round((compCount / 8) * 100);

      return sendJson(res, 200, {
        site: { name: "MechJourney", owner: "Subham Ghosh", branch: "B.Tech Mechanical Engineering", duration: "4 Years (8 Semesters)", currentSemester: currId, currentSemesterTitle: currObj ? currObj.Title : null, completedSemesters: compCount, journeyPercent: pct },
        stats: { totalSemesters: 8, totalSubjects: dbState.Subjects.length, totalMaterials: dbState.Materials.length },
        auth: {
          user: userSess ? { id: userSess.AccountId, name: userSess.AccountName, email: userSess.AccountEmail, unreadChats: dbState.ChatMessages.filter((m) => m.UserId === userSess.AccountId && m.SenderRole === "admin" && !m.ReadByUser).length } : null,
          admin: adminSess ? { id: adminSess.AccountId, name: adminSess.AccountName, email: adminSess.AccountEmail, unreadChats: dbState.ChatMessages.filter((m) => m.SenderRole === "user" && !m.ReadByAdmin).length, lanUrls: [] } : null,
        },
        motivationNote: dbState.MotivationNote ? { title: dbState.MotivationNote.Title, message: dbState.MotivationNote.Message, author: dbState.MotivationNote.Author, updatedAt: dbState.MotivationNote.UpdatedAt } : null,
        semesters: ordered.map((s) => ({
          id: s.Id, title: s.Title, subtitle: s.Subtitle, status: s.Status, description: s.Description,
          subjectCount: dbState.Subjects.filter((x) => x.SemesterId === s.Id).length,
          materialCount: dbState.Materials.filter((m) => m.SemesterId === s.Id).length,
        })),
      });
    }

    if (reqPath === "/api/semesters" && method === "GET") {
      return sendJson(res, 200, {
        semesters: [...dbState.Semesters].sort((a, b) => a.Id - b.Id).map((s) => ({
          id: s.Id, title: s.Title, subtitle: s.Subtitle, status: s.Status, description: s.Description,
          subjectCount: dbState.Subjects.filter((x) => x.SemesterId === s.Id).length,
          materialCount: dbState.Materials.filter((m) => m.SemesterId === s.Id).length,
        })),
      });
    }

    let m = /^\/api\/semesters\/(\d+)$/.exec(reqPath);
    if (m && method === "GET") {
      const semId = Number(m[1]);
      const sem = dbState.Semesters.find((s) => s.Id === semId);
      if (!sem) return sendJson(res, 404, { error: "Semester not found." });
      const subjects = dbState.Subjects.filter((s) => s.SemesterId === semId).map((sub) => {
        const mats = dbState.Materials.filter((x) => x.SubjectId === sub.Id);
        return {
          id: sub.Id, semesterId: sub.SemesterId, code: sub.Code, name: sub.Name, credits: sub.Credits, description: sub.Description, materialCount: mats.length,
          counts: {
            mid_sem: mats.filter((x) => x.Category === "mid_sem").length,
            end_sem: mats.filter((x) => x.Category === "end_sem").length,
            lab_record: mats.filter((x) => x.Category === "lab_record").length,
            class_notes: mats.filter((x) => x.Category === "class_notes").length,
            youtube: mats.filter((x) => x.Category === "youtube").length,
            project: mats.filter((x) => x.Category === "project").length,
          },
        };
      });
      return sendJson(res, 200, { semester: { id: sem.Id, title: sem.Title, subtitle: sem.Subtitle, status: sem.Status, description: sem.Description }, subjects });
    }

    m = /^\/api\/subjects\/([a-zA-Z0-9\-_]+)$/.exec(reqPath);
    if (m && method === "GET") {
      const canAccess = Boolean(getActiveSession(req, USER_COOKIE, "user") || getActiveSession(req, ADMIN_COOKIE, "admin"));
      const sub = dbState.Subjects.find((s) => s.Id === m[1]);
      if (!sub) return sendJson(res, 404, { error: "Subject not found." });
      const sem = dbState.Semesters.find((s) => s.Id === sub.SemesterId);
      const mats = dbState.Materials.filter((x) => x.SubjectId === sub.Id).map((x) => formatMaterialDto(x, canAccess));
      return sendJson(res, 200, {
        requiresLogin: !canAccess,
        semester: sem ? { id: sem.Id, title: sem.Title, subtitle: sem.Subtitle, status: sem.Status } : null,
        subject: { id: sub.Id, semesterId: sub.SemesterId, code: sub.Code, name: sub.Name, credits: sub.Credits, description: sub.Description },
        materials: mats,
      });
    }

    if (reqPath === "/api/search" && method === "GET") {
      const adminSess = getActiveSession(req, ADMIN_COOKIE, "admin");
      const canAccess = Boolean(getActiveSession(req, USER_COOKIE, "user") || adminSess);
      const q = (urlObj.searchParams.get("q") || "").trim().toLowerCase();
      const filterSem = Number(urlObj.searchParams.get("semester") || 0);
      const cat = (urlObj.searchParams.get("category") || "").trim();

      let subs = dbState.Subjects;
      let mats = dbState.Materials;
      if (filterSem > 0) { subs = subs.filter((s) => s.SemesterId === filterSem); mats = mats.filter((x) => x.SemesterId === filterSem); }
      if (cat) mats = mats.filter((x) => x.Category === cat);
      if (q) {
        subs = subs.filter((s) => (s.Name || "").toLowerCase().includes(q) || (s.Code || "").toLowerCase().includes(q) || (s.Description || "").toLowerCase().includes(q));
        mats = mats.filter((x) => {
          const s = dbState.Subjects.find((y) => y.Id === x.SubjectId);
          return (x.Title || "").toLowerCase().includes(q) || (x.Description || "").toLowerCase().includes(q) || (x.Tag || "").toLowerCase().includes(q) ||
            (s && ((s.Name || "").toLowerCase().includes(q) || (s.Code || "").toLowerCase().includes(q)));
        });
      }
      return sendJson(res, 200, {
        requiresLogin: !canAccess,
        subjects: subs.slice(0, 50).map((s) => ({ id: s.Id, semesterId: s.SemesterId, code: s.Code, name: s.Name, credits: s.Credits, description: s.Description, materialCount: dbState.Materials.filter((x) => x.SubjectId === s.Id).length })),
        materials: mats.slice(0, adminSess ? 500 : 120).map((x) => {
          const s = dbState.Subjects.find((y) => y.Id === x.SubjectId);
          return { ...formatMaterialDto(x, canAccess), subjectName: s ? s.Name : "", subjectCode: s ? s.Code : "" };
        }),
      });
    }

    m = /^\/api\/materials\/([a-zA-Z0-9\-_]+)\/file$/.exec(reqPath);
    if (m && method === "GET") {
      if (!getActiveSession(req, USER_COOKIE, "user") && !getActiveSession(req, ADMIN_COOKIE, "admin")) {
        return sendJson(res, 401, { error: "Please log in to view or download study materials." });
      }
      const mat = dbState.Materials.find((x) => x.Id === m[1]);
      if (!mat || !mat.StoredRelativePath) return sendJson(res, 404, { error: "PDF file not found." });
      mat.ViewCount = (mat.ViewCount || 0) + 1;
      saveDb(dbState);
      let pdfFile;
      try { pdfFile = await openUpload(mat.StoredRelativePath); }
      catch (e) {
        console.error("[Storage read error]", e.message);
        return sendJson(res, 502, { error: "File storage is temporarily unavailable. Please try again." });
      }
      if (!pdfFile) return sendJson(res, 404, { error: "PDF missing on disk." });
      const dl = urlObj.searchParams.get("download") === "1";
      const pdfHeaders = {
        "Content-Type": "application/pdf",
        "Content-Disposition": `${dl ? "attachment" : "inline"}; filename="${sanitizeFileName(mat.FileName || mat.Title)}"`,
      };
      if (pdfFile.size) pdfHeaders["Content-Length"] = pdfFile.size;
      res.writeHead(200, pdfHeaders);
      const fileStream = pdfFile.stream;
      fileStream.on("error", () => {
        if (!res.headersSent) sendJson(res, 500, { error: "Failed to read PDF." });
        else res.destroy();
      });
      res.on("close", () => fileStream.destroy());
      return fileStream.pipe(res);
    }

    m = /^\/api\/materials\/([a-zA-Z0-9\-_]+)\/view$/.exec(reqPath);
    if (m && method === "POST") {
      const mat = dbState.Materials.find((x) => x.Id === m[1]);
      if (mat) { mat.ViewCount = (mat.ViewCount || 0) + 1; saveDb(dbState); }
      return sendJson(res, mat ? 200 : 404, { ok: Boolean(mat) });
    }

    // ---- ANALYTICS & NOTIFICATIONS ----
    if (reqPath === "/api/analytics/track" && method === "POST") {
      const b = await readJson(req);
      let visId = parseCookies(req)[VISITOR_COOKIE];
      let setVis = false;
      if (!visId || visId.length < 8) { visId = "vis_" + generateToken(12); setVis = true; }
      if (!dbState.Analytics.UniqueVisitorIds.includes(visId)) dbState.Analytics.UniqueVisitorIds.push(visId);
      if (b.type === "visit") {
        dbState.Analytics.TotalVisits++;
        const k = todayKey();
        dbState.Analytics.DailyVisits[k] = (dbState.Analytics.DailyVisits[k] || 0) + 1;
      } else if (b.type === "semester") {
        const s = dbState.Semesters.find((x) => x.Id === Number(b.semesterId));
        if (s) s.ViewCount++;
      } else if (b.type === "subject") {
        const s = dbState.Subjects.find((x) => x.Id === String(b.subjectId));
        if (s) s.ViewCount++;
      }
      saveDb(dbState);
      if (setVis) appendCookie(res, VISITOR_COOKIE, visId, 365 * 86400);
      return sendJson(res, 200, { ok: true });
    }

    if (reqPath === "/api/notifications" && method === "GET") {
      return sendJson(res, 200, {
        notifications: dbState.Notifications.slice(0, 25).map((n) => ({
          id: n.Id, title: n.Title, message: n.Message, semesterId: n.SemesterId, subjectId: n.SubjectId, category: n.Category, createdAt: n.CreatedAt,
        })),
      });
    }

    // ---- 1-TO-1 CHAT, VOICE & CALLS ----
    if (reqPath === "/api/chat/messages") {
      const uSess = getActiveSession(req, USER_COOKIE, "user");
      if (!uSess) return sendJson(res, 401, { error: "Please sign in as a student." });
      if (method === "GET") {
        const list = dbState.ChatMessages.filter((x) => x.UserId === uSess.AccountId);
        list.forEach((x) => { if (x.SenderRole === "admin") x.ReadByUser = true; });
        saveDb(dbState);
        return sendJson(res, 200, { adminName: dbState.Admin.Name, adminOnline: isAdminOnline(), messages: list.map((x) => formatChatDto(x, dbState.Admin.Name, x.UserName)) });
      }
      if (method === "POST") {
        const b = await readJson(req);
        const text = String(b.text || "").trim();
        if (!text || text.length > 1000) return sendJson(res, 400, { error: "Valid message required." });
        const msg = { Id: "msg_" + crypto.randomBytes(6).toString("hex"), UserId: uSess.AccountId, UserName: uSess.AccountName, UserEmail: uSess.AccountEmail, SenderRole: "user", MessageType: "text", Text: text, ReadByAdmin: false, ReadByUser: true, CreatedAt: nowIso() };
        dbState.ChatMessages.push(msg);
        saveDb(dbState);
        return sendJson(res, 201, { message: formatChatDto(msg, dbState.Admin.Name, uSess.AccountName) });
      }
    }

    if (reqPath === "/api/chat/voice" && method === "POST") {
      const uSess = getActiveSession(req, USER_COOKIE, "user");
      if (!uSess) return sendJson(res, 401, { error: "Please sign in." });
      return handleVoiceUpload(req, res, uSess.AccountId, uSess.AccountName, uSess.AccountEmail, "user", uSess.AccountName);
    }

    m = /^\/api\/chat\/voice\/([a-zA-Z0-9\-_]+)$/.exec(reqPath);
    if (m && method === "GET") {
      const uSess = getActiveSession(req, USER_COOKIE, "user");
      const aSess = getActiveSession(req, ADMIN_COOKIE, "admin");
      if (!uSess && !aSess) return sendJson(res, 401, { error: "Authentication required." });
      const msg = dbState.ChatMessages.find((x) => x.Id === m[1]);
      if (!msg || msg.MessageType !== "voice" || !msg.AudioRelativePath) return sendJson(res, 404, { error: "Voice message not found." });
      if (!aSess && (!uSess || uSess.AccountId !== msg.UserId)) return sendJson(res, 403, { error: "Access denied." });
      let bytes;
      try { bytes = await readUpload(msg.AudioRelativePath); }
      catch (e) {
        console.error("[Storage read error]", e.message);
        return sendJson(res, 502, { error: "File storage is temporarily unavailable. Please try again." });
      }
      if (!bytes) return sendJson(res, 404, { error: "Audio missing." });
      const total = bytes.length;
      const mime = msg.AudioMimeType || "audio/webm";
      const range = req.headers.range;
      if (range && range.startsWith("bytes=")) {
        const [sStr, eStr] = range.slice(6).split("-").map((x) => x.trim());
        let start = sStr ? parseInt(sStr, 10) : 0;
        let end = eStr ? parseInt(eStr, 10) : total - 1;
        if (start < 0) start = 0;
        if (end >= total) end = total - 1;
        if (start > end || start >= total) {
          res.writeHead(416, { "Content-Range": `bytes */${total}` });
          return res.end();
        }
        const slice = bytes.subarray(start, end + 1);
        res.writeHead(206, { "Content-Type": mime, "Content-Length": slice.length, "Content-Range": `bytes ${start}-${end}/${total}`, "Accept-Ranges": "bytes" });
        return res.end(slice);
      }
      res.writeHead(200, { "Content-Type": mime, "Content-Length": total, "Accept-Ranges": "bytes" });
      return res.end(bytes);
    }

    if (reqPath === "/api/chat/heartbeat" && method === "POST") {
      const uSess = getActiveSession(req, USER_COOKIE, "user");
      if (!uSess) return sendJson(res, 401, { error: "Unauthorized." });
      cleanupCalls();
      const c = callsByUser.get(uSess.AccountId);
      const hasInc = c && c.initiatorRole === "admin" && (c.status === "ringing" || c.status === "active");
      return sendJson(res, 200, { ok: true, incomingCall: hasInc ? { ...c, adminName: dbState.Admin.Name } : null });
    }

    if (reqPath === "/api/chat/call/start" && method === "POST") {
      const uSess = getActiveSession(req, USER_COOKIE, "user");
      if (!uSess) return sendJson(res, 401, { error: "Unauthorized." });
      if (!isAdminOnline()) return sendJson(res, 409, { error: "Admin is currently offline." });
      const b = await readJson(req);
      cleanupCalls();
      const call = { callId: "call_" + crypto.randomBytes(5).toString("hex"), userId: uSess.AccountId, userName: uSess.AccountName, initiatorRole: "user", status: "ringing", offerSdp: b.offerSdp, answerSdp: null, callerCandidates: [], calleeCandidates: [], updatedMs: Date.now() };
      callsByUser.set(uSess.AccountId, call);
      return sendJson(res, 201, { call: { callId: call.callId, status: call.status } });
    }

    if (reqPath === "/api/chat/call/answer" && method === "POST") {
      const uSess = getActiveSession(req, USER_COOKIE, "user");
      if (!uSess) return sendJson(res, 401, { error: "Unauthorized." });
      const b = await readJson(req);
      const c = callsByUser.get(uSess.AccountId);
      if (!c || c.callId !== b.callId || c.initiatorRole !== "admin" || c.status === "ended" || c.status === "declined") {
        return sendJson(res, 404, { error: "Incoming call is no longer active." });
      }
      c.answerSdp = b.answerSdp; c.status = "active"; c.updatedMs = Date.now();
      return sendJson(res, 200, { call: c });
    }

    if (reqPath === "/api/chat/call/ice" && method === "POST") {
      const uSess = getActiveSession(req, USER_COOKIE, "user");
      if (!uSess) return sendJson(res, 401, { error: "Unauthorized." });
      const b = await readJson(req);
      const c = [...callsByUser.values()].find((x) => x.callId === b.callId);
      if (!c) return sendJson(res, 404, { ok: false });
      if (c.initiatorRole === "user") c.callerCandidates.push(b.candidate);
      else c.calleeCandidates.push(b.candidate);
      c.updatedMs = Date.now();
      return sendJson(res, 200, { ok: true });
    }

    if (reqPath === "/api/chat/call/status" && method === "GET") {
      const uSess = getActiveSession(req, USER_COOKIE, "user");
      if (!uSess) return sendJson(res, 401, { error: "Unauthorized." });
      cleanupCalls();
      const c = callsByUser.get(uSess.AccountId);
      return sendJson(res, 200, { call: c ? { callId: c.callId, initiatorRole: c.initiatorRole, status: c.status, answerSdp: c.answerSdp, callerCandidates: c.callerCandidates, calleeCandidates: c.calleeCandidates } : null });
    }

    if (reqPath === "/api/chat/call/end" && method === "POST") {
      const uSess = getActiveSession(req, USER_COOKIE, "user");
      if (!uSess) return sendJson(res, 401, { error: "Unauthorized." });
      const b = await readJson(req);
      const c = [...callsByUser.values()].find((x) => x.callId === b.callId);
      if (c) { c.status = b.status === "declined" ? "declined" : "ended"; c.updatedMs = Date.now(); }
      return sendJson(res, 200, { ok: true });
    }

    // ---- COMMUNITIES ----
    if (reqPath === "/api/communities" && method === "GET") {
      const uSess = getActiveSession(req, USER_COOKIE, "user");
      const aSess = getActiveSession(req, ADMIN_COOKIE, "admin");
      const groups = dbState.CommunityGroups.map((g) => {
        const isMember = Boolean(aSess || (uSess && g.MemberUserIds.includes(uSess.AccountId)));
        const gMsgs = dbState.CommunityMessages.filter((x) => x.GroupId === g.Id);
        const last = gMsgs[gMsgs.length - 1];
        return {
          id: g.Id, name: g.Name, description: g.Description, isLocked: g.IsLocked,
          memberCount: g.MemberUserIds.length, isMember, messageCount: gMsgs.length,
          lastMessage: isMember && last ? `${last.SenderName}: ${last.Text}` : null, createdAt: g.CreatedAt,
        };
      });
      return sendJson(res, 200, { groups });
    }

    m = /^\/api\/communities\/([a-zA-Z0-9\-_]+)\/(join|leave)$/.exec(reqPath);
    if (m && method === "POST") {
      const uSess = getActiveSession(req, USER_COOKIE, "user");
      if (!uSess) return sendJson(res, 401, { error: "Please sign in." });
      const g = dbState.CommunityGroups.find((x) => x.Id === m[1]);
      if (!g) return sendJson(res, 404, { error: "Group not found." });
      const join = m[2] === "join";
      if (join && !g.MemberUserIds.includes(uSess.AccountId)) g.MemberUserIds.push(uSess.AccountId);
      if (!join) g.MemberUserIds = g.MemberUserIds.filter((id) => id !== uSess.AccountId);
      saveDb(dbState);
      return sendJson(res, 200, { ok: true, joined: join });
    }

    m = /^\/api\/communities\/([a-zA-Z0-9\-_]+)\/messages$/.exec(reqPath);
    if (m) {
      const uSess = getActiveSession(req, USER_COOKIE, "user");
      const aSess = getActiveSession(req, ADMIN_COOKIE, "admin");
      if (!uSess && !aSess) return sendJson(res, 401, { error: "Please sign in." });
      const g = dbState.CommunityGroups.find((x) => x.Id === m[1]);
      if (!g) return sendJson(res, 404, { error: "Community group not found." });
      const isMember = Boolean(aSess || (uSess && g.MemberUserIds.includes(uSess.AccountId)));
      if (!isMember) return sendJson(res, 403, { error: "Join this group first to chat." });

      if (method === "GET") {
        const msgs = dbState.CommunityMessages.filter((x) => x.GroupId === g.Id).map((x) => ({
          id: x.Id, senderId: x.SenderId, senderName: x.SenderName, senderRole: x.SenderRole, text: x.Text, createdAt: x.CreatedAt,
        }));
        return sendJson(res, 200, { group: { id: g.Id, name: g.Name, description: g.Description, isLocked: g.IsLocked, memberCount: g.MemberUserIds.length }, messages: msgs });
      }
      if (method === "POST") {
        if (!aSess && g.IsLocked) return sendJson(res, 403, { error: "Group is locked by Admin." });
        const b = await readJson(req);
        const text = String(b.text || "").trim();
        if (!text || text.length > 1000) return sendJson(res, 400, { error: "Valid text message required." });
        const msg = { Id: "cmsg_" + crypto.randomBytes(6).toString("hex"), GroupId: g.Id, SenderId: aSess ? aSess.AccountId : uSess.AccountId, SenderName: aSess ? aSess.AccountName : uSess.AccountName, SenderRole: aSess ? "admin" : "user", Text: text, CreatedAt: nowIso() };
        dbState.CommunityMessages.push(msg);
        saveDb(dbState);
        return sendJson(res, 201, { message: msg });
      }
    }

    // ---- ADMIN ROUTES ----
    if (reqPath.startsWith("/api/admin/")) {
      const adminSess = getActiveSession(req, ADMIN_COOKIE, "admin");
      if (!adminSess) return sendJson(res, 401, { error: "Administrator authentication required." });

      if (reqPath === "/api/admin/heartbeat" && method === "POST") {
        cleanupCalls();
        const inc = [...callsByUser.values()].find((c) => c.initiatorRole === "user" && (c.status === "ringing" || c.status === "active"));
        return sendJson(res, 200, { ok: true, incomingCall: inc || null });
      }
      if (reqPath === "/api/admin/call/start" && method === "POST") {
        const b = await readJson(req);
        const u = dbState.Users.find((x) => x.Id === b.userId);
        if (!u) return sendJson(res, 404, { error: "Student not found." });
        if (!isUserOnline(u.Id)) return sendJson(res, 409, { error: `${u.Name} is currently offline.` });
        cleanupCalls();
        const call = { callId: "call_" + crypto.randomBytes(5).toString("hex"), userId: u.Id, userName: u.Name, initiatorRole: "admin", status: "ringing", offerSdp: b.offerSdp, answerSdp: null, callerCandidates: [], calleeCandidates: [], updatedMs: Date.now() };
        callsByUser.set(u.Id, call);
        return sendJson(res, 201, { call: { callId: call.callId, userId: u.Id, userName: u.Name, status: call.status } });
      }
      if (reqPath === "/api/admin/call/status" && method === "GET") {
        const uid = (urlObj.searchParams.get("userId") || "").trim();
        const c = callsByUser.get(uid);
        return sendJson(res, 200, { call: c || null });
      }
      if (reqPath === "/api/admin/call/answer" && method === "POST") {
        const b = await readJson(req);
        const c = [...callsByUser.values()].find((x) => x.callId === b.callId);
        if (!c || c.status === "ended" || c.status === "declined") return sendJson(res, 404, { error: "Call no longer active." });
        c.answerSdp = b.answerSdp; c.status = "active"; c.updatedMs = Date.now();
        return sendJson(res, 200, { call: c });
      }
      if (reqPath === "/api/admin/call/ice" && method === "POST") {
        const b = await readJson(req);
        const c = [...callsByUser.values()].find((x) => x.callId === b.callId);
        if (!c) return sendJson(res, 404, { ok: false });
        if (c.initiatorRole === "admin") c.callerCandidates.push(b.candidate);
        else c.calleeCandidates.push(b.candidate);
        c.updatedMs = Date.now();
        return sendJson(res, 200, { ok: true });
      }
      if (reqPath === "/api/admin/call/end" && method === "POST") {
        const b = await readJson(req);
        const c = [...callsByUser.values()].find((x) => x.callId === b.callId);
        if (c) { c.status = b.status === "declined" ? "declined" : "ended"; c.updatedMs = Date.now(); }
        return sendJson(res, 200, { ok: true });
      }

      if (reqPath === "/api/admin/analytics" && method === "GET") {
        const now = Date.now();
        const activeIds = new Set(dbState.Sessions.filter((s) => s.Role === "user" && Date.parse(s.ExpiresAt) > now && now - Date.parse(s.LastSeenAt) <= 900000).map((s) => s.AccountId));
        const validIds = new Set(dbState.Sessions.filter((s) => s.Role === "user" && Date.parse(s.ExpiresAt) > now).map((s) => s.AccountId));
        return sendJson(res, 200, {
          summary: {
            totalVisitors: dbState.Analytics.UniqueVisitorIds.length,
            totalVisits: dbState.Analytics.TotalVisits,
            totalRegisteredUsers: dbState.Users.length,
            currentlyLoggedInUsers: activeIds.size,
            activeValidUserSessions: validIds.size,
            totalSubjects: dbState.Subjects.length,
            totalMaterials: dbState.Materials.length,
          },
          semesterViews: [...dbState.Semesters].sort((a, b) => a.Id - b.Id).map((s) => ({
            semesterId: s.Id, title: s.Title, status: s.Status, views: s.ViewCount || 0,
            subjectCount: dbState.Subjects.filter((x) => x.SemesterId === s.Id).length,
            materialCount: dbState.Materials.filter((x) => x.SemesterId === s.Id).length,
          })),
          subjectViews: [...dbState.Subjects].sort((a, b) => (b.ViewCount || 0) - (a.ViewCount || 0)).map((s) => ({
            subjectId: s.Id, semesterId: s.SemesterId, code: s.Code, name: s.Name, views: s.ViewCount || 0,
            materialCount: dbState.Materials.filter((x) => x.SubjectId === s.Id).length,
          })),
          dailyVisits: dbState.Analytics.DailyVisits,
          recentUsers: [...dbState.Users].slice(-10).reverse().map((u) => ({ id: u.Id, name: u.Name, email: u.Email, createdAt: u.CreatedAt, lastLoginAt: u.LastLoginAt })),
        });
      }

      if (reqPath === "/api/admin/motivation-note" && method === "PUT") {
        const b = await readJson(req);
        if (!b.message || !String(b.message).trim()) return sendJson(res, 400, { error: "Message required." });
        dbState.MotivationNote = { Title: String(b.title || "Quick Note").trim(), Message: String(b.message).trim(), Author: String(b.author || dbState.Admin.Name).trim(), UpdatedAt: nowIso() };
        saveDb(dbState);
        return sendJson(res, 200, { motivationNote: dbState.MotivationNote });
      }

      if (reqPath === "/api/admin/smtp") {
        if (method === "GET") {
          const c = dbState.Smtp || {};
          return sendJson(res, 200, { smtp: { host: c.Host || "smtp.gmail.com", port: c.Port || 587, username: c.Username || "", fromEmail: c.FromEmail || "", hasPassword: Boolean(c.Password), enabled: Boolean(c.Enabled) } });
        }
        if (method === "PUT") {
          const b = await readJson(req);
          dbState.Smtp = {
            Host: String(b.host || "smtp.gmail.com").trim(),
            Port: Number(b.port || 587),
            Username: String(b.username || "").trim(),
            Password: b.password ? String(b.password) : (dbState.Smtp && dbState.Smtp.Password) || "",
            FromEmail: String(b.fromEmail || b.username || "").trim(),
            Enabled: Boolean(b.enabled),
          };
          saveDb(dbState);
          return sendJson(res, 200, { ok: true, message: "Email/SMTP settings saved." });
        }
      }

      if (reqPath === "/api/admin/smtp/test" && method === "POST") {
        const smtp = getEffectiveSmtp();
        if (!smtp || !smtp.Host || !smtp.Username || !smtp.Password) return sendJson(res, 400, { error: "Fill SMTP Host, Email, and App Password first." });
        await sendSmtpEmail(smtp, adminSess.AccountEmail, "MechJourney SMTP Test", "Your MechJourney email notification system is working!");
        return sendJson(res, 200, { ok: true, message: `Test email sent to ${adminSess.AccountEmail}!` });
      }

      m = /^\/api\/admin\/semesters\/(\d+)$/.exec(reqPath);
      if (m && method === "PUT") {
        const sem = dbState.Semesters.find((s) => s.Id === Number(m[1]));
        if (!sem) return sendJson(res, 404, { error: "Semester not found." });
        const b = await readJson(req);
        if (b.title) sem.Title = String(b.title).trim();
        if (b.subtitle) sem.Subtitle = String(b.subtitle).trim();
        if (["Completed", "Current", "Upcoming"].includes(b.status)) sem.Status = b.status;
        if (b.description !== undefined) sem.Description = String(b.description);
        saveDb(dbState);
        return sendJson(res, 200, { semester: sem });
      }

      if (reqPath === "/api/admin/subjects" && method === "POST") {
        const b = await readJson(req);
        const semId = Number(b.semesterId);
        if (semId < 1 || semId > 8 || !b.name) return sendJson(res, 400, { error: "Valid semester and subject name required." });
        const sub = { Id: "sub_" + crypto.randomBytes(5).toString("hex"), SemesterId: semId, Code: String(b.code || `ME-${semId}0`).toUpperCase(), Name: String(b.name).trim(), Credits: String(b.credits || "3"), Description: String(b.description || ""), ViewCount: 0, CreatedAt: nowIso(), UpdatedAt: nowIso() };
        dbState.Subjects.push(sub);
        saveDb(dbState);
        return sendJson(res, 201, { subject: sub });
      }

      m = /^\/api\/admin\/subjects\/([a-zA-Z0-9\-_]+)$/.exec(reqPath);
      if (m) {
        const sub = dbState.Subjects.find((s) => s.Id === m[1]);
        if (!sub) return sendJson(res, 404, { error: "Subject not found." });
        if (method === "PUT") {
          const b = await readJson(req);
          if (b.semesterId >= 1 && b.semesterId <= 8) {
            sub.SemesterId = Number(b.semesterId);
            dbState.Materials.filter((x) => x.SubjectId === sub.Id).forEach((x) => (x.SemesterId = sub.SemesterId));
          }
          if (b.code) sub.Code = String(b.code).toUpperCase();
          if (b.name) sub.Name = String(b.name).trim();
          if (b.credits) sub.Credits = String(b.credits);
          if (b.description !== undefined) sub.Description = String(b.description);
          sub.UpdatedAt = nowIso();
          saveDb(dbState);
          return sendJson(res, 200, { subject: sub });
        }
        if (method === "DELETE") {
          dbState.Materials = dbState.Materials.filter((x) => {
            if (x.SubjectId === sub.Id && x.StoredRelativePath) {
              deleteUpload(x.StoredRelativePath);
              return false;
            }
            return x.SubjectId !== sub.Id;
          });
          dbState.Subjects = dbState.Subjects.filter((s) => s.Id !== sub.Id);
          saveDb(dbState);
          return sendJson(res, 200, { ok: true });
        }
      }

      if (reqPath === "/api/admin/materials/pdf" && method === "POST") {
        const raw = await readBodyBuffer(req, MAX_PDF_REQUEST_BYTES, 80);
        const { fields, files } = parseMultipart(raw, req.headers["content-type"]);
        const category = (fields.category || "").trim();
        const title = (fields.title || "").trim();
        if (category === "youtube" || !VALID_CATEGORIES.has(category)) return sendJson(res, 400, { error: "Invalid PDF category." });
        if (!title) return sendJson(res, 400, { error: "Material title is required." });
        const up = files.file;
        if (!up || !isValidPdf(up.data)) return sendJson(res, 400, { error: "Only valid PDF files (%PDF-) are allowed." });
        if (up.data.length > MAX_PDF_BYTES) return sendJson(res, 400, { error: "PDF file exceeds maximum allowed size (80 MB)." });
        const sub = dbState.Subjects.find((s) => s.Id === (fields.subjectId || "").trim());
        if (!sub) return sendJson(res, 404, { error: "Target subject not found." });

        const matId = "mat_" + crypto.randomBytes(6).toString("hex");
        const safeName = sanitizeFileName(up.fileName);
        const relDir = path.join(`sem-${sub.SemesterId}`, sub.Id);
        const relPath = path.join(relDir, `${matId}_${safeName}`);
        try { await storeUpload(relPath, up.data, "application/pdf"); }
        catch (e) {
          console.error("[Storage write error]", e.message);
          return sendJson(res, 502, { error: "Could not save the PDF to storage. Please try again." });
        }

        const mat = { Id: matId, SemesterId: sub.SemesterId, SubjectId: sub.Id, Category: category, Title: title, Description: (fields.description || "").trim(), Tag: (fields.tag || "").trim(), FileName: safeName, StoredRelativePath: relPath, FileSizeBytes: up.data.length, ViewCount: 0, CreatedAt: nowIso(), UpdatedAt: nowIso() };
        dbState.Materials.push(mat);
        saveDb(dbState);
        broadcastMaterialNotification(sub, mat);
        return sendJson(res, 201, { material: formatMaterialDto(mat, true) });
      }

      if (reqPath === "/api/admin/materials/youtube" && method === "POST") {
        const b = await readJson(req);
        const vid = extractYoutubeId(b.youtubeUrl);
        if (!b.title || !vid) return sendJson(res, 400, { error: "Valid title and YouTube URL required." });
        const sub = dbState.Subjects.find((s) => s.Id === b.subjectId);
        if (!sub) return sendJson(res, 404, { error: "Subject not found." });
        const mat = { Id: "mat_" + crypto.randomBytes(6).toString("hex"), SemesterId: sub.SemesterId, SubjectId: sub.Id, Category: "youtube", Title: String(b.title).trim(), Description: String(b.description || "").trim(), Tag: String(b.tag || "").trim(), YoutubeUrl: `https://www.youtube.com/watch?v=${vid}`, YoutubeVideoId: vid, FileSizeBytes: 0, ViewCount: 0, CreatedAt: nowIso(), UpdatedAt: nowIso() };
        dbState.Materials.push(mat);
        saveDb(dbState);
        broadcastMaterialNotification(sub, mat);
        return sendJson(res, 201, { material: formatMaterialDto(mat, true) });
      }

      m = /^\/api\/admin\/materials\/([a-zA-Z0-9\-_]+)$/.exec(reqPath);
      if (m) {
        const mat = dbState.Materials.find((x) => x.Id === m[1]);
        if (!mat) return sendJson(res, 404, { error: "Material not found." });
        if (method === "PUT") {
          const b = await readJson(req);
          if (b.title) mat.Title = String(b.title).trim();
          if (b.description !== undefined) mat.Description = String(b.description);
          if (b.tag !== undefined) mat.Tag = String(b.tag);
          if (mat.Category === "youtube" && b.youtubeUrl) {
            const vid = extractYoutubeId(b.youtubeUrl);
            if (!vid) return sendJson(res, 400, { error: "Invalid YouTube URL." });
            mat.YoutubeVideoId = vid; mat.YoutubeUrl = `https://www.youtube.com/watch?v=${vid}`;
          }
          mat.UpdatedAt = nowIso();
          saveDb(dbState);
          return sendJson(res, 200, { material: formatMaterialDto(mat, true) });
        }
        if (method === "DELETE") {
          if (mat.StoredRelativePath) deleteUpload(mat.StoredRelativePath);
          dbState.Materials = dbState.Materials.filter((x) => x.Id !== mat.Id);
          saveDb(dbState);
          return sendJson(res, 200, { ok: true });
        }
      }

      if (reqPath === "/api/admin/chats" && method === "GET") {
        const threads = dbState.Users.map((u) => {
          const msgs = dbState.ChatMessages.filter((x) => x.UserId === u.Id);
          const last = msgs[msgs.length - 1];
          return { userId: u.Id, name: u.Name, email: u.Email, isOnline: isUserOnline(u.Id), unreadCount: msgs.filter((x) => x.SenderRole === "user" && !x.ReadByAdmin).length, totalMessages: msgs.length, lastMessage: last ? last.Text : null, lastSenderRole: last ? last.SenderRole : null, lastMessageAt: last ? last.CreatedAt : u.CreatedAt };
        }).sort((a, b) => (b.unreadCount > 0) - (a.unreadCount > 0) || String(b.lastMessageAt).localeCompare(String(a.lastMessageAt)));
        return sendJson(res, 200, { totalUnread: dbState.ChatMessages.filter((x) => x.SenderRole === "user" && !x.ReadByAdmin).length, threads });
      }

      m = /^\/api\/admin\/chats\/([a-zA-Z0-9\-_]+)\/voice$/.exec(reqPath);
      if (m && method === "POST") {
        const u = dbState.Users.find((x) => x.Id === m[1]);
        if (!u) return sendJson(res, 404, { error: "Student not found." });
        return handleVoiceUpload(req, res, u.Id, u.Name, u.Email, "admin", adminSess.AccountName);
      }

      m = /^\/api\/admin\/chats\/([a-zA-Z0-9\-_]+)$/.exec(reqPath);
      if (m) {
        const u = dbState.Users.find((x) => x.Id === m[1]);
        if (!u) return sendJson(res, 404, { error: "Student not found." });
        if (method === "GET") {
          const list = dbState.ChatMessages.filter((x) => x.UserId === u.Id);
          list.forEach((x) => { if (x.SenderRole === "user") x.ReadByAdmin = true; });
          saveDb(dbState);
          return sendJson(res, 200, { user: { id: u.Id, name: u.Name, email: u.Email, isOnline: isUserOnline(u.Id) }, messages: list.map((x) => formatChatDto(x, dbState.Admin.Name, u.Name)) });
        }
        if (method === "POST") {
          const b = await readJson(req);
          const text = String(b.text || "").trim();
          if (!text) return sendJson(res, 400, { error: "Reply cannot be empty." });
          const msg = { Id: "msg_" + crypto.randomBytes(6).toString("hex"), UserId: u.Id, UserName: u.Name, UserEmail: u.Email, SenderRole: "admin", MessageType: "text", Text: text, ReadByAdmin: true, ReadByUser: false, CreatedAt: nowIso() };
          dbState.ChatMessages.push(msg);
          saveDb(dbState);
          return sendJson(res, 201, { message: formatChatDto(msg, adminSess.AccountName, u.Name) });
        }
      }

      if (reqPath === "/api/admin/communities" && method === "POST") {
        const b = await readJson(req);
        if (!b.name) return sendJson(res, 400, { error: "Group name required." });
        const g = { Id: "grp_" + crypto.randomBytes(5).toString("hex"), Name: String(b.name).trim(), Description: String(b.description || "").trim(), IsLocked: false, MemberUserIds: [], CreatedAt: nowIso() };
        dbState.CommunityGroups.push(g);
        saveDb(dbState);
        return sendJson(res, 201, { group: g });
      }

      m = /^\/api\/admin\/communities\/([a-zA-Z0-9\-_]+)\/members\/([a-zA-Z0-9\-_]+)$/.exec(reqPath);
      if (m && method === "DELETE") {
        const g = dbState.CommunityGroups.find((x) => x.Id === m[1]);
        if (!g) return sendJson(res, 404, { error: "Not found." });
        g.MemberUserIds = g.MemberUserIds.filter((id) => id !== m[2]);
        saveDb(dbState);
        return sendJson(res, 200, { ok: true });
      }

      m = /^\/api\/admin\/communities\/([a-zA-Z0-9\-_]+)\/members$/.exec(reqPath);
      if (m && method === "GET") {
        const g = dbState.CommunityGroups.find((x) => x.Id === m[1]);
        if (!g) return sendJson(res, 404, { error: "Group not found." });
        const members = g.MemberUserIds.map((uid) => dbState.Users.find((u) => u.Id === uid)).filter(Boolean).map((u) => ({ id: u.Id, name: u.Name, email: u.Email }));
        return sendJson(res, 200, { groupId: g.Id, name: g.Name, members });
      }

      m = /^\/api\/admin\/communities\/([a-zA-Z0-9\-_]+)\/messages\/([a-zA-Z0-9\-_]+)$/.exec(reqPath);
      if (m && method === "DELETE") {
        dbState.CommunityMessages = dbState.CommunityMessages.filter((x) => !(x.GroupId === m[1] && x.Id === m[2]));
        saveDb(dbState);
        return sendJson(res, 200, { ok: true });
      }

      m = /^\/api\/admin\/communities\/([a-zA-Z0-9\-_]+)$/.exec(reqPath);
      if (m) {
        const g = dbState.CommunityGroups.find((x) => x.Id === m[1]);
        if (!g) return sendJson(res, 404, { error: "Group not found." });
        if (method === "PUT") {
          const b = await readJson(req);
          if (b.name) g.Name = String(b.name).trim();
          if (b.description !== undefined) g.Description = String(b.description);
          if (b.isLocked !== undefined) g.IsLocked = Boolean(b.isLocked);
          saveDb(dbState);
          return sendJson(res, 200, { group: g });
        }
        if (method === "DELETE") {
          dbState.CommunityMessages = dbState.CommunityMessages.filter((x) => x.GroupId !== g.Id);
          dbState.CommunityGroups = dbState.CommunityGroups.filter((x) => x.Id !== g.Id);
          saveDb(dbState);
          return sendJson(res, 200, { ok: true });
        }
      }
    }

    return sendJson(res, 404, { error: "API endpoint not found." });
  } catch (err) {
    console.error("[Server Error]", err);
    return sendJson(res, 400, { error: err.message || "Request failed." });
  }
});

async function handleVoiceUpload(req, res, uid, userName, userEmail, senderRole, senderDisplayName) {
  const raw = await readBodyBuffer(req, MAX_AUDIO_BYTES);
  const { fields, files } = parseMultipart(raw, req.headers["content-type"]);
  const audio = files.audio;
  if (!audio || !audio.data || !audio.data.length) return sendJson(res, 400, { error: "Missing audio recording." });
  const ct = String(audio.contentType || "audio/webm").split(";")[0].trim().toLowerCase();
  let ext = ".webm";
  if (ct.includes("ogg")) ext = ".ogg";
  else if (ct.includes("mp4") || ct.includes("m4a")) ext = ".m4a";
  else if (ct.includes("wav")) ext = ".wav";
  else if (ct.includes("mpeg") || ct.includes("mp3")) ext = ".mp3";

  const duration = Number(fields.duration || 0);
  const msgId = "msg_" + crypto.randomBytes(6).toString("hex");
  const relDir = path.join("chat-voice", uid);
  const relPath = path.join(relDir, msgId + ext);
  try { await storeUpload(relPath, audio.data, ct); }
  catch (e) {
    console.error("[Storage write error]", e.message);
    return sendJson(res, 502, { error: "Could not save the voice message. Please try again." });
  }

  const msg = {
    Id: msgId, UserId: uid, UserName: userName, UserEmail: userEmail, SenderRole: senderRole, MessageType: "voice",
    Text: `Voice message (${duration}s)`, AudioRelativePath: relPath, AudioMimeType: ct, DurationSeconds: duration,
    ReadByAdmin: senderRole === "admin", ReadByUser: senderRole === "user", CreatedAt: nowIso(),
  };
  dbState.ChatMessages.push(msg);
  saveDb(dbState);
  return sendJson(res, 201, { message: formatChatDto(msg, senderRole === "admin" ? senderDisplayName : "Subham Ghosh", userName) });
}

function serveStatic(reqPath, res) {
  const rel = reqPath === "/" ? "index.html" : reqPath.replace(/^\/+/, "");
  let target = path.resolve(PUBLIC_DIR, rel);
  if (!target.startsWith(path.resolve(PUBLIC_DIR))) {
    res.writeHead(403);
    return res.end("Forbidden");
  }
  if (!fs.existsSync(target) || fs.statSync(target).isDirectory()) {
    if (!path.extname(rel)) target = path.join(PUBLIC_DIR, "index.html");
    else { res.writeHead(404); return res.end("Not Found"); }
  }
  const ext = path.extname(target).toLowerCase();
  const data = fs.readFileSync(target);
  res.writeHead(200, {
    "Content-Type": MIME_TYPES[ext] || "application/octet-stream",
    "Content-Length": data.length,
    "Cache-Control": ext === ".html" ? "no-cache" : "public, max-age=3600",
  });
  res.end(data);
}

server.requestTimeout = 10 * 60 * 1000;

async function bootstrap() {
  let raw = null;
  let forceSave = false;
  if (storage.enabled) {
    // Any error here (wrong keys, network) throws and stops the server, so we
    // never start with an empty database and overwrite the real one.
    const buf = await storage.getBuffer(DB_KEY);
    if (buf) {
      raw = buf.toString("utf8");
      lastRemoteJson = raw;
      console.log(`[Storage] Database loaded from ${storage.name}.`);
    } else {
      forceSave = true;
      console.log(`[Storage] No database in ${storage.name} yet - creating it (seeded from local file if present).`);
    }
  } else {
    console.log("[Storage] Google Drive not configured (set GDRIVE_CLIENT_ID, GDRIVE_CLIENT_SECRET, GDRIVE_REFRESH_TOKEN) - using local disk (data may be lost on Render free plan).");
  }
  dbState = loadDb(raw, forceSave);
  if (storage.enabled) await flushRemoteDb();
  server.listen(PORT, "0.0.0.0", () => {
    console.log(`MechJourney Node.js Server listening on port ${PORT}`);
  });
}

async function shutdown(sig) {
  console.log(`[${sig}] shutting down - saving database...`);
  try { if (storage.enabled && dbState) await flushRemoteDb(); } catch (e) { console.error(e.message); }
  process.exit(0);
}
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));

bootstrap().catch((e) => {
  console.error("[Startup failed]", e.message);
  process.exit(1);
});
