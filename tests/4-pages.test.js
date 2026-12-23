// Every kind of page: small windows, pop-ups, posts, the feed, stories, grids.

const overlaps = (a, b) => a.x < b.right - 1 && a.right > b.x + 1 && a.y < b.bottom - 1 && a.bottom > b.y + 1;

// The boxes of Instagram's own buttons and links on the current video.
const inside = (s) =>
  s.page.evaluate(() =>
    [...document.querySelectorAll(".inside a, .inside [role=button], .reply")]
      .map((el) => { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, right: r.right, bottom: r.bottom, what: el.textContent || el.className }; })
      .filter((r) => r.right > r.x && r.y >= 0 && r.bottom <= innerHeight)
  );

for (const viewport of [{ width: 1000, height: 700 }, { width: 480, height: 800 }, { width: 900, height: 560 }]) {
  test(`small window ${viewport.width}x${viewport.height}: the bar stays off Instagram's buttons`, { viewport }, async (s, check) => {
    const v = await s.hover(0.3);
    const b = await s.bar();
    const theirs = await inside(s);
    check("the caption is inside the video here", theirs.length >= 3, theirs.length);
    check("nothing is covered", !theirs.some((r) => overlaps(b, r)), { b, hit: theirs.filter((r) => overlaps(b, r)) });
    check("the bar is still inside the video", b.x >= v.x && b.right <= v.x + v.w && b.y > v.y && b.bottom <= v.y + v.h, b);
    let right = b.x;
    for (const name of ["play", "back", "next", "time", "sound", "speed", "full"]) {
      const p = await s.box(name);
      check(`${name} fits`, p.x >= right - 0.5 && p.x + p.width <= b.right + 0.5, { x: p.x, w: p.width, right, bar: b.right });
      right = p.x + p.width;
    }
    const at = await s.page.evaluate(() => { const r = [...document.querySelectorAll(".follow")][0].getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; });
    await s.page.mouse.move(at[0], at[1], { steps: 4 });
    await s.sleep(500);
    await s.page.mouse.click(at[0], at[1]);
    check("Follow can be clicked", (await s.video()).counts.follow === 1, (await s.video()).counts);
  });
}

// Very small windows, and a video of more than an hour with its long times.
for (const [what, viewport, path] of [
  ["a tiny window", { width: 700, height: 420 }, "/reels/"],
  ["a very low window", { width: 700, height: 400 }, "/reels/"],
  ["a video of over an hour", { width: 1440, height: 820 }, "/reels/?media=long.mp4,a.mp4"],
  ["a video of over an hour in a small window", { width: 1000, height: 600 }, "/reels/?media=long.mp4,a.mp4"],
]) {
  test(`the bar fits: ${what}`, { viewport, path }, async (s, check) => {
    const v = await s.hover(0.3);
    await s.page.keyboard.press("9"); // the longest time
    await s.sleep(250);
    const b = await s.bar();
    check("bar", b.mode === "bar" && b.x >= v.x && b.right <= v.x + v.w, [b.mode, b.x, b.right, v.x, v.w]);
    let right = b.x;
    const shown = [];
    for (const name of ["play", "back", "next", "time", "sound", "speed", "shot", "pip", "full"]) {
      if (!(await s.part(name).isVisible())) continue;
      const p = await s.box(name);
      shown.push(name);
      check(`${name} is inside and overlaps nothing`, p.x >= right - 0.5 && p.x + p.width <= b.right + 0.5, { x: p.x, w: p.width, right, bar: b.right });
      right = p.x + p.width;
    }
    check("the most important buttons are there", ["play", "sound", "speed", "full"].every((x) => shown.includes(x)), shown);
  });
}

test("a login window or other pop-up hides the bar", { settings: { showMode: "always" } }, async (s, check) => {
  await s.until(async () => (await s.bar()).mode === "bar");
  check("always visible, without the mouse", (await s.bar()).mode === "bar");
  await s.page.evaluate(() => { window.closeIt = fake.openDialog(); });
  await s.sleep(1100);
  check("hidden while a pop-up is open", (await s.bar()).mode === "none", (await s.bar()).mode);
  const v = await s.video();
  await s.page.mouse.move(v.x + v.w / 2, v.y + v.h / 2);
  await s.sleep(300);
  check("also with the mouse there", (await s.bar()).mode === "none", (await s.bar()).mode);
  await s.page.evaluate(() => closeIt());
  await s.sleep(1100);
  check("back afterwards", (await s.bar()).mode === "bar", (await s.bar()).mode);
});

test("always visible", { settings: { showMode: "always" } }, async (s, check) => {
  await s.sleep(3000);
  check("stays without the mouse", (await s.bar()).mode === "bar", (await s.bar()).mode);
  const first = await s.bar();
  await s.page.keyboard.press("ArrowDown");
  await s.until(async () => (await s.video()).index === 1);
  await s.sleep(700);
  const b = await s.bar();
  const v = await s.video();
  check("follows to the next reel", b.mode === "bar" && b.x > v.x && b.bottom <= v.y + v.h && Math.abs(b.y - first.y) < 2, b);
  await s.page.keyboard.press("k");
  await s.sleep(200);
  check("and controls it", (await s.video()).paused);
});

test("a single post", { path: "/p/DhOlP51B5Ej/" }, async (s, check) => {
  await s.hover();
  check("has the bar", (await s.bar()).mode === "bar");
  await s.page.keyboard.press("ArrowRight");
  await s.sleep(200);
  check("arrow keys skip while the mouse is on the video", (await s.video()).time > 5, (await s.video()).time);
  await s.page.mouse.move(20, 760);
  await s.sleep(200);
  const { time } = await s.video();
  await s.page.keyboard.press("ArrowRight");
  await s.page.keyboard.press("Space");
  await s.sleep(200);
  let v = await s.video();
  check("not when it is somewhere else", v.time - time < 1 && !v.paused, v.time - time);
  await s.page.keyboard.press("k");
  await s.sleep(150);
  check("K works anywhere on the page", (await s.video()).paused);
  await s.page.keyboard.press("k");
  await s.click("sound");
  v = await s.video();
  check("sound", !v.muted && v.icon === "Audio is playing", v);
});

test("a post that opens on top of a page keeps its arrow keys", { path: "/someone/" }, async (s, check) => {
  await s.page.evaluate(() => fake.openPostDialog());
  await s.sleep(600);
  const at = await s.page.evaluate(() => { const r = document.querySelector(".modal video").getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 3]; });
  await s.page.mouse.move(at[0] - 5, at[1]);
  await s.page.mouse.move(at[0], at[1]);
  await s.sleep(300);
  check("bar on the pop-up's video", (await s.bar()).mode === "bar", (await s.bar()).mode);
  const time = () => s.page.evaluate(() => document.querySelector(".modal video").currentTime);
  const before = await time();
  await s.page.keyboard.press("ArrowRight");
  await s.sleep(200);
  check("right arrow went to Instagram (next post)", (await time()) - before < 1 && (await s.video()).counts.keys.includes("ArrowRight"), (await s.video()).counts.keys);
  await s.page.keyboard.press("l");
  await s.sleep(200);
  check("L still skips", (await time()) - before > 9, (await time()) - before);
});

test("the feed", { path: "/" }, async (s, check) => {
  const v = await s.hover();
  check("bar on the first video", (await s.bar()).mode === "bar");
  await s.click("sound");
  check("sound on", !(await s.video()).muted);
  await s.page.mouse.move(v.x + v.w / 2, v.y + 200);
  await s.page.mouse.wheel(0, 640);
  await s.sleep(900);
  let w = await s.video();
  check("the next video in the feed has sound too", w.index === 1 && !w.muted && !w.paused, w);
  check("only one plays", (await s.page.evaluate(() => [...document.querySelectorAll("video")].filter((x) => !x.paused).length)) === 1);
  await s.hover();
  const n = await s.box("next");
  await s.page.mouse.move(n.cx, n.cy);
  const y = await s.page.evaluate(() => scrollY);
  await s.page.mouse.wheel(0, 100);
  await s.sleep(300);
  check("the wheel over the bar scrolls the feed", (await s.page.evaluate(() => scrollY)) - y === 100, (await s.page.evaluate(() => scrollY)) - y);
  await s.page.mouse.move(30, 400);
  const top = await s.page.evaluate(() => scrollY);
  await s.page.keyboard.press("Space");
  await s.sleep(500);
  check("Space beside a video scrolls the page as usual", (await s.page.evaluate(() => scrollY)) > top + 100);
});

test("a carousel in the feed keeps its arrow keys", { path: "/" }, async (s, check) => {
  await s.page.evaluate(() => document.querySelector(".carousel").scrollIntoView({ block: "center" }));
  await s.sleep(900);
  await s.hover();
  check("bar", (await s.bar()).mode === "bar", (await s.bar()).mode);
  const before = await s.video();
  await s.page.keyboard.press("ArrowRight");
  await s.sleep(800);
  const v = await s.video();
  check("right arrow shows the next slide", v.index === before.index + 1, [before.index, v.index]);
  await s.hover();
  await s.click("next");
  check("our button still skips", (await s.video()).time > 5, (await s.video()).time);
  const arrow = await s.page.locator(".carousel .next").boundingBox();
  await s.page.mouse.click(arrow.x + 15, arrow.y + 15);
  check("Instagram's arrow button can be clicked", (await s.video()).counts.next === 1);
});

test("stories", { path: "/stories/someone/123/" }, async (s, check) => {
  const v = await s.hover(0.5);
  const b = await s.bar();
  check("bar", b.mode === "bar", b.mode);
  const theirs = await inside(s);
  check("above the reply box", theirs.length === 1 && !theirs.some((r) => overlaps(b, r)), { b, theirs });
  check("inside the story", b.x >= v.x && b.right <= v.x + v.w);
  await s.page.keyboard.press("Space");
  await s.sleep(200);
  let w = await s.video();
  check("Space is Instagram's own pause", w.paused && w.counts.keys.includes(" "), w.counts.keys);
  await s.page.keyboard.press("Space");
  await s.page.keyboard.press("ArrowRight");
  await s.sleep(200);
  w = await s.video();
  check("arrows go to the next story", w.counts.next === 1 && w.time < 4, w);
  await s.page.keyboard.press("m");
  await s.sleep(250);
  w = await s.video();
  check("M turns the sound on, and Instagram knows", !w.muted && w.site === "on", w);
  await s.page.keyboard.press("m");
  await s.sleep(250);
  w = await s.video();
  check("and off", w.muted && w.site === "off", w);
  await s.page.keyboard.press("l");
  await s.sleep(200);
  check("L skips", (await s.video()).time > 9, (await s.video()).time);
});

test("small previews in a profile grid get no bar", { path: "/someone/reels/" }, async (s, check) => {
  const v = await s.video();
  await s.page.mouse.move(v.x + 50, v.y + 50);
  await s.page.mouse.move(v.x + 60, v.y + 60);
  await s.sleep(400);
  check("no bar", (await s.bar()).mode === "none", (await s.bar()).mode);
  await s.page.keyboard.press("k");
  check("no keys", !(await s.video()).paused);
});
