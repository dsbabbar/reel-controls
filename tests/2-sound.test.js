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
      el.style.setProperty("display", v, "important");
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
