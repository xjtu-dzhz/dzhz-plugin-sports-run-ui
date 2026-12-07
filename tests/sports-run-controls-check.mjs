import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { resolveBrowser, stopBrowser } from "./browser.mjs";

const sourceFile = new URL("../sports-run-ui.js", import.meta.url);
assert.ok(fs.existsSync(sourceFile), "The independent repository's extension source exists");
const source = fs.readFileSync(sourceFile, "utf8");
const theme = { background: "#f5f5f5", foreground: "#111111", primary: "#247cff", dark: false };
const script = value => `(${source})(${JSON.stringify(value)})`;
const schoolUrl = "https://tyxylp.xjtu.edu.cn/bdlp_h5_fitness_test/view/h5xajt/";
assert.ok(Number(process.versions.node.split(".")[0]) >= 22, "Install Node.js 22+ to run the browser regression");
const browserPath = resolveBrowser();
const fixtureFont = process.env.SPORTS_RUN_UI_FONT ? fs.readFileSync(process.env.SPORTS_RUN_UI_FONT) : null;
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "sports-controls-"));
const browser = spawn(browserPath, [
  "--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check",
  "--remote-debugging-address=127.0.0.1", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank",
], { windowsHide: true, stdio: ["ignore", "ignore", "pipe"] });
let browserError, browserExit, browserStderr = "", closingBrowser = false;
browser.on("error", error => { browserError = error; });
browser.on("exit", (code, signal) => { browserExit = { code, signal }; });
browser.stderr.on("data", chunk => { browserStderr = (browserStderr + chunk).slice(-4000); });
let socket;

// Synthetic school/Vue adapter. No school request, credentials, GPS or production map is used.
function setupSchool(options) {
  document.head.insertAdjacentHTML("beforeend", `<style>
    html,body{margin:0;font:16px sans-serif} uni-app,uni-page-body,uni-page-head{display:block}
    ${options.font ? '@font-face{font-family:DzhzFixture;src:url("/__dzhz-fixture-font")}html,body{font-family:DzhzFixture,sans-serif}' : ""}
    .runing{height:100vh;position:relative}.runing-map{width:100vw;height:100vh;background:#b4d7c9}
    uni-map{display:block;position:relative;height:100%}.fixture-map-layer{position:absolute;inset:0;z-index:200;background:#b4d7c9}
    .runing-state{position:absolute;top:44px;left:10px;right:10px;padding:20px;background:white}
    .runing-handle{position:absolute;bottom:10px;left:10px;right:10px}
    .runing-handle__info{padding:16px}.runing-handle__btns{height:60px;position:relative;display:flex;align-items:center;justify-content:center}
    .runing-handle__btn{height:48px;width:180px;border:0;border-radius:24px;background:#247cff;color:white}
    .runing-handle__nav{position:absolute;right:10px;top:150px;padding:10px;background:white}
    .runing-handle__nav img{width:24px;height:24px}.runing-handle__nav.location{top:200px}.runing-modal-pass{position:absolute;top:230px;left:30px;right:30px;padding:20px;background:white;z-index:3}
    .modal_green{padding:12px;border:0}.runing-handle__tips{padding:12px}
  </style>`);
  document.body.innerHTML = `<uni-app><uni-page-head>学校导航</uni-page-head><uni-page-body>
    <button class="run__start-btn">开始乐跑</button><div class="runing">
    <div class="runing-map"><uni-map><div class="fixture-map-layer"></div></uni-map></div>
    <div class="runing-state"><span class="runing-state__num">00:00:00</span></div>
    <div class="runing-handle">
      <div class="runing-handle__tips"><span>自由打卡，可自行安排顺序</span><button class="runing-handle__tips-icon">×</button></div>
      <div class="runing-handle__info">测试打卡点（距离 720 米）</div>
      <div class="runing-handle__btns"><button class="runing-handle__btns-icon original-locate">学校定位</button>
      <button class="runing-handle__btn runing-handle__btn--primary">开始乐跑</button>
      <button class="runing-handle__btns-icon original-refresh">学校刷新</button></div>
    </div>
    <button class="runing-handle__nav standards"><img src="icon-run-hegebiaozhun.png" alt="合格标准"></button>
    <button class="runing-handle__nav location"><img src="icon-run-dingwei.png" alt="定位"></button>
    <div class="runing-modal-pass u-model"><p class="rule-content">里程至少 2 公里，打卡 2 次</p><button class="modal-btn modal_green">我知道了</button></div>
    </div></uni-page-body></uni-app>`;
  if (!options.home) document.querySelector(".run__start-btn").remove();
  window.audit = { frames: 0, intervals: 0, timers: new Map() };
  const raf = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = callback => { audit.frames++; return raf(callback); };
  window.setInterval = () => { audit.intervals++; throw new Error("Persistent polling is forbidden"); };
  const timeout = window.setTimeout.bind(window), clear = window.clearTimeout.bind(window);
  window.setTimeout = (callback, delay) => {
    const id = timeout(() => { audit.timers.delete(id); callback(); }, delay);
    audit.timers.set(id, delay);
    return id;
  };
  window.clearTimeout = id => { audit.timers.delete(id); clear(id); };
  window.testHidden = false;
  Object.defineProperty(document, "hidden", { configurable: true, get: () => testHidden });
  window.schoolWatchers = new Set();
  const cache = new WeakMap();
  let queued = false;
  function flush() {
    queued = false;
    for (const watcher of [...schoolWatchers]) {
      const value = watcher.get();
      if (value !== watcher.value) { watcher.value = value; watcher.changed(value); }
    }
    const modal = document.querySelector(".runing-modal-pass"), tips = document.querySelector(".runing-handle__tips");
    if (modal && modal.style.display !== (vm.showPassSetting ? "" : "none"))
      modal.style.display = vm.showPassSetting ? "" : "none";
    if (tips && tips.style.display !== (vm.showTips ? "" : "none"))
      tips.style.display = vm.showTips ? "" : "none";
  }
  function reactive(value) {
    if (!value || typeof value !== "object") return value;
    if (cache.has(value)) return cache.get(value);
    const proxy = new Proxy(value, {
      get: (target, key) => reactive(target[key]),
      set(target, key, next) {
        target[key] = next;
        if (!queued) { queued = true; queueMicrotask(flush); }
        return true;
      },
    });
    cache.set(value, proxy);
    return proxy;
  }
  window.vm = reactive({
    isStart: false, runTime: 0, showPassSetting: true, showTips: !options.home, loading: false,
    point: { latitude: 34.25, longitude: 108.98 }, mapCtx: {},
  });
  vm.$watch = (get, changed) => {
    const watcher = { get, changed, value: get() };
    schoolWatchers.add(watcher);
    return () => schoolWatchers.delete(watcher);
  };
  window.store = reactive({ map: { mapInfo: { latitude: options.home ? 0 : 34.25, longitude: options.home ? 0 : 108.98, config: options.home ? null : {
    term_id: 4774, game_id: 18, token: "synthetic-secret-must-not-persist",
    time_rule_arr: [{ start_time: 21600, end_time: 28800, min_distance: 2 }, { start_time: 46800, end_time: 54000, min_distance: 2 }],
  } } } });
  document.querySelector("uni-app").__vue__ = { $store: { state: store } };
  window.getCurrentPages = () => [{ $vm: vm }];
  window.mapCalls = []; window.mapStatus = []; window.mapStyles = []; window.currentMapStyle = "amap://styles/custom";
  window.originalMapStatus = { dragEnable: false, zoomEnable: false, doubleClickZoom: true, touchZoom: false, rotateEnable: true, pitchEnable: true };
  window.currentMapStatus = { ...originalMapStatus };
  window.toasts = []; window.reLaunchCalls = []; window.navigationFailures = [];
  window.schoolEntryCalls = []; window.schoolClocks = []; window.schoolClockFixes = []; window.locationCompletions = [];
  window.navigationCompletions = [];
  vm.handleStart = () => { schoolEntryCalls.push("home-button"); vm.showTips = true; };
  vm.getLocation = () => {
    schoolEntryCalls.push("location");
    return new Promise(resolve => {
      window.resolveSchoolLocation = result => {
        if (result) {
          store.map.mapInfo.latitude = result.latitude ?? 34.25;
          store.map.mapInfo.longitude = result.longitude ?? 108.98;
          schoolEntryCalls.push("location-ready");
        }
        resolve(result);
      };
      locationCompletions.push(window.resolveSchoolLocation);
      if (!options.locationDeferred) resolveSchoolLocation(!options.locationFailure);
    });
  };
  const entry = document.querySelector(".run__start-btn");
  if (entry) entry.onclick = () => vm.handleStart();
  window.originalClicks = 0; window.marker = 1;
  window.schoolRefreshClicks = 0;
  vm.handleReloadClocks = () => { originalClicks++; schoolRefreshClicks++; };
  window.schoolLocateClicks = 0;
  document.querySelector(".original-locate").onclick = () => originalClicks++;
  document.querySelector(".original-refresh").onclick = () => vm.handleReloadClocks();
  document.querySelector(".location").onclick = () => schoolLocateClicks++;
  document.querySelector(".modal_green").onclick = () => { vm.showPassSetting = false; };
  document.querySelector(".runing-handle__tips-icon").onclick = () => { vm.showTips = false; };
  window.mapComponent = { _map: options.noMap ? null : {
    getMapStyle: () => currentMapStyle,
    setMapStyle: value => { currentMapStyle = value; mapStyles.push(value); },
    getStatus: () => ({ ...currentMapStatus }),
    setStatus: value => { Object.assign(currentMapStatus, value); mapStatus.push(value); },
    setZoomAndCenter: (...value) => mapCalls.push(value),
  } };
  document.querySelector("uni-map").__vue__ = mapComponent;
  window.uni = {
    showToast: value => toasts.push(value.title),
    reLaunch: value => {
      reLaunchCalls.push(value.url);
      navigationFailures.push(value.fail);
      if (options.navigationFailure) { value.fail(); return; }
      const complete = () => {
        // The school run page assigns checkpoints from the initialized store, not the raw GPS result.
        if (store.map.mapInfo.latitude && store.map.mapInfo.longitude && !vm.isStart && !vm.runTime) {
          schoolClockFixes.push([store.map.mapInfo.latitude, store.map.mapInfo.longitude]);
          schoolClocks.push("synthetic-clock-a", "synthetic-clock-b");
          schoolEntryCalls.push("clocks");
        }
        schoolEntryCalls.push("navigate");
        vm.showTips = true;
        document.querySelector(".run__start-btn")?.remove();
        location.hash = value.url;
        value.success?.();
      };
      if (options.navigationDeferred) {
        window.resolveSchoolNavigation = result => result ? complete() : value.fail();
        navigationCompletions.push(window.resolveSchoolNavigation);
      }
      else complete();
    },
  };
  window.testNow = Date.parse("2026-12-03T04:00:00Z");
  window.Date = class extends Date {
    constructor(...args) { super(...(args.length ? args : [testNow])); }
    static now() { return testNow; }
  };
  flush();
}

// School btnMap/showIconBtns branches, including uni-view long-press targets.
// Keep event handlers on these school nodes; the extension only arranges/styles them.
function renderSchoolStage(stage) {
  vm.btnState = String(stage);
  vm.isStart = stage > 1;
  vm.runTime = stage > 1 ? 2 : 0;
  const row = document.querySelector(".runing-handle__btns");
  const buttons = {
    0: [["SETTING", "开启位置", "primary"]],
    1: [["START", "开始乐跑", "primary"]],
    2: [["PAUSE", "长按暂停", "dark"]],
    3: [["STOP", "结束跑步", "dark"], ["RESTART", "继续跑步", "primary"]],
  }[stage];
  row.innerHTML = (stage === 1 ? '<uni-image class="runing-handle__btns-icon original-locate"></uni-image>' : "") +
    buttons.map(([key, label, type]) => `<uni-view class="runing-handle__btn runing-handle__btn--${type}" data-school-action="${key}">
      ${stage === 2 ? `<uni-view class="runing-handle__btn-label">${label}</uni-view>` : label}</uni-view>`).join("") +
    (stage === 1 ? '<uni-image class="runing-handle__btns-icon original-refresh"></uni-image>' : "");
  window.schoolActions ||= [];
  row.querySelectorAll("[data-school-action]").forEach(button => {
    button.onclick = () => schoolActions.push(button.dataset.schoolAction);
  });
  const hold = row.querySelector(".runing-handle__btn-label");
  if (hold) {
    hold.onclick = event => event.stopPropagation();
    hold.addEventListener("touchstart", event => { event.stopPropagation(); schoolActions.push("HOLD_START"); });
    hold.addEventListener("touchend", event => { event.stopPropagation(); schoolActions.push("HOLD_END"); });
  }
}

try {
  let port;
  const browserReadyBy = Date.now() + 30_000;
  while (Date.now() < browserReadyBy) {
    if (browserError || browserExit) throw new Error(`Browser could not start: ${browserPath}\n${browserError?.message || JSON.stringify(browserExit)}\n${browserStderr}`);
    const file = path.join(profile, "DevToolsActivePort");
    if (fs.existsSync(file)) { port = Number(fs.readFileSync(file, "utf8").split("\n")[0]); break; }
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  assert.ok(port, `Browser did not expose its local debugging port: ${browserPath}\n${browserStderr}`);
  const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
  socket = new WebSocket(targets.find(target => target.type === "page").webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  let sequence = 0;
  const pending = new Map();
  const call = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++sequence;
    const timer = setTimeout(() => { pending.delete(id); reject(new Error(`Browser unresponsive: ${method}`)); }, 10_000);
    pending.set(id, { resolve, reject, timer });
    socket.send(JSON.stringify({ id, method, params }));
  });
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data);
    if (message.method === "Fetch.requestPaused") {
      const icon = message.params.request.url.includes("icon-run-");
      const font = fixtureFont && message.params.request.url.endsWith("/__dzhz-fixture-font");
      const content = icon
        ? '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="#6B7280" stroke-width="2"><rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h4"/></svg>'
        : '<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body><uni-page-body>School page</uni-page-body></body></html>';
      void call("Fetch.fulfillRequest", {
        requestId: message.params.requestId, responseCode: 200,
        responseHeaders: [{ name: "Content-Type", value: font ? "font/ttf" : icon ? "image/svg+xml" : "text/html; charset=utf-8" }],
        body: Buffer.from(font ? fixtureFont : content).toString("base64"),
      });
      return;
    }
    const request = pending.get(message.id);
    if (!request) return;
    pending.delete(message.id); clearTimeout(request.timer);
    if (message.error) request.reject(new Error(message.error.message)); else request.resolve(message.result);
  };
  const evaluate = async expression => {
    const response = await call("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    assert.equal(response.exceptionDetails, undefined, JSON.stringify(response.exceptionDetails));
    return response.result.value;
  };
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  const until = async (expression, label, timeout = 3000) => {
    const end = Date.now() + timeout;
    while (Date.now() < end) { if (await evaluate(expression)) return; await wait(30); }
    assert.fail(label);
  };
  let caseId = 0;
  const fresh = async (options = {}) => {
    await call("Page.navigate", { url: `${schoolUrl}?fixture=${++caseId}#${options.home ? "/pages/run/index" : "/pages_run/runing"}` });
    await until(`location.search==='?fixture=${caseId}'&&!!document.querySelector('uni-page-body')`, "Fixture loaded");
    await evaluate(`(${setupSchool})(${JSON.stringify({ ...options, font: !!fixtureFont })})`);
    await evaluate("document.body.offsetHeight;document.fonts.ready");
    if (fixtureFont) assert.equal(await evaluate("document.fonts.check('16px DzhzFixture','中文')"), true, "The requested CJK test font loaded");
  };
  const inject = async (value = theme) => { assert.equal(await evaluate(script(value)), true); await wait(80); };
  const active = () => until("document.documentElement.getAttribute('data-dzhz-run-ui')==='running'", "Compatible running page enhanced");
  const capture = async name => {
    if (!process.env.SPORTS_RUN_UI_REPORT_DIR) return;
    fs.mkdirSync(process.env.SPORTS_RUN_UI_REPORT_DIR, { recursive: true });
    const image = await call("Page.captureScreenshot", { format: "png" });
    fs.writeFileSync(path.join(process.env.SPORTS_RUN_UI_REPORT_DIR, `${name}.png`), Buffer.from(image.data, "base64"));
  };
  const checkLongPressTarget = async () => {
    const points = await evaluate(`(()=>{
      const button=document.querySelector('.runing-handle__btn-label').parentElement,box=button.getBoundingClientRect();
      return [box.top+2,(box.top+box.bottom)/2,box.bottom-2].map(y=>{
        const x=(box.left+box.right)/2,target=document.elementFromPoint(x,y);
        return {x,y,label:!!target?.closest('.runing-handle__btn-label')};
      });
    })()`);
    assert.ok(points.every(point => point.label), "The full visible pause button must hit the school long-press label");
    for (const { x, y } of points) {
      const before = await evaluate("schoolActions.length");
      await call("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
      await call("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      assert.deepEqual(await evaluate(`schoolActions.slice(${before})`), ["HOLD_START", "HOLD_END"], "Real touch input reaches the school long-press handlers at every vertical position");
    }
  };
  await call("Fetch.enable", { patterns: [{ urlPattern: "*", requestStage: "Request" }] });
  await call("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });

  await fresh({ home: true, locationDeferred: true });
  assert.equal(await evaluate("!!document.querySelector('#dzhz-run-theme,.dzhz-run-control')"), false);
  await inject();
  assert.deepEqual(await evaluate("reLaunchCalls"), []);
  assert.notEqual(await evaluate("getComputedStyle(document.querySelector('uni-page-head')).display"), "none");
  await evaluate("vm.loading=true;store.map.mapInfo.config={term_id:4774,game_id:18,time_rule_arr:[{start_time:21600,end_time:28800,min_distance:2},{start_time:46800,end_time:54000,min_distance:2}]}");
  await wait(300);
  assert.deepEqual(await evaluate("schoolEntryCalls"), [], "A partial config cannot bypass the school's loading state");
  await evaluate("vm.loading=false");
  await until("schoolEntryCalls.length===1", "School location initializes automatically");
  assert.deepEqual(await evaluate("reLaunchCalls"), [], "Direct entry waits for school coordinates before assigning checkpoints");
  await inject({ ...theme, dark: true });
  assert.deepEqual(await evaluate("schoolEntryCalls"), ["location"], "Repeated injection cannot request duplicate location");
  await evaluate("resolveSchoolLocation(true)");
  await active();
  await inject();
  assert.deepEqual(await evaluate("reLaunchCalls"), ["/pages_run/runing"], "Direct entry needs no click on the school home page");
  assert.deepEqual(await evaluate("schoolEntryCalls"), ["location", "location-ready", "clocks", "navigate"]);
  assert.equal(await evaluate("schoolClocks.length"), 2, "School entry assigns points before the run page opens");
  assert.equal(await evaluate("vm.isStart"), false, "Entering the page never starts a run");
  assert.equal(await evaluate("currentMapStyle"), "amap://styles/normal", "Light mode uses the native light map style");
  assert.equal(await evaluate("getComputedStyle(document.querySelector('.dzhz-run-locate')).backgroundColor"), "rgb(237, 241, 245)");
  assert.equal(await evaluate(`(()=>{
    const button=document.querySelector('.runing-handle__btn'),style=getComputedStyle(button),box=button.getBoundingClientRect();
    return style.display==='flex'&&style.alignItems==='center'&&style.justifyContent==='center'&&
      parseFloat(style.fontSize)>=16&&box.height===48;
  })()`), true, "The primary run button has a stable centered 48px layout");
  assert.equal(await evaluate(`(()=>{
    const button=document.querySelector('.modal-btn'),style=getComputedStyle(button),box=button.getBoundingClientRect();
    const range=document.createRange();range.selectNodeContents(button);const text=range.getBoundingClientRect();
    return style.display==='flex'&&style.alignItems==='center'&&style.justifyContent==='center'&&
      style.whiteSpace==='normal'&&parseFloat(style.fontSize)>=14&&box.height>=48&&
      Math.abs((text.left+text.right-box.left-box.right)/2)<1&&
      Math.abs((text.top+text.bottom-box.top-box.bottom)/2)<1;
  })()`), true, "The dialog button text is centered at a readable size");
  assert.equal(await evaluate(`(()=>{
    const boxes=['.dzhz-run-locate','.runing-handle__btn','.dzhz-run-refresh'].map(selector=>document.querySelector(selector).getBoundingClientRect());
    return boxes.every(box=>box.left>=0&&box.right<=innerWidth&&box.top>=0&&box.bottom<=innerHeight)&&
      boxes[0].right<=boxes[1].left&&boxes[1].right<=boxes[2].left;
  })()`), true, `Replacement controls fit the mobile viewport without overlap: ${JSON.stringify(await evaluate("['.runing','.runing-handle','.dzhz-run-locate','.runing-handle__btn','.dzhz-run-refresh'].map(selector=>({selector,...document.querySelector(selector).getBoundingClientRect().toJSON()}))"))}`);
  await capture("plugin-lifecycle-light-synthetic");
  await inject({ ...theme, foreground: "#ECEEF2", dark: true });
  assert.deepEqual(await evaluate("schoolEntryCalls"), ["location", "location-ready", "clocks", "navigate"], "Theme updates cannot repeat the school entry");
  await evaluate("document.querySelector('.dzhz-run-refresh').click()");
  assert.equal(await evaluate("originalClicks"), 1, "Refresh delegates to the school handler and its limits without reloading");
  assert.equal(await evaluate("schoolClocks.length"), 2);
  await evaluate("originalClicks=0");
  assert.equal(await evaluate("currentMapStyle"), "amap://styles/dark", "Dark mode uses the native map night style");
  assert.equal(await evaluate("getComputedStyle(document.querySelector('.dzhz-run-locate')).backgroundColor"), "rgb(48, 54, 64)");
  await capture("plugin-lifecycle-dark-synthetic");
  assert.ok(await evaluate("document.querySelector('#dzhz-window-hint').textContent.includes('06:00–08:00')"));
  assert.ok(await evaluate("document.querySelector('#dzhz-window-hint').textContent.includes('13:00–15:00')"));
  assert.equal(await evaluate("/不计成绩|记为自由跑/.test(document.querySelector('#dzhz-window-hint').textContent)"), false, "A time hint cannot predict the school's scoring decision");
  await call("Emulation.setTimezoneOverride", { timezoneId: "America/Los_Angeles" });
  await evaluate("store.map.mapInfo.config.week_time=['1'];store.map.mapInfo.config.run_end_time='2026-12-01'");
  await until("document.querySelector('#dzhz-window-hint')?.textContent.includes('北京时间')", "Hint uses school time even on a device in another timezone");
  const setTime = async instant => {
    await evaluate(`testNow=Date.parse(${JSON.stringify(instant)});document.querySelector('.runing-state').appendChild(document.createTextNode(''))`);
    await wait(80);
  };
  await setTime("2026-12-02T22:00:00Z");
  assert.equal(await evaluate("!!document.querySelector('#dzhz-window-hint')"), false, "The beginning of a listed window is included");
  await setTime("2026-12-03T00:00:00Z");
  assert.equal(await evaluate("!!document.querySelector('#dzhz-window-hint')"), true, "The end of a listed window is excluded");
  await evaluate("store.map.mapInfo.config.time_rule_arr=[{start_time:82800,end_time:3600}]");
  await setTime("2026-12-02T16:30:00Z");
  assert.equal(await evaluate("!!document.querySelector('#dzhz-window-hint')"), false, "A midnight-spanning window includes the following morning");
  await setTime("2026-12-02T17:00:00Z");
  assert.equal(await evaluate("!!document.querySelector('#dzhz-window-hint')"), true);
  for (const invalid of [null, { start_time: null, end_time: 1 }, { start_time: "", end_time: 1 },
    { start_time: 100, end_time: 100 }, { start_time: 0, end_time: 90000 }, { start_time: "06:00", end_time: 28800 }]) {
    await evaluate(`store.map.mapInfo.config.time_rule_arr=[{start_time:21600,end_time:28800},${JSON.stringify(invalid)}]`);
    await until("!document.querySelector('#dzhz-window-hint')", "Incomplete rules must not produce a partial time warning");
  }
  await evaluate("store.map.mapInfo.config.time_rule_arr=[{start_time:21600,end_time:28800,min_distance:2},{start_time:46800,end_time:54000,min_distance:2}]");
  await evaluate("delete store.map.mapInfo.config.week_time;delete store.map.mapInfo.config.run_end_time");
  await setTime("2026-12-03T04:00:00Z");
  await call("Emulation.setTimezoneOverride", { timezoneId: "UTC" });
  await evaluate("document.querySelector('.dzhz-run-locate').click()");
  assert.deepEqual(await evaluate("mapCalls"), [[17, [108.98, 34.25]]]);
  assert.equal(await evaluate("mapStatus[0].dragEnable&&mapStatus[0].touchZoom&&!mapStatus[0].doubleClickZoom"), true);
  assert.notEqual(await evaluate("getComputedStyle(document.querySelector('.standards')).display"), "none", "School rules entry remains accessible");
  const idleFrames = await evaluate("audit.frames");
  await wait(1100);
  assert.equal(await evaluate("audit.frames"), idleFrames, "A settled page has no periodic UI work");
  assert.equal(await evaluate("audit.intervals"), 0);
  assert.ok(await evaluate("[...audit.timers.values()].some(delay=>delay>=3599000&&delay<=3600100)"), "Time hints wake at the next scoring boundary");
  await evaluate("for(let i=0;i<100;i++)document.querySelector('.runing-state').appendChild(document.createElement('span'))");
  await wait(100);
  assert.ok((await evaluate("audit.frames")) - idleFrames <= 2, "Mutation bursts are coalesced");
  await evaluate("vm.isStart=true;document.querySelector('.dzhz-run-refresh').click()");
  await until("!document.querySelector('.dzhz-run-refresh')", "Active run loses refresh control");
  assert.equal(await evaluate("marker"), 1);
  assert.equal(await evaluate("document.querySelector('#dzhz-window-hint')"), null);
  await evaluate("document.querySelector('.original-refresh').click()");
  assert.equal(await evaluate("originalClicks"), 0, "Hidden original refresh is also guarded");
  await evaluate("vm.isStart=false;vm.runTime=20");
  await wait(80);
  assert.equal(await evaluate("!!document.querySelector('.dzhz-run-refresh')"), false);
  await evaluate("vm.runTime=0");
  await until("!!document.querySelector('.dzhz-run-refresh')", "Idle controls restore");

  await evaluate("document.querySelector('.modal_green').click()");
  await until("!vm.showPassSetting&&vm.showTips", "Dismissing rules leaves only the independent tip");
  await evaluate("document.querySelector('.runing-handle__tips-icon').click()");
  await until("!vm.showPassSetting&&!vm.showTips", "Dismissing the tip must not reopen rules");
  await wait(300);
  assert.equal(await evaluate("vm.showPassSetting||vm.showTips"), false, "Acknowledged reminders stay hidden");
  await until("document.documentElement.hasAttribute('data-dzhz-run-rules-acknowledged')", "Acknowledgment persisted");
  assert.equal(await evaluate("getComputedStyle(document.querySelector('.runing-modal-pass')).display"), "none");
  assert.equal(await evaluate("localStorage.getItem('dzhz.sports.run.reminders.v2').includes('synthetic-secret')"), false);
  await evaluate("vm.showPassSetting=true;vm.showTips=true");
  await until("!vm.showPassSetting&&!vm.showTips", "Remembered modals cannot leave an invisible overlay");
  await fresh();
  await inject(); await active();
  await until("!vm.showPassSetting&&!vm.showTips", "Same rules stay acknowledged after reentry");
  await evaluate("vm.isStart=true;store.map.mapInfo.config.time_rule_arr[0].min_distance=3");
  await wait(100);
  assert.equal(await evaluate("document.documentElement.hasAttribute('data-dzhz-run-rules-acknowledged')"), false);
  assert.equal(await evaluate("vm.showPassSetting"), false, "Changed rules never interrupt an active run");
  await evaluate("vm.isStart=false");
  await until("vm.showPassSetting", "Changed rules prompt when the run is idle");
  await evaluate("document.querySelector('.modal_green').click()");
  await until("!vm.showPassSetting", "Changed rules can be acknowledged");
  await evaluate("document.querySelector('.rule-content').textContent='里程至少 3 公里，打卡 3 次'");
  await until("vm.showPassSetting", "Rendered rule changes also invalidate acknowledgment");
  await evaluate("document.querySelector('.modal_green').click()");
  await until("!vm.showPassSetting", "New content acknowledged");
  await evaluate("store.map.mapInfo.config.term_id=4775");
  await until("vm.showPassSetting", "A new term requires new acknowledgment");
  await evaluate("document.querySelector('.modal_green').click();document.querySelector('.standards').click()");
  await until("vm.showPassSetting&&!vm.showTips", "Existing standards entry restores only rules");
  assert.equal(await evaluate(`(()=>{
    const value=JSON.parse(localStorage.getItem('dzhz.sports.run.reminders.v2')||'{}');
    return !value.rules&&!!value.tips;
  })()`), true, "Opening rules must not clear the independent tip memory");

  await evaluate("testHidden=true;document.dispatchEvent(new Event('visibilitychange'))");
  const hiddenFrames = await evaluate("audit.frames");
  assert.equal(await evaluate("schoolWatchers.size"), 0);
  assert.equal(await evaluate("audit.timers.size"), 0, "All extension timers stop while hidden");
  await evaluate("vm.isStart=true;document.querySelector('.runing-state').appendChild(document.createElement('p'))");
  await wait(300);
  assert.equal(await evaluate("audit.frames"), hiddenFrames);
  await evaluate("testHidden=false;document.dispatchEvent(new Event('visibilitychange'))");
  await until("schoolWatchers.size===2&&!document.querySelector('.dzhz-run-refresh')", "Foreground resumes with current state");
  await inject({ ...theme, dark: true }); await inject(theme);
  assert.equal(await evaluate("schoolWatchers.size"), 2, "Theme changes cannot stack watchers");
  await evaluate("location.hash='/pages/run/rules'");
  await until("!document.documentElement.hasAttribute('data-dzhz-run-ui')", "Other routes restore the original UI");
  assert.notEqual(await evaluate("getComputedStyle(document.querySelector('uni-page-head')).display"), "none");
  assert.equal(await evaluate("document.querySelectorAll('.dzhz-run-control').length"), 0);
  assert.equal(await evaluate("schoolWatchers.size"), 0);
  assert.equal(await evaluate("audit.timers.size"), 0);
  assert.deepEqual(await evaluate("currentMapStatus"), await evaluate("originalMapStatus"), "Leaving the page restores every changed map gesture option");
  assert.equal(await evaluate("currentMapStyle"), "amap://styles/custom", "Leaving the page restores its original map style");
  await evaluate("location.hash='/pages_run/runing'");
  await active();
  await evaluate("document.querySelector('.runing-handle__btn').className='school-new-start'");
  await until("!document.documentElement.hasAttribute('data-dzhz-run-ui')", "Unknown school structure falls back");
  assert.notEqual(await evaluate("getComputedStyle(document.querySelector('.original-locate')).display"), "none");
  await evaluate("document.querySelector('.original-locate').click()");
  assert.equal(await evaluate("originalClicks"), 1, "Fallback preserves school handlers");

  // Recording regression: the school unmounts side icons after the countdown.
  // Running, paused and permission views must keep the same theme as idle.
  await fresh();
  await evaluate(`document.head.insertAdjacentHTML('beforeend', ${JSON.stringify(`<style>
    uni-view,uni-image,uni-cover-image{display:block}
    .runing-state{box-sizing:border-box;display:flex;justify-content:space-around;border-radius:5px}
    .runing-state__item{flex:1;text-align:center;min-width:0}
    .runing-state__num{font-size:28px;white-space:nowrap}
    .runing-state__label{font-size:12px}
    .runing-handle__info{background:#fff;padding:20px 14px;border-radius:5px}
    .runing-handle__btns{margin-top:20px;height:46px}
    .runing-handle__btn{margin:0 auto;width:146px;height:46px;line-height:46px;border-radius:23px;text-align:center}
    .runing-handle__btn--primary{background:#18c183;color:white}
    .runing-handle__btn--dark{background:#363d4d;color:white}
    .runing-handle__btn-label{height:46px;line-height:46px}
    .runing-handle__navs{position:absolute;right:0;top:0;transform:translateY(-110%)}
    .runing-handle__nav{position:relative;right:auto;top:auto;width:34px;height:34px;padding:0;margin-top:12px;background:#fff}
    .clock_icon_calc{width:34px;height:34px}
    .runing-handle__tips{display:flex;font-size:12px}
    .u-mode-center-box{position:fixed;top:30%;left:50%;transform:translateX(-50%);width:280px;background:white;z-index:9}
    .u-model{padding-top:24px;background:white}.u-model__title{text-align:center;font-weight:bold}
    .modal-container{padding:20px}.modal-content{font-size:14px;color:#666;line-height:23px}
    .modal-btns{margin:28px -10px 0;display:flex}
    .modal-btn{flex:1;margin:0 10px;line-height:35px;height:35px;border:1px solid #18c183}
    .modal-btn--default{color:#18c183}.modal-btn--primary{background:#18c183;color:white}
    .modal .u-model__footer{display:flex}
    .modal .u-model__footer .u-model__footer__button{min-width:100px;height:35px;border:1px solid #18c183;background:#18c183;color:#fff!important}
    .modal .u-model__footer .u-model__footer__button:nth-child(1){background:#fff;color:#18c183!important}
  </style>`)});
    document.querySelector('.runing-state').innerHTML='<uni-view class="runing-state__item"><uni-view class="runing-state__num">00′00″</uni-view><uni-view class="runing-state__label">平均配速</uni-view></uni-view><uni-view class="runing-state__item"><uni-view class="runing-state__num">00:00:02</uni-view><uni-view class="runing-state__label">用时</uni-view></uni-view><uni-view class="runing-state__item"><uni-view class="runing-state__num">00.0</uni-view><uni-view class="runing-state__label">公里数</uni-view></uni-view>';
    const info=document.querySelector('.runing-handle__info');
    info.innerHTML='<uni-view class="runing-handle__item"><uni-view class="runing-handle__item-label">测试打卡点（距你720米）</uni-view><uni-view class="runing-handle__item-pass">未打卡</uni-view></uni-view>';
    info.appendChild(document.querySelector('.runing-handle__btns'));
    const navs=document.createElement('uni-view');navs.className='runing-handle__navs';
    navs.innerHTML='<uni-view class="runing-handle__nav standards"><uni-cover-image class="clock_icon_calc" src="icon-run-hegebiaozhun.png"></uni-cover-image></uni-view><uni-view class="runing-handle__nav location"><uni-cover-image class="clock_icon_calc" src="icon-run-dingwei.png"></uni-cover-image></uni-view>';
    document.querySelectorAll('button.runing-handle__nav').forEach(el=>el.remove());
    document.querySelector('.runing-handle').appendChild(navs);
    document.querySelector('.runing-handle__tips').innerHTML='<uni-view class="runing-handle__tips-tag">自由打卡</uni-view><uni-view class="runing-handle__tips-txt">本跑区可自行安排顺序经过所有打卡点</uni-view><uni-view class="runing-handle__tips-icon">×</uni-view>';
    window.renderStage=${renderSchoolStage};
    vm.showPassSetting=false;
    renderStage(1);
  `);
  await inject(); await active();
  await evaluate(`window.themeLosses=0;window.stageObserver=new MutationObserver(records=>{
    themeLosses+=records.filter(record=>record.oldValue===null).length;
  });stageObserver.observe(document.documentElement,{attributes:true,attributeFilter:['data-dzhz-run-ui'],attributeOldValue:true});`);
  const controlsFit = `(()=>{
    const controls=[...document.querySelectorAll('.runing-handle__btn,.dzhz-run-control')];
    const boxes=controls.map(el=>el.getBoundingClientRect()).sort((a,b)=>a.left-b.left);
    const map=document.querySelector('.runing-map').getBoundingClientRect();
    const page=document.querySelector('.runing').getBoundingClientRect();
    return map.width===page.width&&map.height===page.height&&map.x===page.x&&map.y===page.y&&
      controls.every(el=>{const box=el.getBoundingClientRect();return el.contains(document.elementFromPoint((box.left+box.right)/2,(box.top+box.bottom)/2))})&&
      boxes.every((box,i)=>box.width>=44&&box.height>=44&&box.left>=0&&box.right<=innerWidth&&box.top>=0&&box.bottom<=innerHeight&&(!i||boxes[i-1].right<=box.left));
  })()`;
  for (const width of [320, 390, 768]) {
    await call("Emulation.setDeviceMetricsOverride", { width, height: 844, deviceScaleFactor: 1, mobile: true });
    for (const dark of [true, false]) {
      await inject({ ...theme, foreground: dark ? "#ECEEF2" : theme.foreground, dark });
      for (const stage of [0, 1, 2, 3, 2, 1]) {
        await evaluate(`renderStage(${stage})`);
        await until(`document.documentElement.getAttribute('data-dzhz-run-ui')==='running'&&document.querySelector('.dzhz-run-locate')&&document.querySelector('.runing-handle__btns').getAttribute('data-dzhz-actions')==='${stage === 3 ? 2 : 1}'`, `Stage ${stage} stays enhanced`);
        assert.equal(await evaluate("getComputedStyle(document.querySelector('.runing-state')).backgroundColor"), dark ? "rgb(26, 29, 35)" : "rgb(255, 255, 255)");
        assert.equal(await evaluate("getComputedStyle(document.querySelector('uni-map')).filter"), "none", "The live map stays off the expensive full-screen filter path");
        assert.equal(await evaluate("mapComponent._map.getMapStyle()"), dark ? "amap://styles/dark" : "amap://styles/normal");
        assert.equal(await evaluate("!!document.querySelector('.dzhz-run-refresh')"), stage === 1);
        assert.equal(await evaluate(controlsFit), true, `Stage ${stage} fits ${width}px in ${dark ? "dark" : "light"}`);
        if (stage === 2) {
          await evaluate(`(()=>{const hold=document.querySelector('.runing-handle__btn-label');hold.dispatchEvent(new Event('touchstart',{bubbles:true}));hold.dispatchEvent(new Event('touchend',{bubbles:true}));})()`);
          assert.deepEqual(await evaluate("schoolActions.slice(-2)"), ["HOLD_START", "HOLD_END"], "School long-press handlers survive");
          await checkLongPressTarget();
          assert.equal(await evaluate("getComputedStyle(document.querySelector('.runing-handle__btn')).backgroundColor"), dark ? "rgb(48, 54, 64)" : "rgb(237, 241, 245)");
        }
        if (stage === 3) {
          assert.equal(await evaluate(`(()=>{
            const buttons=[...document.querySelectorAll('.runing-handle__btn')];
            return buttons.length===2&&buttons.every(button=>{
              const style=getComputedStyle(button),box=button.getBoundingClientRect();
              return style.display==='flex'&&style.alignItems==='center'&&style.justifyContent==='center'&&
                parseFloat(style.fontSize)>=16&&box.height===48;
            });
          })()`), true, "Both paused-run actions use the same centered 48px layout");
          await evaluate("document.querySelector('[data-school-action=RESTART]').click()");
          assert.equal(await evaluate("schoolActions.at(-1)"), "RESTART");
          await evaluate(`document.body.insertAdjacentHTML('beforeend','<uni-view class="u-mode-center-box fixture-confirm"><uni-view class="u-model"><uni-view class="u-model__title">跑步提示</uni-view><uni-view class="modal-container"><uni-view class="modal-content">本次跑步距离过短，此次记录将不会保存</uni-view><uni-view class="modal-btns"><uni-view class="modal-btn modal-btn--default">结束跑步</uni-view><uni-view class="modal-btn modal-btn--primary">继续跑步</uni-view></uni-view></uni-view></uni-view></uni-view>')`);
          assert.equal(await evaluate("getComputedStyle(document.querySelector('.fixture-confirm .u-model')).backgroundColor"), dark ? "rgb(26, 29, 35)" : "rgb(255, 255, 255)");
          assert.equal(await evaluate("getComputedStyle(document.querySelector('.modal-btn--primary')).backgroundColor"), "rgb(36, 124, 255)");
          assert.equal(await evaluate(`(()=>{
            const button=document.querySelector('.fixture-confirm .modal-btn--primary'),style=getComputedStyle(button);
            return style.display==='flex'&&style.alignItems==='center'&&style.justifyContent==='center'&&parseFloat(style.fontSize)>=14;
          })()`), true, "Portaled finish buttons use the same centered typography");
          assert.equal(await evaluate(`(()=>{
            const boxes=[...document.querySelectorAll('.fixture-confirm .modal-btn')].map(el=>el.getBoundingClientRect());
            return boxes.every(box=>box.width>=44&&box.height>=44&&box.left>=0&&box.right<=innerWidth)&&boxes[0].right<=boxes[1].left;
          })()`), true, "Portaled finish controls fit");
          if (width === 390) await capture(`plugin-stages-${dark ? "dark" : "light"}-paused-synthetic`);
          await evaluate("document.querySelector('.fixture-confirm').remove()");
          await evaluate(`document.body.insertAdjacentHTML('beforeend','<uni-view class="u-mode-center-box fixture-confirm"><uni-view class="modal"><uni-view class="u-model"><uni-view class="u-model__footer"><uni-view class="u-model__footer__button">取消</uni-view><uni-view class="u-model__footer__button">确认</uni-view></uni-view></uni-view></uni-view></uni-view>')`);
          assert.equal(await evaluate("getComputedStyle(document.querySelector('.fixture-confirm .u-model__footer__button')).color"), dark ? "rgb(236, 238, 242)" : "rgb(53, 59, 70)", "School important green footer styles are overridden");
          assert.equal(await evaluate("getComputedStyle(document.querySelector('.fixture-confirm .u-model__footer__button:last-child')).backgroundColor"), "rgb(36, 124, 255)");
          assert.equal(await evaluate(`(()=>{
            const button=document.querySelector('.fixture-confirm .u-model__footer__button'),style=getComputedStyle(button);
            return style.display==='flex'&&style.alignItems==='center'&&style.justifyContent==='center'&&parseFloat(style.fontSize)>=14;
          })()`), true, "School footer buttons are centered too");
          await evaluate("document.querySelector('.fixture-confirm').remove()");
        }
        if (stage === 2 && width === 390) await capture(`plugin-stages-${dark ? "dark" : "light"}-running-synthetic`);
      }
      assert.equal(await evaluate("getComputedStyle(document.querySelector('.standards'),'::after').maskImage.startsWith('url(')"), true, "Standards uses a themed icon");
      assert.equal(await evaluate("getComputedStyle(document.querySelector('.runing-handle__tips-icon'),'::after').maskImage.startsWith('url(')"), true, "Dismiss uses a themed icon");
      assert.equal(await evaluate("document.querySelector('.standards').getAttribute('aria-label')"), "合格标准");
    }
  }
  assert.equal(await evaluate("themeLosses"), 0, "State transitions never remove/reapply the theme");
  await evaluate("stageObserver.disconnect()");
  for (const viewport of [{ width: 320, height: 480 }, { width: 640, height: 360 }]) {
    await call("Emulation.setDeviceMetricsOverride", { ...viewport, deviceScaleFactor: 1, mobile: true });
    for (const dark of [false, true]) {
      await inject({ ...theme, foreground: dark ? "#ECEEF2" : theme.foreground, dark });
      await evaluate(`document.documentElement.style.fontSize='32px';
        renderStage(3);
        document.querySelector('.runing-handle__item-label').textContent='这是一个很长的学校打卡点名称用于检查大字体下是否完整显示和换行';
        document.querySelector('[data-school-action=STOP]').textContent='确认结束本次跑步';
        document.querySelector('[data-school-action=RESTART]').textContent='继续本次跑步';`);
      await wait(100);
      assert.equal(await evaluate(`(()=>{
        const header=document.querySelector('.runing-state').getBoundingClientRect();
        const panel=document.querySelector('.runing-handle'),box=panel.getBoundingClientRect();
        return header.bottom<=box.top&&box.bottom<=innerHeight-9&&box.left>=0&&box.right<=innerWidth&&
          document.documentElement.scrollWidth<=innerWidth&&panel.scrollHeight>=panel.clientHeight;
      })()`), true, "Large text and a short viewport preserve separate header and scrollable controls");
      await evaluate("document.querySelector('[data-school-action=RESTART]').scrollIntoView({block:'nearest'})");
      assert.equal(await evaluate(controlsFit), true, "Both paused actions remain reachable on a short screen");
      assert.equal(await evaluate(`[...document.querySelectorAll('.runing-handle__btn')].every(button=>{
        const range=document.createRange();range.selectNodeContents(button);const text=range.getBoundingClientRect(),box=button.getBoundingClientRect();
        return text.left>=box.left&&text.right<=box.right&&text.top>=box.top&&text.bottom<=box.bottom&&parseFloat(getComputedStyle(button).fontSize)===32;
      })`), true, "Large button labels wrap inside their own growing controls");
      await capture(`plugin-large-text-${viewport.width}x${viewport.height}-${dark ? "dark" : "light"}`);
      await evaluate(`document.body.insertAdjacentHTML('beforeend','<uni-view class="u-mode-center-box fixture-confirm"><uni-view class="u-model"><uni-view class="modal-container"><uni-view class="modal-content">本次跑步距离过短，请确认是否结束</uni-view><uni-view class="modal-btns"><uni-view class="modal-btn modal-btn--default">确认结束本次跑步</uni-view><uni-view class="modal-btn modal-btn--primary">继续本次跑步</uni-view></uni-view></uni-view></uni-view></uni-view>')`);
      assert.equal(await evaluate(`[...document.querySelectorAll('.fixture-confirm .modal-btn')].every(button=>{
        const range=document.createRange();range.selectNodeContents(button);const text=range.getBoundingClientRect(),box=button.getBoundingClientRect();
        return text.left>=box.left&&text.right<=box.right&&text.top>=box.top&&text.bottom<=box.bottom;
      })`), true, "Large dialog labels wrap without clipping");
      await capture(`plugin-large-dialog-${viewport.width}x${viewport.height}-${dark ? "dark" : "light"}`);
      await evaluate("document.querySelector('.fixture-confirm').remove()");
      await evaluate(`renderStage(2);
        document.querySelector('.runing-handle__btn-label').textContent='长按暂停本次跑步';`);
      await wait(80);
      await evaluate("document.querySelector('.runing-handle__btn-label').scrollIntoView({block:'nearest'})");
      await checkLongPressTarget();
    }
  }
  await evaluate("document.documentElement.style.fontSize='';renderStage(1)");
  await call("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await call("Emulation.setSafeAreaInsetsOverride", { insets: { top: 20, bottom: 34, left: 12, right: 16 } });
  await wait(80);
  assert.equal(await evaluate(`(()=>{
    const header=document.querySelector('.runing-state').getBoundingClientRect();
    const panel=document.querySelector('.runing-handle').getBoundingClientRect();
    return header.top>=20&&panel.bottom<=innerHeight-34&&panel.left>=12&&panel.right<=innerWidth-16;
  })()`), true, "Header and controls respect all four safe area insets");
  await capture("plugin-safe-area");
  await call("Emulation.setSafeAreaInsetsOverride", { insets: { top: 0, bottom: 0, left: 0, right: 0 } });
  await evaluate("document.querySelector('.standards').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}))");
  await until("vm.showPassSetting&&!vm.showTips", "School standards entry works from keyboard without restoring tips");
  await evaluate("vm.btnState='unknown'");
  await until("!document.documentElement.hasAttribute('data-dzhz-run-ui')", "Unknown school stage still falls back");
  assert.equal(await evaluate("document.querySelector('.standards').hasAttribute('data-dzhz-icon')||document.querySelector('.standards').hasAttribute('aria-label')"), false, "Fallback removes only plugin accessibility/icon attributes");
  await call("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });

  await fresh(); await inject(); await active();
  await evaluate(`vm.point={latitude:0,longitude:0};vm.latitude=0;vm.longitude=0;
    vm.realLat=null;vm.realLng=null;document.querySelector('.dzhz-run-locate').click()`);
  await wait(250);
  await evaluate("vm.realLat=34.26;vm.realLng=108.99");
  await until("mapCalls.length===1", "The school's delayed pre-run location completes camera positioning before recorded points exist");
  assert.deepEqual(await evaluate("mapCalls[0]"), [17, [108.99, 34.26]]);
  assert.deepEqual(await evaluate("[vm.point.latitude,vm.point.longitude]"), [0, 0], "Camera positioning does not write school run points");
  assert.equal(await evaluate("vm.isStart"), false, "Reading the pre-run location does not start a run");
  await evaluate(`vm.realLat=' ';vm.realLng=109;vm.point={latitude:34.25,longitude:108.98};
    document.querySelector('.dzhz-run-locate').click()`);
  assert.deepEqual(await evaluate("mapCalls.at(-1)"), [17, [108.98, 34.25]], "An invalid live pair falls back to a complete recorded point");
  await evaluate(`vm.realLat=34.26;vm.realLng=null;vm.point={latitude:null,longitude:null};
    vm.latitude=34.27;vm.longitude=109.01;document.querySelector('.dzhz-run-locate').click()`);
  assert.deepEqual(await evaluate("mapCalls.at(-1)"), [17, [109.01, 34.27]], "Camera coordinates come from one complete pair, with map-center fallback");

  await fresh({ noMap: true }); await inject(); await active();
  await evaluate("document.querySelector('.dzhz-run-locate').click()");
  assert.equal(await evaluate("document.querySelector('.dzhz-run-locate').getAttribute('aria-busy')"), "true");
  await wait(250);
  await evaluate("mapComponent._map={setZoomAndCenter:(...args)=>mapCalls.push(args)}");
  await until("mapCalls.length===1", "A delayed map completes the queued location request");
  assert.deepEqual(await evaluate("mapCalls[0]"), [17, [108.98, 34.25]]);
  assert.equal(await evaluate("document.querySelector('.dzhz-run-locate').disabled"), false);
  await evaluate("vm.point={latitude:null,longitude:null};document.querySelector('.dzhz-run-locate').click()");
  await wait(250);
  await evaluate("vm.point={latitude:34.26,longitude:108.99}");
  await until("mapCalls.length===2", "A delayed location fix completes the request");
  await evaluate("mapComponent._map={setZoom:value=>mapCalls.push(['zoom',value]),setCenter:value=>mapCalls.push(['center',value])};document.querySelector('.dzhz-run-locate').click()");
  assert.deepEqual(await evaluate("mapCalls.slice(-2)"), [["zoom", 17], ["center", [108.99, 34.26]]]);
  await evaluate("mapComponent._map={setZoom:value=>mapCalls.push(['zoom',value])};vm.mapCtx.moveToLocation=value=>mapCalls.push(['move',value.latitude,value.longitude]);document.querySelector('.dzhz-run-locate').click()");
  assert.deepEqual(await evaluate("mapCalls.slice(-2)"), [["zoom", 17], ["move", 34.26, 108.99]]);
  await evaluate("mapComponent._map={setZoomAndCenter:()=>{throw new Error('synthetic SDK failure')}};document.querySelector('.dzhz-run-locate').click()");
  await until("!document.querySelector('.dzhz-run-locate')", "SDK exceptions restore just the school location control");
  assert.equal(await evaluate("document.documentElement.getAttribute('data-dzhz-run-ui')"), "running", "Location failures preserve theme and reminders");
  assert.equal(await evaluate("!!document.querySelector('.dzhz-run-refresh')"), true, "Unrelated idle refresh remains available");
  assert.ok(await evaluate("toasts.some(value=>value.includes('地图暂不可用'))"));
  assert.notEqual(await evaluate("getComputedStyle(document.querySelector('.original-locate')).display"), "none");
  await evaluate("mapComponent._map={setZoomAndCenter:(...args)=>mapCalls.push(args)};document.querySelector('.runing-state').appendChild(document.createTextNode(''))");
  await until("!!document.querySelector('.dzhz-run-locate')", "A replacement compatible map restores the extension location control");
  await evaluate("document.querySelector('.dzhz-run-locate').click()");
  assert.deepEqual(await evaluate("mapCalls.at(-1)"), [17, [108.99, 34.26]], "The recovered control uses the current school coordinates");

  await fresh(); await inject(); await active();
  await evaluate("mapComponent._map={setZoom:()=>{}};document.querySelector('.runing-state').appendChild(document.createElement('p'))");
  await until("!document.querySelector('.dzhz-run-locate')", "A map without centering support preserves original location control");
  assert.equal(await evaluate("document.documentElement.getAttribute('data-dzhz-run-ui')"), "running");
  assert.notEqual(await evaluate("getComputedStyle(document.querySelector('.original-locate')).display"), "none");
  await evaluate("document.querySelector('.original-locate').click()");
  assert.equal(await evaluate("originalClicks"), 1);

  for (const stage of [2, 3]) {
    await fresh(); await inject(); await active();
    await evaluate(`(${renderSchoolStage})(${stage})`);
    await until("!!document.querySelector('.dzhz-run-locate')&&!document.querySelector('.original-locate')", "Running and paused pages have no native bottom location icon");
    assert.equal(await evaluate("getComputedStyle(document.querySelector('.location')).display"), "none");
    await evaluate("mapComponent._map={setZoomAndCenter:()=>{throw new Error('location unavailable')}};document.querySelector('.dzhz-run-locate').click()");
    await until("!document.querySelector('.dzhz-run-locate')&&getComputedStyle(document.querySelector('.location')).display!=='none'", "A failed extension location restores the school floating entry");
    await evaluate("document.querySelector('.location').click()");
    assert.equal(await evaluate("schoolLocateClicks"), 1, "The restored floating entry retains its school click handler");
    assert.equal(await evaluate("vm.isStart&&vm.runTime===2"), true, "Location fallback cannot change the ongoing run");
    assert.equal(await evaluate("document.documentElement.getAttribute('data-dzhz-run-ui')"), "running");
    await evaluate("mapComponent._map={setZoomAndCenter:()=>{}};document.querySelector('.runing-state').appendChild(document.createTextNode(''))");
    await until("!!document.querySelector('.dzhz-run-locate')&&getComputedStyle(document.querySelector('.location')).display==='none'", "A recovered map removes the duplicate native entry again");
  }

  for (const getter of ["undefined", "()=>''", "()=>{throw new Error('style unreadable')}"]) {
    await fresh();
    await evaluate(`mapComponent._map.getMapStyle=${getter}`);
    await inject({ ...theme, dark: true }); await active();
    assert.equal(await evaluate("currentMapStyle"), "amap://styles/custom", "Unknown original map styles must not be overwritten");
    assert.deepEqual(await evaluate("mapStyles"), [], "Missing, empty and throwing style getters cannot guess an original style");
    await evaluate("mapComponent._map.getMapStyle=()=>currentMapStyle;document.querySelector('.runing-state').appendChild(document.createTextNode(''))");
    await until("currentMapStyle==='amap://styles/dark'", "A readable original style allows deferred map theming");
    await evaluate("window.__dzhzRunUi.destroy()");
    assert.equal(await evaluate("currentMapStyle"), "amap://styles/custom", "Deferred theming restores the actual original style");
  }

  await fresh(); await inject(); await active();
  await evaluate("mapComponent._map={setZoom:()=>{}};vm.mapCtx.moveToLocation=options=>{window.lateFailure=options.fail};document.querySelector('.dzhz-run-locate').click();location.hash='/pages/run/rules'");
  await until("!document.documentElement.hasAttribute('data-dzhz-run-ui')", "Leave while the school camera callback is pending");
  await evaluate("location.hash='/pages_run/runing'");
  await active();
  await evaluate("lateFailure()");
  assert.equal(await evaluate("document.documentElement.getAttribute('data-dzhz-run-ui')"), "running", "Late camera failures cannot tear down a later visit");
  assert.deepEqual(await evaluate("toasts"), []);

  await evaluate("mapComponent._map={setZoom:()=>{}};window.locateFailures=[];vm.mapCtx.moveToLocation=options=>locateFailures.push(options.fail);document.querySelector('.dzhz-run-locate').click();document.querySelector('.dzhz-run-locate').click()");
  assert.equal(await evaluate("locateFailures.length"), 2);
  await evaluate("locateFailures[0]()");
  assert.equal(await evaluate("document.documentElement.getAttribute('data-dzhz-run-ui')"), "running", "A stale camera failure cannot tear down a newer request");
  assert.deepEqual(await evaluate("toasts"), []);
  await evaluate("locateFailures[1]()");
  await until("!document.querySelector('.dzhz-run-locate')", "The current camera failure restores just the school location control");
  assert.equal(await evaluate("document.documentElement.getAttribute('data-dzhz-run-ui')"), "running");
  assert.ok(await evaluate("toasts.some(value=>value.includes('定位未完成'))"));

  await fresh(); await inject(); await active();
  await evaluate(`window.pendingMap={setZoom:()=>{}};
    mapComponent._map=pendingMap;vm.mapCtx.moveToLocation=options=>{window.lateFailure=options.fail};
    document.querySelector('.dzhz-run-locate').click();
    delete pendingMap.setZoom;
    document.querySelector('.runing-state').appendChild(document.createElement('p'));`);
  await until("!document.querySelector('.dzhz-run-locate')", "Loss of camera support returns positioning to the school");
  await evaluate(`lateFailure();pendingMap.setZoom=()=>{};
    document.querySelector('.runing-state').appendChild(document.createElement('p'));`);
  await until("!!document.querySelector('.dzhz-run-locate')", "A retired failure cannot blacklist the recovered same map");
  assert.deepEqual(await evaluate("toasts"), [], "School handoff retires outstanding extension callbacks");

  await fresh(); await inject(); await active();
  await evaluate(`mapComponent._map={setZoom:()=>{}};vm.mapCtx.moveToLocation=options=>{window.lateFailure=options.fail};
    document.querySelector('.dzhz-run-locate').click();
    document.querySelector('.runing-handle__btn').className='school-new-structure';`);
  await until("!document.documentElement.hasAttribute('data-dzhz-run-ui')", "Unknown DOM revokes the enhancement while a camera callback is outstanding");
  await evaluate("document.querySelector('.school-new-structure').className='runing-handle__btn'");
  await active();
  await evaluate("lateFailure()");
  await wait(80);
  assert.equal(await evaluate("!!document.querySelector('.dzhz-run-locate')"), true, "An old failure cannot disable positioning after the same DOM, VM and map recover");
  assert.deepEqual(await evaluate("toasts"), []);

  await fresh({ noMap: true }); await inject(); await active();
  await evaluate("document.querySelector('.dzhz-run-locate').click()");
  await until("toasts.length>0", "A missing SDK receives bounded failure feedback", 5000);
  assert.ok(await evaluate("toasts[0].includes('地图尚未就绪')"));
  assert.equal(await evaluate("document.querySelector('.dzhz-run-locate').disabled"), false);

  await fresh();
  await evaluate("localStorage.removeItem('dzhz.sports.run.reminders.v2');localStorage.setItem('dzhz.sports.run.rules-acknowledged.v1','1')");
  await inject(); await active();
  assert.equal(await evaluate("vm.showPassSetting"), true, "Legacy blanket opt-outs do not acknowledge unknown current rules");
  await evaluate("document.querySelector('.modal_green').click()");
  await until("!vm.showPassSetting", "Current rules acknowledged");
  await evaluate("document.querySelector('.runing-modal-pass').remove();store.map.mapInfo.config.term_id=5000");
  await until("vm.showPassSetting", "New-term rules request a modal even when the old modal was unmounted");
  await evaluate("document.body.insertAdjacentHTML('beforeend','<div class=\"runing-modal-pass\"><p>本学期至少 3 公里</p><button class=\"modal_green\">我知道了</button></div>')");
  await wait(80);
  await evaluate("document.querySelector('.modal_green').click()");
  await until("document.documentElement.hasAttribute('data-dzhz-run-rules-acknowledged')", "Portaled school modals remain supported");

  await fresh();
  await evaluate("Storage.prototype.getItem=()=>{throw new Error('synthetic storage unavailable')};Storage.prototype.setItem=()=>{throw new Error('synthetic storage unavailable')};Storage.prototype.removeItem=()=>{throw new Error('synthetic storage unavailable')}");
  await inject(); await active();
  await evaluate("document.querySelector('.modal_green').click()");
  await until("document.documentElement.hasAttribute('data-dzhz-run-rules-acknowledged')", "Unavailable storage still supports current-document acknowledgment");
  await evaluate("document.querySelector('.standards').click()");
  await until("vm.showPassSetting&&!vm.showTips&&!document.documentElement.hasAttribute('data-dzhz-run-rules-acknowledged')", "Unavailable storage does not block restoring only rules");

  await fresh({ home: true, locationFailure: true });
  await evaluate("store.map.mapInfo.config={term_id:5000}");
  await inject();
  await wait(1000);
  await inject({ ...theme, dark: true });
  assert.deepEqual(await evaluate("schoolEntryCalls"), ["location"], "A failed location request is not automatically repeated");
  assert.deepEqual(await evaluate("reLaunchCalls"), []);
  assert.equal(await evaluate("schoolClocks.length"), 0);
  assert.equal(await evaluate("vm.isStart"), false);
  assert.equal(await evaluate("audit.timers.size"), 0);
  assert.equal(await evaluate("document.documentElement.hasAttribute('data-dzhz-run-ui')"), false);
  assert.equal(await evaluate("toasts.length"), 1);

  await fresh({ home: true, navigationFailure: true });
  await evaluate("store.map.mapInfo.config={term_id:5000}");
  await inject();
  await wait(1500);
  assert.equal(await evaluate("reLaunchCalls.length"), 3, "Failed direct navigation has bounded retries");
  assert.equal(await evaluate("audit.timers.size"), 0);

  for (const action of ["exit", "destroy", "hidden", "timeout", "late", "config"]) {
    await fresh({ home: true, locationDeferred: true });
    await evaluate("store.map.mapInfo.config={term_id:5000}");
    await inject();
    await until("schoolEntryCalls.length===1", "Deferred school location starts");
    if (action === "exit") await evaluate("location.hash='/pages/other/index'");
    if (action === "destroy") await evaluate("window.__dzhzRunUi.destroy()");
    if (action === "hidden") await evaluate("testHidden=true;document.dispatchEvent(new Event('visibilitychange'))");
    if (action === "late") await evaluate("testHidden=true;document.dispatchEvent(new Event('visibilitychange'));Object.defineProperty(performance,'now',{value:()=>1000000})");
    if (action === "timeout") await evaluate("Object.defineProperty(performance,'now',{value:()=>1000000});vm.showTips=true");
    if (action === "config") await evaluate("store.map.mapInfo.config={term_id:5001};vm.loading=true");
    await wait(100);
    await evaluate("resolveSchoolLocation(true)");
    await wait(100);
    assert.deepEqual(await evaluate("reLaunchCalls"), [], `Late location cannot navigate after ${action}`);
    if (action === "hidden") {
      assert.equal(await evaluate("audit.timers.size"), 0, "Background initialization leaves no extension timers");
      await evaluate("testHidden=false;document.dispatchEvent(new Event('visibilitychange'))");
      await active();
      assert.deepEqual(await evaluate("schoolEntryCalls"), ["location", "location-ready", "clocks", "navigate"], "Foreground entry reuses the completed school fix");
    }
    if (action === "late") {
      await evaluate("testHidden=false;document.dispatchEvent(new Event('visibilitychange'))");
      await until("toasts.length===1", "A success received after the deadline remains a timeout on resume");
      assert.deepEqual(await evaluate("reLaunchCalls"), []);
      assert.equal(await evaluate("audit.timers.size"), 0);
    }
    if (action === "exit" || action === "destroy") {
      if (action === "exit") await evaluate("location.hash='/pages/run/index'");
      else await inject();
      await until("schoolEntryCalls.filter(item=>item==='location').length===2", "Cancelled entry releases the latch for the next visit");
      await evaluate("resolveSchoolLocation(true)");
      await active();
      assert.equal(await evaluate("reLaunchCalls.length"), 1, "A later visit enters exactly once");
    }
    if (action === "config") {
      await evaluate("vm.loading=false");
      await until("schoolEntryCalls.filter(item=>item==='location').length===2", "New config starts its own initialization");
      await evaluate("resolveSchoolLocation(true)");
      await active();
      assert.equal(await evaluate("schoolClocks.length"), 2);
    }
  }

  for (const running of [true, false]) {
    await fresh({ home: true });
    await evaluate(`vm.isStart=${running};vm.runTime=35;store.map.mapInfo.config={term_id:5000};vm.getLocation=()=>{throw new Error('Unfinished run must not collect entry GPS')}`);
    await inject(); await active();
    assert.deepEqual(await evaluate("schoolEntryCalls"), ["navigate"], "An unfinished run resumes directly without reassigning points");
    assert.deepEqual(await evaluate("[vm.isStart,vm.runTime]"), [running, 35]);
  }

  for (const running of [true, false]) {
    await fresh({ home: true, locationFailure: true });
    await evaluate("store.map.mapInfo.config={term_id:5000}");
    await inject();
    await until("toasts.length===1", "Initial idle-entry location fails");
    await evaluate(`vm.isStart=${running};vm.runTime=35`);
    await active();
    assert.deepEqual(await evaluate("schoolEntryCalls"), ["location", "navigate"], "A settled idle failure cannot veto a confirmed unfinished run");
    assert.equal(await evaluate("schoolClocks.length"), 0);
  }

  await fresh({ home: true, locationDeferred: true });
  await evaluate("store.map.mapInfo.config={term_id:5000}");
  await inject();
  await until("locationCompletions.length===1", "Location is still owned by the school");
  await evaluate("vm.isStart=true;vm.runTime=35");
  await wait(150);
  assert.equal(await evaluate("reLaunchCalls.length"), 0, "Resuming a run still waits for outstanding SDK work to settle");
  await evaluate("locationCompletions[0](false)");
  await active();
  assert.deepEqual(await evaluate("schoolEntryCalls"), ["location", "navigate"]);

  for (const valid of [false, true]) {
    await fresh({ home: true, locationDeferred: true });
    await evaluate("store.map.mapInfo.config={term_id:5000}");
    await inject();
    await until("locationCompletions.length===1", "The entry position can change between promise settlement and navigation");
    await evaluate(`(()=>{
      locationCompletions[0](true);
      queueMicrotask(()=>{
        store.map.mapInfo.latitude=${valid ? 34.3 : 0};
        store.map.mapInfo.longitude=${valid ? 109 : 0};
      });
    })()`);
    if (valid) {
      await active();
      assert.deepEqual(await evaluate("schoolClockFixes"), [[34.3, 109]], "The school consumes its current valid position when assigning points");
    } else {
      await until("toasts.length===1", "Coordinates cleared after settlement preserve the school home page");
      assert.deepEqual(await evaluate("reLaunchCalls"), [], "Navigation revalidates the current coordinate pair");
      assert.equal(await evaluate("audit.timers.size"), 0);
      await evaluate("vm.isStart=true;vm.runTime=35");
      await active();
      assert.equal(await evaluate("reLaunchCalls.length"), 1, "An invalid idle fix does not block a subsequently confirmed unfinished run");
    }
  }

  for (const action of ["config", "exit", "destroy", "timeout"]) {
    await fresh({ home: true, locationDeferred: true });
    await evaluate("store.map.mapInfo.config={term_id:5000,run_zone_id:10}");
    await inject();
    await until("locationCompletions.length===1", "The first school location task starts");
    if (action === "config") await evaluate("store.map.mapInfo.config.run_zone_id=11");
    if (action === "exit") {
      await evaluate("location.hash='/pages/other/index'");
      await wait(100);
      await evaluate("location.hash='/pages/run/index'");
    }
    if (action === "destroy") {
      await evaluate("window.__dzhzRunUi.destroy()");
      await inject();
    }
    if (action === "timeout") {
      await evaluate("Object.defineProperty(performance,'now',{value:()=>1000000});vm.showTips=true");
      await until("toasts.length===1", "Entry location times out");
      await evaluate("window.__dzhzRunUi.destroy()");
      await inject();
    }
    await wait(200);
    assert.equal(await evaluate("locationCompletions.length"), 1, `An outstanding school task blocks overlapping GPS after ${action}`);
    assert.equal(await evaluate("reLaunchCalls.length"), 0);
    await evaluate("locationCompletions[0]({latitude:34.2,longitude:108.9})");
    await until("locationCompletions.length===2", "A fresh visit/config initializes only after the old school write settles");
    assert.equal(await evaluate("reLaunchCalls.length"), 0, "Old coordinates cannot trigger navigation for the new visit");
    await evaluate("locationCompletions[1]({latitude:34.3,longitude:109})");
    await active();
    assert.deepEqual(await evaluate("[store.map.mapInfo.latitude,store.map.mapInfo.longitude]"), [34.3, 109]);
    assert.equal(await evaluate("reLaunchCalls.length"), 1);
  }

  await fresh({ home: true, locationDeferred: true });
  await evaluate("store.map.mapInfo.config={term_id:5000,run_zone_id:10}");
  await inject();
  await until("locationCompletions.length===1", "A value snapshot is captured before GPS");
  await evaluate("locationCompletions[0](true);store.map.mapInfo.config.term_id=5001");
  await until("locationCompletions.length===2", "An in-place config change during completion requires fresh initialization");
  assert.equal(await evaluate("reLaunchCalls.length"), 0);
  await evaluate("locationCompletions[1](true)");
  await active();

  for (const resumeRun of [false, true]) {
    await fresh({ home: true, locationDeferred: true });
    await evaluate("store.map.mapInfo.config={term_id:5000,run_zone_id:10}");
    await inject();
    await until("locationCompletions.length===1", "Configuration changes begin with an owned location task");
    for (let index = 0; index < 4; index++) {
      await evaluate(`store.map.mapInfo.config.run_zone_id++;locationCompletions[${index}](true)`);
      await until(`locationCompletions.length===${index + 2}`, "Discarded initialization does not consume the navigation budget");
      assert.equal(await evaluate("reLaunchCalls.length"), 0);
    }
    if (resumeRun) await evaluate("vm.isStart=false;vm.runTime=35");
    await evaluate("locationCompletions[4](true)");
    await active();
    assert.equal(await evaluate("reLaunchCalls.length"), 1, "Stable configuration still permits its first navigation after repeated invalidation");
    assert.equal(await evaluate("schoolClocks.length"), resumeRun ? 0 : 2);
  }

  await fresh({ home: true, navigationDeferred: true });
  await evaluate("store.map.mapInfo.config={term_id:5000}");
  await inject();
  await until("reLaunchCalls.length===1", "The first direct navigation is issued");
  await evaluate("testHidden=true;document.dispatchEvent(new Event('visibilitychange'));resolveSchoolNavigation(false)");
  await wait(100);
  assert.equal(await evaluate("audit.timers.size"), 0, "A background navigation failure only releases its attempt");
  await evaluate("testHidden=false;document.dispatchEvent(new Event('visibilitychange'))");
  await until("reLaunchCalls.length===2", "Foreground resume retries a failed background navigation");
  await evaluate("navigationFailures[0]()");
  await inject({ ...theme, dark: true });
  assert.equal(await evaluate("reLaunchCalls.length"), 2, "An old navigation failure cannot release a newer attempt");
  await evaluate("resolveSchoolNavigation(true)");
  await active();

  for (const action of ["exit", "destroy"]) {
    await fresh({ home: true, navigationDeferred: true });
    await evaluate("store.map.mapInfo.config={term_id:5000}");
    await inject();
    await until("reLaunchCalls.length===1", "Navigation remains pending before cancellation");
    if (action === "exit") await evaluate("location.hash='/pages/other/index'");
    else await evaluate("window.__dzhzRunUi.destroy()");
    await wait(100);
    await evaluate("navigationFailures[0]()");
    if (action === "exit") await evaluate("location.hash='/pages/run/index'");
    else await inject();
    await until("reLaunchCalls.length===2", "Cancelled navigation releases its latch even after teardown");
    await evaluate("navigationFailures[0]()");
    await inject({ ...theme, dark: true });
    assert.equal(await evaluate("reLaunchCalls.length"), 2, "An abandoned navigation cannot release its replacement");
    await evaluate("resolveSchoolNavigation(true)");
    await active();
    await evaluate("document.body.insertAdjacentHTML('beforeend','<button class=\"run__start-btn\">学校首页</button>');location.hash='/pages/run/index'");
    await wait(200);
    assert.equal(await evaluate("reLaunchCalls.length"), 2, "Successful navigation retains the one-shot latch on return home");
  }

  for (const action of ["exit", "destroy", "config"]) {
    for (const success of [false, true]) {
      await fresh({ home: true, navigationDeferred: true });
      await evaluate("store.map.mapInfo.config={term_id:5000,run_zone_id:10}");
      await inject();
      await until("navigationCompletions.length===1", "The SDK accepts a deferred navigation");
      if (action === "exit") {
        await evaluate("location.hash='/pages/other/index'");
        await wait(100);
        await evaluate("location.hash='/pages/run/index'");
      }
      if (action === "destroy") {
        await evaluate("window.__dzhzRunUi.destroy()");
        await inject();
      }
      if (action === "config") await evaluate("store.map.mapInfo.config.run_zone_id=11");
      await inject({ ...theme, dark: true });
      await wait(200);
      assert.equal(await evaluate("reLaunchCalls.length"), 1, `Pending SDK navigation retains ownership after ${action}`);
      assert.equal(await evaluate("locationCompletions.length"), 1, "No replacement initialization overlaps the accepted navigation");
      await evaluate(`navigationCompletions[0](${success})`);
      if (success) {
        await active();
        assert.equal(await evaluate("reLaunchCalls.length"), 1, "Late SDK success completes its single accepted navigation");
      } else {
        await until("navigationCompletions.length===2", "A confirmed SDK failure permits a new attempt");
        await evaluate("navigationFailures[0]()");
        await inject();
        assert.equal(await evaluate("reLaunchCalls.length"), 2, "An old failure cannot release its replacement's ownership");
        await evaluate("navigationCompletions[1](true)");
        await active();
      }
    }
  }

  for (const unknownState of ["undefined", "null", "'false'"]) {
    await fresh({ home: true });
    await evaluate(`vm.isStart=${unknownState};store.map.mapInfo.config={term_id:5000}`);
    await inject();
    await wait(200);
    assert.deepEqual(await evaluate("[schoolEntryCalls,reLaunchCalls]"), [[], []], "Unknown running state preserves the school home page");
    await evaluate("vm.isStart=false");
    await active();
    assert.equal(await evaluate("reLaunchCalls.length"), 1, "Confirmed idle state can initialize and enter normally");
  }

  await fresh();
  await evaluate(`const row=document.querySelector('.runing-handle__btns');
    row.insertBefore(document.querySelector('.original-refresh'),row.firstChild);`);
  await inject(); await active();
  await evaluate("document.querySelector('.dzhz-run-refresh').click()");
  assert.deepEqual(await evaluate("[schoolRefreshClicks,originalClicks]"), [1, 1], "Swapped icons still dispatch only the named school refresh action");
  await evaluate("vm.handleReloadClocks=null;document.querySelector('.dzhz-run-refresh').click()");
  await until("!document.querySelector('.dzhz-run-refresh,.dzhz-run-locate')", "An unknown refresh handler restores both school side controls");
  assert.equal(await evaluate(`[...document.querySelectorAll('.runing-handle__btns-icon')].every(el=>getComputedStyle(el).display!=='none')`), true);
  assert.equal(await evaluate("schoolRefreshClicks"), 1, "A stale custom refresh cannot invoke an unknown handler");

  await fresh(); await inject(); await active();
  await evaluate(`window.previousMap=mapComponent._map;
    window.optionOriginal={draggable:false,disableDoubleClickZoom:false,gestureHandling:'cooperative'};
    window.optionCurrent={...optionOriginal};
    mapComponent._map={get:key=>optionCurrent[key],setOptions:value=>Object.assign(optionCurrent,value),setZoomAndCenter:()=>{}};
    document.querySelector('.runing-state').appendChild(document.createTextNode(''));`);
  await until("optionCurrent.gestureHandling==='greedy'", "Maps with readable options can opt into plugin gestures");
  assert.deepEqual(await evaluate("currentMapStatus"), await evaluate("originalMapStatus"), "Replacing a map restores the previous instance's gestures");
  assert.equal(await evaluate("currentMapStyle"), "amap://styles/custom", "Replacing a map without style support restores the previous style");
  await evaluate("location.hash='/pages/run/rules'");
  await until("!document.documentElement.hasAttribute('data-dzhz-run-ui')", "Leaving a map with setOptions restores options");
  assert.deepEqual(await evaluate("optionCurrent"), await evaluate("optionOriginal"));

  await fresh();
  await evaluate("window.unsafeWrites=0;mapComponent._map={setStatus:()=>unsafeWrites++,setZoomAndCenter:()=>{}}");
  await inject(); await active();
  assert.equal(await evaluate("unsafeWrites"), 0, "Gesture setters without readable original state must not be changed");
  await evaluate("window.__dzhzRunUi.destroy()");
  assert.equal(await evaluate("unsafeWrites"), 0);

  await fresh();
  await evaluate(`window.partialStatus={...originalMapStatus};window.partialWrites=0;window.compensated=false;
    mapComponent._map={getStatus:()=>({...partialStatus}),setZoomAndCenter:()=>{},
      setStatus:value=>{
        Object.assign(partialStatus,value);
        if(++partialWrites===1)throw new Error('partial SDK write');
        if(partialWrites===2)compensated=JSON.stringify(partialStatus)===JSON.stringify(originalMapStatus);
      }};
  `);
  await inject(); await active();
  await until("compensated&&partialWrites>=3&&partialStatus.dragEnable", "A partial write is compensated and the recovered same map can apply gestures again");

  for (const failRead of [false, true]) {
    await fresh();
    await evaluate(`window.optionCurrent={draggable:false,disableDoubleClickZoom:false,gestureHandling:'cooperative'};
      window.rejectOptions=true;window.optionWrites=0;
      mapComponent._map={setZoomAndCenter:()=>{},
        get:key=>{if(${failRead}&&rejectOptions)throw new Error('options unavailable');return optionCurrent[key]},
        setOptions:value=>{
          optionWrites++;Object.assign(optionCurrent,value);
          if(!${failRead}&&rejectOptions&&optionWrites===1)throw new Error('initial options failure');
        }};`);
    await inject(); await active();
    await evaluate("rejectOptions=false;document.querySelector('.runing-state').appendChild(document.createElement('p'))");
    await until("optionCurrent.gestureHandling==='greedy'", "The same map retries after either a read or compensated options write failure");
  }

  await fresh();
  await evaluate(`window.partialStatus={...originalMapStatus};window.gestureReady=false;window.partialWrites=0;window.compensated=false;
    mapComponent._map={getStatus:()=>({...partialStatus}),setZoomAndCenter:()=>{},
      setStatus:value=>{
        partialWrites++;
        if(!gestureReady){if(partialWrites===1)partialStatus.dragEnable=value.dragEnable;throw new Error('SDK unavailable')}
        Object.assign(partialStatus,value);
        if(partialStatus.dragEnable===originalMapStatus.dragEnable)compensated=true;
      }};`);
  await inject(); await active();
  await evaluate("gestureReady=true;document.querySelector('.runing-state').appendChild(document.createElement('p'))");
  await until("compensated&&partialStatus.dragEnable&&partialStatus.touchZoom", "The same map first finishes failed compensation, then applies a fresh gesture snapshot");

  await fresh();
  await evaluate(`window.partialStatus={...originalMapStatus};window.rejectRestore=true;window.replacementWrites=0;window.replacementStatus={...originalMapStatus};window.initialWrite=true;
    mapComponent._map={getStatus:()=>({...partialStatus}),setZoomAndCenter:()=>{},
      setStatus:value=>{if(initialWrite){Object.assign(partialStatus,value);initialWrite=false}throw new Error('partial write and compensation failure')}};
    window.failedMap=mapComponent._map;`);
  await inject(); await active();
  await evaluate(`failedMap.setStatus=value=>{
      if(rejectRestore)throw new Error('restore unavailable');
      Object.assign(partialStatus,value);
    };
    mapComponent._map={getStatus:()=>({...replacementStatus}),setZoomAndCenter:()=>{},setStatus:value=>{Object.assign(replacementStatus,value);replacementWrites++}};
    document.querySelector('.runing-state').appendChild(document.createElement('p'));`);
  await until("replacementWrites===1&&replacementStatus.dragEnable&&replacementStatus.touchZoom", "A healthy replacement enables dragging and touch zoom while an old snapshot is pending");
  assert.equal(await evaluate("partialStatus.dragEnable"), true, "The old map keeps its own unrestored snapshot");
  await evaluate("rejectRestore=false;document.querySelector('.runing-state').appendChild(document.createElement('p'))");
  await until("JSON.stringify(partialStatus)===JSON.stringify(originalMapStatus)", "A later refresh independently restores the old map");
  assert.equal(await evaluate("replacementWrites"), 1, "Recovering the old map does not reconfigure the active replacement");
  assert.deepEqual(await evaluate("partialStatus"), await evaluate("originalMapStatus"), "A failed compensation keeps the actual original gesture settings");

  await fresh();
  await evaluate("originalMapStatus.dragEnable=true;currentMapStatus.dragEnable=true");
  await inject(); await active();
  await evaluate("currentMapStatus.dragEnable=false;currentMapStatus.rotateEnable=true;location.hash='/pages/run/rules'");
  await until("!document.documentElement.hasAttribute('data-dzhz-run-ui')", "School gesture changes remain after teardown");
  assert.equal(await evaluate("currentMapStatus.dragEnable"), false, "Teardown cannot write a gesture value the plugin never changed");
  assert.equal(await evaluate("currentMapStatus.rotateEnable"), true, "A school overwrite relinquishes ownership of that gesture");
  assert.equal(await evaluate("currentMapStatus.touchZoom"), false, "Gesture values still owned by the plugin are restored");

  await fresh();
  await evaluate(`window.optionCurrent={draggable:false,disableDoubleClickZoom:false,gestureHandling:'cooperative'};
    mapComponent._map={setZoomAndCenter:()=>{},get:key=>optionCurrent[key],setOptions:value=>Object.assign(optionCurrent,value)};`);
  await inject(); await active();
  await evaluate("optionCurrent.gestureHandling='none';window.__dzhzRunUi.destroy()");
  assert.equal(await evaluate("optionCurrent.gestureHandling"), "none", "Teardown preserves the school's newer nonboolean gesture option");
  assert.equal(await evaluate("optionCurrent.disableDoubleClickZoom"), false, "Other owned options still return to their originals");

  await fresh();
  await evaluate(`window.optionCurrent={draggable:false,disableDoubleClickZoom:false,gestureHandling:'cooperative'};
    window.rejectOptionsRestore=false;window.optionRestoreAttempts=0;window.replacementWrites=0;window.replacementStatus={...originalMapStatus};
    window.optionMap={setZoomAndCenter:()=>{},get:key=>optionCurrent[key],setOptions:value=>{
      optionRestoreAttempts++;
      if(rejectOptionsRestore)throw new Error('restore unavailable');
      Object.assign(optionCurrent,value);
    }};
    mapComponent._map=optionMap;`);
  await inject(); await active();
  await evaluate(`rejectOptionsRestore=true;optionRestoreAttempts=0;
    mapComponent._map={setZoomAndCenter:()=>{},getStatus:()=>({...replacementStatus}),setStatus:value=>{Object.assign(replacementStatus,value);replacementWrites++}};
    document.querySelector('.runing-state').appendChild(document.createElement('p'));`);
  await until("optionRestoreAttempts>0&&replacementWrites===1&&replacementStatus.dragEnable&&replacementStatus.touchZoom", "An old options snapshot does not block real gesture configuration on the replacement map");
  await evaluate(`optionCurrent.gestureHandling='none';rejectOptionsRestore=false;
    document.querySelector('.runing-state').appendChild(document.createElement('p'));`);
  await until("!optionCurrent.draggable&&!optionCurrent.disableDoubleClickZoom", "Pending restoration can complete independently of the replacement map");
  assert.deepEqual(await evaluate("optionCurrent"), { draggable: false, disableDoubleClickZoom: false, gestureHandling: "none" }, "A delayed gesture restore preserves school changes made while restoration was failing");

  await fresh();
  await evaluate(`window.optionCurrent={draggable:false,disableDoubleClickZoom:false,gestureHandling:'cooperative'};
    window.partialRestore=false;window.optionRestoreAttempts=0;window.restoreBatches=[];
    window.optionMap={setZoomAndCenter:()=>{},get:key=>optionCurrent[key],setOptions:value=>{
      if(partialRestore){
        optionRestoreAttempts++;restoreBatches.push({...value});
        if(Object.hasOwn(value,'draggable'))optionCurrent.draggable=value.draggable;
        throw new Error('only dragging restored');
      }
      Object.assign(optionCurrent,value);
    }};
    mapComponent._map=optionMap;`);
  await inject(); await active();
  await evaluate(`partialRestore=true;
    mapComponent._map={setZoomAndCenter:()=>{}};
    document.querySelector('.runing-state').appendChild(document.createElement('p'));`);
  await until("optionRestoreAttempts>0&&!optionCurrent.draggable", "A throwing restore can complete just one gesture option");
  await evaluate(`optionCurrent.draggable=true;partialRestore=false;
    optionMap.setOptions=value=>{restoreBatches.push({...value});Object.assign(optionCurrent,value)};
    document.querySelector('.runing-state').appendChild(document.createElement('p'));`);
  await until("optionCurrent.gestureHandling==='cooperative'&&!optionCurrent.disableDoubleClickZoom", "Only unfinished options are retried after partial restoration");
  assert.equal(await evaluate("optionCurrent.draggable"), true, "A restored option is released before a later school write reuses its plugin value");
  assert.equal(await evaluate("Object.hasOwn(restoreBatches.at(-1),'draggable')"), false, "Retry batches cannot reclaim already restored options");

  await fresh();
  await evaluate(`window.optionCurrent={draggable:false,disableDoubleClickZoom:false,gestureHandling:'cooperative'};
    window.restoringOptions=false;window.optionsReadable=true;window.successfulRestores=0;
    window.optionMap={setZoomAndCenter:()=>{},get:key=>{
      if(!optionsReadable)throw new Error('read unavailable after successful restore');
      return optionCurrent[key];
    },setOptions:value=>{
      Object.assign(optionCurrent,value);
      if(restoringOptions){successfulRestores++;optionsReadable=false}
    }};
    mapComponent._map=optionMap;`);
  await inject(); await active();
  await evaluate(`restoringOptions=true;mapComponent._map={setZoomAndCenter:()=>{}};
    document.querySelector('.runing-state').appendChild(document.createElement('p'));`);
  await until("successfulRestores===1&&!optionCurrent.draggable", "Successful restoration can be followed by an unavailable getter");
  await evaluate(`optionCurrent.draggable=true;optionsReadable=true;window.afterRestoreStatus={...originalMapStatus};
    mapComponent._map={setZoomAndCenter:()=>{},getStatus:()=>({...afterRestoreStatus}),
      setStatus:value=>Object.assign(afterRestoreStatus,value)};
    document.querySelector('.runing-state').appendChild(document.createElement('p'));`);
  await until("afterRestoreStatus.dragEnable&&afterRestoreStatus.touchZoom", "The next map refresh completes after the school updates a restored option");
  assert.equal(await evaluate("optionCurrent.draggable"), true, "A successful setter releases ownership without requiring a later readable getter");
  assert.equal(await evaluate("successfulRestores"), 1, "Successful restoration is never retried after school settings change");

  await fresh(); await inject({ ...theme, dark: true }); await active();
  await evaluate(`window.rejectStyleRestore=true;window.replacementStyles=[];window.replacementStyle='replacement-original';window.oldStyleMap=mapComponent._map;
    oldStyleMap.setMapStyle=value=>{if(rejectStyleRestore)throw new Error('restore unavailable');currentMapStyle=value};
    mapComponent._map={setZoomAndCenter:()=>{},getMapStyle:()=>replacementStyle,setMapStyle:value=>{replacementStyle=value;replacementStyles.push(value)}};
    document.querySelector('.runing-state').appendChild(document.createElement('p'));`);
  await until("replacementStyle==='amap://styles/dark'", "A healthy replacement can theme independently of the old map");
  assert.equal(await evaluate("currentMapStyle"), "amap://styles/dark", "The old map retains its unrestored style snapshot");
  await evaluate("rejectStyleRestore=false;document.querySelector('.runing-state').appendChild(document.createElement('p'))");
  await until("currentMapStyle==='amap://styles/custom'", "A later refresh independently retries the original map style restoration");
  assert.equal(await evaluate("replacementStyles.length"), 1);
  assert.equal(await evaluate("currentMapStyle"), "amap://styles/custom");

  await fresh(); await inject({ ...theme, dark: true }); await active();
  await evaluate(`window.oldMap=mapComponent._map;window.oldRestoreWrites=0;window.replacementStyles=[];window.replacementStyle='replacement-original';
    oldMap.setMapStyle=()=>{oldRestoreWrites++;throw new Error('restore failed')};
    mapComponent._map={setZoomAndCenter:()=>{},getMapStyle:()=>replacementStyle,setMapStyle:value=>{replacementStyle=value;replacementStyles.push(value)}};
    document.querySelector('.runing-state').appendChild(document.createElement('p'));`);
  await until("oldRestoreWrites>0", "Original style restoration is pending");
  const oldStyleWrites = await evaluate("oldRestoreWrites");
  await evaluate("currentMapStyle='school-new-style';document.querySelector('.runing-state').appendChild(document.createElement('p'))");
  await wait(80);
  assert.equal(await evaluate("replacementStyles.length"), 1, "Releasing an old snapshot does not overwrite the healthy replacement's style");
  assert.equal(await evaluate("oldRestoreWrites"), oldStyleWrites, "A delayed restore cannot overwrite a newer school style");
  assert.equal(await evaluate("currentMapStyle"), "school-new-style");

  await fresh(); await inject({ ...theme, dark: true }); await active();
  await evaluate("currentMapStyle='school-new-style';document.querySelector('.runing-state').appendChild(document.createElement('p'))");
  await until("currentMapStyle==='amap://styles/dark'", "Active theming remembers the school's latest underlying style");
  await evaluate("window.__dzhzRunUi.destroy()");
  assert.equal(await evaluate("currentMapStyle"), "school-new-style", "Teardown restores the latest school style rather than the stale first snapshot");

  for (const [initialDark, changedBeforeThrow] of [[false, false], [false, true], [true, false], [true, true]]) {
    await fresh(); await inject({ ...theme, dark: initialDark }); await active();
    await evaluate(`mapComponent._map.setMapStyle=value=>{
      if(value===${JSON.stringify(initialDark ? "amap://styles/normal" : "amap://styles/dark")}){
        if(${changedBeforeThrow})currentMapStyle=value;
        throw new Error('theme change failed');
      }
      currentMapStyle=value;
    };`);
    await inject({ ...theme, dark: !initialDark });
    await evaluate("document.querySelector('.runing-state').appendChild(document.createElement('p'))");
    await wait(80);
    await evaluate("window.__dzhzRunUi.destroy()");
    assert.equal(await evaluate("currentMapStyle"), "amap://styles/custom", "Failed theme switches preserve the school original whether the setter wrote before throwing or not");
  }

  for (const observedAfterFailure of ["unreadable", "unexpected"]) {
    await fresh(); await inject({ ...theme, dark: true }); await active();
    await evaluate(`window.styleReady=false;
      mapComponent._map.getMapStyle=()=>{
        if(!styleReady&&${JSON.stringify(observedAfterFailure)}==='unreadable')throw new Error('style unreadable');
        return currentMapStyle;
      };
      mapComponent._map.setMapStyle=value=>{
        if(!styleReady){
          currentMapStyle=${JSON.stringify(observedAfterFailure)}==='unexpected'?'sdk-intermediate-style':value;
          throw new Error('style status uncertain');
        }
        currentMapStyle=value;
      };`);
    // Let the setter start while its getter is readable, then lose certainty after the write.
    if (observedAfterFailure === "unreadable") {
      await evaluate(`mapComponent._map.getMapStyle=()=>currentMapStyle;
        mapComponent._map.setMapStyle=value=>{
          currentMapStyle=value;
          if(!styleReady){mapComponent._map.getMapStyle=()=>{throw new Error('style unreadable')};throw new Error('write failed')}
        };`);
    }
    await inject(theme);
    await evaluate("document.querySelector('.runing-state').appendChild(document.createElement('p'))");
    await wait(80);
    await evaluate("styleReady=true;currentMapStyle='amap://styles/normal';mapComponent._map.getMapStyle=()=>currentMapStyle;window.__dzhzRunUi.destroy()");
    assert.equal(await evaluate("currentMapStyle"), "amap://styles/custom", "An uncertain style write cannot become the school's original on later refresh");
  }

  await fresh(); await inject({ ...theme, dark: true }); await active();
  await evaluate(`window.rejectFinalRestore=true;window.restoredBeforeReapply=false;window.oldPlugin=window.__dzhzRunUi;
    mapComponent._map.setStatus=value=>{
      if(rejectFinalRestore)throw new Error('final gesture restore failed');
      Object.assign(currentMapStatus,value);
      if(currentMapStatus.dragEnable===originalMapStatus.dragEnable)restoredBeforeReapply=true;
    };
    mapComponent._map.setMapStyle=value=>{
      if(rejectFinalRestore)throw new Error('final style restore failed');
      currentMapStyle=value;
    };
    oldPlugin.destroy();`);
  assert.equal(await evaluate("!!window.__dzhzRunUi"), false);
  assert.equal(await evaluate("window.__dzhzRunUiRecovery?.gestures.length===1&&window.__dzhzRunUiRecovery?.styles.length===1"), true, "Terminal teardown retains failed snapshots for the next instance");
  assert.equal(await evaluate("audit.timers.size+schoolWatchers.size"), 0, "Disabled plugins leave no recovery polling or watchers");
  await evaluate(`const savedRecovery=window.__dzhzRunUiRecovery;
    window.__dzhzRunUiRecovery={version:1,gestures:savedRecovery.gestures[0],style:savedRecovery.styles[0]};
    rejectFinalRestore=false;`);
  await inject({ ...theme, dark: true }); await active();
  assert.equal(await evaluate("restoredBeforeReapply&&!window.__dzhzRunUiRecovery"), true, "Re-enabling consumes and restores pending gestures before capturing new originals");
  await evaluate("oldPlugin.destroy()");
  assert.equal(await evaluate("!!window.__dzhzRunUi&&document.documentElement.getAttribute('data-dzhz-run-ui')==='running'"), true, "Repeated teardown of the old instance cannot disable its replacement");
  await evaluate("window.__dzhzRunUi.destroy()");
  assert.deepEqual(await evaluate("currentMapStatus"), await evaluate("originalMapStatus"), "Re-enabling cannot rebase the original gestures onto leftover plugin values");
  assert.equal(await evaluate("currentMapStyle"), "amap://styles/custom", "Re-enabling retains the actual school style across a failed terminal restore");
  assert.equal(await evaluate("!!window.__dzhzRunUiRecovery"), false, "Successful restoration releases all retained snapshots");

  await fresh();
  await evaluate(`window.recoveryMaps=['old-a','old-b','healthy'].map(name=>{
      const original={...originalMapStatus,dragEnable:name==='old-b',rotateEnable:name!=='old-b'};
      const record={readable:true,original,status:{...original},originalStyle:name+'-original',style:name+'-original'};
      record.map={setZoomAndCenter:()=>{},
        getStatus:()=>{if(!record.readable)throw new Error('retired map unreadable');return {...record.status}},
        setStatus:value=>Object.assign(record.status,value),
        getMapStyle:()=>{if(!record.readable)throw new Error('retired map unreadable');return record.style},
        setMapStyle:value=>{record.style=value}};
      return record;
    });mapComponent._map=recoveryMaps[0].map;`);
  await inject({ ...theme, dark: true }); await active();
  await evaluate("recoveryMaps[0].readable=false;mapComponent._map=recoveryMaps[1].map;document.querySelector('.runing-state').appendChild(document.createElement('p'))");
  await until("recoveryMaps[1].status.dragEnable&&recoveryMaps[1].status.touchZoom&&recoveryMaps[1].style==='amap://styles/dark'", "A second map can take over while the first map is unreadable");
  await evaluate("recoveryMaps[1].readable=false;mapComponent._map=recoveryMaps[2].map;document.querySelector('.runing-state').appendChild(document.createElement('p'))");
  await until("recoveryMaps[2].status.dragEnable&&recoveryMaps[2].style==='amap://styles/dark'", "Two unreadable retired maps cannot block a healthy replacement");
  await evaluate("window.__dzhzRunUi.destroy()");
  assert.deepEqual(await evaluate("recoveryMaps[2].status"), await evaluate("recoveryMaps[2].original"), "Teardown restores healthy maps even while retired map recovery fails");
  assert.equal(await evaluate("recoveryMaps[2].style"), "healthy-original");
  assert.equal(await evaluate(`['gestures','styles'].every(kind=>{
    const snapshots=window.__dzhzRunUiRecovery[kind];
    return snapshots.length===2&&recoveryMaps.slice(0,2).every(record=>snapshots.some(saved=>saved.map===record.map));
  })`), true, "Both retired map identities survive v2 handoff");
  await inject({ ...theme, dark: true }); await active();
  await until("recoveryMaps[2].status.dragEnable&&recoveryMaps[2].style==='amap://styles/dark'", "Re-enabling does not let retired snapshots block the current healthy map");
  await evaluate("recoveryMaps[0].readable=true;document.querySelector('.runing-state').appendChild(document.createElement('p'))");
  await until("!recoveryMaps[0].status.dragEnable&&recoveryMaps[0].style==='old-a-original'", "The first retired map restores its own originals");
  await evaluate("window.__dzhzRunUi.destroy()");
  assert.equal(await evaluate(`['gestures','styles'].every(kind=>{
    const snapshots=window.__dzhzRunUiRecovery[kind];
    return snapshots.length===1&&snapshots[0].map===recoveryMaps[1].map;
  })`), true, "Only the second still-unreadable map remains after partial recovery");
  await inject({ ...theme, dark: true }); await active();
  await evaluate("recoveryMaps[1].readable=true;document.querySelector('.runing-state').appendChild(document.createElement('p'))");
  await until("JSON.stringify(recoveryMaps[1].status)===JSON.stringify(recoveryMaps[1].original)&&recoveryMaps[1].style==='old-b-original'", "The second retired record also survives handoff and restores independently");
  assert.deepEqual(await evaluate("recoveryMaps[0].status"), await evaluate("recoveryMaps[0].original"));
  assert.deepEqual(await evaluate("recoveryMaps[1].status"), await evaluate("recoveryMaps[1].original"));
  await evaluate("window.__dzhzRunUi.destroy()");
  assert.equal(await evaluate("!!window.__dzhzRunUiRecovery"), false, "All recovered per-map snapshots are released");
  assert.deepEqual(await evaluate("recoveryMaps[2].status"), await evaluate("recoveryMaps[2].original"));
  assert.equal(await evaluate("recoveryMaps[2].style"), "healthy-original");

  await fresh(); await inject({ ...theme, dark: true }); await active();
  await evaluate(`window.retiredMap=mapComponent._map;
    retiredMap.setMapStyle=value=>{currentMapStyle='sdk-intermediate-style';throw new Error('ambiguous write')};`);
  await inject(theme);
  await evaluate(`currentMapStyle='school-later-style';window.healthyStyle='healthy-original';window.healthyStatus={...originalMapStatus};
    mapComponent._map={setZoomAndCenter:()=>{},getStatus:()=>({...healthyStatus}),setStatus:value=>Object.assign(healthyStatus,value),
      getMapStyle:()=>healthyStyle,setMapStyle:value=>{healthyStyle=value}};
    document.querySelector('.runing-state').appendChild(document.createElement('p'));`);
  await until("healthyStatus.dragEnable&&healthyStyle==='amap://styles/normal'", "An ambiguous retired style cannot block a healthy map's independent snapshot");
  assert.equal(await evaluate("currentMapStyle"), "school-later-style", "Retired recovery cannot overwrite a school style with uncertain ownership");
  await evaluate("window.__dzhzRunUi.destroy()");
  assert.equal(await evaluate("healthyStyle"), "healthy-original");
  assert.equal(await evaluate("window.__dzhzRunUiRecovery.styles.length"), 1, "Only the unresolved retired style remains after healthy map teardown");
  assert.equal(await evaluate("window.__dzhzRunUiRecovery.styles[0].map===retiredMap"), true, "The retained style snapshot belongs to the retired map");

  await fresh(); await inject(); await active();
  await evaluate("vm.point={latitude:999,longitude:108.98};document.querySelector('.dzhz-run-locate').click()");
  await until("toasts.length>0", "Invalid coordinates receive bounded failure feedback", 5000);
  assert.ok(await evaluate("toasts[0].includes('有效位置')"));
  assert.equal(await evaluate("mapCalls.length"), 0);
  assert.equal(await evaluate("document.querySelector('.dzhz-run-locate').disabled"), false);
  await evaluate("window.__dzhzRunUi.destroy()");
  assert.equal(await evaluate("document.querySelectorAll('#dzhz-run-theme,.dzhz-run-control').length"), 0);
  assert.equal(await evaluate("mapComponent._map.getMapStyle()"), "amap://styles/custom", "Disabling the extension restores the school map style");
  assert.equal(await evaluate("schoolWatchers.size"), 0);
  assert.equal(await evaluate("audit.timers.size"), 0);
  await fresh();
  assert.equal(await evaluate("!!document.querySelector('#dzhz-run-theme,.dzhz-run-control')"), false, "Disabled extension never changes the page");
  assert.notEqual(await evaluate("getComputedStyle(document.querySelector('.runing-modal-pass')).display"), "none");
  console.log("PASS: school run states and dialogs, both themes at 320/390/768px, large text/short screens/safe areas; China-time hints, isolated location fallback, map restoration, lifecycle and reminders.");
  closingBrowser = true;
  await call("Browser.close");
} finally {
  socket?.close();
  if (!await stopBrowser(browser, { graceful: closingBrowser })) {
    browser.stderr?.destroy();
    browser.unref();
    throw new Error(`Browser did not exit; retained its isolated profile: ${profile}`);
  }
  assert.equal(path.dirname(path.resolve(profile)), path.resolve(os.tmpdir()), "Only remove the isolated browser profile");
  await fs.promises.rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}
