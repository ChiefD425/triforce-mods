"use strict";
const test = require("node:test");
const assert = require("node:assert");
const { parseRemote, remoteScript, parseUsage } = require("./agy-print.js");

test("our flags are removed from agy's", () => {
  const { remote, args } = parseRemote(["--host", "box", "--cwd", "/srv/app", "--model", "m", "--print", "@s.md"]);
  assert.deepStrictEqual(remote, { host: "box", cwd: "/srv/app" });
  assert.deepStrictEqual(args, ["--model", "m", "--print", "@s.md"]);
});

test("remote script saves the spec, quotes arguments and keeps the exit code", () => {
  const script = remoteScript({ cwd: "/srv/it's here", wrapper: "~/w.js" }, ["--print", "a; rm -rf /"], "/tmp/s.md");
  assert.match(script, /cat > '\/tmp\/s\.md'\ncd '\/srv\/it'\\''s here' \|\| exit 1\n/);
  assert.match(script, /node "\$HOME"\/'w\.js' '--print' 'a; rm -rf \/' < \/dev\/null\nrc=\$\?/);
  assert.ok(script.endsWith("rm -f '/tmp/s.md'\nexit $rc"));
});

test("without a remote wrapper agy itself is asked for JSON", () => {
  const script = remoteScript({ cwd: "/a" }, ["--model", "m"], "");
  assert.match(script, /agy '--model' 'm' --output-format json < \/dev\/null/);
  assert.ok(!script.includes("cat >"));
});

test("token counts come from stderr", () => {
  assert.deepStrictEqual(parseUsage("x\nagy usage: input=12 output=3 cacheRead=9\n"), { input_tokens: 12, output_tokens: 3 });
  assert.strictEqual(parseUsage(null), undefined);
});
