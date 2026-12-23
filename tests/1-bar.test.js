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
  const swipe = async () => {
    for (const size of [6, 30, 80, 120, 105, 90, 78, 67, 58, 50, 43, 37, 32, 27, 23, 20, 17, 14, 12, 10, 8, 7, 6, 5, 4, 3, 3, 2, 2, 1, 1, 1]) {
      await s.page.mouse.wheel(0, size);
      await s.sleep(30);
    }
  };
  await s.hover();
  const b = await s.box("next");
  await s.page.mouse.move(b.cx, b.cy, { steps: 3 });
  await swipe();
  await s.sleep(900);
  check("a touchpad swipe over the bar is one reel", (await s.video()).index === 2, (await s.video()).index);
  await s.hover();
  await s.page.mouse.move(b.cx, b.cy, { steps: 3 });
  await s.page.mouse.wheel(0, -120);
  await s.sleep(1100);
  check("and back", (await s.video()).index === 1, (await s.video()).index);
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
