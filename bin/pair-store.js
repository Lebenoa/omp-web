"use strict";

/**
 * Device-pairing store for omp-web's phone remote-control.
 *
 * Lives in `bin/` (CommonJS, dependency-free) for the same reason as
 * `web-auth-store.js`: the launcher and the Next proxy need it before Bun is
 * resolved, and only `bin/` ships in the npm `files` list.
 *
 * Lifecycle: a pairing starts with a short code (the QR payload); the phone
 * polls it as `pending`; the desktop approves or denies; on approval the
 * response carries a long-lived device token that the phone's browser stores
 * in a cookie, and the proxy accepts that cookie instead of a password until
 * the device is revoked.
 */

// eslint-disable-next-line @typescript-eslint/no-require-imports
const crypto = require("node:crypto");
// eslint-disable-next-line @typescript-eslint/no-require-imports
const fs = require("node:fs");
// eslint-disable-next-line @typescript-eslint/no-require-imports
const path = require("node:path");

const PAIRING_FILENAME = "omp-web-pairings.json";
/** A pairing code is dead after ten minutes whether or not it was approved. */
const CODE_TTL_MS = 10 * 60 * 1000;
/** An approved device token lasts 30 days by default. */
const TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000;
/** Unambiguous alphabet, so a code typed from a screen is not misread. */
const CODE_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const CODE_LENGTH = 8;

function resolveAgentDir(env = process.env) {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return env.PI_CODING_AGENT_DIR || path.join(require("node:os").homedir(), ".omp", "agent");
}

function pairingFile(env = process.env) {
  return path.join(resolveAgentDir(env), PAIRING_FILENAME);
}

function readState(env = process.env) {
  try {
    const raw = fs.readFileSync(pairingFile(env), "utf8");
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || typeof parsed.code !== "object") return { code: {}, device: {} };
    return { code: parsed.code, device: parsed.device };
  } catch {
    return { code: {}, device: {} };
  }
}

function writeState(state, env = process.env) {
  const file = pairingFile(env);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${crypto.randomBytes(4).toString("hex")}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(state), { encoding: "utf8", mode: 0o600, flag: "wx" });
  fs.renameSync(tmp, file);
}

/** A fresh pairing code plus its timeout, failing a code collision. */
function createPairing(deviceName, env = process.env) {
  const state = readState(env);
  const now = Date.now();
  for (let attempt = 0; attempt < 5; attempt += 1) {
    let code = "";
    for (let i = 0; i < CODE_LENGTH; i += 1) {
      code += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
    }
    if (state.code[code] && state.code[code].expiresAt > now) continue;
    state.code[code] = {
      deviceName: deviceName || "phone",
      createdAt: now,
      expiresAt: now + CODE_TTL_MS,
      status: "pending",
    };
    writeState(state, env);
    return code;
  }
  throw new Error("Could not allocate a pairing code");
}

function getPairing(code, env = process.env) {
  const state = readState(env);
  const pairing = state.code[code];
  if (!pairing) return null;
  if (pairing.expiresAt <= Date.now()) {
    delete state.code[code];
    writeState(state, env);
    return null;
  }
  return pairing;
}

/**
 * Desktop decision: mark the pairing approved (minting its device token) or
 * denied. The code stays in the store until the phone polls it once — the
 * poll is what consumes it, so a late poll cannot see a ghost approval.
 */
function decidePairing(code, approve, env = process.env) {
  const state = readState(env);
  const pairing = state.code[code];
  if (!pairing || pairing.expiresAt <= Date.now()) return { ok: false, reason: "expired" };
  if (pairing.status !== "pending") return { ok: false, reason: "used" };
  pairing.status = approve ? "approved" : "denied";
  if (approve) {
    pairing.token = crypto.randomBytes(24).toString("hex");
    const now = Date.now();
    state.device[pairing.token] = {
      deviceName: pairing.deviceName,
      pairedAt: now,
      expiresAt: now + TOKEN_TTL_MS,
    };
  }
  writeState(state, env);
  return { ok: true, approved: approve };
}

/** The phone's poll: pending polls repeat without consuming; final states consume. */
function consumePairing(code, env = process.env) {
  const state = readState(env);
  const pairing = state.code[code];
  if (!pairing || pairing.expiresAt <= Date.now()) {
    if (pairing) delete state.code[code];
    writeState(state, env);
    return { status: "expired" };
  }
  if (pairing.status === "pending") {
    // Polls for an undecided code must keep it alive for the desktop's
    // decide call; only expiry or a decision consumes it.
    return { status: "pending", deviceName: pairing.deviceName };
  }
  delete state.code[code];
  writeState(state, env);
  if (pairing.status === "approved") return { status: "approved", token: pairing.token };
  return { status: "denied" };
}

/** True when the token is a live, unexpired device token. */
function verifyToken(token, env = process.env) {
  if (typeof token !== "string" || token.length === 0) return false;
  const state = readState(env);
  const device = state.device[token];
  if (!device) return false;
  if (device.expiresAt <= Date.now()) {
    delete state.device[token];
    writeState(state, env);
    return false;
  }
  return true;
}

/** List of paired devices (token → metadata), newest first. */
function listDevices(env = process.env) {
  const state = readState(env);
  const now = Date.now();
  const out = [];
  for (const [token, device] of Object.entries(state.device)) {
    if (device.expiresAt <= now) {
      delete state.device[token];
      continue;
    }
    out.push({ token, deviceName: device.deviceName, pairedAt: device.pairedAt, expiresAt: device.expiresAt });
  }
  if (out.length !== Object.keys(state.device).length) writeState(state, env);
  return out.sort((a, b) => (a.pairedAt < b.pairedAt ? 1 : -1));
}

/** Revoke a device token. Returns false when unknown. */
function revokeToken(token, env = process.env) {
  const state = readState(env);
  if (!state.device[token]) return false;
  delete state.device[token];
  writeState(state, env);
  return true;
}

module.exports = {
  createPairing,
  getPairing,
  decidePairing,
  consumePairing,
  verifyToken,
  listDevices,
  revokeToken,
};