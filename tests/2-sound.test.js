// Sound: Instagram and the bar must always agree, and every next reel must
// follow what you chose.

const muted = (v) => v.muted && v.site === "off";
const loud = (v, volume) => !v.muted && v.site === "on" && Math.abs(v.volume - volume) < 0.011;

// A real click on Instagram's own speaker. Our bar opens on top of that button,
// so it is put aside for a moment.
async function clickIgSpeaker(s) {
  const layer = (value) =>
    s.page.evaluate((v) => {
      const el = document.querySelector("[data-reel-controls]") || document.querySelector("#rc-root");
      if (el) el.style.setProperty("display", v, "important");
    }, value);
  await layer("none");
  const { index } = await s.video();
  const at = await s.page.evaluate((i) => {
    const r = [...fake.site.players][i].speaker.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  }, index);
  await s.page.mouse.move(at.x, at.y, { steps: 2 });
  await s.page.mouse.click(at.x, at.y);
  await s.sleep(300);
  await layer("block");
  await s.page.mouse.move(20, 400);
}

test("sound on with our button: the icon, the next reels and Instagram's own button all follow", {}, async (s, check) => {
  check("starts muted, like Instagram", muted(await s.video()));
  await s.click("sound");
  let v = await s.video();
  check("sound is on", loud(v, 1), v);
  check("Instagram's icon follows", v.icon === "Audio is playing", v.icon);
  for (const step of [1, 1, 1, -1]) {
    await s.nextReel(step);
    v = await s.video();
    check(`reel ${v.index} plays with sound`, loud(v, 1) && v.icon === "Audio is playing", v);
  }
  // One click on Instagram's speaker has to be enough to mute again.
  await clickIgSpeaker(s);
  v = await s.video();
  check("Instagram's speaker mutes with one click", muted(v), v);
  await s.nextReel();
  check("and that counts for the next reel", muted(await s.video()), await s.video());
});

test("sound: Instagram's own button counts as your choice", {}, async (s, check) => {
  await clickIgSpeaker(s);
  check("sound is on", loud(await s.video(), 1), await s.video());
  await s.nextReel();
  check("next reel too", loud(await s.video(), 1), await s.video());
  await s.hover();
  check("the bar knows", (await s.bar()).sound === "Mute (M)", (await s.bar()).sound);
  await clickIgSpeaker(s);
  check("and off", muted(await s.video()), await s.video());
  await s.hover();
  check("the bar knows that too", (await s.bar()).sound === "Turn the sound on (M)", (await s.bar()).sound);
  await s.nextReel();
  check("next reel off", muted(await s.video()), await s.video());
});

test("mute with M stays muted on the next reels", {}, async (s, check) => {
  await s.click("sound");
  check("on", !(await s.video()).muted);
  await s.page.keyboard.press("m");
  await s.sleep(250);
  check("off", muted(await s.video()), await s.video());
  for (let i = 0; i < 2; i++) {
    await s.nextReel();
    const v = await s.video();
    check(`reel ${v.index} is muted`, muted(v) && v.icon === "Audio is muted", v);
  }
  await s.page.keyboard.press("m");
  await s.sleep(250);
  check("and on again", loud(await s.video(), 1), await s.video());
});

test("sound while paused, with everything at almost the same moment", {}, async (s, check) => {
  await s.page.keyboard.press("m");
  await s.sleep(400);
  for (let i = 0; i < 17; i++) await s.page.keyboard.press("Shift+ArrowDown");
  await s.sleep(500);
  check("15%", loud(await s.video(), 0.15), await s.video());
  // Muted and paused at once: Instagram's player misses that it was muted.
  await s.pressTogether("m", "k");
  await s.sleep(500);
  const player = await s.page.evaluate(() => { const p = [...fake.site.players][0]; return [p.muted, p.video.muted, p.video.paused, fake.site.audio]; });
  check("muted and paused", player[1] && player[2] && player[3] === "off", player);
  await clickIgSpeaker(s); // on again
  await s.pressTogether("k", "Shift+ArrowUp");
  await s.sleep(900);
  const v = await s.video();
  check("20% now", loud(v, 0.2), v);
  check("Instagram's own volume is the same", v.siteVolume === 0.2, v.siteVolume);
});

// Instagram's slider can't go below 10%, ours can.
const before = () => localStorage.setItem("ig_volume_settings", '{"volume":0.1}');
test("a very low volume stays that low on the next visit", { memory: { volume: 0.03, soundOn: true }, before }, async (s, check) => {
  await s.page.mouse.click(20, 400);
  check("3% again", await s.until(async () => loud(await s.video(), 0.03), 2000), await s.video());
  await s.nextReel();
  check("next reel too", await s.until(async () => loud(await s.video(), 0.03), 2000), await s.video());
});

test("Instagram's own volume always ends up at yours", {}, async (s, check) => {
  await s.page.keyboard.press("m");
  await s.sleep(400);
  // Quieter and then muted, before Instagram's slider was moved along.
  for (let i = 0; i < 12; i++) await s.page.keyboard.press("Shift+ArrowDown");
  await s.page.keyboard.press("m");
  await s.sleep(500);
  await clickIgSpeaker(s);
  const v = await s.until(async () => { const x = await s.video(); return loud(x, 0.4) && x.siteVolume === 0.4 && x; }, 1500);
  check("after turning it on with their button", !!v, await s.video());
});

test("a low volume: every reel starts at it, without a loud moment", {}, async (s, check) => {
  await s.click("sound");
  await s.hover();
  const speaker = await s.box("sound");
  await s.page.mouse.move(speaker.cx, speaker.cy, { steps: 3 });
  await s.sleep(150);
  const r = await s.box("volume");
  await s.page.mouse.move(r.cx, r.y + r.height * 0.5, { steps: 3 });
  await s.page.mouse.down();
  await s.page.mouse.move(r.cx, r.y + r.height * 0.77, { steps: 6 });
  await s.page.mouse.up();
  await s.sleep(500);
  let v = await s.video();
  const chosen = v.volume;
  check("our slider sets the volume", Math.abs(chosen - 0.23) < 0.03 && !v.muted, v.volume);
  check("Instagram's own volume is as close as it gets", Math.abs(v.siteVolume - chosen) <= 0.05, [v.siteVolume, chosen]);
  await s.page.evaluate(() => {
    window.loudest = 0;
    window.first = document.querySelectorAll("video")[0];
    setInterval(() => {
      for (const v of document.querySelectorAll("video")) {
        if (v !== first && !v.paused && !v.muted) loudest = Math.max(loudest, v.volume);
      }
    }, 3);
  });
  for (let i = 0; i < 3; i++) {
    await s.nextReel();
    v = await s.video();
    check(`reel ${v.index} plays at the chosen volume`, loud(v, chosen), v);
  }
  const loudest = await s.page.evaluate(() => loudest);
  check("no loud moment at the start of a reel", loudest <= Math.max(chosen, v.siteVolume) + 0.001, loudest);
  await s.click("play");
  await s.click("play");
  await s.sleep(300);
  check("a pause doesn't change it", loud(await s.video(), chosen), (await s.video()).volume);
});

test("volume from Instagram's own slider survives a pause and shows in the bar", {}, async (s, check) => {
  await s.click("sound");
  await s.page.mouse.move(20, 400);
  await s.sleep(400);
  const v0 = await s.video();
  const rail = () => s.page.evaluate((i) => {
    const r = [...fake.site.players][i].rail.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y, h: r.height };
  }, v0.index);
  // Unfold it like Instagram does, then drag it for real.
  await s.page.evaluate((i) => [...fake.site.players][i].box.classList.add("open"), v0.index);
  await s.page.evaluate(() => (document.querySelector("[data-reel-controls]") || document.querySelector("#rc-root")).style.setProperty("display", "none", "important"));
  await s.sleep(250);
  const r = await rail();
  await s.page.mouse.move(r.x, r.y + r.h * 0.2);
  await s.page.mouse.down();
  await s.page.mouse.move(r.x, r.y + r.h * 0.6, { steps: 5 });
  await s.page.mouse.up();
  await s.sleep(400);
  await s.page.evaluate(() => (document.querySelector("[data-reel-controls]") || document.querySelector("#rc-root")).style.removeProperty("display"));
  const chosen = (await s.video()).volume;
  check("Instagram's slider works", Math.abs(chosen - 0.4) < 0.03, chosen);
  await s.hover(0.3);
  const shown = (await s.bar()).level;
  check("the bar shows it", Math.abs(shown - chosen) < 0.02, [shown, chosen]);
  await s.click("play");
  await s.click("play");
  await s.sleep(400);
  check("still there after a pause", Math.abs((await s.video()).volume - chosen) < 0.011, (await s.video()).volume);
  await s.nextReel();
  check("and on the next reel", loud(await s.video(), chosen), (await s.video()).volume);
});

test("sound comes back on the next visit, with your first click", {}, async (s, check) => {
  await s.click("sound");
  for (let i = 0; i < 9; i++) await s.page.keyboard.press("Shift+ArrowDown");
  await s.sleep(500);
  const chosen = (await s.video()).volume;
  check("volume down to 55%", Math.abs(chosen - 0.55) < 0.011, chosen);
  await s.goto("/reels/");
  check("a fresh page is quiet", (await s.video()).muted);
  await s.page.mouse.click(30, 300);
  await s.sleep(500);
  let v = await s.video();
  check("first click brings the sound back", loud(v, chosen), v);
  await s.nextReel();
  v = await s.video();
  check("and it stays", loud(v, chosen), v);
  await s.page.keyboard.press("m");
  await s.sleep(500);
  await s.goto("/reels/");
  await s.page.mouse.click(30, 300);
  await s.sleep(700);
  check("muted last time: stays muted", muted(await s.video()));
});

test("remember sound switched off: a new visit starts quiet", { settings: { rememberSound: false }, memory: { soundOn: true, volume: 0.4 } }, async (s, check) => {
  await s.page.mouse.click(30, 300);
  await s.sleep(800);
  check("quiet", muted(await s.video()));
  await s.click("sound");
  check("but works within the visit", !(await s.video()).muted);
  await s.nextReel();
  check("also on the next reel", !(await s.video()).muted);
});

test("a video without sound", { path: "/reels/?media=a.mp4,silent.mp4,c.mp4" }, async (s, check) => {
  await s.click("sound");
  await s.nextReel();
  await s.hover();
  const b = await s.bar();
  check("the button says so", b.sound === "This video has no sound", b.sound);
  await s.page.keyboard.press("m");
  await s.sleep(150);
  check("M explains it", (await s.bar()).toast === "This video has no sound", (await s.bar()).toast);
  await s.sleep(1000);
  await s.nextReel();
  check("the reel after it still has sound", !(await s.video()).muted, await s.video());
});

test("sound without Instagram's controls (if they change their site)", { path: "/reels/?plain=1" }, async (s, check) => {
  await s.click("sound");
  check("on", !(await s.video()).muted);
  await s.page.keyboard.press("Shift+ArrowDown");
  await s.page.keyboard.press("Shift+ArrowDown");
  await s.sleep(300);
  check("volume 90%", (await s.video()).volume === 0.9, (await s.video()).volume);
  await s.nextReel();
  await s.sleep(700);
  let v = await s.video();
  check("the next reel follows after a moment", !v.muted && v.volume === 0.9, v);
  await s.page.keyboard.press("m");
  await s.sleep(200);
  await s.nextReel();
  await s.sleep(700);
  v = await s.video();
  check("and mute too", v.muted, v);
});

for (const [what, path] of [["French", "/reels/?lang=fr"], ["new icons", "/reels/?newicons=1"], ["right to left", "/reels/?rtl=1"]]) {
  test(`sound on a page with ${what}`, { path }, async (s, check) => {
    await s.click("sound");
    let v = await s.video();
    check("on", loud(v, 1), v);
    await s.nextReel();
    check("next reel on", loud(await s.video(), 1), await s.video());
    await s.page.keyboard.press("m");
    await s.sleep(250);
    check("off", muted(await s.video()));
    await s.nextReel();
    check("next reel off", muted(await s.video()));
  });
}

test("Instagram's own slider pulled all the way down doesn't lose your volume", {}, async (s, check) => {
  await clickIgSpeaker(s);
  await s.page.evaluate(() => document.querySelector("[data-reel-controls]").style.setProperty("display", "none", "important"));
  const at = await s.page.evaluate(() => { const r = [...fake.site.players][0].speaker.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; });
  await s.page.mouse.move(at[0], at[1], { steps: 3 });
  await s.sleep(350);
  const rail = await s.page.evaluate(() => { const r = [...fake.site.players][0].rail.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y, bottom: r.bottom }; });
  await s.page.mouse.move(rail.x, rail.y + 16, { steps: 3 });
  await s.page.mouse.down();
  await s.page.mouse.up();
  await s.sleep(1800);
  const chosen = (await s.video()).volume;
  check("about 80%", Math.abs(chosen - 0.8) < 0.04, chosen);
  await s.page.mouse.down();
  await s.page.mouse.move(rail.x, rail.bottom + 10, { steps: 12 });
  await s.page.mouse.up();
  await s.sleep(300);
  check("muted", (await s.video()).muted);
  await s.page.evaluate(() => document.querySelector("[data-reel-controls]").style.setProperty("display", "block", "important"));
  await s.page.mouse.move(20, 400);
  await s.sleep(800);
  await s.page.keyboard.press("m");
  await s.sleep(500);
  check("sound on again at the same volume", loud(await s.video(), chosen), [await s.video(), chosen]);
  await s.nextReel();
  check("next reel too", loud(await s.video(), chosen), [await s.video(), chosen]);
});

test("small previews in a grid stay quiet when your sound is on", {}, async (s, check) => {
  await s.click("sound");
  await s.page.evaluate(() => fake.goTo("/someone/reels/"));
  await s.sleep(1500);
  const seen = await s.page.evaluate(() => { const all = [...document.querySelectorAll("video")]; return { playing: all.filter((v) => !v.paused).length, loud: all.filter((v) => !v.muted).length }; });
  check("all of them play without sound", seen.playing === 5 && seen.loud === 0, seen);
  await s.page.evaluate(() => fake.goTo("/reels/"));
  check("a reel after that has sound", await s.until(async () => loud(await s.video(), 1)), await s.video());
});

// Stories have no volume slider, so Instagram's saved volume stays behind.
for (const [what, theirs, expected] of [["wins when Instagram's own hasn't changed since", 0.9, 0.2], ["gives way when you changed Instagram's own", 0.5, 0.5]]) {
  test(`next visit: your volume ${what}`, { memory: { volume: 0.2, theirVolume: 0.9, soundOn: true }, before: `localStorage.setItem("ig_volume_settings", '{"volume":${theirs}}')` }, async (s, check) => {
    await s.page.mouse.click(20, 400);
    check(`${expected}`, await s.until(async () => loud(await s.video(), expected), 2000), await s.video());
    await s.nextReel();
    check("next reel too", await s.until(async () => loud(await s.video(), expected), 2000), await s.video());
  });
}

test("a volume chosen in a story is saved together with Instagram's own", { path: "/stories/someone/123/", before: `localStorage.setItem("ig_volume_settings", '{"volume":0.9}')` }, async (s, check) => {
  await s.hover();
  await s.page.keyboard.press("m");
  await s.sleep(200);
  for (let i = 0; i < 14; i++) await s.page.keyboard.press("Shift+ArrowDown");
  await s.sleep(800);
  const saved = await s.sw.evaluate(() => chrome.storage.local.get(null));
  check("saved", Math.abs(saved.volume - 0.2) < 0.011 && saved.theirVolume === 0.9 && saved.soundOn, saved);
});

test("switched off and on again: what you did with Instagram's buttons counts", {}, async (s, check) => {
  const power = async (enabled) => {
    await s.sw.evaluate((x) => chrome.storage.sync.set({ enabled: x }), enabled);
    await s.sleep(300);
  };
  await s.click("sound");
  await power(false);
  await clickIgSpeaker(s);
  check("muted while it was off", muted(await s.video()), await s.video());
  await power(true);
  await s.nextReel();
  await s.sleep(500);
  check("still muted on the next reel", muted(await s.video()), await s.video());
  await power(false);
  await clickIgSpeaker(s);
  await power(true);
  await s.nextReel();
  await s.sleep(500);
  check("the other way around too", loud(await s.video(), 1), await s.video());
});

test("volume before the first click on a page", { untouched: true }, async (s, check) => {
  const v = await s.video();
  await s.page.mouse.move(v.x + v.w / 2, v.y + v.h * 0.4 - 9);
  await s.page.mouse.move(v.x + v.w / 2, v.y + v.h * 0.4);
  await s.until(async () => (await s.bar()).mode === "bar");
  await s.sleep(200);
  const speaker = await s.box("sound");
  await s.page.mouse.move(speaker.cx, speaker.cy, { steps: 3 });
  await s.sleep(200);
  const r = await s.box("volume");
  await s.page.mouse.move(r.cx, r.cy, { steps: 3 });
  for (let i = 0; i < 4; i++) {
    await s.page.mouse.wheel(0, -120);
    await s.sleep(60);
  }
  await s.sleep(100);
  const { toast } = await s.bar();
  await s.sleep(700);
  const w = await s.video();
  check("Chrome doesn't allow sound yet", !(await s.page.evaluate(() => navigator.userActivation.hasBeenActive)));
  check("the video keeps playing", !w.paused && w.time > v.time + 0.5, [w.paused, v.time, w.time]);
  check("and the bar says what to do", /^Click the page/.test(toast), toast);
  await s.page.mouse.click(20, 400);
  check("one click later the sound is on, at that volume", await s.until(async () => loud(await s.video(), 0.2), 2000), await s.video());
});

test("keys after using Instagram's own slider", {}, async (s, check) => {
  await clickIgSpeaker(s);
  await s.page.evaluate(() => [...fake.site.players][0].rail.focus()); // where a click on it leaves the focus
  await s.page.keyboard.press("Shift+ArrowDown");
  await s.sleep(900);
  check("95%", loud(await s.video(), 0.95), await s.video());
  await s.page.keyboard.press("k");
  await s.sleep(50);
  await s.page.keyboard.press("k");
  await s.sleep(800);
  check("still 95% after a pause", loud(await s.video(), 0.95), await s.video());
  await s.page.keyboard.press("ArrowDown");
  await s.sleep(400);
  check("the plain arrow keys still move their slider", loud(await s.video(), 0.8) || loud(await s.video(), 0.9), await s.video());
});

test("Instagram's slider, then its speaker, then ours, all within a second", {}, async (s, check) => {
  await clickIgSpeaker(s);
  await s.page.evaluate(() => document.querySelector("[data-reel-controls]").style.setProperty("display", "none", "important"));
  const at = await s.page.evaluate(() => { const r = [...fake.site.players][0].speaker.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; });
  await s.page.mouse.move(at[0], at[1], { steps: 3 });
  await s.sleep(350);
  const rail = await s.page.evaluate(() => { const r = [...fake.site.players][0].rail.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y, h: r.height }; });
  await s.page.mouse.move(rail.x, rail.y + rail.h * 0.4, { steps: 3 });
  await s.page.mouse.down();
  await s.page.mouse.up();
  await s.sleep(60);
  const chosen = (await s.video()).volume;
  check("about 60%", Math.abs(chosen - 0.6) < 0.05, chosen);
  await s.page.mouse.move(at[0], at[1], { steps: 2 });
  await s.page.mouse.down();
  await s.page.mouse.up();
  await s.sleep(200);
  check("muted", muted(await s.video()), await s.video());
  await s.page.evaluate(() => document.querySelector("[data-reel-controls]").style.setProperty("display", "block", "important"));
  await s.page.keyboard.press("m");
  await s.sleep(700);
  check("on again at the volume you chose", loud(await s.video(), chosen), [await s.video(), chosen]);
});

test("large previews in Explore stay quiet when your sound is on", { path: "/reels/?large" }, async (s, check) => {
  await clickIgSpeaker(s);
  check("sound on", (await s.video()).sound);
  await s.page.evaluate(() => fake.goTo("/someone/reels/?large"));
  await s.until(() => s.page.evaluate(() => [...document.querySelectorAll("video")].every((v) => !v.paused)));
  await s.sleep(1200);
  const all = await s.page.evaluate(() => [...document.querySelectorAll("video")].map((v) => [v.offsetWidth, v.muted]));
  check("the first one is as large as a player", all[0][0] > 420, all);
  check("all muted", all.every(([, muted]) => muted), all);
  await s.page.mouse.move(5, 5);
  await s.page.keyboard.press("m");
  await s.sleep(500);
  const now = await s.page.evaluate(() => [...document.querySelectorAll("video")].map((v) => v.muted));
  check("a key press away from the previews leaves them alone", now.every(Boolean), now);
});

test("your volume survives switching the extension off and on", {}, async (s, check) => {
  await s.click("sound");
  const drag = async (part) => {
    await s.hover();
    const b = await s.box("sound");
    await s.page.mouse.move(b.cx, b.cy, { steps: 2 });
    await s.sleep(80);
    const r = await s.box("volume");
    await s.page.mouse.move(r.cx, r.cy);
    await s.page.mouse.down();
    await s.page.mouse.move(r.cx, r.y + r.height * (1 - part), { steps: 5 });
    await s.page.mouse.up();
    await s.sleep(500);
  };
  await drag(0.8);
  const level = (await s.video()).volume;
  check("80%", Math.abs(level - 0.8) < 0.03, level);
  await s.page.keyboard.press("k");
  await s.page.keyboard.press("m");
  await s.sleep(400);
  await drag(-0.1);
  check("all the way down is muted", (await s.video()).muted);
  await s.page.mouse.move(30, 500);
  await s.page.keyboard.press("k");
  await s.sleep(300);
  await s.page.keyboard.press("k");
  await s.sleep(200);
  await s.page.evaluate(() => [...fake.site.players][0].speaker.click()); // Instagram's own speaker, while paused
  await s.sleep(200);
  for (const enabled of [false, true]) {
    await s.sw.evaluate((x) => chrome.storage.sync.set({ enabled: x }), enabled);
    await s.sleep(300);
  }
  await s.page.keyboard.press("k");
  await s.sleep(900);
  const v = await s.video();
  check("the sound is back, at your volume", !v.muted && Math.abs(v.volume - level) < 0.011, [v.muted, v.volume, level]);
});
