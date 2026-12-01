// End-to-end test: loads the extension in Chromium against a mock Instagram page.
// Run: node tests/e2e.js   (needs playwright and ffmpeg)
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFileSync } = require('child_process');
const EXT = path.resolve(__dirname, '..');
const SP = fs.mkdtempSync(path.join(os.tmpdir(), 'reel-controls-'));
// Mock Instagram page: a video under a full-size click-catching overlay.
const HTML = '<!doctype html><html><body style="margin:0;background:#000">\n<div id="mount" style="display:flex;justify-content:center;padding-top:20px">\n <div style="position:relative;width:405px;height:720px">\n  <video id="v" src="https://scontent.cdninstagram.com/test.mp4" autoplay muted loop playsinline style="width:100%;height:100%;object-fit:cover"></video>\n  <div id="overlay" style="position:absolute;inset:0" onclick="window.igClicks=(window.igClicks||0)+1"></div>\n </div>\n</div>\n<input id="txt" style="position:fixed;top:0;left:0">\n</body></html>\n';
execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=540x960:rate=30:duration=30',
  '-f', 'lavfi', '-i', 'sine=frequency=440:duration=30', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac',
  '-movflags', '+faststart', '-shortest', path.join(SP, 'test.mp4')]);
(async () => {
  const ctx = await chromium.launchPersistentContext(SP + '/profile', {
    channel: 'chromium', headless: true, acceptDownloads: true, viewport: { width: 1000, height: 780 },
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--autoplay-policy=no-user-gesture-required'],
  });
  const vid = fs.readFileSync(SP + '/test.mp4');
  await ctx.route('https://www.instagram.com/**', r => r.fulfill({ contentType: 'text/html', body: HTML }));
  await ctx.route('https://scontent.cdninstagram.com/**', async r => {
    const range = r.request().headers()['range'];
    if (range) { const m = /bytes=(\d+)-(\d*)/.exec(range); const s=+m[1], e = m[2]? +m[2] : vid.length-1;
      return r.fulfill({ status: 206, headers: { 'Content-Type':'video/mp4','Accept-Ranges':'bytes','Content-Range':`bytes ${s}-${e}/${vid.length}`}, body: vid.subarray(s,e+1)}); }
    r.fulfill({ status: 200, headers: {'Content-Type':'video/mp4','Accept-Ranges':'bytes'}, body: vid });
  });
  const page = await ctx.newPage();
  page.on('pageerror', e => console.log('PAGEERROR', e.message));
  page.on('console', m => m.type()==='error' && console.log('CONSOLE', m.text()));
  await page.goto('https://www.instagram.com/reel/ABC123/');
  await page.waitForFunction(() => document.getElementById('v').readyState >= 2);
  const ok = (name, cond) => console.log((cond ? 'PASS ' : 'FAIL ') + name);
  ok('root injected', await page.$('#rc-root') !== null);
  ok('bar hidden before hover', !(await page.$eval('.rc-bar', e => e.classList.contains('rc-visible'))));
  await page.mouse.move(500, 300);
  await page.waitForTimeout(300);
  ok('bar visible on hover', await page.$eval('.rc-bar', e => e.classList.contains('rc-visible')));
  const bb = await page.$eval('.rc-bar', e => { const r = e.getBoundingClientRect(); return {x:r.x,y:r.y,w:r.width,h:r.height}; });
  console.log('bar rect', JSON.stringify(bb));
    // click seek bar at 50%
  const tr = await page.$eval('.rc-rail', e => { const r=e.getBoundingClientRect(); return {x:r.x,y:r.y,w:r.width,h:r.height}; });
  await page.mouse.move(tr.x + tr.w*0.5, tr.y+2);
  await page.mouse.down(); await page.mouse.up();
  await page.waitForTimeout(200);
  let t = await page.$eval('#v', v => v.currentTime);
  ok('click seek to ~15s ('+t.toFixed(2)+')', t > 14 && t < 16.5);
  ok('click did not reach IG overlay', !(await page.evaluate(() => window.igClicks)));
  // drag
  await page.mouse.move(tr.x + tr.w*0.2, tr.y+2); await page.mouse.down();
  await page.mouse.move(tr.x + tr.w*0.8, tr.y+2, {steps:5});
  await page.mouse.up(); await page.waitForTimeout(200);
  t = await page.$eval('#v', v => v.currentTime);
  ok('drag seek to ~24s ('+t.toFixed(2)+')', t > 23 && t < 25.5);
  // keys
  await page.mouse.move(500, 300);
  let before = await page.$eval('#v', v => v.currentTime);
  await page.keyboard.press('ArrowLeft'); t = await page.$eval('#v', v => v.currentTime);
  ok('ArrowLeft -5s', Math.abs((before - t) - 5) < 0.6);
  await page.keyboard.press('5'); t = await page.$eval('#v', v => v.currentTime);
  ok('key 5 -> 50%', Math.abs(t - 15) < 0.5);
  await page.keyboard.press('k'); ok('k pauses', await page.$eval('#v', v => v.paused));
  await page.keyboard.press('.'); const t2 = await page.$eval('#v', v => v.currentTime);
  ok('frame step', t2 > t && t2 - t < 0.1);
  await page.keyboard.press(']'); await page.keyboard.press(']');
  ok('speed up to 1.5', await page.$eval('#v', v => v.playbackRate) === 1.5);
  await page.waitForTimeout(100); // label updates on the next frame
  ok('speed label', (await page.textContent('.rc-speed')) === '1.5x');
  await page.keyboard.press('m'); ok('m unmutes', !(await page.$eval('#v', v => v.muted)));
  await page.keyboard.press('Shift+ArrowDown'); ok('volume down', Math.abs(await page.$eval('#v', v => v.volume) - 0.9) < 0.01);
  // typing in input is ignored
  await page.click('#txt'); before = await page.$eval('#v', v => v.currentTime);
  await page.keyboard.type('k5'); ok('typing ignored', await page.$eval('#v', v => v.currentTime) === before && await page.inputValue('#txt') === 'k5');
  // speed menu
  await page.mouse.move(500, 300); await page.waitForTimeout(100);
  await page.click('.rc-speed'); await page.waitForTimeout(100);
  await page.click('.rc-speed-menu button[data-speed="2"]');
  ok('menu speed 2', await page.$eval('#v', v => v.playbackRate) === 2);
  // speed persisted
  const sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent('serviceworker');
  await page.waitForTimeout(500); // settings are saved in a short batch
  const stored = await sw.evaluate(() => chrome.storage.sync.get(null));
  ok('speed persisted ('+stored.speed+')', stored.speed === 2);
  // screenshot (tainted canvas -> fallback capture)
  await page.mouse.move(500, 300);
  const dl = page.waitForEvent('download', { timeout: 5000 }).catch(() => null);
  await page.keyboard.press('s');
  const d = await dl;
  if (d) { const p = SP + '/' + d.suggestedFilename(); await d.saveAs(p); ok('screenshot download ' + d.suggestedFilename() + ' ' + fs.statSync(p).size + 'B', true); }
  else console.log('SKIP screenshot (cross-origin mock video; needs a user gesture for tab capture)');
  console.log('toast:', await page.textContent('.rc-toast'));
  // mouse out -> hidden
  await page.mouse.move(50, 700); await page.waitForTimeout(2200);
  ok('hidden when not hovering', !(await page.$eval('.rc-bar', e => e.classList.contains('rc-visible'))));
  await sw.evaluate(() => chrome.storage.sync.set({ showMode: 'always' })); await page.waitForTimeout(300);
  ok('always mode visible', await page.$eval('.rc-bar', e => e.classList.contains('rc-visible')));
  await ctx.close();
})();
