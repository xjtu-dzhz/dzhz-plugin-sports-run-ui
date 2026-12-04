import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export function resolveBrowser({ env = process.env, platform = process.platform, home = os.homedir() } = {}) {
  const executable = file => {
    try { fs.accessSync(file, platform === "win32" ? fs.constants.F_OK : fs.constants.X_OK); return fs.statSync(file).isFile(); }
    catch { return false; }
  };
  const onPath = name => (env.PATH || "").split(platform === "win32" ? ";" : ":")
    .filter(Boolean).map(dir => path.join(dir, name)).find(executable);
  if (env.BROWSER_PATH) {
    const explicit = executable(env.BROWSER_PATH) ? env.BROWSER_PATH : onPath(env.BROWSER_PATH);
    if (explicit) return explicit;
    throw new Error(`BROWSER_PATH is not an executable browser: ${env.BROWSER_PATH}`);
  }
  const names = platform === "win32" ? ["msedge.exe", "chrome.exe"]
    : ["chromium", "chromium-browser", "google-chrome", "google-chrome-stable", "microsoft-edge"];
  for (const name of names) {
    const found = onPath(name);
    if (found) return found;
  }
  const candidates = platform === "win32" ? [
    path.join(env["ProgramFiles(x86)"] || "C:/Program Files (x86)", "Microsoft/Edge/Application/msedge.exe"),
    path.join(env.ProgramFiles || "C:/Program Files", "Google/Chrome/Application/chrome.exe"),
    path.join(env.LOCALAPPDATA || home, "Google/Chrome/Application/chrome.exe"),
  ] : platform === "darwin" ? [
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
  ] : ["/opt/google/chrome/chrome"];
  const cache = env.PLAYWRIGHT_BROWSERS_PATH || (platform === "win32"
    ? path.join(env.LOCALAPPDATA || home, "ms-playwright")
    : platform === "darwin" ? path.join(home, "Library/Caches/ms-playwright") : path.join(home, ".cache/ms-playwright"));
  const cached = [];
  try {
    const builds = fs.readdirSync(cache).filter(name => /^chromium-\d+$/.test(name))
      .sort((a, b) => Number(b.split("-")[1]) - Number(a.split("-")[1]));
    for (const build of builds) {
      for (const suffix of ["chrome-linux64/chrome", "chrome-linux/chrome", "chrome-win64/chrome.exe",
        "chrome-win/chrome.exe", "chrome-mac-arm64/Chromium.app/Contents/MacOS/Chromium",
        "chrome-mac/Chromium.app/Contents/MacOS/Chromium"]) {
        cached.push(path.join(cache, build, suffix));
      }
    }
  } catch {}
  const found = [...cached, ...candidates].find(executable);
  if (found) return found;
  throw new Error("No Chromium browser found. Install Chrome/Edge/Chromium or Playwright Chromium, then set BROWSER_PATH to its executable. Node.js 22+ is required.");
}
