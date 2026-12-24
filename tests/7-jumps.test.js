// Random jumps through reels that load in pieces, over a connection that gets
// faster and slower. Every jump must end up where a person would expect it.
//
// A failure prints its seed. Repeat it with: SEED=7 STEPS=100 node tests/run.js jumps
// (ALL=1 also prints everything it did, LINES=200 more of the diary.)

const { dice } = require("./lib");
const STEPS = Number(process.env.STEPS || 25);
const SEEDS = process.env.SEED ? process.env.SEED.split(",").map(Number) : [1, 2, 3, 4];
const SPEEDS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.5, 3];

// Written down in the page, for when something goes wrong.
const before = () => {
  window.trace = [];
  const native = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, "currentTime").get;
  for (const type of ["reel-controls:jump", "seeking", "seeked", "pause", "play", "ended"]) {
    document.addEventListener(type, (e) => {
      if (e.target.localName !== "video") return;
      const { buffered } = e.target;
      const loaded = Array.from({ length: buffered.length }, (_, i) => `${buffered.start(i).toFixed(1)}-${buffered.end(i).toFixed(1)}`).join(" ");
      trace.push(`${(performance.now() / 1000).toFixed(2).padStart(8)}  ${type.replace("reel-controls:", "ask to ")} ${e.detail ? e.detail.toFixed(2) : ""} at ${native.call(e.target).toFixed(2)}, loaded ${loaded}`);
    }, true);
  }
};

for (const seed of SEEDS) {
  const path = `/reels/?media=a.mp4,b.mp4,c.mp4,d.mp4&pieces=${3 + (seed % 4)}`;
  test(`jumps ${seed}`, { path, before }, async (s, check) => {
    const roll = dice(seed);
    const pick = (list) => list[Math.floor(roll() * list.length)];
    const done = [];
    let paused = false;
    let speed = 1;
    let index = 0;

    // Where the video should be: from `low` to `high` at the moment `at`. After
    // that it may have played on, but it may also have been loading.
    let v = await s.video();
    let low, high, at;
    const played = () => (paused ? 0 : ((Date.now() - at) / 1000) * speed);
    const here = async () => {
      at = Date.now();
      v = await s.video();
      low = high = v.time;
    };
    const limit = (t) => Math.min(v.duration - 0.1, Math.max(0, t));
    const fits = (t) => {
      const most = high + played() + 0.2;
      const again = most > v.duration - 0.1 && t < most - v.duration + 0.4; // it started over
      return (t > low - 0.15 && t < most) || again;
    };

    // The end is reported after the action, so a slow computer only makes the
    // range wider.
    const to = async (part, action) => {
      const start = Date.now();
      await action();
      low = high = limit(part * v.duration);
      at = start;
    };
    const by = async (seconds, action) => {
      if (high + played() > v.duration - 0.6) await landed(); // or did it start over?
      const start = Date.now();
      await action();
      high = limit(high + played() + seconds);
      low = limit(low + seconds);
      at = start;
    };
    const soFar = () => {
      high += played();
      at = Date.now();
    };

    async function landed() {
      for (;;) {
        await s.until(async () => !(await s.video()).seeking, 8000);
        const good = await s.until(async () => {
          v = await s.video();
          return fits(v.time) && v.paused === paused && v.rate === speed && v.index === index;
        }, 700);
        if (!good) return false;
        await here();
        if (paused || v.time < v.duration - 0.8) return true;
        await s.sleep(900 / speed); // so close to the end the next jump would be a gamble
        low = 0;
        high = v.duration;
      }
    }

    const press = (key) => () => s.page.keyboard.press(key);
    const onBar = async () => { await s.hover(0.3); return s.box("track"); };
    const actions = {
      "a number": async () => { const n = Math.floor(roll() * 10); done.push(n); await to(n / 10, press(String(n))); },
      "a small step": async () => { const d = pick([-1, 1]); done.push(d); await by(d, press(d < 0 ? "Shift+ArrowLeft" : "Shift+ArrowRight")); },
      "a step": async () => { const d = pick([-5, 5]); done.push(d); await by(d, press(d < 0 ? "ArrowLeft" : "ArrowRight")); },
      "a big step": async () => { const d = pick([-10, 10]); done.push(d); await by(d, press(d < 0 ? "j" : "l")); },
      "Home": () => to(0, press("Home")),
      "skip button": async () => {
        const [name, d] = pick([["back", -5], ["next", 5]]);
        done.push(d);
        await onBar();
        const b = await s.box(name);
        await s.page.mouse.move(b.cx, b.cy);
        await by(d, () => s.page.mouse.click(b.cx, b.cy));
      },
      "click on the seek bar": async () => {
        const track = await onBar();
        const x = Math.round(track.x + track.width * roll());
        done.push(((x - track.x) / track.width * v.duration).toFixed(1));
        await to((x - track.x) / track.width, () => s.page.mouse.click(x, track.cy));
      },
      "drag": async () => {
        const track = await onBar();
        let x = Math.round(track.x + track.width * roll());
        await s.page.mouse.move(x, track.cy);
        await to((x - track.x) / track.width, async () => {
          await s.page.mouse.down();
          for (let n = 1 + Math.floor(roll() * 4); n > 0; n--) {
            x = Math.round(track.x + track.width * roll());
            await s.page.mouse.move(x, track.cy + roll() * 50, { steps: 1 + Math.floor(roll() * 12) });
            await s.sleep(pick([0, 60, 300, 900]));
          }
          done.push(((x - track.x) / track.width * v.duration).toFixed(1));
        });
        await to((x - track.x) / track.width, () => s.page.mouse.up());
      },
      "K": async () => { await s.page.keyboard.press("k"); soFar(); paused = !paused; },
      "speed": async () => {
        const next = SPEEDS[SPEEDS.indexOf(speed) + pick([-1, 1, 1])];
        if (!next || next < 0.5 || next > 2.5) return;
        soFar();
        await s.page.keyboard.press(next > speed ? "]" : "[");
        const both = [speed, next];
        speed = Math.max(...both); // while it changes
        soFar();
        speed = both[1];
      },
      "connection": async () => { const wait = pick([5, 70, 200, 450]); done.push(`${wait} ms`); await s.page.evaluate((x) => { fake.wait = x; }, wait); },
      "another reel": async () => {
        const step = index === 0 ? 1 : index === 3 ? -1 : pick([-1, 1]);
        await s.page.keyboard.press(step > 0 ? "ArrowDown" : "ArrowUp");
        index += step;
        paused = false;
        await s.until(async () => { v = await s.video(); return v.index === index && !v.paused && !v.seeking; }, 4000);
        await s.sleep(400);
        await here();
      },
    };
    const jumps = ["a number", "a number", "a small step", "a step", "a step", "a big step", "Home", "skip button", "click on the seek bar", "click on the seek bar", "drag", "drag"];
    const others = ["K", "speed", "connection", "another reel"];

    await here();
    for (let i = 0; i < STEPS; i++) {
      for (let n = 1 + Math.floor(roll() * 4); n > 0; n--) {
        const name = roll() < 0.8 ? pick(jumps) : pick(others);
        done.push(name);
        await actions[name]();
        await s.sleep(pick([0, 0, 40, 150, 400]));
      }
      const good = await landed();
      let bar;
      const agrees = await s.until(async () => { // it is drawn 30 times a second
        bar = await s.bar();
        const [, minutes, seconds] = /^(\d+):(\d+)/.exec(bar.time || "") || [];
        const shown = Number(minutes) * 60 + Number(seconds);
        const { time, duration } = await s.video();
        return bar.mode !== "bar" || Math.abs(shown - Math.floor(time)) <= 1 || time < 1.5 || time > duration - 1.5;
      }, 250);
      if (good && agrees) continue;
      check(`seed ${seed}, step ${i}: ${good ? "the bar shows the right time" : "the jump lands there"} after ${done.slice(-12).join(", ")}`, false, {
        want: { low, high, after: ((Date.now() - at) / 1000).toFixed(2), paused, speed, index },
        saw: { time: v.time, duration: v.duration, seeking: v.seeking, paused: v.paused, rate: v.rate, index: v.index, bar: bar.time, skipped: v.counts.skipped },
      });
      if (process.env.ALL) console.log(`Everything it did: ${done.join("; ")}`);
      const last = (text) => text.slice(-(process.env.LINES || 25)).join("\n");
      console.log(`${last((await s.report()).split("\n"))}\n\nIn the page:\n${last(await s.page.evaluate(() => trace))}`);
      return;
    }
    check(`${done.length} random jumps`, true);
  });
}
