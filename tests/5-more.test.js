// Speed, full screen, pictures, settings, updates.

const fs = require("fs");

test("speed survives loading, scrolling and loops", { path: "/reels/?slow=1&media=e.mp4,b.mp4,c.mp4" }, async (s, check) => {
  await s.click("speed");
  check("menu opens", (await s.bar()).menuOpen);
  const option = await s.page.locator('.menu button[data-speed="2"]').boundingBox();
  await s.page.mouse.click(option.x + 10, option.y + 10);
  await s.sleep(100);
  check("menu closes", !(await s.bar()).menuOpen);
  check("2x", (await s.video()).rate === 2 && (await s.bar()).speed === "2x", await s.bar());
  await s.page.keyboard.press("5"); // the fake page now "loads" and sets 0x, then 1x
  await s.sleep(60);
  check("(it really loads)", (await s.video()).rate === 0, (await s.video()).rate);
  await s.sleep(350);
  check("still 2x after loading", (await s.video()).rate === 2, (await s.video()).rate);
  await s.sleep(2300);
  let v = await s.video();
  check("still 2x after the loop", v.rate === 2 && v.time < 3, [v.rate, v.time]);
  await s.nextReel();
  await s.sleep(200);
  check("2x on the next reel", (await s.video()).rate === 2, (await s.video()).rate);
  await s.sleep(400);
  const saved = await s.sw.evaluate(() => chrome.storage.local.get("speed"));
  check("saved for the next visit", saved.speed === 2, saved);
  await s.goto("/reels/");
  check("and used there", (await s.video()).rate === 2, (await s.video()).rate);
});

test("press and hold for 2x still works, and your speed comes back", {}, async (s, check) => {
  await s.page.keyboard.press("]");
  await s.sleep(100);
  const v = await s.video();
  await s.page.mouse.move(v.x + v.w / 2, v.y + 200);
  await s.page.mouse.down();
  await s.sleep(750);
  check("2x while holding", (await s.video()).rate === 2, (await s.video()).rate);
  await s.page.mouse.up();
  await s.sleep(200);
  check("1.25x again afterwards", (await s.video()).rate === 1.25, (await s.video()).rate);
});

test("speed for one reel only", { settings: { rememberSpeed: false } }, async (s, check) => {
  await s.page.keyboard.press("]");
  await s.page.keyboard.press("]");
  await s.sleep(100);
  check("1.5x here", (await s.video()).rate === 1.5);
  await s.nextReel();
  check("normal on the next", (await s.video()).rate === 1, (await s.video()).rate);
  await s.nextReel(-1);
  check("1.5x when you go back", (await s.video()).rate === 1.5, (await s.video()).rate);
});

// There is a limit to how often we correct Instagram, so the two can't fight
// forever. After a very bad moment your choice must still win in the end.
test("a stuttering connection", { noReport: true }, async (s, check) => {
  await s.page.keyboard.press("m");
  await s.sleep(400);
  await s.page.keyboard.press("Shift+ArrowDown");
  await s.page.keyboard.press("]");
  await s.sleep(400);
  const many = (code) => s.page.evaluate(async (js) => {
    const { video } = [...fake.site.players][0];
    const step = new Function("video", "i", js);
    for (let i = 0; i < 120; i++) {
      step(video, i);
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  }, code);
  await many("video.playbackRate = i % 2");
  check("your speed comes back", await s.until(async () => (await s.video()).rate === 1.25, 4000), await s.video());
  await many("video.volume = i % 2 ? 1 : 0.5");
  check("your volume comes back", await s.until(async () => (await s.video()).volume === 0.95, 4000), await s.video());
  const limits = (await s.report()).match(/gave up on (speed|volume)/g) || [];
  check("both were really over the limit", new Set(limits).size === 2, limits.length);
});

test("touch screen", { touch: true }, async (s, check) => {
  const tap = async (x, y) => {
    await s.page.touchscreen.tap(x, y);
    await s.sleep(350);
  };
  const tapOn = async (name) => {
    const b = await s.box(name);
    await tap(b.cx, b.cy);
  };
  const v = await s.video();
  // Where the play button will be. The bar must not catch the tap that opens it.
  await tap(v.x + 30, v.y + v.h - 30);
  check("a tap still reaches Instagram and opens the bar", (await s.video()).paused && (await s.bar()).mode === "bar", await s.bar());
  await tapOn("play");
  check("play", !(await s.video()).paused);
  const t = await s.box("track");
  await tap(t.x + t.width * 0.7, t.cy);
  const { time, duration } = await s.video();
  check("seek bar", Math.abs(time / duration - 0.7) < 0.12, [time, duration]);
  await tapOn("sound");
  check("sound on", (await s.video()).sound && (await s.bar()).volumeOpen, await s.bar());
  const r = await s.box("volume");
  await tap(r.cx, r.y + r.height * 0.6);
  check("the slider stays long enough to tap it", Math.abs((await s.video()).volume - 0.4) < 0.03, (await s.video()).volume);
  check("the bar leaves by itself", await s.until(async () => (await s.bar()).mode === "line", 5500), await s.bar());
});

test("switching 'keep my speed' while a video plays", { noReport: true }, async (s, check) => {
  await s.page.keyboard.press("]");
  await s.page.keyboard.press("]");
  await s.nextReel(); // this one only follows
  const agree = async (rate) => {
    await s.hover();
    await s.sleep(100);
    const seen = [(await s.video()).rate, (await s.bar()).speed];
    return [seen[0] === rate && seen[1] === `${rate}x`, seen];
  };
  await s.sw.evaluate(() => chrome.storage.sync.set({ rememberSpeed: false }));
  await s.sleep(250);
  check("off: this reel keeps its 1.5x", ...(await agree(1.5)));
  await s.nextReel();
  check("the next one is normal", ...(await agree(1)));
  await s.page.keyboard.press("]");
  await s.sw.evaluate(() => chrome.storage.sync.set({ rememberSpeed: true }));
  await s.sleep(250);
  check("on: your newest speed counts", ...(await agree(1.25)));
  await s.nextReel();
  check("also for the next reel", ...(await agree(1.25)));

  await s.page.keyboard.press("k"); // paused, and it only followed the speed
  await s.sw.evaluate(() => chrome.storage.sync.set({ rememberSpeed: false }));
  await s.sleep(250);
  check("off while paused: this reel keeps its speed too", ...(await agree(1.25)));
  await s.sw.evaluate(() => chrome.storage.sync.set({ rememberSpeed: true, enabled: false }));
  await s.sleep(250);
  await s.sw.evaluate(() => chrome.storage.sync.set({ showRemaining: true }));
  await s.sleep(250);
  check("switched off, no setting touches the speed", (await s.video()).rate === 1, (await s.video()).rate);
});

test("full screen shows the whole video and keeps the bar", {}, async (s, check) => {
  const before = await s.video();
  await s.click("full");
  await s.sleep(500);
  let v = await s.video();
  const look = await s.page.evaluate(() => {
    const x = document.querySelector("video[data-reel-controls-full]");
    return { full: !!document.fullscreenElement, fit: x && getComputedStyle(x).objectFit, w: innerWidth, h: innerHeight };
  });
  check("full screen", look.full && v.w === look.w && v.h === look.h, [look, v]);
  check("the picture is not cropped", look.fit === "contain", look.fit);
  check("still playing", !v.paused);
  let b = await s.bar();
  check("bar at the bottom", b.mode === "bar" && b.bottom > look.h - 30, b);
  await s.click("next");
  check("its buttons work", (await s.video()).time > 5, (await s.video()).time);
  await s.page.mouse.click(400, 300);
  await s.sleep(450);
  check("a click pauses", (await s.video()).paused);
  await s.page.mouse.click(400, 300);
  await s.sleep(450);
  check("a click plays", !(await s.video()).paused);
  await s.page.mouse.wheel(0, 600);
  await s.page.keyboard.press("End");
  await s.sleep(500);
  check("the wheel doesn't leave this reel", (await s.video()).index === 0, (await s.video()).index);
  await s.page.keyboard.press("ArrowDown");
  await s.sleep(100);
  check("the down arrow is volume here", (await s.video()).index === 0 && (await s.bar()).toast !== "", (await s.bar()).toast);
  await s.sleep(2900);
  check("the bar and the mouse pointer hide", (await s.bar()).mode === "none" && (await s.page.evaluate(() => getComputedStyle(document.querySelector("video[data-reel-controls-full]")).cursor)) === "none", (await s.bar()).mode);
  await s.page.mouse.move(500, 320);
  await s.sleep(250);
  check("and come back", (await s.bar()).mode === "bar");
  await s.page.keyboard.press("f");
  await s.sleep(500);
  v = await s.video();
  check("F leaves", !(await s.page.evaluate(() => !!document.fullscreenElement)) && v.x === before.x && v.y === before.y && v.w === before.w, v);
  check("nothing left behind", !(await s.page.evaluate(() => document.querySelector("[data-reel-controls-full], video[popover]"))));
  await s.page.keyboard.press("f");
  await s.sleep(700);
  await s.page.mouse.dblclick(400, 300);
  await s.sleep(500);
  v = await s.video();
  check("a double click leaves too", !(await s.page.evaluate(() => !!document.fullscreenElement)) && !v.paused, v);
  await s.page.keyboard.press("ArrowDown");
  await s.until(async () => (await s.video()).index === 1);
  check("Instagram goes on normally", (await s.video()).index === 1);
});

test("full screen from a comment box: the keys belong to the video", {}, async (s, check) => {
  await s.page.click(".comment");
  await s.page.keyboard.type("nice");
  await s.click("full");
  await s.sleep(400);
  await s.page.keyboard.press("Space");
  await s.sleep(150);
  check("Space pauses", (await s.isFull()) && (await s.video()).paused);
  await s.page.keyboard.press("m");
  await s.page.keyboard.press("5");
  await s.sleep(200);
  const v = await s.video();
  check("M and 5 work", !v.muted && Math.abs(v.time - 10) < 0.2, [v.muted, v.time]);
  await s.page.keyboard.press("f");
  await s.sleep(400);
  check("F leaves", !(await s.isFull()));
  check("nothing was typed", (await s.page.inputValue(".comment")) === "nice", await s.page.inputValue(".comment"));
});

test("full screen ends when the video disappears", { path: "/stories/someone/123/" }, async (s, check) => {
  await s.hover();
  await s.page.keyboard.press("m");
  await s.page.keyboard.press("f");
  await s.sleep(3200);
  check("full screen, without the bar", (await s.isFull()) && (await s.bar()).mode === "none");
  await s.page.evaluate(() => { window.first = document.querySelector("video"); fake.goTo("/stories/photo/124/"); });
  await s.sleep(1300);
  check("the next story is a photo: back to the page", !(await s.isFull()));
  for (const key of ["Space", "k", "m"]) await s.page.keyboard.press(key);
  await s.sleep(300);
  check("and the video that is gone stays quiet", await s.page.evaluate(() => first.paused));
});

test("full screen: impatient clicks and key presses", {}, async (s, check) => {
  const state = () => s.page.evaluate(() => ({ full: !!document.fullscreenElement, lifted: !!document.querySelector("video[data-reel-controls-full]") }));
  await s.hover();
  await s.pressTogether("f", "f");
  await s.sleep(900);
  let now = await state();
  check("F twice at once: the page and the video agree", now.full === now.lifted, now);
  if (now.full) await s.page.keyboard.press("f");
  await s.sleep(400);
  await s.hover();
  const b = await s.box("full");
  await s.page.mouse.move(b.cx, b.cy, { steps: 3 });
  await s.page.mouse.click(b.cx, b.cy, { clickCount: 2, delay: 30 });
  await s.sleep(700);
  now = await state();
  check("a double click on the button is full screen, and plays on", now.full && now.lifted && !(await s.video()).paused, [now, (await s.video()).paused]);
  await s.page.mouse.click(400, 300);
  await s.sleep(300);
  check("a click after that pauses", (await s.video()).paused);
});

test("full screen hides the scrollbar of the page", { path: "/", scrollbars: true }, async (s, check) => {
  const bar = () => s.page.evaluate(() => innerWidth - document.documentElement.clientWidth);
  const before = await bar();
  check("there is one", before > 5, before);
  await s.click("full");
  await s.sleep(400);
  check("not in full screen", (await s.isFull()) && (await bar()) === 0, await bar());
  await s.page.keyboard.press("f");
  await s.sleep(400);
  check("back afterwards", (await bar()) === before, await bar());
});

const pngSize = (file) => { const b = fs.readFileSync(file); return b.subarray(1, 4).toString() === "PNG" ? `${b.readUInt32BE(16)}x${b.readUInt32BE(20)}` : "no PNG"; };
for (const [what, where] of [["a normal video", "/reels/Dabc123/"], ["a video straight from Instagram's servers", "/reels/Dabc123/?remote=1"]]) {
  test(`save a picture of ${what}`, { path: where }, async (s, check) => {
    await s.page.keyboard.press("5");
    await s.sleep(200);
    const [file] = await Promise.all([s.page.waitForEvent("download", { timeout: 8000 }), s.click("shot")]);
    check("file name", /^instagram-\w+-0m1\ds\.png$/.test(file.suggestedFilename()), file.suggestedFilename());
    check("full size", pngSize(await file.path()) === "360x640", pngSize(await file.path()));
    await s.until(async () => (await s.bar()).toast === "Picture saved");
    check("says so", (await s.bar()).toast === "Picture saved", (await s.bar()).toast);
    check("the video didn't stop", !(await s.video()).paused);
  });
}

test("on a slow connection the picture is still the one you saw", { path: "/reels/Dabc123/?remote=1", delay: 500 }, async (s, check) => {
  await s.sleep(600);
  const { time } = await s.video();
  const [file] = await Promise.all([s.page.waitForEvent("download", { timeout: 15000 }), s.page.keyboard.press("s")]);
  const png = fs.readFileSync(await file.path()).toString("base64");
  const ready = (await s.video()).time;
  // Compares it with the same video at different moments.
  const best = await s.page.evaluate(async ([data, from, to]) => {
    const pixels = (source) => { const c = document.createElement("canvas"); c.width = 90; c.height = 160; const x = c.getContext("2d"); x.drawImage(source, 0, 0, 90, 160); return x.getImageData(0, 0, 90, 160).data; };
    const image = new Image();
    image.src = "data:image/png;base64," + data;
    await image.decode();
    const saved = pixels(image);
    const video = document.createElement("video");
    video.muted = true;
    video.src = URL.createObjectURL(await (await fetch("/media/a.mp4")).blob());
    await new Promise((resolve) => (video.onloadeddata = resolve));
    let best = { off: Infinity };
    for (let t = from; t < to; t += 1 / 30) {
      video.currentTime = t;
      await new Promise((resolve) => (video.onseeked = resolve));
      const now = pixels(video);
      let off = 0;
      for (let i = 0; i < now.length; i++) off += Math.abs(now[i] - saved[i]);
      if (off < best.off) best = { off, t };
    }
    return best;
  }, [png, Math.max(0, time - 0.3), ready + 0.2]);
  check("loading took a while", ready - time > 0.6, ready - time);
  check("the right moment", Math.abs(best.t - time) < 0.15, [best.t, time, ready]);
});

test("settings change open tabs right away", {}, async (s, check) => {
  await s.hover();
  await s.sw.evaluate(() => chrome.storage.sync.set({ skipSeconds: 10, showRemaining: true }));
  await s.sleep(250);
  const from = (await s.video()).time;
  check("remaining time", (await s.bar()).time.startsWith("-"), (await s.bar()).time);
  await s.click("next");
  const v = await s.video();
  check("10 seconds", v.time - from > 9.9 && v.time - from < 11.5, v.time - from);
  await s.page.keyboard.press("]");
  await s.sleep(100);
  check("1.25x", (await s.video()).rate === 1.25);
  await s.sw.evaluate(() => chrome.storage.sync.set({ enabled: false }));
  await s.sleep(300);
  check("switched off: no bar", (await s.bar()).count === 0);
  check("switched off: normal speed", (await s.video()).rate === 1, (await s.video()).rate);
  await s.page.keyboard.press("k");
  check("switched off: no keys", !(await s.video()).paused);
  await s.sw.evaluate(() => chrome.storage.sync.set({ enabled: true }));
  await s.sleep(300);
  await s.page.mouse.move(700, 300);
  await s.hover();
  check("on again", (await s.bar()).mode === "bar" && (await s.bar()).count === 1);
  await s.page.keyboard.press("k");
  await s.sleep(100);
  check("one key press, one action", (await s.video()).paused);
});

test("broken stored settings don't break anything", { settings: { showMode: 7, skipSeconds: "many", enabled: "yes" }, memory: { speed: 99, volume: -3, soundOn: "x" } }, async (s, check) => {
  await s.hover();
  check("bar", (await s.bar()).mode === "bar");
  const { time, rate } = await s.video();
  check("normal speed", rate === 1, rate);
  await s.click("next");
  const d = (await s.video()).time - time;
  check("5 seconds", d > 4.9 && d < 6.5, d);
});

// Opened as a tab, the popup would look at itself, so point it at Instagram.
async function openPopup(s, errors = []) {
  const popup = await s.ctx.newPage();
  popup.on("pageerror", (e) => errors.push(e.message));
  await popup.addInitScript(() => {
    const query = chrome.tabs.query.bind(chrome.tabs);
    chrome.tabs.query = () => query({ url: "https://www.instagram.com/*" });
    navigator.clipboard.writeText = async (text) => { window.copied = text; };
    window.close = () => {};
  });
  await popup.goto(`chrome-extension://${s.sw.url().split("/")[2]}/popup/popup.html`);
  await s.sleep(300);
  return popup;
}

test("popup", { noReport: true }, async (s, check) => {
  const errors = [];
  const popup = await openPopup(s, errors);
  check("on, hover, 5 s", await popup.evaluate(() => document.querySelector("#enabled").checked && document.querySelector('[value="hover"]').checked && document.querySelector('[name=skipSeconds][value="5"]').checked));
  check("no refresh hint when it works", await popup.evaluate(() => document.querySelector("#notice").hidden));
  await popup.click('.seg span:text("10 s")');
  await popup.click('.seg span:text("Always visible")');
  await popup.click("#rememberSpeed");
  await s.sleep(200);
  let saved = await s.sw.evaluate(() => chrome.storage.sync.get(null));
  check("choices are saved", saved.skipSeconds === 10 && saved.showMode === "always" && saved.rememberSpeed === false, saved);
  await popup.click("#report");
  const text = (await popup.evaluate(() => window.copied)) || "";
  check("report", /Reel Controls 2\.\d/.test(text) && /Settings: /.test(text), text.slice(0, 80));
  check("no names, links or codes in it", !/user_name|Code\d|https?:\/\/www/.test(text), text.match(/.*(user_name|Code\d|https?:\/\/www).*/));
  await popup.click("#reset");
  await s.sleep(200);
  saved = await s.sw.evaluate(() => chrome.storage.sync.get(null));
  check("reset", saved.skipSeconds === 5 && saved.showMode === "hover" && saved.rememberSpeed === true, saved);
  check("no errors", !errors.length, errors);
});

// Reloads the extension the way you do it, on chrome://extensions.
async function reloadExtension(s) {
  const id = s.sw.url().split("/")[2];
  const tab = await s.ctx.newPage();
  await tab.goto("chrome://extensions");
  await tab.evaluate(() => chrome.developerPrivate.updateProfileConfiguration({ inDeveloperMode: true }));
  const fresh = s.ctx.waitForEvent("serviceworker", { timeout: 8000 });
  await tab.evaluate((x) => chrome.developerPrivate.reload(x, { failQuietly: true }), id);
  s.sw = await fresh;
  await tab.close();
  await s.page.bringToFront();
  await s.sleep(900);
}

test("reloading the extension replaces the bar in open tabs", {}, async (s, check) => {
  await s.hover();
  await s.page.keyboard.press("]");
  await s.sleep(500);
  for (const time of ["once", "twice"]) {
    await reloadExtension(s);
    await s.page.mouse.move(700, 200);
    await s.hover();
    const b = await s.bar();
    check(`${time}: exactly one bar, and it works`, b.count === 1 && b.mode === "bar", b);
    const { paused, rate } = await s.video();
    check(`${time}: the speed is still there`, rate === 1.25 && b.speed === "1.25x", [rate, b.speed]);
    await s.page.keyboard.press("k");
    await s.sleep(150);
    check(`${time}: K is handled once`, (await s.video()).paused === !paused);
  }
  const diary = await s.report();
  check("the new copy answers", /Reel Controls 2/.test(diary), String(diary).slice(0, 60));
});

test("a tab that was open before the extension was switched on", {}, async (s, check) => {
  const id = s.sw.url().split("/")[2];
  const tab = await s.ctx.newPage();
  await tab.goto("chrome://extensions");
  await tab.evaluate((x) => chrome.management.setEnabled(x, false), id);
  await s.page.bringToFront();
  await s.goto("/reels/");
  check("no bar yet", (await s.bar()).count === 0);
  const fresh = s.ctx.waitForEvent("serviceworker", { timeout: 8000 });
  await tab.evaluate((x) => chrome.management.setEnabled(x, true), id);
  s.sw = await fresh;
  await tab.close();
  await s.page.bringToFront();
  check("the bar starts by itself", await s.until(async () => (await s.bar()).count === 1));

  // Instagram has its own version of "currentTime", which the jumps must use.
  await s.page.evaluate(() => {
    const video = document.querySelector("video");
    const { get, set } = Object.getOwnPropertyDescriptor(video, "currentTime") || Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, "currentTime");
    window.jumps = [];
    Object.defineProperty(video, "currentTime", { configurable: true, get, set(t) { jumps.push(t); set.call(this, t); } });
  });
  for (const [key, goal, when] of [["5", 10, "right away"], ["3", 6, "after a reload, once"]]) {
    await s.page.evaluate(() => { jumps.length = 0; });
    await s.page.keyboard.press(key);
    await s.sleep(300);
    const { time } = await s.video();
    const jumps = await s.page.evaluate(() => jumps);
    check(`jumps the way Instagram does, ${when}`, time >= goal && time < goal + 1 && jumps.filter((t) => t === goal).length === 1, [time, jumps]);
    if (goal === 10) await reloadExtension(s);
  }
});

test("updating from version 1", { noReport: true }, async (s, check) => {
  // What version 1 stored, and the element its script left in an open tab.
  await s.sw.evaluate(() => chrome.storage.sync.set({ speed: 1.5, volume: 0.6, soundOn: true, keepSound: true, rememberVolume: true, skipSeconds: 10 }));
  await s.page.evaluate(() => { const old = document.createElement("div"); old.id = "rc-root"; document.body.append(old); });
  await reloadExtension(s);
  const toast = await s.page.evaluate(() => document.querySelector("[data-reel-controls]").shadowRoot.querySelector(".toast").textContent);
  check("an open tab asks for a refresh", /Refresh this page/.test(toast), toast);
  const sync = await s.sw.evaluate(() => chrome.storage.sync.get(null));
  const local = await s.sw.evaluate(() => chrome.storage.local.get(null));
  check("choices are kept", sync.skipSeconds === 10, sync);
  check("old names are gone", !("speed" in sync) && !("keepSound" in sync) && !("volume" in sync), sync);
  check("speed and sound moved", local.speed === 1.5 && local.volume === 0.6 && local.soundOn === true, local);
  const popup = await openPopup(s);
  check("the popup asks for a refresh too", await s.until(() => popup.isVisible("#refresh"), 3000));
  await popup.click("#refresh");
  await popup.close();
  await s.page.bringToFront();
  await s.until(async () => (await s.page.evaluate(() => !document.querySelector("#rc-root") && [...document.querySelectorAll("video")].some((v) => !v.paused)).catch(() => false)), 5000);
  await s.sleep(300);
  await s.page.mouse.click(30, 300);
  await s.sleep(500);
  const v = await s.video();
  check("and used after the refresh", v.rate === 1.5 && !v.muted && v.volume === 0.6, v);
});
