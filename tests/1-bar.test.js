// The bar: when it shows, seeking, buttons.

test("bar shows on hover, fits on the video and hides again", {}, async (s, check) => {
  check("nothing before the mouse is on a video", (await s.bar()).mode === "none", (await s.bar()).mode);
  const v = await s.hover();
  const b = await s.bar();
  check("bar on hover", b.mode === "bar", b.mode);
  check("exactly one bar", b.count === 1, b.count);
  check("inside the video", b.x >= v.x && b.right <= v.x + v.w && b.y > v.y + v.h * 0.6 && b.bottom <= v.y + v.h, b);
  let right = -1;
  for (const name of ["play", "back", "next", "time", "sound", "speed", "shot", "pip", "full"]) {
    const p = await s.box(name);
    check(`${name} is inside the bar and overlaps nothing`, p.x >= b.x && p.x + p.width <= b.right + 0.5 && p.x >= right - 0.5, { x: p.x, right, bar: b.right });
    right = p.x + p.width;
  }
  await s.sleep(2700);
  check("after a while only the thin line", (await s.bar()).mode === "line", (await s.bar()).mode);
  await s.hover(0.5);
  check("back when the mouse moves", (await s.bar()).mode === "bar");
  await s.page.mouse.move(30, 500);
  await s.sleep(300);
  check("gone when the mouse leaves", (await s.bar()).mode === "none", (await s.bar()).mode);
});

test("seek bar: click and drag", {}, async (s, check) => {
  await s.hover();
  const t = await s.box("track");
  await s.page.mouse.click(t.x + t.width * 0.5, t.cy);
  await s.sleep(150);
  let v = await s.video();
  check("a click jumps to the middle", Math.abs(v.time - 10) < 0.8, v.time);
  check("Instagram didn't notice the click", !v.paused && v.counts.catcher === 0, v.counts);

  await s.page.mouse.move(t.x + t.width * 0.2, t.cy);
  await s.page.mouse.down();
  await s.page.mouse.move(t.x + t.width * 0.8, t.cy, { steps: 12 });
  await s.sleep(250);
  v = await s.video();
  check("the picture follows the drag", Math.abs(v.time - 16) < 0.4, v.time);
  const held = v.time;
  await s.sleep(500);
  v = await s.video();
  check("and stands still while you hold", Math.abs(v.time - held) < 0.05, [held, v.time]);
  check("without pausing Instagram", !v.paused && v.counts.pauses === 0, v.counts);
  await s.page.mouse.move(t.x + t.width * 0.3, 40, { steps: 4 }); // far away from the bar
  await s.sleep(200);
  check("still dragging outside the bar", Math.abs((await s.video()).time - 6) < 0.4, (await s.video()).time);
  await s.page.mouse.up();
  await s.sleep(500);
  v = await s.video();
  check("plays on after letting go", v.rate === 1 && v.time > 6.2 && v.time < 7.5, [v.rate, v.time]);

  await s.hover();
  await s.page.mouse.move(t.x + 5, t.cy);
  await s.page.mouse.down();
  await s.page.mouse.move(t.x + t.width + 300, t.cy, { steps: 8 });
  await s.sleep(200);
  v = await s.video();
  check("dragging past the end stops just before it", v.time > 19 && v.time < 20, v.time);
  await s.page.mouse.up();
});

// Instagram loads longer reels in pieces. Its player skips ahead when a later
// piece is loaded and the one you want isn't, unless you jump the way it does.
const LONG = "/reels/?pieces=3&media=a.mp4,b.mp4,c.mp4";
const landed = (v, goal, slack = 1.2) => v.time > goal - 0.15 && v.time < goal + slack;

test("longer reel: jumping forward and back on the seek bar", { path: LONG }, async (s, check) => {
  await s.hover();
  const track = await s.box("track");
  for (const part of [0.75, 0.4, 0.9, 0.2, 0.6, 0.35, 0.05, 0.5]) {
    await s.page.mouse.click(track.x + track.width * part, track.cy);
    await s.sleep(120);
    const { time = "" } = await s.bar();
    check(`${part * 100}%: shows the new time at once`, Math.abs((time.match(/:(\d+)/) || [])[1] - 20 * part) < 1.3, time);
    await s.sleep(650);
    const v = await s.video();
    check(`${part * 100}%: lands there`, landed(v, 20 * part) && !v.paused, v.time);
  }
});

test("longer reel: jumping while paused", { path: LONG }, async (s, check) => {
  await s.page.keyboard.press("k");
  for (const key of ["7", "3", "9", "1", "6"]) {
    await s.page.keyboard.press(key);
    await s.sleep(700);
    const v = await s.video();
    check(`${key}: lands there`, landed(v, Number(key) * 2, 0.1) && v.paused, v.time);
  }
});

test("longer reel: skipping back again and again", { path: LONG }, async (s, check) => {
  await s.page.keyboard.press("9");
  await s.sleep(700);
  await s.page.keyboard.press("k");
  const from = (await s.video()).time;
  for (const wait of [30, 30, 600, 30, 600]) {
    await s.page.keyboard.press("Shift+ArrowLeft");
    await s.page.keyboard.press("Shift+ArrowLeft");
    await s.sleep(wait);
  }
  check("ten times one second", Math.abs((await s.video()).time - (from - 10)) < 0.1, [from, (await s.video()).time]);
});

test("longer reel: dragging back and forth", { path: LONG }, async (s, check) => {
  await s.hover();
  const track = await s.box("track");
  await s.page.mouse.move(track.x + track.width * 0.1, track.cy);
  await s.page.mouse.down();
  for (const part of [0.8, 0.3, 0.6, 0.15, 0.4]) {
    await s.page.mouse.move(track.x + track.width * part, track.cy, { steps: 12 });
    await s.sleep(500);
    const v = await s.video();
    check(`${part * 100}%: the picture follows and stands still`, Math.abs(v.time - 20 * part) < 0.1, v.time);
  }
  await s.page.mouse.up();
  await s.sleep(500);
  const v = await s.video();
  check("goes on from there", landed(v, 8) && v.rate === 1 && !v.paused, [v.time, v.rate, v.paused]);
});

// The start is loaded, and so is a piece further on. Close to the end of the
// first piece Instagram's player skips ahead as well.
test("longer reel: jumping to the end of a loaded piece", { path: LONG }, async (s, check) => {
  await s.page.keyboard.press("7");
  await s.sleep(700);
  const goal = (await s.page.evaluate(() => document.querySelector("video").buffered.end(0))) - 0.6;
  await s.hover();
  const track = await s.box("track");
  await s.page.mouse.click(track.x + (track.width * goal) / 20, track.cy);
  await s.sleep(900);
  const v = await s.video();
  check("lands there", landed(v, goal), [goal, v.time]);
  await s.sleep(2500);
  check("plays on from there", landed(await s.video(), goal + 2.5), [goal, (await s.video()).time]);
});

test("longer reel: Instagram runs out of loaded video", { path: LONG.replace("pieces=3", "pieces=6") }, async (s, check) => {
  await s.sleep(500);
  await s.page.keyboard.press("8");
  await s.sleep(900);
  await s.page.evaluate(() => { fake.wait = 2500; }); // the connection gets slow
  await s.page.keyboard.press("0");
  await s.sleep(300);
  const loaded = () => s.page.evaluate(() => { const { buffered } = document.querySelector("video"); return { end: buffered.end(0), pieces: buffered.length }; });
  check("a later piece is still there", (await loaded()).pieces === 2, await loaded());
  await s.page.keyboard.press("]");
  await s.page.keyboard.press("]");
  await s.page.evaluate(() => { fake.wait = 60000; });
  const skipped = await s.until(async () => (await s.video()).counts.skipped > 0, 9000);
  check("Instagram skips ahead", skipped);
  await s.sleep(400);
  const { end } = await loaded();
  let v = await s.video();
  check("you go back to where you were", end > 4 && v.time > end - 2 && v.time < end + 0.2, [end, v.time]);
  await s.page.evaluate(() => { fake.wait = 70; });
  await s.page.keyboard.press("Shift+ArrowLeft");
  await s.sleep(2500);
  v = await s.video();
  check("and it plays on from there", v.time > end + 0.5 && v.time < end + 5, [end, v.time]);
});

// Every small jump makes Instagram start the clock again.
test("longer reel: a long and fast drag", { path: LONG }, async (s, check) => {
  await s.sleep(1500);
  await s.hover();
  const track = await s.box("track");
  await s.page.mouse.move(track.x + 5, track.cy);
  await s.page.mouse.down();
  for (let i = 0; i < 6; i++) {
    await s.page.mouse.move(track.x + track.width * (i % 2 ? 0.02 : 0.18), track.cy, { steps: 40 });
  }
  await s.sleep(400);
  const { time, rate } = await s.video();
  await s.sleep(500);
  const later = await s.video();
  check("the picture stands still while you hold", rate === 0 && later.rate === 0 && later.time === time, [time, rate, later.time, later.rate]);
  await s.page.mouse.up();
  await s.sleep(400);
  check("and plays on afterwards", (await s.video()).time > time && (await s.video()).rate === 1);
});

// The end of an older jump can be reported after the next one was asked for.
test("longer reel: the end of an older jump comes late", { path: LONG }, async (s, check) => {
  await s.sleep(1500);
  await s.page.keyboard.press("7");
  await s.sleep(700);
  await s.page.keyboard.press("0");
  await s.sleep(200);
  const pieces = await s.page.evaluate(() => { const { buffered } = document.querySelector("video"); return Array.from({ length: buffered.length }, (_, i) => [buffered.start(i), buffered.end(i)]); });
  check("the start and the later piece are both loaded", pieces.length === 2 && Math.abs(pieces[1][0] - 14) < 0.05, pieces);
  await s.page.evaluate(() => {
    const late = (e) => e.target.dispatchEvent(new Event("seeked"));
    document.addEventListener("reel-controls:jump", late, { capture: true, once: true });
  });
  await s.hover();
  const track = await s.box("track");
  await s.page.mouse.click(track.x + track.width * (14.4 / 20), track.cy);
  await s.sleep(500);
  const v = await s.video();
  check("the jump isn't taken for a mistake of Instagram", landed(v, 14.4), v.time);
});

test("longer reel: a jump that never begins is forgotten", { path: LONG }, async (s, check) => {
  await s.page.evaluate(() => {
    const ignore = (e) => { e.preventDefault(); e.stopImmediatePropagation(); };
    window.addEventListener("reel-controls:jump", ignore, { capture: true, once: true });
  });
  await s.hover();
  await s.page.keyboard.press("9");
  await s.sleep(100);
  check("shows where it wants to go", (await s.bar()).time.startsWith("0:18"), (await s.bar()).time);
  await s.sleep(1300);
  check("but not forever", (await s.bar()).time.startsWith("0:01") || (await s.bar()).time.startsWith("0:02"), (await s.bar()).time);
  const from = (await s.video()).time;
  await s.page.keyboard.press("Shift+ArrowRight");
  await s.sleep(400);
  const v = await s.video();
  check("the next jump starts from the real time", v.time > from + 1 && v.time < from + 2, [from, v.time]);
});

test("longer reel: a jump that doesn't load holds nothing up", { path: LONG }, async (s, check) => {
  await s.page.evaluate(() => { fake.wait = 60000; });
  await s.page.keyboard.press("8");
  await s.sleep(100);
  await s.page.keyboard.press("0");
  await s.sleep(100);
  check("shows the new time at once", (await s.bar()).time.startsWith("0:00"), (await s.bar()).time);
  await s.sleep(500);
  let v = await s.video();
  check("the next jump goes to a loaded part", landed(v, 0) && !v.paused, v.time);
  await s.hover();
  const track = await s.box("track");
  await s.page.mouse.move(track.x + track.width * 0.05, track.cy);
  await s.page.mouse.down();
  await s.page.mouse.move(track.x + track.width * 0.7, track.cy, { steps: 6 });
  await s.sleep(150);
  await s.page.mouse.move(track.x + track.width * 0.05, track.cy, { steps: 6 });
  await s.page.mouse.up();
  await s.sleep(500);
  v = await s.video();
  check("the same for dragging there and back", landed(v, 1) && v.rate === 1, [v.time, v.rate]);
});

test("seek bar on a slow connection", { path: "/reels/?slow=1" }, async (s, check) => {
  await s.hover();
  const t = await s.box("track");
  await s.page.mouse.move(t.x + t.width * 0.1, t.cy);
  await s.page.mouse.down();
  for (let i = 1; i <= 20; i++) {
    await s.page.mouse.move(t.x + t.width * (0.1 + i * 0.03), t.cy);
    await s.sleep(25);
  }
  await s.sleep(500);
  const v = await s.video();
  check("still frozen although Instagram restarted the clock", Math.abs(v.time - 14) < 0.4 && v.rate === 0, [v.time, v.rate]);
  await s.page.mouse.up();
  await s.sleep(600);
  check("runs again afterwards", (await s.video()).rate === 1 && (await s.video()).time > 14.1, (await s.video()).rate);
});

test("buttons: play, skip, time, frames", {}, async (s, check) => {
  await s.click("play");
  let v = await s.video();
  check("pause", v.paused);
  check("label follows", (await s.bar()).play.startsWith("Play"), (await s.bar()).play);
  await s.sleep(2800);
  check("bar stays while paused", (await s.bar()).mode === "bar");
  const from = v.time;
  const n = await s.box("next");
  await s.page.mouse.click(n.cx, n.cy, { clickCount: 3, delay: 15 });
  await s.sleep(300);
  v = await s.video();
  check("three quick clicks add up to 15 seconds", Math.abs(v.time - from - 15) < 0.1, v.time - from);
  await s.click("back");
  check("back 5", Math.abs((await s.video()).time - from - 10) < 0.1, (await s.video()).time - from);
  await s.click("play");
  await s.sleep(300);
  check("play", !(await s.video()).paused);
  const elapsed = (await s.bar()).time;
  await s.click("time");
  const left = (await s.bar()).time;
  check("time switches to remaining", /^\d+:\d\d \/ 0:20$/.test(elapsed) && /^-0:\d\d \/ 0:20$/.test(left), [elapsed, left]);
  await s.sleep(300);
  const saved = await s.sw.evaluate(() => chrome.storage.sync.get("showRemaining"));
  check("and that is saved", saved.showRemaining === true, saved);
});

test("never takes the focus and never reaches Instagram", {}, async (s, check) => {
  await s.page.click(".comment");
  await s.page.keyboard.type("nice ");
  await s.click("next");
  await s.click("speed");
  await s.page.keyboard.press("Escape");
  await s.page.keyboard.type("jk5 m");
  const text = await s.page.inputValue(".comment");
  check("you can keep typing", text === "nice jk5 m", text);
  const v = await s.video();
  check("typing doesn't control the video", !v.paused && v.muted, v);
  check("Instagram saw no clicks", v.counts.catcher === 0 && v.counts.like === 0, v.counts);
});

test("the bar never steals a click from Instagram", {}, async (s, check) => {
  // The mouse rests where the bar will open. The wheel hides the bar, and then
  // you click without moving the mouse first.
  await s.click("next");
  await s.page.mouse.wheel(0, 120);
  await s.until(async () => (await s.video()).index === 1);
  await s.sleep(1000);
  await s.page.mouse.down();
  await s.sleep(90);
  await s.page.mouse.up();
  await s.sleep(700);
  let v = await s.video();
  check("the click paused the reel", v.paused && v.counts.catcher === 1, [v.paused, v.counts.catcher]);
  check("and the bar opened after it", (await s.bar()).mode === "bar");
  await s.click("play");

  // Press and hold on the video for 2x, and let go on the bar.
  await s.hover();
  await s.page.mouse.down();
  await s.sleep(700);
  check("2x while holding", (await s.video()).rate === 2);
  const b = await s.box("speed");
  await s.page.mouse.move(b.cx, b.cy, { steps: 3 });
  await s.page.mouse.up();
  await s.sleep(200);
  v = await s.video();
  check("normal again after letting go on the bar", v.rate === 1, v.rate);
  check("and that was not a click on the bar", !(await s.bar()).menuOpen);
});

test("the wheel over the bar scrolls Instagram", {}, async (s, check) => {
  await s.click("sound");
  let v = await s.video();
  check("sound on", v.sound && v.volume === 1, v);
  // The mouse is still on the speaker, like after a real click.
  await s.page.mouse.wheel(0, 120);
  await s.until(async () => (await s.video()).index === 1);
  await s.sleep(900);
  v = await s.video();
  check("goes to the next reel, just one", v.index === 1, v.index);
  check("and doesn't touch the volume", v.volume === 1 && v.sound, [v.volume, v.sound]);
  check("only the thin line until the mouse moves", (await s.bar()).mode === "line", (await s.bar()).mode);

  // Swipes on a touchpad: they start quickly and slowly fade out.
  const swipe = async (...sizes) => {
    for (const size of sizes) {
      await s.page.mouse.wheel(0, size);
      await s.sleep(30);
    }
  };
  await s.hover();
  const b = await s.box("next");
  await s.page.mouse.move(b.cx, b.cy, { steps: 3 });
  for (let i = 0; i < 3; i++) {
    await swipe(2, 5, 9, 12, 10, 7, 4, 2, 1);
    await s.sleep(250);
  }
  check("brushing the touchpad by accident does nothing", (await s.video()).index === 1 && (await s.bar()).mode === "bar", (await s.video()).index);
  await swipe(6, 30, 80, 120, 105, 90, 78, 67, 58, 50, 43, 37, 32, 27, 23, 20, 17, 14, 12, 10, 8, 7, 6, 5, 4, 3, 3, 2, 2, 1, 1, 1);
  await s.sleep(900);
  check("a touchpad swipe over the bar is one reel", (await s.video()).index === 2, (await s.video()).index);
  await s.hover();
  await s.page.mouse.move(b.cx, b.cy, { steps: 3 });
  await s.page.mouse.wheel(0, -120);
  await s.sleep(1100);
  check("and back", (await s.video()).index === 1, (await s.video()).index);

  await s.hover();
  const track = await s.box("track");
  await s.page.mouse.move(track.x + track.width * 0.3, track.cy);
  await s.page.mouse.down();
  await s.page.mouse.move(track.x + track.width * 0.5, track.cy, { steps: 5 });
  await s.page.mouse.wheel(0, 120);
  await s.sleep(900);
  v = await s.video();
  check("not while you drag the seek bar", v.index === 1 && Math.abs(v.time - v.duration / 2) < 0.2, [v.index, v.time]);
  await s.page.mouse.up();
});

test("volume slider opens without moving anything", {}, async (s, check) => {
  await s.hover();
  const before = await s.box("sound");
  const full = await s.box("full");
  await s.page.mouse.move(before.cx, before.cy, { steps: 4 });
  await s.sleep(500);
  const after = await s.box("sound");
  const full2 = await s.box("full");
  check("the speaker stays under the mouse", after.x === before.x && full.x === full2.x, [before.x, after.x, full.x, full2.x]);
  check("slider is open", (await s.bar()).volumeOpen);
  await s.page.mouse.down();
  await s.page.mouse.up();
  await s.sleep(250);
  const v = await s.video();
  check("a slow click only turns the sound on", v.sound && v.volume === 1, v);
  const r = await s.box("volume");
  await s.page.mouse.move(r.cx, r.cy, { steps: 5 });
  await s.page.mouse.wheel(0, 120);
  await s.sleep(100);
  check("wheel over the open slider changes the volume", (await s.video()).volume === 0.95, (await s.video()).volume);
  await s.page.mouse.move(r.cx - 120, r.cy - 80);
  await s.sleep(600);
  check("closes when you leave", !(await s.bar()).volumeOpen);
});

test("the volume slider: clicks, a touchpad, and all the way down", {}, async (s, check) => {
  await s.click("sound");
  await s.sleep(150);
  const r = await s.box("volume");
  const go = (part) => s.page.mouse.move(r.cx, r.y + r.height * (1 - part), { steps: 4 });
  const click = async (part) => {
    await go(part);
    await s.page.mouse.down();
    await s.sleep(50);
    await s.page.mouse.up();
  };
  const volume = async () => (await s.video()).volume;
  await click(0.5);
  await s.sleep(700);
  check("stays open while the mouse is on it", (await s.bar()).volumeOpen);
  await click(0.3);
  await s.sleep(150);
  let v = await s.video();
  check("so the next click counts too", Math.abs(v.volume - 0.3) < 0.02 && !v.paused && v.counts.catcher === 0, v);

  const from = await volume();
  for (const size of [1, 2, 4, 8, 14, 20, 24, 22, 18, 14, 10, 8, 6, 4, 3, 2, 1]) {
    await s.page.mouse.wheel(0, -size);
    await s.sleep(16);
  }
  await s.sleep(100);
  const change = (await volume()) - from;
  check("a small swipe on a touchpad is a small change", change > 0.05 && change < 0.12, change);
  const before = await volume();
  for (let i = 0; i < 5; i++) await s.page.mouse.wheel(3, 0);
  await s.sleep(100);
  check("a sideways swipe changes nothing", (await volume()) === before, [before, await volume()]);
  await s.page.mouse.wheel(0, 120);
  await s.sleep(100);
  check("one notch of a wheel is 5%", Math.abs(before - (await volume()) - 0.05) < 0.001, [before, await volume()]);

  const chosen = await volume();
  await go(chosen);
  await s.page.mouse.down();
  await s.page.mouse.move(r.cx, r.y + r.height + 10, { steps: 8 });
  await s.page.mouse.up();
  await s.sleep(300);
  check("all the way down is muted", (await s.video()).muted);
  await s.page.keyboard.press("m");
  await s.sleep(400);
  v = await s.video();
  check("and sound on again brings the old volume back", !v.muted && Math.abs(v.volume - chosen) < 0.02, [v.volume, chosen]);
});

test("pop-ups can be reached when only a strip of the video is left", { path: "/" }, async (s, check) => {
  await s.page.evaluate(() => scrollBy({ top: document.querySelector("video").getBoundingClientRect().bottom - 130, behavior: "instant" }));
  await s.sleep(300);
  const x = await s.page.evaluate(() => { const r = document.querySelector("video").getBoundingClientRect(); return r.x + r.width / 2; });
  await s.page.mouse.move(x - 5, 30);
  await s.page.mouse.move(x, 30);
  await s.until(async () => (await s.bar()).mode === "bar");
  await s.sleep(200);
  check("bar on the strip", (await s.bar()).bottom < 130, await s.bar());
  const speaker = await s.box("sound");
  await s.page.mouse.move(speaker.cx, speaker.cy, { steps: 3 });
  await s.sleep(200);
  const slider = await s.box("volume");
  check("volume slider", slider.height > 80 && slider.y >= 0 && slider.y + slider.height <= 820, slider);
  const speed = await s.box("speed");
  await s.page.mouse.click(speed.cx, speed.cy);
  await s.sleep(100);
  const menu = await s.box("menu");
  check("speed menu", menu.height > 80 && menu.y >= 0 && menu.y + menu.height <= 820, menu);
  await s.page.mouse.click(menu.x + menu.width * 0.25, menu.y + menu.height - 18);
  await s.sleep(150);
  check("and its last button works", (await s.page.evaluate(() => document.querySelector("video").playbackRate)) === 1.25);
});

test("pages from right to left", { path: "/?rtl=1", scrollbars: true }, async (s, check) => {
  const v = await s.hover();
  const b = await s.bar();
  check("the bar is where the video is", Math.abs(b.stage.x - v.x) < 1 && Math.abs(b.stage.w - v.w) < 1, [b.stage, v.x, v.w]);
});
