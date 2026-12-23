// Ties everything together: watches the page, decides which video gets the bar
// and when it shows, and connects the bar and the keyboard to the player.

(() => {
  "use strict";
  const RC = (globalThis.ReelControls = globalThis.ReelControls || {});
  if (RC.running) return;
  RC.running = true;

  const { ig, player, sound, bar, keys, log, guard } = RC;

  const IDLE = 2500; // the bar hides after this long without mouse movement
  const now = () => performance.now();

  let settings = { ...RC.SETTINGS };
  let active = null; // an AbortController while switched on

  const mouse = {
    x: 0,
    y: 0,
    inside: false, // inside the window
    movedAt: -1e9,
    awake: false, // moved since the last scroll
  };

  let current = null; // the video the bar belongs to
  let mode = "none";
  let scrolledAt = -1e9;
  let lift = 0;
  let liftAt = -1e9;
  let silent = false; // the current video has no sound track
  let frame = 0;
  let resting = 0;
  let drawnAt = -1e9;
  let toastUntil = 0;
  const flash = { video: null, until: 0 }; // shown for a moment after a key press
  const probe = { at: -1e9, video: null, onBar: false }; // what is under the mouse
  const middle = { at: -1e9, video: null }; // the video that fills most of the window

  // ---------------------------------------------------------------------------
  // What a click or key press does
  // ---------------------------------------------------------------------------

  const areaOf = (video) =>
    player.full
      ? { left: 0, top: 0, right: innerWidth, bottom: innerHeight, width: innerWidth, height: innerHeight }
      : ig.visibleBox(video);

  function say(video, message) {
    if (mode === "none" || current !== video) {
      const area = areaOf(video);
      if (area.width < 150 || area.height < 90) return;
      current = video;
      liftAt = -1e9;
      bar.attach(video);
      bar.place(area, 0);
    }
    toastUntil = now() + 1100;
    bar.toast(message);
  }

  const percent = (x) => `${Math.round(x * 100)}%`;
  const signed = (x) => `${x > 0 ? "+" : ""}${x} s`;
  let byKey = false; // key presses get a short message, clicks show in the bar

  const actions = {
    toggle: (video) => player.toggle(video),
    dragStart: (video) => player.startDrag(video),
    dragTo: (video, part) => player.seek(video, part * video.duration),
    dragEnd: () => player.endDrag(),
    jump: (video, part) => player.seek(video, part * video.duration),
    frame: (video, direction) => player.stepFrame(video, direction),
    skip: (video, direction) => actions.seekBy(video, direction * settings.skipSeconds),

    seekBy(video, seconds) {
      if (!player.canSeek(video)) return;
      player.seekBy(video, seconds);
      if (byKey) say(video, signed(seconds));
    },

    setSpeed(video, value) {
      player.setSpeed(video, value);
      if (byKey) say(video, `${value}x`);
    },

    stepSpeed(video, direction) {
      say(video, `${player.stepSpeed(video, direction)}x`);
    },

    async toggleSound(video) {
      const loud = byKey;
      const on = !sound.isOn(video);
      if (!(await sound.set(video, on))) say(video, "This video has no sound");
      else if (loud) say(video, on ? `Sound on, ${percent(sound.levelOf(video))}` : "Muted");
    },

    setVolume: (video, value) => sound.setLevel(video, value),

    nudgeVolume(video, step) {
      const from = sound.isOn(video) ? sound.levelOf(video) : 0;
      sound.setLevel(video, from + step);
      if (byKey) say(video, sound.isOn(video) ? `Volume ${percent(sound.levelOf(video))}` : "Muted");
    },

    async savePicture(video) {
      try {
        await player.savePicture(video);
        say(video, "Picture saved");
      } catch (error) {
        say(video, "Couldn't save this picture");
        throw error;
      }
    },

    async togglePip(video) {
      try {
        await player.togglePip(video);
      } catch (error) {
        say(video, "Picture in picture isn't available for this video");
        throw error;
      }
    },

    async toggleFull(video) {
      try {
        await player.toggleFull(video);
      } catch (error) {
        say(video, "Chrome didn't allow full screen, click the button instead");
        throw error;
      }
    },

    switchTime() {
      settings.showRemaining = !settings.showRemaining;
      RC.saveSettings({ showRemaining: settings.showRemaining });
    },

    scroll,
  };

  function run(name, video, ...args) {
    log(`${byKey ? "key" : "click"} ${name} ${args.join(" ")} on ${RC.nameOf(video)}`);
    const result = guard(name, actions[name])(video, ...args);
    wake();
    return result;
  }

  const fromBar = {};
  for (const name of Object.keys(actions)) {
    // Dragging reports every movement, so that isn't written down.
    const quiet = /^(drag|setVolume|scroll|nudge)/.test(name);
    fromBar[name] = quiet
      ? (...args) => {
          const result = actions[name](...args);
          wake();
          return result;
        }
      : (...args) => run(name, ...args);
  }

  function fromKeyboard(name, video, ...args) {
    byKey = true;
    flash.video = video;
    flash.until = now() + 1600;
    try {
      return run(name, video, ...args);
    } finally {
      byKey = false;
    }
  }

  // ---------------------------------------------------------------------------
  // Mouse wheel over the bar
  // ---------------------------------------------------------------------------

  // The bar sits outside Instagram's lists, so the browser wouldn't scroll them.
  // Reels moves one video per swipe, like it does without the bar. A swipe on a
  // touchpad keeps sending events for a second or more while it slows down, so
  // the next one only counts after a short rest, or when it speeds up again or
  // turns around.
  const wheel = { at: -1e9, size: 0, sum: 0, doneAt: -1e9, done: false };
  function scroll(video, event) {
    if (player.full) return;
    const scroller = ig.scrollerOf(video);
    const pixels = event.deltaY * [1, 32, scroller.clientHeight][event.deltaMode];
    if (!ig.stopsPerVideo(scroller)) {
      scroller.scrollBy({ top: pixels, behavior: "instant" });
      return;
    }
    const t = now();
    const size = Math.abs(pixels);
    const rested = t - wheel.at > 150;
    const faster = t - wheel.doneAt > 600 && size > wheel.size * 2 + 5;
    const turned = pixels * wheel.sum < 0;
    if (turned) wheel.doneAt = -1e9;
    if (rested || faster || turned) {
      wheel.sum = 0;
      wheel.done = false;
    }
    wheel.at = t;
    wheel.size = size;
    wheel.sum += pixels;
    if (wheel.done || Math.abs(wheel.sum) < 20 || t - wheel.doneAt < 500) return;
    wheel.done = true;
    wheel.doneAt = t;
    scroller.scrollBy({ top: Math.sign(wheel.sum) * scroller.clientHeight * 0.9, behavior: "smooth" });
  }

  // ---------------------------------------------------------------------------
  // Which video, and how much of the bar
  // ---------------------------------------------------------------------------

  /** What the mouse is on. Looked up at most every 150 ms, or after a move. */
  function look(t) {
    if (t - probe.at < 150) return;
    probe.at = t;
    probe.onBar = false;
    probe.video = null;
    if (!mouse.inside) return;
    const onBar = document.elementFromPoint(mouse.x, mouse.y) === RC.host;
    if (player.full) {
      probe.onBar = onBar;
      probe.video = player.full;
    } else if (onBar) {
      const fine = !!current && ig.isPlayer(current) && ig.isUncovered(current);
      probe.onBar = fine;
      probe.video = fine ? current : null;
    } else {
      probe.video = ig.videoAt(mouse.x, mouse.y);
    }
  }

  function decide(t) {
    const recent = mouse.awake && t - mouse.movedAt < IDLE;

    if (player.full) {
      look(t);
      const video = player.full;
      if (!video.isConnected) {
        guard("leaving full screen", player.toggleFull)(video);
        return { video: null, mode: "none" };
      }
      const open = recent || video.paused || bar.busy || bar.popOpen || probe.onBar || t < flash.until;
      return { video, mode: open ? "bar" : "none" };
    }

    if (bar.busy && current && current.isConnected) return { video: current, mode: "bar" };

    const scrolling = t - scrolledAt < 160;
    if (scrolling) return { video: current, mode: "none" };

    look(t);
    const video = probe.video;
    const always = settings.showMode === "always";
    if (video) {
      const open = mouse.awake && (recent || video.paused || probe.onBar || bar.popOpen);
      const flashed = flash.video === video && t < flash.until;
      return { video, mode: open || flashed || always ? "bar" : "line" };
    }
    if (t < flash.until && flash.video && flash.video.isConnected && ig.isUncovered(flash.video)) {
      return { video: flash.video, mode: "bar" };
    }
    if (always) {
      if (t - middle.at > 250) {
        middle.at = t;
        middle.video = ig.mainVideo();
      }
      if (middle.video) return { video: middle.video, mode: "bar" };
    }
    return { video: current, mode: "none" };
  }

  // ---------------------------------------------------------------------------
  // Drawing loop: only runs while there is something to show
  // ---------------------------------------------------------------------------

  function loadedPart(video) {
    const { buffered, currentTime, duration } = video;
    for (let i = 0; i < buffered.length; i++) {
      if (buffered.start(i) <= currentTime + 0.2 && buffered.end(i) >= currentTime) return Math.min(1, buffered.end(i) / duration);
    }
    return 0;
  }

  function draw(t) {
    frame = 0;
    if (!active) return;
    drawnAt = t;
    if (!RC.alive()) {
      stop("the extension was reloaded or removed");
      return;
    }
    if (!document.hidden) {
      const next = decide(t);
      if (next.video !== current) {
        current = next.video;
        liftAt = -1e9;
        bar.attach(current);
      }
      if (next.mode !== "none") next.mode = show(current, next.mode, t);
      if (next.mode !== mode) {
        mode = next.mode;
        log(`${mode} ${RC.nameOf(current)}`);
      }
      bar.show(mode);
      player.idleInFull(mode === "none");
    }
    const waiting = t - scrolledAt < 250 || t < toastUntil || t < flash.until;
    if (mode !== "none" || waiting) schedule();
  }

  /** Draws the bar over this video. Returns the mode that was possible. */
  function show(video, wanted, t) {
    const full = !!player.full;
    const area = areaOf(video);
    if (area.width < 150 || area.height < 90) return "none";

    // Instagram's buttons come and go, so look again a few times per second.
    // The bar never moves away while you are using it.
    const opening = wanted === "bar" && mode !== "bar";
    if (opening || t - liftAt > 400) {
      liftAt = t;
      if (full || wanted !== "bar") lift = 0;
      else if (opening || !(probe.onBar || bar.busy)) lift = ig.liftFor(video, area, bar.height);
      silent = ig.soundControls(video).state === "none";
      player.rescue(video);
    }
    player.watch(video);
    bar.place(area, wanted === "bar" ? lift : 0);
    bar.draw({
      time: player.time(video),
      duration: video.duration,
      loaded: loadedPart(video),
      paused: video.paused,
      soundOn: !silent && sound.isOn(video),
      level: sound.levelOf(video),
      speed: player.speedOf(video),
      full,
      silent,
      settings,
    });
    return wanted;
  }

  // 30 times a second is plenty for a progress bar. The browser rests in between.
  function schedule() {
    if (frame || resting || !active) return;
    const rest = drawnAt + 30 - now();
    if (rest > 0) resting = setTimeout(drawSoon, rest);
    else drawSoon();
  }
  function drawSoon() {
    clearTimeout(resting);
    resting = 0;
    if (!frame && active) frame = requestAnimationFrame(guardedDraw);
  }
  const guardedDraw = (t) => {
    guard("drawing", draw)(t);
    if (mode !== "none") schedule(); // keep going after an unexpected error
  };

  /** Something changed: have a look right away. */
  function wake() {
    probe.at = -1e9;
    drawSoon();
  }

  // ---------------------------------------------------------------------------
  // Listening to the page
  // ---------------------------------------------------------------------------

  /** The video a key press is about. */
  function findVideo() {
    if (player.full) return { video: player.full, near: true };
    probe.at = -1e9;
    look(now());
    if (probe.video) return { video: probe.video, near: true };
    const main = ig.mainVideo();
    return { video: main, near: !!main && ig.kind() === "reels" };
  }

  const videoOf = (event) => (event.target === RC.host ? current : player.full || ig.videoAt(event.clientX, event.clientY));

  function listen(signal) {
    const on = (target, type, fn, options) =>
      target.addEventListener(type, guard(type, fn), { capture: true, passive: true, signal, ...options });

    // Mouse
    on(window, "pointermove", (e) => {
      const moved = e.clientX !== mouse.x || e.clientY !== mouse.y || !mouse.inside;
      mouse.x = e.clientX;
      mouse.y = e.clientY;
      mouse.inside = true;
      // Chrome also sends this event when the page moves under a still mouse.
      if (moved) {
        mouse.movedAt = now();
        mouse.awake = true;
        wake();
      } else {
        schedule();
      }
    });
    on(document.documentElement, "pointerleave", (e) => {
      if (e.target !== document.documentElement) return;
      mouse.inside = false;
      wake();
    });
    on(window, "pointerdown", (e) => {
      if (!e.isTrusted) return;
      keys.mouseUsed();
      mouse.x = e.clientX;
      mouse.y = e.clientY;
      mouse.inside = true;
      mouse.movedAt = now();
      mouse.awake = true;
      sound.onInput(e);
      if (e.target !== RC.host) bar.openMenu(false);
      wake();
    });
    on(window, "pointerup", (e) => e.isTrusted && sound.onInput(e));
    on(
      window,
      "click",
      (e) => {
        if (!e.isTrusted) return;
        // In full screen Instagram's own click layer is hidden behind the video.
        if (player.full && e.target === player.full) {
          e.preventDefault();
          e.stopImmediatePropagation();
          run("toggle", player.full);
        }
        sound.onInput(e, videoOf(e));
        wake();
      },
      { passive: false }
    );
    on(window, "dblclick", (e) => {
      if (e.isTrusted && player.full && e.target === player.full) run("toggleFull", player.full);
    });

    // Scrolling
    on(window, "scroll", (e) => {
      if (player.full) return;
      const list = e.target;
      const matters = list === document || !current || (list.contains && list.contains(current));
      if (!matters) return;
      scrolledAt = now();
      middle.at = -1e9;
      mouse.awake = false;
      wake();
    });
    on(window, "resize", wake);

    // Keyboard
    on(
      window,
      "keydown",
      (e) => {
        if (!RC.alive()) {
          stop("the extension was reloaded or removed");
          return;
        }
        // In full screen the keys always work: Instagram is hidden behind it.
        if (settings.shortcuts || player.full) keys.down(e, findVideo, fromKeyboard);
        if (e.isTrusted) sound.onInput(e, player.full || probe.video);
      },
      { passive: false }
    );
    on(window, "keyup", (e) => keys.up(e), { passive: false });

    // Videos. These events don't bubble, but they can be caught on the way down,
    // which also covers videos that don't exist yet.
    const media = (type, fn) =>
      on(document, type, (e) => {
        if (e.target.localName !== "video") return;
        fn(e.target);
        schedule();
      });
    media("play", (v) => {
      log(`play ${RC.nameOf(v)}`);
      player.keepSpeed(v);
      sound.onPlay(v);
    });
    media("playing", (v) => {
      player.keepSpeed(v);
      sound.onPlaying(v);
    });
    media("pause", (v) => log(`pause ${RC.nameOf(v)} at ${v.currentTime.toFixed(1)}`));
    media("seeked", (v) => player.onSeeked(v));
    media("emptied", (v) => player.onEmptied(v));
    media("loadedmetadata", () => {});
    media("ratechange", (v) => {
      log(`speed of ${RC.nameOf(v)} is ${v.playbackRate}`);
      player.keepSpeed(v);
    });
    media("volumechange", (v) => {
      log(`${RC.nameOf(v)} ${v.muted ? "muted" : "loud"} ${v.volume.toFixed(2)}`);
      sound.onVolumeChange(v);
    });
    media("error", (v) => log(`${RC.nameOf(v)} failed: ${v.error && v.error.message}`));

    on(document, "fullscreenchange", () => {
      player.onFullscreenChange();
      wake();
    });
    on(document, "visibilitychange", () => {
      if (document.hidden) RC.saveMemoryNow();
      else wake();
    });

    // "Always visible" must also notice pop-ups that open or close by themselves.
    const timer = setInterval(() => {
      if (settings.showMode === "always" && !document.hidden) wake();
    }, 700);
    signal.addEventListener("abort", () => clearInterval(timer));
  }

  // ---------------------------------------------------------------------------
  // Starting and stopping
  // ---------------------------------------------------------------------------

  let memory = null;
  function switchOn() {
    if (active) return;
    if (memory) {
      player.configure(settings, memory);
      sound.start(settings, memory);
      memory = null; // from here on, this tab knows better
    }
    active = new AbortController();
    const begin = guard("start", () => {
      if (!active) return;
      bar.mount(fromBar);
      ig.allVideos().forEach(player.keepSpeed); // videos that were already playing
      wake();
    });
    listen(active.signal);
    if (document.body) begin();
    else document.addEventListener("DOMContentLoaded", begin, { once: true, signal: active.signal });
  }

  function switchOff() {
    if (!active) return;
    active.abort();
    active = null;
    cancelAnimationFrame(frame);
    clearTimeout(resting);
    frame = resting = 0;
    mode = "none";
    current = null;
    player.reset();
    bar.unmount();
  }

  let forget = () => {};
  function stop(reason) {
    log(`stopped: ${reason}`);
    switchOff();
    forget();
    document.removeEventListener("reel-controls:replace", replaced);
    RC.running = false;
  }
  const replaced = () => stop("a newer version took over");

  function report() {
    const v = current;
    return [
      `Reel Controls ${chrome.runtime.getManifest().version}`,
      navigator.userAgent,
      `Page: ${ig.kind()}, window ${innerWidth}x${innerHeight}, zoom ${devicePixelRatio}, ${ig.allVideos().length} videos`,
      `Settings: ${JSON.stringify(settings)}`,
      `Sound: ${sound.describe()}`,
      `Bar: ${mode}, lifted ${lift}${v ? `, ${RC.nameOf(v)} ${Math.round(v.offsetWidth)}x${Math.round(v.offsetHeight)} at ${v.currentTime.toFixed(1)} of ${(v.duration || 0).toFixed(1)}, speed ${v.playbackRate}` : ""}`,
      "",
      RC.diary(),
    ].join("\n");
  }

  async function start() {
    // A script from an older copy of the extension may still be running here.
    // It can't reach its own storage any more, so it makes room for this one.
    document.dispatchEvent(new CustomEvent("reel-controls:replace"));
    document.addEventListener("reel-controls:replace", replaced);
    if (document.getElementById("rc-root")) {
      // Version 1 has no off switch, and two sets of shortcuts would undo each other.
      bar.mount({});
      bar.place({ left: 0, top: 0, width: innerWidth, height: innerHeight }, 0);
      bar.toast("Reel Controls was updated. Refresh this page to use it.", 15000);
      RC.running = false;
      return;
    }

    [settings, memory] = await Promise.all([RC.loadSettings(), RC.loadMemory()]);
    if (settings.enabled) switchOn();

    forget = RC.onSettingsChange((changed) => {
      settings = changed;
      player.configure(settings);
      if (settings.enabled) switchOn();
      else switchOff();
      wake();
    });

    chrome.runtime.onMessage.addListener((message, sender, answer) => {
      if (message === "report") answer(report());
    });
    log(`started on a ${ig.kind()} page`);
  }

  guard("start", start)();
})();
