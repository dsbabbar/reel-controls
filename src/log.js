// A short diary of what happened on this page, for bugs that are hard to make
// happen twice. It lives only in this tab's memory. Nothing is sent anywhere:
// the popup's "Copy report" button puts it on your clipboard, and it contains
// no names, links, messages or typed text.

(() => {
  "use strict";
  const RC = (globalThis.ReelControls = globalThis.ReelControls || {});
  if (RC.running) return;

  const MAX_LINES = 400;
  const lines = [];

  RC.log = (text) => {
    const last = lines[lines.length - 1];
    if (last && last.text === text) {
      last.times += 1;
      return;
    }
    lines.push({ at: performance.now(), text, times: 1 });
    if (lines.length > MAX_LINES) lines.shift();
  };

  // Short names for videos: v1, v2, ...
  const names = new WeakMap();
  let count = 0;
  RC.nameOf = (video) => {
    if (!video) return "no video";
    if (!names.has(video)) names.set(video, `v${++count}`);
    return names.get(video);
  };

  const writeDown = (where, error) => {
    const place = String((error && error.stack) || "").split("\n")[1] || "";
    RC.log(`ERROR in ${where}: ${(error && error.message) || error} ${place.trim()}`);
  };

  // Wraps a function so one unexpected error is written down instead of
  // breaking everything that would have come after it.
  RC.guard = (where, fn) =>
    function (...args) {
      try {
        const result = fn.apply(this, args);
        if (result && typeof result.catch === "function") {
          return result.catch((error) => writeDown(where, error));
        }
        return result;
      } catch (error) {
        writeDown(where, error);
        return undefined;
      }
    };

  // True at most `max` times per `ms` for the same thing. Used wherever we
  // correct something Instagram did, so the two can never fight forever.
  const spent = new WeakMap();
  RC.budget = (thing, key, max, ms) => {
    if (!spent.has(thing)) spent.set(thing, {});
    const all = spent.get(thing);
    const now = performance.now();
    const recent = (all[key] || []).filter((t) => now - t < ms);
    const ok = recent.length < max;
    if (ok) recent.push(now);
    else RC.log(`gave up on ${key} for now`);
    all[key] = recent;
    return ok;
  };

  // Runs fn once this has been quiet for `ms`: every new call starts the wait
  // again. This is how we try once more after the budget was used up.
  const timers = new WeakMap();
  RC.whenCalm = (thing, key, ms, fn) => {
    if (!timers.has(thing)) timers.set(thing, {});
    const all = timers.get(thing);
    clearTimeout(all[key]);
    all[key] = setTimeout(() => RC.on && RC.guard(key, fn)(), ms);
  };

  RC.diary = () =>
    lines
      .map((l) => `${(l.at / 1000).toFixed(2).padStart(8)}  ${l.text}${l.times > 1 ? ` (x${l.times})` : ""}`)
      .join("\n");
})();
