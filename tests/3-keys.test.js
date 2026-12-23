// Keyboard shortcuts.

const near = (a, b, d = 0.35) => Math.abs(a - b) < d;

test("keys on a Reels page, with the mouse beside the video", {}, async (s, check) => {
  await s.page.mouse.move(30, 500);
  const press = async (key) => {
    await s.page.keyboard.press(key);
    await s.sleep(160);
    return s.video();
  };
  let v = await press("Space");
  check("Space pauses", v.paused && v.counts.next === 0, v);
  check("and stays on this reel", v.index === 0, v.index);
  check("the bar shows for a moment", (await s.bar()).mode === "bar", (await s.bar()).mode);
  v = await press("5");
  check("5 jumps to half", near(v.time, 10, 0.1), v.time);
  v = await press("ArrowRight");
  check("right: 5 seconds on", near(v.time, 15, 0.1), v.time);
  check("with a message", (await s.bar()).toast === "+5 s", (await s.bar()).toast);
  v = await press("ArrowLeft");
  check("left: 5 seconds back", near(v.time, 10, 0.1), v.time);
  v = await press("Shift+ArrowRight");
  check("Shift: one second", near(v.time, 11, 0.1), v.time);
  v = await press("j");
  check("J: 10 seconds back", near(v.time, 1, 0.1), v.time);
  v = await press("l");
  check("L: 10 seconds on", near(v.time, 11, 0.1), v.time);
  v = await press("Home");
  check("Home: back to the start", near(v.time, 0, 0.1), v.time);
  v = await press("k");
  check("K plays", !v.paused);
  v = await press("Shift+Period");
  check("> is faster", v.rate === 1.25, v.rate);
  v = await press("]");
  check("] too", v.rate === 1.5, v.rate);
  v = await press("Shift+Comma");
  check("< is slower", v.rate === 1.25, v.rate);
  v = await press("r");
  check("R is normal", v.rate === 1, v.rate);
  const reached = v.counts.keys.filter((k) => k !== "Shift");
  check("Instagram saw none of these keys", reached.length === 0, reached);
  await s.page.keyboard.press("ArrowDown");
  await s.until(async () => (await s.video()).index === 1);
  check("the down arrow is still Instagram's", (await s.video()).index === 1);
});

test("holding a key", {}, async (s, check) => {
  // The second and later down() are repeats, like a key that is held.
  for (let i = 0; i < 7; i++) {
    await s.page.keyboard.down("k");
    await s.sleep(30);
  }
  await s.page.keyboard.up("k");
  let v = await s.video();
  check("K toggles once", v.paused);
  for (let i = 0; i < 6; i++) {
    await s.page.keyboard.down(" ");
    await s.sleep(30);
  }
  await s.page.keyboard.up(" ");
  v = await s.video();
  check("Space toggles once and never scrolls", !v.paused && v.index === 0 && v.counts.next === 0, v);
  await s.page.keyboard.press("0");
  await s.page.keyboard.press("k");
  await s.sleep(150);
  for (let i = 0; i < 3; i++) await s.page.keyboard.down("ArrowRight");
  await s.page.keyboard.up("ArrowRight");
  await s.sleep(250);
  check("the arrows do repeat", near((await s.video()).time, 15, 0.4), (await s.video()).time);
});

test("a key after using a bar button doesn't press that button again", {}, async (s, check) => {
  await s.click("next");
  const { time } = await s.video();
  await s.page.keyboard.press("Space");
  await s.sleep(200);
  let v = await s.video();
  check("Space pauses", v.paused && v.time - time < 1.5, [v.paused, v.time - time]);
  await s.page.keyboard.press("Enter");
  await s.sleep(200);
  v = await s.video();
  check("Enter does nothing", v.paused && v.time - time < 1.5, [v.paused, v.time - time]);
});

test("one picture at a time, at every frame rate", {}, async (s, check) => {
  const rates = { 0: 30, 1: 24, 2: 60, 3: 25 };
  for (let reel = 0; reel < 4; reel++) {
    if (reel) await s.nextReel();
    const fps = rates[reel];
    await s.hover();
    await s.sleep(700); // it has to see a few pictures to know the frame rate
    await s.page.keyboard.press("3");
    await s.sleep(150);
    await s.page.evaluate((i) => {
      const v = document.querySelectorAll("video")[i];
      const see = (now, info) => { window.shown = info.mediaTime; v.requestVideoFrameCallback(see); };
      v.requestVideoFrameCallback(see);
    }, reel);
    await s.page.keyboard.press(",");
    await s.sleep(250);
    const frame = () => s.page.evaluate((f) => Math.round(shown * f), fps);
    const seen = [await frame()];
    for (let i = 0; i < 8; i++) {
      await s.page.keyboard.press(".");
      await s.sleep(110);
      seen.push(await frame());
    }
    for (let i = 0; i < 4; i++) {
      await s.page.keyboard.press(",");
      await s.sleep(110);
      seen.push(await frame());
    }
    const steps = seen.slice(1).map((n, i) => n - seen[i]);
    check(`${fps} pictures a second`, steps.join() === "1,1,1,1,1,1,1,1,-1,-1,-1,-1", steps.join());
  }
});

test("shortcuts for Chrome and other alphabets", {}, async (s, check) => {
  await s.page.mouse.move(30, 500);
  await s.page.keyboard.press("Control+k");
  await s.page.keyboard.press("Alt+5");
  await s.sleep(200);
  let v = await s.video();
  check("Ctrl and Alt combinations are left alone", !v.paused && v.time < 5, v);
  const cdp = await s.ctx.newCDPSession(s.page);
  for (const type of ["keyDown", "keyUp"]) await cdp.send("Input.dispatchKeyEvent", { type, key: "к", code: "KeyK", text: type === "keyDown" ? "к" : undefined });
  await s.sleep(200);
  check("a Russian K pauses", (await s.video()).paused);
  for (const type of ["keyDown", "keyUp"]) await cdp.send("Input.dispatchKeyEvent", { type, key: "ਕ", code: "KeyK", text: type === "keyDown" ? "ਕ" : undefined });
  await s.sleep(200);
  v = await s.video();
  check("a Punjabi K plays", !v.paused);
});

test("walking through the page with Tab", {}, async (s, check) => {
  await s.page.mouse.move(30, 500);
  await s.page.evaluate(() => document.querySelector(".comment").focus());
  const focused = () => s.page.evaluate(() => document.activeElement.className);
  for (let i = 0; i < 30 && (await focused()) !== "like"; i++) await s.page.keyboard.press("Shift+Tab");
  check("reached a Like button", (await focused()) === "like", await focused());
  await s.page.keyboard.press("Space");
  await s.sleep(150);
  let v = await s.video();
  check("Space presses it", v.counts.like === 1 && !v.paused, v.counts);
  await s.page.keyboard.press("k");
  await s.sleep(150);
  check("K still pauses", (await s.video()).paused);
  await s.page.mouse.click(30, 500);
  await s.page.keyboard.press("Space");
  await s.sleep(150);
  check("after a click Space is for the video again", !(await s.video()).paused);
});

test("shortcuts switched off", { settings: { shortcuts: false } }, async (s, check) => {
  await s.hover();
  await s.page.keyboard.press("k");
  await s.page.keyboard.press("5");
  await s.sleep(200);
  const v = await s.video();
  check("keys do nothing", !v.paused && v.time < 5, v);
  check("Instagram gets them", v.counts.keys.join() === "k,5", v.counts.keys);
});
