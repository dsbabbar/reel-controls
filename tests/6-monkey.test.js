// Random clicks, keys, scrolling and slow loading, to find bugs that only show
// up in odd combinations. After every step the bar, the video and Instagram
// must agree with what a person would expect.
//
// A failure prints its seed. Repeat it with: SEED=7 STEPS=200 node tests/run.js monkey

const STEPS = Number(process.env.STEPS || 60);
const SEEDS = process.env.SEED ? process.env.SEED.split(",").map(Number) : [1, 2, 4, 6];
const PLACES = ["reels", "reels", "post", "reels", "feed"]; // which one depends on the seed
const PATHS = { reels: "/reels/", post: "/p/Code0abc/", feed: "/" };
const SPEEDS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.5, 3];
const MEDIA = "a.mp4,b.mp4,c.mp4,d.mp4,e.mp4";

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

for (const seed of SEEDS) {
  // Every second monkey has a slow connection: each jump has to load first.
  const place = process.env.PLACE || PLACES[seed % PLACES.length];
  const path = `${PATHS[place]}?media=${MEDIA}${seed % 2 ? "" : "&slow=1"}`;
  test(`monkey ${seed}, ${place}`, { path }, async (s, check) => {
    const roll = dice(seed);
    const pick = (list) => list[Math.floor(roll() * list.length)];
    // level null: any volume is fine. unsure: the same for the whole sound.
    const want = { sound: false, level: 1, speed: 1, paused: false, index: 0, unsure: false };
    const done = [];

    const key = async (k) => {
      // Outside Reels some keys only count with the mouse on the video.
      if (place !== "reels") await onVideo();
      await s.page.keyboard.press(k);
    };
    const beside = () => s.page.mouse.move(30 + roll() * 200, 300 + roll() * 400);
    const onVideo = async () => {
      const v = await s.video();
      const top = Math.max(0, v.y);
      const height = Math.min(s.page.viewportSize().height, v.y + v.h) - top;
      const x = v.x + v.w * (0.2 + roll() * 0.6);
      await s.page.mouse.move(x, top + height * (0.1 + roll() * 0.5), { steps: 2 });
      // Nobody clicks "on the video" where the volume slider is still open.
      const free = await s.until(async () => !(await s.bar()).volumeOpen, 600);
      if (!free) await s.page.mouse.move(x, top + 12);
      await s.until(async () => !(await s.bar()).volumeOpen, 600);
    };
    // The last video to scroll to. The third post in the feed has several slides,
    // and there the arrow keys show the next slide.
    const last = place === "feed" ? 1 : 4;
    const goTo = async (step, how) => {
      const next = Math.max(0, Math.min(last, want.index + step));
      await how();
      if (next !== want.index) {
        want.index = next;
        want.paused = false;
        await s.until(async () => (await s.video()).index === next, 2500);
        await s.sleep(350);
      }
    };
    const scrollTo = (index) => s.page.evaluate((i) => {
      const player = [...fake.site.players][i];
      if (player) player.root.scrollIntoView({ block: "center", behavior: "smooth" });
    }, index);
    const louder = (step) => {
      if (want.sound && want.level === null) want.unsure = true;
      const from = want.sound ? want.level : 0;
      const to = Math.round(Math.min(1, Math.max(0, from + step)) * 100) / 100;
      // All the way down brings back the volume from before you began, and when
      // that was depends on how fast the steps came. So any volume is fine then.
      if (to < 0.01) Object.assign(want, { sound: false, level: null });
      else Object.assign(want, { sound: true, level: to });
    };
    const openSlider = async () => {
      await onVideo();
      await s.sleep(200);
      const b = await s.box("sound");
      await s.page.mouse.move(b.cx, b.cy, { steps: 2 });
      await s.sleep(60);
      return s.box("volume");
    };
    // Our bar opens on top of Instagram's own buttons, so it is put aside.
    const withoutBar = async (fn) => {
      const layer = (value) => s.page.evaluate((x) => document.querySelector("[data-reel-controls]").style.setProperty("display", x, "important"), value);
      await layer("none");
      const at = await s.page.evaluate((i) => { const r = [...fake.site.players][i].speaker.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }, want.index);
      await s.page.mouse.move(at[0], at[1], { steps: 2 });
      await fn(at);
      await s.sleep(200);
      await layer("block");
      await beside();
    };
    const faster = (d) => { want.speed = SPEEDS[Math.max(0, Math.min(9, SPEEDS.indexOf(want.speed) + d))]; };
    const flip = (name) => { want[name] = !want[name]; };

    const actions = {
      "K": async () => { await key("k"); flip("paused"); },
      "Space": async () => { await key("Space"); flip("paused"); },
      "play button": async () => { await s.click("play"); flip("paused"); },
      "click on the video": async () => {
        await onVideo();
        await s.page.mouse.down();
        await s.page.mouse.up();
        flip("paused");
      },
      "M": async () => { await key("m"); flip("sound"); },
      "sound button": async () => { await s.click("sound"); flip("sound"); },
      "louder": async () => { await key("Shift+ArrowUp"); louder(0.05); },
      "softer": async () => { await key("Shift+ArrowDown"); louder(-0.05); },
      "faster": async () => { await key("]"); faster(1); },
      "slower": async () => { await key("["); faster(-1); },
      "normal speed": async () => { await key("r"); want.speed = 1; },
      "skip": async () => { await key(pick(["ArrowLeft", "ArrowRight", "j", "l", "3", "Home"])); },
      "skip button": async () => { await s.click(pick(["back", "next"])); },
      "drag the seek bar": async () => {
        await onVideo();
        await s.sleep(200);
        const t = await s.box("track");
        await s.page.mouse.move(t.x + t.width * roll(), t.cy);
        await s.page.mouse.down();
        await s.page.mouse.move(t.x + t.width * roll(), t.cy + roll() * 60, { steps: 5 });
        await s.page.mouse.up();
      },
      "next reel": () => goTo(1, () => (place === "feed" ? scrollTo(1) : key("ArrowDown"))),
      "previous reel": () => goTo(-1, () => (place === "feed" ? scrollTo(0) : key("ArrowUp"))),
      "wheel over the bar": async () => {
        if (roll() < 0.5) return goTo(1, async () => { await onVideo(); await s.sleep(200); const b = await s.box("next"); await s.page.mouse.move(b.cx, b.cy); await s.page.mouse.wheel(0, 120); });
        return goTo(-1, async () => { await onVideo(); await s.sleep(200); const b = await s.box("next"); await s.page.mouse.move(b.cx, b.cy); await s.page.mouse.wheel(0, -120); });
      },
      "wheel, then a click without moving the mouse": async () => {
        await actions["wheel over the bar"]();
        const onBar = (await s.bar()).mode === "bar"; // at the first or last reel nothing moved
        await s.page.mouse.down();
        await s.sleep(90);
        await s.page.mouse.up();
        if (!onBar) flip("paused");
      },
      "mouse beside": beside,
      "mouse on the video": onVideo,
      "slow loading": () => s.page.evaluate((i) => [...fake.site.players][i].buffer(60 + 40 * i), want.index),
      "from the video onto the bar": async () => {
        // Not a click on either of them. Held a bit longer it is Instagram's 2x.
        await onVideo();
        await s.sleep(200);
        await s.page.mouse.down();
        await s.sleep(pick([40, 650]));
        const b = await s.box(pick(["play", "sound", "next", "track", "full"]));
        await s.page.mouse.move(b.cx, b.cy, { steps: 3 });
        await s.page.mouse.up();
      },
      "several keys at the same moment": async () => {
        const keys = Array.from({ length: 2 + Math.floor(roll() * 2) }, () => pick(["k", "m", "]", "[", "Shift+ArrowUp", "Shift+ArrowDown"]));
        await onVideo();
        await s.pressTogether(...keys);
        done.push(`(${keys.join(" ")})`);
        for (const k of keys) {
          if (k === "k") flip("paused");
          if (k === "m") flip("sound");
          if (k === "]") faster(1);
          if (k === "[") faster(-1);
          if (k.startsWith("Shift")) louder(k.endsWith("Up") ? 0.05 : -0.05);
        }
      },
      "switched off and on": async () => {
        await s.sleep(500);
        await s.sw.evaluate(() => chrome.storage.sync.set({ enabled: false }));
        await s.sleep(pick([150, 400]));
        await s.sw.evaluate(() => chrome.storage.sync.set({ enabled: true }));
        await s.sleep(150);
      },
      "another page and back": async () => {
        await s.sleep(300);
        for (const where of [pick(["/stories/someone/1/", "/stories/photo/1/", "/someone/reels/", "/"]), path]) {
          await s.page.evaluate((x) => fake.goTo(x), where);
          await s.sleep(400);
        }
        await s.page.evaluate(() => { for (const p of fake.site.players) p.loop = true; });
        Object.assign(want, { index: 0, paused: false });
      },
      "double click on full screen": async () => {
        await onVideo();
        await s.sleep(200);
        const b = await s.box("full");
        await s.page.mouse.click(b.cx, b.cy, { clickCount: 2, delay: 20 });
        await s.sleep(650);
        await key("f");
        await s.sleep(400);
      },
      "in full screen": async () => {
        await onVideo();
        await s.page.keyboard.press("f");
        await s.until(() => s.isFull());
        await s.sleep(550);
        for (let n = 1 + Math.floor(roll() * 4); n > 0; n--) {
          const what = pick(["k", "m", "]", "[", "ArrowUp", "ArrowDown", "ArrowRight", "7", "click", "play", "sound", "drag"]);
          done.push(`full: ${what}`);
          if (what === "click") {
            await s.page.mouse.move(200 + roll() * 300, 100 + roll() * 300, { steps: 2 });
            await s.page.mouse.down();
            await s.page.mouse.up();
          } else if (what === "play" || what === "sound" || what === "drag") {
            await s.page.mouse.move(200 + roll() * 300, 100 + roll() * 300, { steps: 2 });
            await s.until(async () => (await s.bar()).mode === "bar");
            await s.sleep(160);
            const b = await s.box(what === "drag" ? "track" : what);
            await s.page.mouse.move(what === "drag" ? b.x + b.width * roll() : b.cx, b.cy, { steps: 2 });
            await s.page.mouse.down();
            if (what === "drag") await s.page.mouse.move(b.x + b.width * roll(), b.cy, { steps: 4 });
            await s.page.mouse.up();
          } else {
            await s.page.keyboard.press(what);
          }
          if (/^(k|click|play)$/.test(what)) flip("paused");
          if (/^(m|sound)$/.test(what)) flip("sound");
          if (what === "]") faster(1);
          if (what === "[") faster(-1);
          if (what === "ArrowUp") louder(0.05);
          if (what === "ArrowDown") louder(-0.05);
          await s.sleep(pick([0, 80, 600])); // the last one is too slow for a double click
          if (what === "click") await s.sleep(600);
        }
        const how = pick(["f", "button", "Escape"]);
        if (how === "f") await s.page.keyboard.press("f");
        else if (how === "Escape") await s.page.evaluate(() => document.exitFullscreen()); // Chrome handles that key itself
        else {
          await s.page.mouse.move(300 + roll() * 300, 200, { steps: 2 });
          await s.until(async () => (await s.bar()).mode === "bar");
          await s.sleep(160);
          const b = await s.box("full");
          await s.page.mouse.move(b.cx, b.cy, { steps: 2 });
          await s.page.mouse.down();
          await s.page.mouse.up();
        }
        await s.until(async () => !(await s.isFull()));
        await s.sleep(pick([60, 350]));
      },
      "a new visit": async () => {
        await s.sleep(pick([0, 400]));
        await s.goto(path);
        await s.page.evaluate(() => { for (const p of fake.site.players) p.loop = true; });
        Object.assign(want, { index: 0, paused: false });
        // Your sound comes back with your first click or key press.
        await onVideo();
        await s.page.keyboard.press("Home");
        await s.sleep(400);
      },
      "full screen and back": async () => { await key("f"); await s.sleep(350); await key("f"); await s.sleep(350); },
      "login window": async () => { await s.page.evaluate(() => { const close = fake.openDialog(); setTimeout(close, 150); }); await s.sleep(350); },
      "resize": async () => { await s.page.setViewportSize(pick([{ width: 1440, height: 820 }, { width: 1000, height: 700 }, { width: 700, height: 620 }])); await s.sleep(450); },
      "Instagram's speaker": async () => {
        await withoutBar((at) => s.page.mouse.click(at[0], at[1]));
        flip("sound");
      },
      "Instagram's volume slider": async () => {
        // On a paused video it can move without turning the sound on.
        if (want.paused) return;
        await withoutBar(async () => {
          await s.sleep(300);
          const r = await s.page.evaluate((i) => { const b = [...fake.site.players][i].rail.getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y, height: b.height }; }, want.index);
          await s.page.mouse.move(r.x, r.y + r.height * roll(), { steps: 2 });
          await s.page.mouse.down();
          await s.page.mouse.move(r.x, r.y + r.height * (0.05 + roll() * 0.8), { steps: 4 });
          await s.page.mouse.up();
          await s.sleep(100);
          // It keeps the focus, and then the arrow keys are for the slider.
          await s.page.evaluate(() => document.activeElement.blur());
        });
        Object.assign(want, { sound: true, level: (await s.video()).volume });
      },
      "volume slider all the way down": async () => {
        const r = await openSlider();
        await s.page.mouse.move(r.cx, r.y + r.height * roll(), { steps: 2 });
        await s.page.mouse.down();
        await s.page.mouse.move(r.cx, r.y + r.height + 12, { steps: 5 });
        await s.page.mouse.up();
        want.sound = false;
      },
      "wheel on the volume slider": async () => {
        const r = await openSlider();
        await s.page.mouse.move(r.cx, r.cy);
        const step = pick([-1, 1]);
        await s.page.mouse.wheel(0, 120 * step);
        await s.sleep(60);
        louder(-0.05 * step);
      },
      "volume slider": async () => {
        const r = await openSlider();
        const y = Math.round(r.y + r.height * (0.1 + roll() * 0.8));
        await s.page.mouse.move(r.cx, r.y + 5);
        await s.page.mouse.down();
        await s.page.mouse.move(r.cx, y, { steps: 3 });
        await s.page.mouse.up();
        Object.assign(want, { sound: true, level: Math.round(((r.y + r.height - y) / r.height) * 100) / 100 });
      },
      "speed menu": async () => {
        await s.click("speed");
        want.speed = pick([0.5, 1, 1.5, 2]);
        const o = await s.page.locator(`.menu button[data-speed="${want.speed}"]`).boundingBox();
        await s.page.mouse.click(o.x + o.width / 2, o.y + o.height / 2);
      },
      "write a comment": async () => {
        await s.page.click(".comment");
        await s.page.keyboard.type("km5 j]f ");
        await s.page.evaluate(() => document.activeElement.blur());
      },
      "another tab": async () => {
        const other = await s.ctx.newPage();
        await s.sleep(150);
        await other.close();
        await s.page.bringToFront();
      },
      "always or on hover": async () => {
        const showMode = pick(["always", "hover"]);
        await s.sw.evaluate((x) => chrome.storage.sync.set({ showMode: x }), showMode);
        await s.sleep(100);
      },
      "like": async () => { await s.page.evaluate((i) => document.querySelectorAll(".like")[i].click(), want.index); },
    };
    const wheels = ["wheel over the bar", "wheel, then a click without moving the mouse"];
    const missing = { reels: [], post: [...wheels, "next reel", "previous reel", "like", "write a comment"], feed: [...wheels, "like", "write a comment", "resize", "another page and back"] };
    const names = Object.keys(actions).filter((name) => !missing[place].includes(name));
    // Posts stop at the end unless they are told to repeat.
    await s.page.evaluate(() => { for (const p of fake.site.players) p.loop = true; });

    for (let i = 0; i < STEPS; i++) {
      // Sometimes several things at once, without waiting for each other.
      const burst = roll() < 0.3 ? 2 + Math.floor(roll() * 3) : 1;
      for (let j = 0; j < burst; j++) {
        const name = pick(names);
        done.push(name);
        await actions[name]();
      }
      let v;
      let b;
      const agrees = async () => {
        v = await s.video();
        b = await s.bar();
        const basics = v.index === want.index && v.paused === want.paused && v.rate === want.speed && b.count === 1;
        if (want.unsure) return basics;
        return (
          basics && v.muted === !want.sound &&
          (!want.sound || want.level === null || Math.abs(v.volume - want.level) < 0.011) && (want.paused || v.site === (want.sound ? "on" : "off")) &&
          (!want.sound || want.paused || want.level === null || Math.abs(v.siteVolume - want.level) < 0.1) && // it moves in steps of 10%
          (b.mode !== "bar" || (b.speed === `${want.speed}x` && b.sound.startsWith(want.sound ? "Mute" : "Turn")))
        );
      };
      // Instagram gives a paused video its sound only when it plays again.
      const good = await s.until(async () => (await agrees()) || (want.paused && (await onlySoundWaits())), 1600);
      async function onlySoundWaits() {
        return v.index === want.index && v.paused && b.count === 1 && (v.rate === want.speed || v.rate === 0) && (b.mode !== "bar" || b.sound.startsWith(want.sound ? "Mute" : "Turn"));
      }
      if (!good) {
        check(`seed ${seed}, step ${i}: everything agrees after ${done.slice(-6).join(", ")}`, false, {
          want, saw: { index: v.index, paused: v.paused, muted: v.muted, volume: v.volume, rate: v.rate, site: v.site, siteVolume: v.siteVolume, bar: [b.count, b.mode, b.speed, b.sound] },
        });
        console.log((await s.report()).split("\n").slice(-(process.env.LINES || 25)).join("\n"));
        return;
      }
      if (want.unsure || (want.sound && want.level === null && !want.paused)) {
        await s.sleep(500);
        if (want.paused) await actions["K"]();
        await s.sleep(500);
        v = await s.video();
        Object.assign(want, { unsure: false, sound: !v.muted, level: v.volume });
      }
    }
    check(`${done.length} random actions`, true);
    if (process.env.COUNT) console.log(`did ${seed}: ${done.join("; ")}`);
  });
}
