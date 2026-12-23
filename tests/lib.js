// Helpers for the tests: starts Chromium with the extension on the fake
// Instagram page and reads what is going on.
//
// Set EXT=/some/other/folder to run the same tests against another version.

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
  "long.mp4": { fps: 1, seconds: 4500, silent: true, source: "color=c=navy" },
};

async function makeMedia() {
  fs.mkdirSync(MEDIA, { recursive: true });
  await Promise.all(
    Object.entries(CLIPS).map(([name, { fps, seconds, silent, source = "testsrc2" }]) => {
      const file = path.join(MEDIA, name);
      if (fs.existsSync(file)) return null;
      const sound = silent ? [] : ["-f", "lavfi", "-i", `sine=frequency=330:duration=${seconds}`];
      const args = ["-loglevel", "error", "-y", "-f", "lavfi", "-i", `${source}${source.includes("=") ? ":" : "="}size=360x640:rate=${fps}:duration=${seconds}`, ...sound,
        "-c:v", "libx264", "-preset", "veryfast", "-g", String(fps), "-pix_fmt", "yuv420p", ...(silent ? [] : ["-c:a", "aac", "-shortest"]),
        "-movflags", "+faststart", `${file}.part.mp4`];
      return new Promise((resolve, reject) => {
        spawn("ffmpeg", args, { stdio: "inherit" }).on("exit", (code) => {
          if (code) return reject(new Error("ffmpeg failed"));
          fs.renameSync(`${file}.part.mp4`, file);
          resolve();
        });
      });
    })
  );
}

function sendVideo(route) {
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
      args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`],
    });
    const html = fs.readFileSync(PAGE, "utf8");
    await s.ctx.route("https://www.instagram.com/**", (route) =>
      /\/media\//.test(route.request().url()) ? sendVideo(route) : route.fulfill({ contentType: "text/html", body: html })
    );
    await s.ctx.route("https://scontent.cdninstagram.com/**", sendVideo);
    s.sw = s.ctx.serviceWorkers()[0] || (await s.ctx.waitForEvent("serviceworker"));
    if (options.settings) await s.sw.evaluate((x) => chrome.storage.sync.set(x), options.settings);
    if (options.memory) await s.sw.evaluate((x) => chrome.storage.local.set(x), options.memory);
    s.page = s.ctx.pages()[0] || (await s.ctx.newPage());
    await s.page.bringToFront(); // or Chrome refuses full screen
    s.page.on("pageerror", (e) => s.problems.push(e.message));
    s.page.on("console", (m) => m.type() === "error" && !/Failed to load resource/.test(m.text()) && s.problems.push(m.text()));
    if (options.before) await s.page.addInitScript(options.before);
    await s.goto(options.path || "/reels/");
    return s;
  }

  async goto(where) {
    await this.page.goto("https://www.instagram.com" + where);
    await this.page.waitForFunction(() => [...document.querySelectorAll("video")].some((v) => !v.paused && v.readyState > 2));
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
        rate: v.playbackRate, time: v.currentTime, duration: v.duration, x: r.x, y: r.y, w: r.width, h: r.height,
        icon: icon && icon.getAttribute("aria-label"), site: fake.site.audio, siteVolume: Math.round(fake.site.volume * 100) / 100,
        saved: localStorage.getItem("ig_volume_settings"), counts: JSON.parse(JSON.stringify(fake.counts)),
      };
    });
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
    const b = await this.part(name).boundingBox();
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

module.exports = { Session, makeMedia, CLIPS, EXT, chromium, execFileSync };
