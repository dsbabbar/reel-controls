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

test("full screen shows the whole video and keeps the bar", {}, async (s, check) => {
  const before = await s.video();
  await s.click("full");
  await s.sleep(500);
  let v = await s.video();
  const look = await s.page.evaluate(() => {
    const x = document.querySelector("[data-reel-controls-full]");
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
  check("the bar and the mouse pointer hide", (await s.bar()).mode === "none" && (await s.page.evaluate(() => getComputedStyle(document.querySelector("[data-reel-controls-full]")).cursor)) === "none", (await s.bar()).mode);
  await s.page.mouse.move(500, 320);
  await s.sleep(250);
  check("and come back", (await s.bar()).mode === "bar");
  await s.page.keyboard.press("f");
  await s.sleep(500);
  v = await s.video();
  check("F leaves", !(await s.page.evaluate(() => !!document.fullscreenElement)) && v.x === before.x && v.y === before.y && v.w === before.w, v);
  check("nothing left behind", (await s.page.evaluate(() => { const x = document.querySelector("video"); return x.outerHTML.replace(/src="[^"]*"/, ""); })).indexOf("popover") < 0);
  await s.page.keyboard.press("f");
  await s.sleep(400);
  await s.page.mouse.dblclick(400, 300);
  await s.sleep(500);
  v = await s.video();
  check("a double click leaves too", !(await s.page.evaluate(() => !!document.fullscreenElement)) && !v.paused, v);
  await s.page.keyboard.press("ArrowDown");
  await s.until(async () => (await s.video()).index === 1);
  check("Instagram goes on normally", (await s.video()).index === 1);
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

test("popup", { noReport: true }, async (s, check) => {
  const id = s.sw.url().split("/")[2];
  const popup = await s.ctx.newPage();
  const errors = [];
  popup.on("pageerror", (e) => errors.push(e.message));
  // Opened as a tab, the popup would look at itself, so point it at Instagram.
  await popup.addInitScript(() => {
    const query = chrome.tabs.query.bind(chrome.tabs);
    chrome.tabs.query = () => query({ url: "https://www.instagram.com/*" });
    navigator.clipboard.writeText = async (text) => { window.copied = text; };
  });
  await popup.goto(`chrome-extension://${id}/popup/popup.html`);
  await s.sleep(300);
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
  await s.goto("/reels/");
  await s.page.mouse.click(30, 300);
  await s.sleep(500);
  const v = await s.video();
  check("and used after the refresh", v.rate === 1.5 && !v.muted && v.volume === 0.6, v);
});
