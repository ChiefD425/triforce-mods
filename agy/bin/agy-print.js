#!/usr/bin/env node
"use strict";

const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");

const DIR = path.join(os.homedir(), ".cerebro");
const CALL_LOG = path.join(DIR, "agy-calls.jsonl");
const CALL_ARCHIVE = path.join(DIR, "agy-calls.archive.jsonl");
const CALL_LOG_MAX = 2 * 1024 * 1024;

// shortcut: no lock; two wrappers rotating at the same instant can drop a line, add a lockfile if that shows
function rotateCallLog(file, archive, maxBytes) {
  let stat;
  try {
    stat = fs.statSync(file);
  } catch {
    return;
  }
  if (stat.size <= maxBytes) return;
  const text = fs.readFileSync(file, "utf8");
  const cut = text.indexOf("\n", Math.floor(text.length / 2));
  if (cut < 0) return;
  fs.appendFileSync(archive, text.slice(0, cut + 1));
  fs.writeFileSync(file, text.slice(cut + 1));
}

function logCall(obj) {
  try {
    fs.mkdirSync(DIR, { recursive: true });
    rotateCallLog(CALL_LOG, CALL_ARCHIVE, CALL_LOG_MAX);
    fs.appendFileSync(CALL_LOG, JSON.stringify(obj) + "\n");
  } catch {
    // logging must never break a call
  }
}

// A "@/tmp/.../spec.md" prompt says nothing in the Cerebro card: show the spec's first line instead.
function cardHead(arg) {
  if (!arg.startsWith("@")) return arg;
  try {
    const first = fs.readFileSync(arg.slice(1), "utf8").split("\n").find((l) => l.trim()) || "";
    return first.replace(/^\s*(\[[^\]]*\]\s*)+/, "").trim() || arg;
  } catch {
    return arg;
  }
}

// Pulls our own flags out of argv; everything else belongs to agy.
function parseRemote(argv) {
  const remote = {};
  const args = [];
  const flags = { "--host": "host", "--cwd": "cwd", "--remote-wrapper": "wrapper" };
  for (let i = 0; i < argv.length; i++) {
    if (flags[argv[i]]) remote[flags[argv[i]]] = argv[++i];
    else args.push(argv[i]);
  }
  return { remote, args };
}

const quote = (s) => "'" + String(s).replace(/'/g, "'\\''") + "'";
const quotePath = (p) => (p.startsWith("~/") ? '"$HOME"/' + quote(p.slice(2)) : quote(p));

// The shell script the host runs. `specFile` is where stdin is saved first, or "" when there is no spec.
function remoteScript({ cwd, wrapper }, args, specFile) {
  const run = wrapper
    ? `node ${quotePath(wrapper)} ${args.map(quote).join(" ")}`
    : `agy update >/dev/null 2>&1; agy ${args.map(quote).join(" ")} --output-format json`;
  return [
    'export PATH="$HOME/.local/bin:$PATH"',
    specFile && `cat > ${quote(specFile)}`,
    `cd ${quotePath(cwd)} || exit 1`,
    `${run} < /dev/null`,
    "rc=$?",
    specFile && `rm -f ${quote(specFile)}`,
    "exit $rc",
  ].filter(Boolean).join("\n");
}

// A remote wrapper prints plain text, so its token counts only exist on stderr.
function parseUsage(stderr) {
  const m = /agy usage: input=(\d+) output=(\d+)/.exec(stderr || "");
  return m ? { input_tokens: Number(m[1]), output_tokens: Number(m[2]) } : undefined;
}

function main() {
  const callId = process.pid + "-" + Date.now();
  const { remote, args } = parseRemote(process.argv.slice(2));
  if (remote.host && !remote.cwd) {
    process.stderr.write("agy-print: --host needs --cwd\n");
    process.exit(2);
  }
  const printIdx = args.findIndex((a) => a === "--print" || a === "-p");
  const title = printIdx === -1 ? "" : cardHead(args[printIdx + 1] || "").replace(/\s+/g, " ");
  const head = (remote.host ? `${remote.host}: ${title}` : title).slice(0, 140);
  const modelIdx = args.indexOf("--model");
  const model = modelIdx >= 0 ? (args[modelIdx + 1] || "") : "";
  const cwd = remote.host ? remote.cwd : process.cwd();

  logCall({ ev: "start", id: callId, pid: process.pid, ts: new Date().toISOString(), model, cwd, head, session: process.env.CLAUDE_CODE_SESSION_ID || "" });

  function finish(status, usage) {
    const s = status ?? 1;
    logCall({
      ev: "end",
      id: callId,
      ts: new Date().toISOString(),
      status: s,
      ok: s === 0,
      inputTokens: usage?.input_tokens || 0,
      outputTokens: usage?.output_tokens || 0,
    });
  }

  let result;
  if (remote.host) {
    const promptArg = printIdx === -1 ? "" : args[printIdx + 1] || "";
    let input = "";
    let specFile = "";
    if (promptArg.startsWith("@")) {
      try {
        input = fs.readFileSync(promptArg.slice(1), "utf8");
      } catch (err) {
        process.stderr.write(`agy-print: cannot read ${promptArg.slice(1)}: ${err.message}\n`);
        finish(1);
        process.exit(1);
      }
      specFile = `/tmp/agy-spec-${callId}.md`;
      args[printIdx + 1] = "@" + specFile;
    }
    result = spawnSync("ssh", ["-o", "BatchMode=yes", remote.host, remoteScript(remote, args, specFile)], {
      input,
      encoding: "utf8",
      maxBuffer: 100 * 1024 * 1024,
    });
    process.stderr.write(result.stderr || "");
  } else {
    // Keep agy current; a failed update never blocks the call.
    const upd = spawnSync("agy", ["update"], { stdio: "ignore", timeout: 60000 });
    if (upd.status !== 0) process.stderr.write("agy-print: agy update failed, running the installed version.\n");

    result = spawnSync("agy", [...args, "--output-format", "json"], {
      stdio: ["inherit", "pipe", "inherit"],
      encoding: "utf8",
      maxBuffer: 100 * 1024 * 1024,
      env: { ...process.env, AGY_LOGGED: "1" },
    });
  }

  if (result.error || !result.stdout) {
    process.stderr.write("agy-print: spawn failed or empty output.\n");
    finish(result.status ?? 1);
    process.exit(result.status ?? 1);
  }

  let parsed;
  try {
    parsed = JSON.parse(result.stdout);
  } catch {
    process.stdout.write(result.stdout);
    finish(result.status ?? 0, parseUsage(result.stderr));
    process.exit(result.status ?? 0);
  }

  process.stdout.write(parsed.response ?? "");
  const usage = parsed.usage || {};
  process.stderr.write(
    `agy usage: input=${usage.input_tokens || 0} output=${usage.output_tokens || 0} cacheRead=${usage.cache_read_tokens || 0}\n`
  );
  finish(result.status ?? 0, parsed.usage);
  process.exit(result.status ?? 0);
}

module.exports = { rotateCallLog, parseRemote, remoteScript, parseUsage };

if (require.main === module) {
  main();
}
