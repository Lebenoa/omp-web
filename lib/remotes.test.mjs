import assert from "node:assert/strict";
import test from "node:test";

const {
  parseSshConfigHosts,
  parseDockerContexts,
  parseDockerContainers,
  parseRemoteListing,
  shellQuote,
  remoteListScript,
  remoteReadScript,
  shellCommandForRemote,
} = await import("./remotes.ts");

test("parses concrete ssh config hosts, skipping wildcards and comments", () => {
  const config = `
# a comment
Host work
    HostName 10.0.0.5
    User dev

Host *
    ForwardAgent yes

Host lab
    User root
`;
  const hosts = parseSshConfigHosts(config);
  assert.deepEqual(hosts, [
    { name: "work", hostName: "10.0.0.5", user: "dev" },
    { name: "lab", hostName: "lab", user: "root" },
  ]);
});

test("host without hostname resolves to its own name", () => {
  assert.deepEqual(parseSshConfigHosts("Host solo\n  Port 2222\n"), [{ name: "solo", hostName: "solo", user: null }]);
});

test("parses docker context ls with the current marker", () => {
  const out = `NAME        DESCRIPTION                               DOCKER ENDPOINT               ERROR
default *   Current DOCKER_HOST based configuration   unix:///var/run/docker.sock   
prod        Production cluster                          ssh://user@host                `;
  assert.deepEqual(parseDockerContexts(out), [
    { name: "default", current: true },
    { name: "prod", current: false },
  ]);
});

test("parses container ls records", () => {
  assert.deepEqual(parseDockerContainers("abc123xyz\tmy-app\ndef456\tdev-db\n"), [
    { id: "abc123xyz", name: "my-app" },
    { id: "def456", name: "dev-db" },
  ]);
});

test("parses remote listings, directories first, then by name", () => {
  const out = "d\tlib\t0\nf\tzebra.txt\t42\nf\tapple.md\t7\n";
  const entries = parseRemoteListing(out);
  assert.deepEqual(entries, [
    { name: "lib", isDir: true, size: 0 },
    { name: "apple.md", isDir: false, size: 7 },
    { name: "zebra.txt", isDir: false, size: 42 },
  ]);
});

test("ignores unparseable listing lines", () => {
  assert.deepEqual(parseRemoteListing("garbage\nf\tok\t3\n"), [{ name: "ok", isDir: false, size: 3 }]);
});

test("shell-quotes remote paths, escaping embedded quotes", () => {
  assert.equal(shellQuote("plain/path"), "'plain/path'");
  assert.equal(shellQuote("it's here"), "'it'\\''s here'");
});

test("remote scripts are single-quote-free for the login-shell wrapper", () => {
  for (const script of [remoteListScript("/home/x dir"), remoteReadScript("/home/x dir", 100)]) {
    assert.equal(script.includes("'"), false, script);
  }
  const wrapped = shellCommandForRemote(remoteListScript("/home/x"));
  assert.ok(wrapped.startsWith("sh -c '") && wrapped.endsWith("'"));
  assert.throws(() => shellCommandForRemote("it's"), /single quote/);
});

test("remote scripts tilde-expand via $HOME and escape metacharacters", () => {
  assert.ok(remoteListScript("~").includes('"$HOME"'), remoteListScript("~"));
  assert.ok(remoteListScript("~/docs").includes('"$HOME/docs"'), remoteListScript("~/docs"));
  const quoted = remoteListScript("/p a$th/`f`\\x");
  assert.ok(quoted.includes("\\$th"), quoted);
  assert.ok(quoted.includes("\\`f\\`"), quoted);
  assert.ok(remoteReadScript("~/f", 1024).startsWith('dd if="$HOME/f" bs=1 count=1024'));
});