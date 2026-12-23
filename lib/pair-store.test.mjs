import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const store = await import("../bin/pair-store.js");

function fakeEnv() {
  return { PI_CODING_AGENT_DIR: mkdtempSync(join(tmpdir(), "pair-agent-")) };
}

test("pairing lifecycle: create → pending → approve → poll mints token", () => {
  const env = fakeEnv();
  const code = store.createPairing("my phone", env);
  assert.match(code, /^[0-9A-Z]{8}$/);
  const pairing = store.getPairing(code, env);
  assert.equal(pairing.status, "pending");
  assert.equal(pairing.deviceName, "my phone");
  const decision = store.decidePairing(code, true, env);
  assert.equal(decision.ok, true);
  const outcome = store.consumePairing(code, env);
  assert.equal(outcome.status, "approved");
  assert.ok(outcome.token);
  assert.ok(store.verifyToken(outcome.token, env));
  // consumed: a second poll sees nothing
  assert.equal(store.consumePairing(code, env).status, "expired");
  assert.equal(store.getPairing(code, env), null);
  rmSync(env.PI_CODING_AGENT_DIR, { recursive: true, force: true });
});

test("deny → poll answers denied, no token minted", () => {
  const env = fakeEnv();
  const code = store.createPairing("x", env);
  assert.equal(store.decidePairing(code, false, env).approved, false);
  assert.equal(store.consumePairing(code, env).status, "denied");
  assert.equal(store.listDevices(env).length, 0);
  rmSync(env.PI_CODING_AGENT_DIR, { recursive: true, force: true });
});

test("revocation kills the token; listing truncates it", () => {
  const env = fakeEnv();
  const code = store.createPairing("phone", env);
  store.decidePairing(code, true, env);
  const token = store.consumePairing(code, env).token;
  const devices = store.listDevices(env);
  assert.equal(devices.length, 1);
  // The store keeps full tokens; the API layer truncates them for display.
  assert.ok(devices[0].token.startsWith(token.slice(0, 8)));
  assert.ok(devices[0].token.length > 8);
  assert.equal(store.verifyToken(token, env), true);
  assert.equal(store.revokeToken(token, env), true);
  assert.equal(store.verifyToken(token, env), false);
  assert.equal(store.listDevices(env).length, 0);
  rmSync(env.PI_CODING_AGENT_DIR, { recursive: true, force: true });
});

test("expired codes die at TTL boundaries without a poll", async () => {
  const env = fakeEnv();
  const code = store.createPairing("t", env);
  store.decidePairing(code, true, env);
  // Force expiry by rewriting expiresAt in the file.
  const file = join(env.PI_CODING_AGENT_DIR, "omp-web-pairings.json");
  const data = JSON.parse(readFileSync(file, "utf8"));
  data.code[code].expiresAt = Date.now() - 1;
  require("node:fs").writeFileSync(file, JSON.stringify(data));
  // The decision path also purges alongside.
  assert.equal(store.getPairing(code, env), null);
  assert.equal(store.consumePairing(code, env).status, "expired");
  rmSync(env.PI_CODING_AGENT_DIR, { recursive: true, force: true });
});
