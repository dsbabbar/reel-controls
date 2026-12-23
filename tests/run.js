// Runs every test, or only some: node tests/run.js [part of a file or test name]
//
// Needs Node, Playwright with Chromium, and ffmpeg. Several browsers run at the
// same time (JOBS=2 for a slow computer, VERBOSE=1 to see every check).

const fs = require("fs");
const path = require("path");
const { Session, makeMedia, EXT } = require("./lib");

const wanted = (process.argv[2] || "").toLowerCase();
const jobs = Number(process.env.JOBS || 3);
const hasDiary = fs.existsSync(path.join(EXT, "src/log.js")); // version 1 had none
const tests = [];
let file = "";
global.test = (name, options, body) => tests.push({ file, name, options, body });
for (file of fs.readdirSync(__dirname).filter((f) => f.endsWith(".test.js"))) require(path.join(__dirname, file));

(async () => {
  await makeMedia();
  const queue = tests.filter((t) => `${t.file} ${t.name}`.toLowerCase().includes(wanted));
  const began = Date.now();
  let bad = 0;
  let checks = 0;
  const worker = async () => {
    for (let t = queue.shift(); t; t = queue.shift()) {
      const lines = [];
      const check = (what, good, seen) => {
        checks += 1;
        if (!good) {
          bad += 1;
          lines.push(`     FAIL ${what}${seen === undefined ? "" : `   saw ${JSON.stringify(seen)}`}`);
        } else if (process.env.VERBOSE) lines.push(`     ok   ${what}`);
      };
      let s;
      const start = Date.now();
      try {
        s = await Session.open(t.options);
        await t.body(s, check);
        check("no errors in the console", !s.problems.length, s.problems.slice(0, 3));
        if (hasDiary && !t.options.noReport) {
          const diary = String(await s.report().catch(() => "no answer")).split("\n");
          const wrong = diary.findIndex((l) => /ERROR|no answer|gave up/.test(l));
          check("no errors in the diary", wrong < 0, diary[wrong]);
          if (wrong >= 0) lines.push(...diary.slice(Math.max(0, wrong - 30), wrong + 5));
        }
      } catch (error) {
        bad += 1;
        lines.push(`     CRASH ${error.stack.split("\n").slice(0, 4).join("\n       ")}`);
      }
      if (s) await s.close().catch(() => {});
      const failed = lines.some((l) => /FAIL|CRASH/.test(l));
      console.log(`${failed ? "✗" : "✓"} ${t.name} (${((Date.now() - start) / 1000).toFixed(1)} s)${lines.length ? "\n" + lines.join("\n") : ""}`);
    }
  };
  await Promise.all(Array.from({ length: jobs }, worker));
  console.log(`\n${checks - bad} of ${checks} checks passed in ${((Date.now() - began) / 1000).toFixed(0)} s, testing ${EXT}`);
  process.exit(bad ? 1 : 0);
})();
