// Test: sound on carries over to the next reel (mock Instagram reels feed).
// Run: node tests/sound.js   (needs playwright and ffmpeg)
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFileSync } = require('child_process');
const EXT = path.resolve(__dirname, '..');
const SP = fs.mkdtempSync(path.join(os.tmpdir(), 'reel-controls-'));
execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=360x640:rate=30:duration=20',
  '-f', 'lavfi', '-i', 'sine=frequency=440:duration=20', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac',
  '-movflags', '+faststart', '-shortest', path.join(SP, 'test.mp4')]);
const vid = fs.readFileSync(path.join(SP, 'test.mp4'));

// Like Instagram: every reel starts muted; the visible reel plays, the others
// are paused and muted; a speaker button on the reel toggles sound.
const HTML = `<!doctype html><html><body style="margin:0;background:#000">
<div id="feed" style="height:100vh;overflow-y:scroll;scroll-snap-type:y mandatory">
${[1, 2, 3].map(i => `<div style="height:100vh;display:flex;justify-content:center;align-items:center;scroll-snap-align:start">
  <div style="position:relative;width:340px;height:600px">
    <video id="v${i}" src="/media/test.mp4" muted loop playsinline style="width:100%;height:100%"></video>
    <div style="position:absolute;inset:0"></div>
    <button id="spk${i}" style="position:absolute;right:10px;bottom:90px">speaker</button>
  </div></div>`).join('')}
</div>
<button id="next" style="position:fixed;right:20px;top:50%">next</button>
<script>
  const vids = [...document.querySelectorAll('video')];
  vids.forEach((v, i) => document.getElementById('spk' + (i + 1)).onclick = () => { v.muted = !v.muted; });
  new IntersectionObserver(es => es.forEach(e => {
    const v = e.target;
    if (e.isIntersecting) { v.muted = true; v.play().catch(() => {}); }
    else { v.pause(); v.muted = true; }
  }), { threshold: 0.6 }).observe && vids.forEach(v => io.observe(v));
</script></body></html>`.replace('.observe && vids.forEach(v => io.observe(v))', '');

(async () => {
  const ctx = await chromium.launchPersistentContext(path.join(SP, 'profile'), {
    channel: 'chromium', headless: true, viewport: { width: 900, height: 700 },
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`],
  });
  await ctx.route('https://www.instagram.com/**', r => r.request().url().endsWith('.mp4')
    ? r.fulfill({ contentType: 'video/mp4', body: vid })
    : r.fulfill({ contentType: 'text/html', body: HTML }));
  const page = await ctx.newPage();
  page.on('pageerror', e => console.log('PAGEERROR', e.message));
  const ok = (name, cond) => { console.log((cond ? 'PASS ' : 'FAIL ') + name); if (!cond) process.exitCode = 1; };
  const state = (i) => page.$eval('#v' + i, v => ({ muted: v.muted, paused: v.paused, volume: +v.volume.toFixed(2) }));
  const goTo = async (i) => { await page.$eval('#v' + i, v => v.scrollIntoView()); await page.waitForTimeout(900); };
  const sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent('serviceworker');
  const stored = () => sw.evaluate(() => chrome.storage.sync.get(null));

  const setup = async () => {
    await page.goto('https://www.instagram.com/reels/');
    await page.evaluate(() => {
      window.io = new IntersectionObserver(es => es.forEach(e => {
        const v = e.target;
        if (e.isIntersecting) { v.muted = true; v.play().catch(() => {}); } else { v.pause(); v.muted = true; }
      }), { threshold: 0.6 });
      document.querySelectorAll('video').forEach(v => io.observe(v));
    });
    await page.waitForTimeout(1200);
  };
  await setup();

  let s = await state(1);
  ok('reel 1 starts muted and playing', s.muted && !s.paused);

  // 1) Unmute with Instagram's own speaker button.
  await page.click('#spk1');
  await page.waitForTimeout(500);
  ok('reel 1 unmuted', !(await state(1)).muted);
  ok('sound-on remembered', (await stored()).soundOn === true);

  // 2) Scroll to reel 2: it should play with sound.
  await goTo(2);
  s = await state(2);
  ok('reel 2 plays unmuted (' + JSON.stringify(s) + ')', !s.paused && !s.muted);
  ok('reel 1 paused', (await state(1)).paused);

  // 3) Set volume with the slider; reel 3 keeps that level.
  await page.mouse.move(450, 300);
  await page.waitForTimeout(200);
  await page.$eval('.rc-vol-slider input', i => { i.value = '0.4'; i.dispatchEvent(new Event('input', { bubbles: true })); });
  await goTo(3);
  s = await state(3);
  ok('reel 3 unmuted at 40% (' + JSON.stringify(s) + ')', !s.muted && s.volume === 0.4);

  // 4) Mute with M; going back to reel 2 stays muted.
  await page.mouse.move(450, 300);
  await page.keyboard.press('m');
  await page.waitForTimeout(500);
  ok('sound-off remembered', (await stored()).soundOn === false);
  await goTo(2);
  s = await state(2);
  ok('reel 2 now muted (' + JSON.stringify(s) + ')', s.muted && !s.paused);

  // 5) Unmute again, reload: no sound until the user interacts, then sound.
  await page.mouse.move(450, 300);
  await page.keyboard.press('m');
  await page.waitForTimeout(500);
  const p2 = await ctx.newPage();
  await page.close();
  const page2 = p2;
  await page2.goto('https://www.instagram.com/reels/');
  await page2.evaluate(() => {
    window.io = new IntersectionObserver(es => es.forEach(e => {
      const v = e.target;
      if (e.isIntersecting) { v.muted = true; v.play().catch(() => {}); } else { v.pause(); v.muted = true; }
    }), { threshold: 0.6 });
    document.querySelectorAll('video').forEach(v => io.observe(v));
  });
  await page2.waitForTimeout(1200);
  s = await page2.$eval('#v1', v => ({ muted: v.muted, paused: v.paused }));
  // Before the user interacts, Chrome forbids unmuted autoplay, so the
  // extension must wait (and never leave the reel paused). If Chrome already
  // counts the tab as activated, sound may come on straight away.
  const active = await page2.evaluate(() => navigator.userActivation.hasBeenActive);
  ok('fresh page: playing, sound only if Chrome allows it (activated=' + active + ')', !s.paused && s.muted === !active);
  await page2.mouse.click(100, 100);
  await page2.waitForTimeout(400);
  s = await page2.$eval('#v1', v => ({ muted: v.muted, paused: v.paused, volume: +v.volume.toFixed(2) }));
  ok('after first click: sound on at 40% (' + JSON.stringify(s) + ')', !s.muted && !s.paused && s.volume === 0.4);

  // 6) Feature off: next reel stays muted.
  await sw.evaluate(() => chrome.storage.sync.set({ keepSound: false }));
  await page2.waitForTimeout(200);
  await page2.$eval('#v2', v => v.scrollIntoView());
  await page2.waitForTimeout(900);
  s = await page2.$eval('#v2', v => ({ muted: v.muted, paused: v.paused }));
  ok('keepSound off: reel 2 muted', s.muted && !s.paused);

  await ctx.close();
})();
