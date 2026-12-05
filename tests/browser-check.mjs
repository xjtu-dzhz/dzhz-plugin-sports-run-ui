import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { EventEmitter } from "node:events";
import { resolveBrowser, stopBrowser } from "./browser.mjs";

test("An explicit invalid browser fails without silently selecting a different browser", () => {
  assert.throws(() => resolveBrowser({ env: { BROWSER_PATH: "/missing/dzhz-browser", PATH: process.env.PATH } }), /BROWSER_PATH/);
});

test("Browser discovery supports PATH and a relocated Playwright cache", t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dzhz-browser-check-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const browser = path.join(dir, process.platform === "win32" ? "chrome.exe" : "chromium");
  fs.writeFileSync(browser, "");
  fs.chmodSync(browser, 0o755);
  assert.equal(resolveBrowser({ env: { PATH: dir } }), browser);
  assert.equal(resolveBrowser({ env: { BROWSER_PATH: browser } }), browser);
  assert.equal(resolveBrowser({ env: { BROWSER_PATH: path.basename(browser), PATH: dir } }), browser);
  fs.unlinkSync(browser);
  for (const build of ["chromium-99", "chromium-100"]) {
    const file = path.join(dir, build, "chrome-linux64/chrome");
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, "");
    fs.chmodSync(file, 0o755);
  }
  // Use an isolated home/cache; installed system browsers must not affect discovery.
  const selected = resolveBrowser({ env: { PATH: "", PLAYWRIGHT_BROWSERS_PATH: dir }, platform: "linux", home: dir });
  assert.equal(selected, path.join(dir, "chromium-100/chrome-linux64/chrome"));
});

test("Explicit names and relative PATH entries resolve to the exact checked executable", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dzhz-browser-path-"));
  const cwd = process.cwd();
  try {
    const name = process.platform === "win32" ? "chrome.exe" : "chromium";
    const local = path.join(dir, name), other = path.join(dir, "bin", name);
    fs.mkdirSync(path.dirname(other));
    for (const file of [local, other]) { fs.writeFileSync(file, ""); fs.chmodSync(file, 0o755); }
    process.chdir(dir);
    assert.equal(resolveBrowser({ env: { BROWSER_PATH: name, PATH: path.dirname(other) } }), local);
    assert.equal(resolveBrowser({ env: { BROWSER_PATH: `.${path.sep}${name}` } }), local);
    assert.equal(resolveBrowser({ env: { PATH: "bin" } }), other);
  } finally { process.chdir(cwd); fs.rmSync(dir, { recursive: true, force: true }); }
});

function fakeBrowser(kill) {
  const browser = Object.assign(new EventEmitter(), { pid: 123, exitCode: null, signalCode: null });
  browser.kill = signal => kill(browser, signal);
  return browser;
}

test("A termination error cannot authorize deleting the profile of a running browser", async () => {
  const signals = [];
  const browser = fakeBrowser((child, signal) => {
    signals.push(signal);
    child.emit("error", Object.assign(new Error("Signal permission denied"), { code: "EPERM" }));
    return false;
  });
  assert.equal(await stopBrowser(browser, { killAfter: 5, timeout: 15 }), false);
  assert.deepEqual(signals, ["SIGTERM", "SIGKILL"]);
  assert.equal(browser.exitCode, null);
  assert.equal(browser.listenerCount("exit") + browser.listenerCount("error"), 0);
});

test("Cleanup waits for confirmed exit even after a signal error", async () => {
  const browser = fakeBrowser(child => { child.emit("error", new Error("Signal failed")); return false; });
  let resolved = false;
  const stopped = stopBrowser(browser).then(value => { resolved = true; return value; });
  await Promise.resolve();
  assert.equal(resolved, false);
  browser.exitCode = 0;
  browser.emit("exit", 0, null);
  assert.equal(await stopped, true);
  assert.equal(browser.listenerCount("exit") + browser.listenerCount("error"), 0);
});

test("Graceful browser close finishes without sending termination signals", async () => {
  const browser = fakeBrowser(() => assert.fail("A graceful exit must not be interrupted"));
  const stopped = stopBrowser(browser, { graceful: true });
  browser.exitCode = 0;
  browser.emit("exit", 0, null);
  assert.equal(await stopped, true);
  assert.equal(await stopBrowser(browser), true);
  assert.equal(await stopBrowser({ pid: undefined, exitCode: null, signalCode: null }), true);
});
