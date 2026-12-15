"use strict";
// Zero-dependency Cloudflare R2 client (S3-compatible API, AWS Signature V4).
// If the R2_* environment variables are not set, `enabled` is false and the
// server falls back to the local disk (data/ and uploads/ folders).

const https = require("https");
const http = require("http");
const crypto = require("crypto");

const ACCOUNT_ID = process.env.R2_ACCOUNT_ID || "";
const ACCESS_KEY = process.env.R2_ACCESS_KEY_ID || "";
const SECRET_KEY = process.env.R2_SECRET_ACCESS_KEY || "";
const BUCKET = process.env.R2_BUCKET || "";
// R2_ENDPOINT is optional (used for local testing). Default is the real R2 endpoint.
const ENDPOINT = process.env.R2_ENDPOINT || (ACCOUNT_ID ? `https://${ACCOUNT_ID}.r2.cloudflarestorage.com` : "");

const enabled = Boolean(ACCESS_KEY && SECRET_KEY && BUCKET && ENDPOINT);

function sha256Hex(data) {
  return crypto.createHash("sha256").update(data).digest("hex");
}
function hmac(key, data) {
  return crypto.createHmac("sha256", key).update(data).digest();
}
function encodeSegment(s) {
  return encodeURIComponent(s).replace(/[!'()*]/g, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase());
}
function encodeKey(key) {
  return String(key).split("/").map(encodeSegment).join("/");
}

// Pure signing function (also used by the self-test against the AWS test vector).
function signRequest({ method, canonicalUri, query = "", headers, payloadHash, accessKey, secretKey, region, service, amzDate }) {
  const dateStamp = amzDate.slice(0, 8);
  const names = Object.keys(headers).map((h) => h.toLowerCase()).sort();
  const lower = {};
  for (const k of Object.keys(headers)) lower[k.toLowerCase()] = String(headers[k]).trim();
  const canonicalHeaders = names.map((n) => `${n}:${lower[n]}\n`).join("");
  const signedHeaders = names.join(";");
  const canonicalRequest = [method, canonicalUri, query, canonicalHeaders, signedHeaders, payloadHash].join("\n");
  const scope = `${dateStamp}/${region}/${service}/aws4_request`;
  const stringToSign = ["AWS4-HMAC-SHA256", amzDate, scope, sha256Hex(canonicalRequest)].join("\n");
  const kDate = hmac("AWS4" + secretKey, dateStamp);
  const kRegion = hmac(kDate, region);
  const kService = hmac(kRegion, service);
  const kSigning = hmac(kService, "aws4_request");
  const signature = crypto.createHmac("sha256", kSigning).update(stringToSign).digest("hex");
  return {
    signature,
    authorization: `AWS4-HMAC-SHA256 Credential=${accessKey}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
  };
}

function request(method, key, body, extraHeaders) {
  return new Promise((resolve, reject) => {
    const base = new URL(ENDPOINT);
    const canonicalUri = "/" + encodeSegment(BUCKET) + (key ? "/" + encodeKey(key) : "");
    const payload = body || Buffer.alloc(0);
    const payloadHash = sha256Hex(payload);
    const amzDate = new Date().toISOString().replace(/[:-]|\.\d{3}/g, "");
    const host = base.host;
    const signed = { host, "x-amz-content-sha256": payloadHash, "x-amz-date": amzDate };
    const { authorization } = signRequest({
      method, canonicalUri, headers: signed, payloadHash,
      accessKey: ACCESS_KEY, secretKey: SECRET_KEY, region: "auto", service: "s3", amzDate,
    });
    const headers = {
      Host: host,
      "x-amz-content-sha256": payloadHash,
      "x-amz-date": amzDate,
      Authorization: authorization,
      ...(extraHeaders || {}),
    };
    if (method === "PUT" || method === "POST") headers["Content-Length"] = payload.length;
    const lib = base.protocol === "http:" ? http : https;
    const req = lib.request({
      protocol: base.protocol, hostname: base.hostname, port: base.port || (base.protocol === "http:" ? 80 : 443),
      method, path: canonicalUri, headers,
    }, resolve);
    req.on("error", reject);
    req.setTimeout(120000, () => req.destroy(new Error("R2 request timed out")));
    if (method === "PUT" || method === "POST") req.write(payload);
    req.end();
  });
}

function readAll(res) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    res.on("data", (c) => chunks.push(c));
    res.on("end", () => resolve(Buffer.concat(chunks)));
    res.on("error", reject);
  });
}

async function putObject(key, buffer, contentType) {
  const res = await request("PUT", key, buffer, { "Content-Type": contentType || "application/octet-stream" });
  const text = (await readAll(res)).toString("utf8");
  if (res.statusCode < 200 || res.statusCode >= 300) throw new Error(`R2 PUT ${key} failed: ${res.statusCode} ${text.slice(0, 300)}`);
}

// Returns null if the object does not exist; throws on any other error.
async function getBuffer(key) {
  const res = await request("GET", key);
  if (res.statusCode === 404) { await readAll(res); return null; }
  const data = await readAll(res);
  if (res.statusCode !== 200) throw new Error(`R2 GET ${key} failed: ${res.statusCode} ${data.toString("utf8").slice(0, 300)}`);
  return data;
}

// Returns { size, stream } or null if missing. Caller must consume/destroy the stream.
async function getStream(key) {
  const res = await request("GET", key);
  if (res.statusCode === 404) { await readAll(res); return null; }
  if (res.statusCode !== 200) {
    const t = (await readAll(res)).toString("utf8");
    throw new Error(`R2 GET ${key} failed: ${res.statusCode} ${t.slice(0, 300)}`);
  }
  return { size: Number(res.headers["content-length"] || 0), stream: res };
}

async function deleteObject(key) {
  const res = await request("DELETE", key);
  await readAll(res);
  if (res.statusCode !== 204 && res.statusCode !== 200 && res.statusCode !== 404) {
    throw new Error(`R2 DELETE ${key} failed: ${res.statusCode}`);
  }
}

async function exists(key) {
  const res = await request("HEAD", key);
  await readAll(res);
  if (res.statusCode === 404) return false;
  if (res.statusCode === 200) return true;
  throw new Error(`R2 HEAD ${key} failed: ${res.statusCode}`);
}

module.exports = { enabled, putObject, getBuffer, getStream, deleteObject, exists, signRequest };
