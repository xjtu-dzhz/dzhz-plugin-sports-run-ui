import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { resolveBrowser } from "./browser.mjs";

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
