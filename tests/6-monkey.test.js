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
    const want = { sound: false, level: 1, speed: 1, paused: false, index: 0 };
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
      await s.page.mouse.move(v.x + v.w * (0.2 + roll() * 0.6), top + height * (0.1 + roll() * 0.5), { steps: 2 });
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
      const from = want.sound ? want.level : 0;
      const to = Math.round(Math.min(1, Math.max(0, from + step)) * 100) / 100;
      if (to < 0.01) want.sound = false;
      else Object.assign(want, { sound: true, level: to });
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
      "full screen and back": async () => { await key("f"); await s.sleep(350); await key("f"); await s.sleep(350); },
      "login window": async () => { await s.page.evaluate(() => { const close = fake.openDialog(); setTimeout(close, 150); }); await s.sleep(350); },
      "resize": async () => { await s.page.setViewportSize(pick([{ width: 1440, height: 820 }, { width: 1000, height: 700 }, { width: 700, height: 620 }])); await s.sleep(450); },
      "Instagram's speaker": async () => {
        // Our bar opens on top of it, so it is put aside for a moment.
        const layer = (value) => s.page.evaluate((x) => document.querySelector("[data-reel-controls]").style.setProperty("display", x, "important"), value);
        await layer("none");
        const at = await s.page.evaluate((i) => { const r = [...fake.site.players][i].speaker.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }, want.index);
        await s.page.mouse.move(at[0], at[1]);
        await s.page.mouse.click(at[0], at[1]);
        await s.sleep(200);
        await layer("block");
        await beside();
        flip("sound");
      },
      "volume slider": async () => {
        await onVideo();
        await s.sleep(200);
        const b = await s.box("sound");
        await s.page.mouse.move(b.cx, b.cy, { steps: 2 });
        await s.sleep(60);
        const r = await s.box("volume");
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
    const missing = { reels: [], post: [...wheels, "next reel", "previous reel", "like", "write a comment"], feed: [...wheels, "like", "write a comment", "resize"] };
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
        return (
          v.index === want.index && v.paused === want.paused && v.muted === !want.sound && v.rate === want.speed &&
          (!want.sound || Math.abs(v.volume - want.level) < 0.011) && (want.paused || v.site === (want.sound ? "on" : "off")) &&
          (!want.sound || want.paused || Math.abs(v.siteVolume - want.level) < 0.1) && // it moves in steps of 10%
          b.count === 1 && (b.mode !== "bar" || (b.speed === `${want.speed}x` && b.sound.startsWith(want.sound ? "Mute" : "Turn")))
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
    }
    check(`${done.length} random actions`, true);
  });
}
