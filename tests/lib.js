// Helpers for the tests: starts Chromium with the extension on the fake
// Instagram page and reads what is going on.
//
// Set EXT=/some/other/folder to run the same tests against another version, and
// PIECES=4 to run them with videos that load in pieces, 4 seconds ahead.

const { chromium } = require("playwright");
const { execFileSync, spawn } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");

const EXT = path.resolve(process.env.EXT || path.join(__dirname, ".."));
const PAGE = path.join(__dirname, "fake-instagram.html");
const MEDIA = path.join(os.tmpdir(), "reel-controls-test-media-3");

// Short videos with a running picture counter. Different frame rates on
// purpose: Instagram has them all.
const CLIPS = {
  "a.mp4": { fps: 30, seconds: 20 },
  "b.mp4": { fps: 24, seconds: 15 },
  "c.mp4": { fps: 60, seconds: 12 },
  "d.mp4": { fps: 25, seconds: 10 },
  "e.mp4": { fps: 30, seconds: 8 },
  "silent.mp4": { fps: 30, seconds: 9, silent: true },
  // Some pictures are missing, so the one before them lasts twice as long.
  "gaps.mp4": { fps: 30, seconds: 9, silent: true, filter: "select='mod(n,5)-3'" },
  "long.mp4": { fps: 1, seconds: 4500, silent: true, source: "color=c=navy" },
};

async function makeMedia() {
  fs.mkdirSync(MEDIA, { recursive: true });
  await Promise.all(
    Object.entries(CLIPS).map(([name, { fps, seconds, silent, filter, source = "testsrc2" }]) => {
      const file = path.join(MEDIA, name);
      if (fs.existsSync(file)) return null;
      const unfinished = `${file}.${process.pid}.mp4`; // two test runs may start together
      const sound = silent ? [] : ["-f", "lavfi", "-i", `sine=frequency=330:duration=${seconds}`];
      const args = ["-loglevel", "error", "-y", "-f", "lavfi", "-i", `${source}${source.includes("=") ? ":" : "="}size=360x640:rate=${fps}:duration=${seconds}`, ...sound,
        ...(filter ? ["-vf", filter, "-fps_mode", "vfr"] : []),
        "-c:v", "libx264", "-preset", "veryfast", "-g", String(fps), "-pix_fmt", "yuv420p", ...(silent ? [] : ["-c:a", "aac", "-shortest"]),
        "-movflags", "+faststart", unfinished];
      return new Promise((resolve, reject) => {
        spawn("ffmpeg", args, { stdio: "inherit" }).on("exit", (code) => {
          if (code) return reject(new Error("ffmpeg failed"));
          fs.renameSync(unfinished, file);
          resolve();
        });
      });
    })
  );
  await makePieces();
}

// The same clips cut into pieces, sound and pictures apart, like Instagram
// sends its longer videos.
async function makePieces() {
  const run = (args) => new Promise((resolve, reject) => {
    spawn("ffmpeg", ["-loglevel", "error", "-y", ...args], { stdio: "inherit" }).on("exit", (code) => (code ? reject(new Error("ffmpeg failed")) : resolve()));
  });
  await Promise.all(["a", "b", "c", "d", "e"].map(async (name) => {
    const { fps } = CLIPS[`${name}.mp4`];
    const from = ["-i", path.join(MEDIA, `${name}.mp4`)];
    for (const [file, args] of [
      [`${name}.v.mp4`, ["-an", "-c:v", "libx264", "-preset", "veryfast", "-bf", "0", "-g", String(fps), "-sc_threshold", "0", "-movflags", "+frag_keyframe+empty_moov+default_base_moof"]],
      [`${name}.a.mp4`, ["-vn", "-c:a", "copy", "-movflags", "+empty_moov+default_base_moof", "-frag_duration", "1000000"]],
    ]) {
      const done = path.join(MEDIA, file);
      if (fs.existsSync(done)) continue;
      const unfinished = `${done}.${process.pid}.mp4`;
      await run([...from, ...args, unfinished]);
      fs.renameSync(unfinished, done);
    }
  }));
}

async function sendVideo(route, delay = 0) {
  if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
  const name = path.basename(new URL(route.request().url()).pathname);
  const body = fs.readFileSync(path.join(MEDIA, name));
  const headers = { "Content-Type": "video/mp4", "Accept-Ranges": "bytes", "Access-Control-Allow-Origin": "https://www.instagram.com" };
  const range = /bytes=(\d+)-(\d*)/.exec(route.request().headers().range || "");
  if (!range) return route.fulfill({ status: 200, headers, body });
  const from = Number(range[1]);
  const to = range[2] ? Number(range[2]) : body.length - 1;
  headers["Content-Range"] = `bytes ${from}-${to}/${body.length}`;
  return route.fulfill({ status: 206, headers, body: body.subarray(from, to + 1) });
}

// Playwright's own evaluate counts as a click for Chrome, which switches off
// the rule that a page can't make sound before the first click. This one doesn't.
const quietly = (cdp) => async (fn, arg) => {
  const expression = `(${fn})(${JSON.stringify(arg)})`;
  const { result, exceptionDetails } = await cdp.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true, userGesture: false });
  if (exceptionDetails) throw new Error((exceptionDetails.exception && exceptionDetails.exception.description) || exceptionDetails.text);
  return result.value;
};

// The same button in version 2 and in the old version 1.
const PARTS = {
  play: [".bar .play", ".rc-play"],
  back: [".bar .back, .bar .skip:not(.next)", ".rc-back"],
  next: [".bar .next", ".rc-fwd"],
  frameNext: [".bar .frame:nth-child(5)", ".rc-frame-fwd"],
  time: [".bar .time", ".rc-time"],
  sound: [".bar .sound", ".rc-mute"],
  speed: [".bar .speed", ".rc-speed"],
  shot: [".bar .shot", ".rc-shot"],
  pip: [".bar .pip", ".rc-pip"],
  full: [".bar .full", ".rc-fs"],
  menu: [".bar .menu", ".rc-menu"],
  track: [".bar .track", ".rc-rail"],
  volume: [".bar .volume .vrail", ".rc-vol"],
};

class Session {
  static async open(options = {}) {
    const s = new Session();
    s.dir = fs.mkdtempSync(path.join(os.tmpdir(), "reel-controls-test-"));
    s.problems = [];
    s.ctx = await chromium.launchPersistentContext(s.dir, {
      channel: "chromium",
      headless: true,
      acceptDownloads: true,
      viewport: options.viewport || { width: 1440, height: 820 },
      hasTouch: !!options.touch,
      ignoreDefaultArgs: options.scrollbars ? ["--hide-scrollbars"] : [],
      args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`],
    });
    const html = fs.readFileSync(PAGE, "utf8");
    await s.ctx.route("https://www.instagram.com/**", (route) =>
      /\/media\//.test(route.request().url()) ? sendVideo(route) : route.fulfill({ contentType: "text/html", body: html })
    );
    await s.ctx.route("https://scontent.cdninstagram.com/**", (route) => sendVideo(route, options.delay));
    s.sw = s.ctx.serviceWorkers()[0] || (await s.ctx.waitForEvent("serviceworker"));
    if (options.settings) await s.sw.evaluate((x) => chrome.storage.sync.set(x), options.settings);
    if (options.memory) await s.sw.evaluate((x) => chrome.storage.local.set(x), options.memory);
    s.page = s.ctx.pages()[0] || (await s.ctx.newPage());
    await s.page.bringToFront(); // or Chrome refuses full screen
    s.page.on("pageerror", (e) => s.problems.push(e.message));
    s.page.on("console", (m) => m.type() === "error" && !/Failed to load resource/.test(m.text()) && s.problems.push(m.text()));
    if (options.untouched) s.page.evaluate = quietly(await s.ctx.newCDPSession(s.page));
    if (options.before) await s.page.addInitScript(options.before);
    await s.goto(options.path || "/reels/");
    return s;
  }

  async goto(where) {
    if (process.env.PIECES && !/[?&](pieces|remote)\b/.test(where)) where += `${where.includes("?") ? "&" : "?"}pieces=${process.env.PIECES}`;
    await this.page.goto("https://www.instagram.com" + where);
    const playing = () => this.page.evaluate(() => [...document.querySelectorAll("video")].some((v) => !v.paused && v.readyState > 2));
    if (!(await this.until(playing, 20000))) throw new Error("no video is playing");
    await this.sleep(250);
  }

  async close() {
    await this.ctx.close();
    fs.rmSync(this.dir, { recursive: true, force: true });
  }

  sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  /** Waits until fn() gives something true, and returns it. */
  async until(fn, ms = 3000) {
    const end = Date.now() + ms;
    for (;;) {
      const result = await fn();
      if (result || Date.now() > end) return result;
      await this.sleep(40);
    }
  }

  /** The video that fills most of the window, plus what Instagram thinks of it. */
  video() {
    return this.page.evaluate(() => {
      const seen = (v) => {
        const r = v.getBoundingClientRect();
        const left = Math.max(0, r.left), right = Math.min(innerWidth, r.right), top = Math.max(0, r.top), bottom = Math.min(innerHeight, r.bottom);
        if (right <= left || bottom <= top) return 0;
        // Slides of a carousel lie next to each other, but only one can be seen.
        const hidden = !document.elementsFromPoint((left + right) / 2, (top + bottom) / 2).includes(v);
        return (right - left) * (bottom - top) * (hidden ? 0.01 : 1);
      };
      const all = [...document.querySelectorAll("video")];
      const v = [...all].sort((a, b) => seen(b) - seen(a))[0];
      const r = v.getBoundingClientRect();
      const p = [...fake.site.players].find((x) => x.video === v);
      const icon = p && p.speaker && p.speaker.querySelector("svg");
      return {
        index: all.indexOf(v), paused: v.paused, sound: !v.muted && v.volume > 0, muted: v.muted, volume: Math.round(v.volume * 100) / 100,
        rate: v.playbackRate, time: v.currentTime, seeking: v.seeking, duration: v.duration, x: r.x, y: r.y, w: r.width, h: r.height,
        icon: icon && icon.getAttribute("aria-label"), site: fake.site.audio, siteVolume: Math.round(fake.site.volume * 100) / 100,
        saved: localStorage.getItem("ig_volume_settings"), counts: JSON.parse(JSON.stringify(fake.counts)),
      };
    });
  }

  isFull() {
    return this.page.evaluate(() => !!document.fullscreenElement);
  }

  /** What our bar looks like right now. */
  bar() {
    return this.page.evaluate(() => {
      const box = (el) => { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, right: r.right, bottom: r.bottom }; };
      const hosts = document.querySelectorAll("[data-reel-controls]");
      const old = document.querySelector("#rc-root .rc-bar");
      if (!hosts.length) return old ? { count: 1, mode: old.classList.contains("rc-visible") ? "bar" : "none", ...box(old) } : { count: 0, mode: "none" };
      const $ = (s) => hosts[0].shadowRoot.querySelector(s);
      const stage = $(".stage");
      const on = (name) => stage.classList.contains(name);
      return {
        count: hosts.length, mode: stage.hidden ? "none" : on("bar-on") ? "bar" : on("line-on") ? "line" : "none",
        time: $(".time").textContent, speed: $(".speed").textContent, sound: $(".sound").getAttribute("aria-label"), play: $(".play").getAttribute("aria-label"),
        toast: $(".toast").classList.contains("on") ? $(".toast").textContent : "", volumeOpen: !$(".volume").hidden, menuOpen: !$(".menu").hidden,
        level: Number((/scaleY\(([\d.]+)/.exec($(".vfill").style.transform) || [])[1]), stage: box(stage), ...box($(".bar")),
      };
    });
  }

  part(name) {
    return this.page.locator(PARTS[name].join(", ")).first();
  }

  async box(name) {
    const b = await this.page.evaluate(([ours, old]) => {
      const host = document.querySelector("[data-reel-controls]");
      const el = host ? host.shadowRoot.querySelector(ours) : document.querySelector(old);
      const r = el.getBoundingClientRect();
      return { x: r.x, y: r.y, width: r.width, height: r.height };
    }, PARTS[name]);
    return { ...b, cx: b.x + b.width / 2, cy: b.y + b.height / 2 };
  }

  /** Moves the mouse onto the video, so the bar opens. */
  async hover(part = 0.4) {
    const v = await this.video();
    await this.page.mouse.move(v.x + v.w * 0.5, v.y + v.h * part - 9);
    await this.page.mouse.move(v.x + v.w * 0.5, v.y + v.h * part);
    await this.until(async () => (await this.bar()).mode === "bar", 1500);
    await this.sleep(180);
    return v;
  }

  /** Clicks a button on the bar the way a person does. */
  async click(name) {
    if ((await this.bar()).mode !== "bar") await this.hover();
    const b = await this.box(name);
    await this.page.mouse.move(b.cx, b.cy, { steps: 3 });
    await this.sleep(60);
    await this.page.mouse.down();
    await this.sleep(40);
    await this.page.mouse.up();
    await this.sleep(120);
  }

  /**
   * Presses several keys while the page is busy, like on a slow computer. They
   * all arrive together, before the page can react to the first one.
   */
  async pressTogether(...keys) {
    const cdp = await this.ctx.newCDPSession(this.page);
    const busy = this.page.evaluate(() => {
      const end = performance.now() + 200;
      while (performance.now() < end);
    });
    await this.sleep(60);
    const sent = [];
    for (const name of keys) {
      const shift = name.startsWith("Shift+");
      const key = name.replace("Shift+", "");
      const text = key.length === 1 && !shift ? key : undefined;
      const code = key.length === 1 ? `Key${key.toUpperCase()}` : key;
      for (const type of ["keyDown", "keyUp"]) {
        sent.push(cdp.send("Input.dispatchKeyEvent", { type, key, code, modifiers: shift ? 8 : 0, text: type === "keyDown" ? text : undefined }));
      }
    }
    await Promise.all([busy, ...sent]);
    await cdp.detach();
  }

  /** Scrolls to the next reel with the wheel, with the mouse beside the video. */
  async nextReel(step = 1) {
    const { index } = await this.video();
    await this.page.mouse.move(20, 400);
    await this.page.mouse.wheel(0, 600 * step);
    await this.until(async () => (await this.video()).index === index + step);
    await this.until(async () => !(await this.video()).paused);
    await this.sleep(250);
  }

  /** The extension's own diary, read the way the popup reads it. */
  async report() {
    return this.sw.evaluate(async () => {
      const tabs = await chrome.tabs.query({ url: "https://www.instagram.com/*" });
      return chrome.tabs.sendMessage(tabs[0].id, "report");
    });
  }
}

// The same "random" numbers every time for the same seed.
function dice(seed) {
  let a = seed * 2654435761;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

module.exports = { Session, makeMedia, dice, CLIPS, EXT, chromium, execFileSync };
