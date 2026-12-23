import assert from "node:assert/strict";
import test from "node:test";

const { createRemoteTools } = await import("./remote-tools.ts");

const marker = "/agent/remote-workspaces/host__abc";
const meta = { host: "local-ls", root: "~/projects" };

function toolsWith(requests) {
  const runner = async (request) => {
    requests.push(request);
    return { stdout: "OUT", exit: 0 };
  };
  return { tools: createRemoteTools(meta, marker, runner), runner, requests };
}

test("six tools, same names as the coding builtins", () => {
  const { tools } = toolsWith([]);
  assert.deepEqual(tools.map((tool) => tool.name), ["read", "write", "edit", "bash", "glob", "grep"]);
  for (const tool of tools) {
    assert.equal(typeof tool.execute, "function");
    assert.ok(tool.description.length > 10);
  }
});

test("read maps the marker path into a safe dd script", async () => {
  const { tools, requests } = toolsWith([]);
  const read = tools.find((tool) => tool.name === "read");
  const result = await read.execute("c1", { path: `${marker}/a b.txt`, offset: 5 }, undefined, {}, undefined);
  assert.equal(requests[0].kind, "safe");
  assert.ok(requests[0].script.startsWith("dd if="));
  assert.ok(requests[0].script.includes('"$HOME/projects/a b.txt"'));
  assert.ok(requests[0].script.includes("skip=5"));
  assert.equal(result.content[0].text, "OUT");
});

test("bash uses the file transport with a pty and cd to the remote root", async () => {
  const { tools, requests } = toolsWith([]);
  const bash = tools.find((tool) => tool.name === "bash");
  await bash.execute("c2", { command: "ls -la 'my dir'" }, undefined, {}, undefined);
  assert.equal(requests[0].kind, "file");
  assert.equal(requests[0].pty, true);
  assert.ok(requests[0].script.startsWith("cd \"$HOME/projects\" && ls -la 'my dir'"));
});

test("write sends content as stdin", async () => {
  const { tools, requests } = toolsWith([]);
  const write = tools.find((tool) => tool.name === "write");
  await write.execute("c3", { path: `${marker}/f.txt`, content: "hello\nworld" }, undefined, {}, undefined);
  assert.equal(requests[0].kind, "safe");
  assert.equal(requests[0].input, "hello\nworld");
  assert.ok(requests[0].script.includes("cat >"));
});

test("edit replaces first or all occurrences of old_string", async () => {
  const edits = [];
  const runner = async (request) => {
    edits.push(request);
    if (request.input !== undefined) return { stdout: "OK", exit: 0 };
    return { stdout: "one one two", exit: 0 };
  };
  const edit = (createRemoteTools(meta, marker, runner)).find((tool) => tool.name === "edit");
  const first = await edit.execute("c4", { file_path: `${marker}/x.txt`, old_string: "one", new_string: "1" }, undefined, {}, undefined);
  assert.equal(edits[1].input, "1 one two");
  assert.equal(first.content[0].text, "2 occurrence(s), first replaced.");
  const all = await edit.execute("c5", { file_path: `${marker}/x.txt`, old_string: "one", new_string: "1", replace_all: true }, undefined, {}, undefined);
  assert.equal(edits[3].input, "1 1 two");
  assert.equal(all.content[0].text, "2 occurrence(s), all replaced.");
});

test("missing old_string errors without writing", async () => {
  const writes = [];
  const runner = async (request) => {
    if (request.input !== undefined) writes.push(request);
    return { stdout: "abc", exit: 0 };
  };
  const edit = (createRemoteTools(meta, marker, runner)).find((tool) => tool.name === "edit");
  const result = await edit.execute("c6", { file_path: `${marker}/x.txt`, old_string: "zzz", new_string: "y" }, undefined, {}, undefined);
  assert.equal(result.isError, true);
  assert.equal(writes.length, 0);
});

test("glob and grep quote their patterns", async () => {
  const { tools, requests } = toolsWith([]);
  const glob = tools.find((tool) => tool.name === "glob");
  await glob.execute("c7", { pattern: "**/*.ts" }, undefined, {}, undefined);
  assert.ok(requests[0].script.includes('find "$HOME/projects" -type f -name "*.ts"'));
  const grep = tools.find((tool) => tool.name === "grep");
  await grep.execute("c8", { pattern: "TODO: fix", path: "/srv" }, undefined, {}, undefined);
  assert.ok(requests[1].script.includes('grep -rnE -- "TODO: fix" "/srv" 2>/dev/null'));
});