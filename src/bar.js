// The control bar itself. It only draws and reports clicks: what a click does
// is decided in main.js, and what a video can do is in player.js.
//
// It lives in its own shadow root outside Instagram's part of the page, so
// Instagram's styles can't change it, and clicks on it never reach Instagram.
// It never takes the keyboard focus.

(() => {
  "use strict";
  const RC = (globalThis.ReelControls = globalThis.ReelControls || {});
  if (RC.running) return;

  const ICONS = {
    play: "M8 5.14v13.72a1 1 0 0 0 1.5.86l11-6.86a1 1 0 0 0 0-1.72l-11-6.86A1 1 0 0 0 8 5.14z",
    pause: "M6 4h4v16H6zM14 4h4v16h-4z",
    turn: "M12 5V1L7 6l5 5V7c3.31 0 6 2.69 6 6s-2.69 6-6 6-6-2.69-6-6H4c0 4.42 3.58 8 8 8s8-3.58 8-8-3.58-8-8-8z",
    frameBack: "M6 6h2v12H6zM9.5 12 18 6v12z",
    frameNext: "M16 6h2v12h-2zM6 6l8.5 6L6 18z",
    loud:
      "M3 9v6h4l5 5V4L7 9H3zm13.5 3A4.5 4.5 0 0 0 14 7.97v8.05A4.5 4.5 0 0 0 16.5 12zM14 3.23v2.06a7 7 0 0 1 0 13.42v2.06A9 9 0 0 0 14 3.23z",
    soft: "M3 9v6h4l5 5V4L7 9H3zm13.5 3A4.5 4.5 0 0 0 14 7.97v8.05A4.5 4.5 0 0 0 16.5 12z",
    muted:
      "M3 9v6h4l5 5V4L7 9H3zM21.5 9.9 20.1 8.5 18 10.6l-2.1-2.1-1.4 1.4 2.1 2.1-2.1 2.1 1.4 1.4 2.1-2.1 2.1 2.1 1.4-1.4-2.1-2.1z",
    camera:
      "M9 3 7.17 5H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-3.17L15 3H9zm3 15a5 5 0 1 1 0-10 5 5 0 0 1 0 10zm0-2a3 3 0 1 0 0-6 3 3 0 0 0 0 6z",
    pip: "M19 11h-8v6h8v-6zm4 8V4.98C23 3.88 22.1 3 21 3H3c-1.1 0-2 .88-2 1.98V19c0 1.1.9 2 2 2h18c1.1 0 2-.9 2-2zm-2 .02H3V4.97h18v14.05z",
    full: "M7 14H5v5h5v-2H7v-3zm-2-4h2V7h3V5H5v5zm12 7h-3v2h5v-5h-2v3zM14 5v2h3v3h2V5h-5z",
    small: "M5 16h3v3h2v-5H5v2zm3-8H5v2h5V5H8v3zm6 11h2v-3h3v-2h-5v5zm2-11V5h-2v5h5V8h-3z",
  };

  const CSS = `
    :host { all: initial; }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    button { font: inherit; color: inherit; background: none; border: 0; cursor: pointer; }
    [hidden] { display: none !important; }
    .stage {
      position: absolute; left: 0; top: 0; direction: ltr; pointer-events: none;
      color: #fff; font: 500 12px/1 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
      -webkit-user-select: none; user-select: none; --lift: 0px;
    }

    .line { position: absolute; left: 0; right: 0; bottom: 0; height: 3px; overflow: hidden;
      background: rgba(255,255,255,.28); opacity: 0; transition: opacity .15s; }
    .stage.line-on .line { opacity: 1; }
    .fill { position: absolute; inset: 0; transform: scaleX(0); transform-origin: 0 50%;
      background: linear-gradient(90deg, #feda75, #fa7e1e 25%, #d62976 55%, #962fbf 80%, #4f5bd5); }

    .bar { position: absolute; left: 8px; right: 8px; bottom: calc(8px + var(--lift)); max-width: 640px;
      margin: 0 auto; padding: 3px 6px; border-radius: 12px; cursor: default;
      background: rgba(18,18,20,.84); -webkit-backdrop-filter: blur(10px); backdrop-filter: blur(10px);
      opacity: 0; visibility: hidden; transition: opacity .13s, visibility 0s .13s; }
    .stage.bar-on .bar { opacity: 1; visibility: visible; pointer-events: auto; transition: opacity .13s; }

    .track { position: relative; height: 18px; margin: 0 5px; cursor: pointer; touch-action: none; }
    .rail { position: absolute; left: 0; right: 0; top: 7px; height: 4px; border-radius: 3px; overflow: hidden;
      background: rgba(255,255,255,.25); }
    .track:hover .rail, .track.drag .rail { top: 6px; height: 6px; }
    .loaded { position: absolute; inset: 0; transform: scaleX(0); transform-origin: 0 50%; background: rgba(255,255,255,.3); }
    .knob { position: absolute; left: 0; top: 3px; width: 12px; height: 12px; margin-left: -6px; border-radius: 50%;
      background: #fff; box-shadow: 0 0 3px rgba(0,0,0,.6); pointer-events: none; }
    .track.drag .knob { top: 2px; width: 14px; height: 14px; margin-left: -7px; }
    .tip { position: absolute; left: 0; bottom: 22px; padding: 4px 7px; border-radius: 6px; pointer-events: none;
      background: rgba(18,18,20,.92); font-variant-numeric: tabular-nums; white-space: nowrap; opacity: 0; }
    .track:hover .tip, .track.drag .tip { opacity: 1; }
    .live .track { opacity: .35; pointer-events: none; }

    .row { display: flex; align-items: center; height: 32px; }
    .b { flex: none; width: 29px; height: 29px; border-radius: 8px; display: grid; place-items: center; }
    .b:hover, .b.on { background: rgba(255,255,255,.17); }
    .b:active { background: rgba(255,255,255,.28); }
    .b svg, .b span { grid-area: 1 / 1; pointer-events: none; }
    svg { width: 20px; height: 20px; fill: currentColor; display: block; }
    .skip span { font-size: 8px; font-weight: 700; transform: translateY(1.6px); }
    .next svg { transform: scaleX(-1); }
    .play svg { width: 22px; height: 22px; }
    .speed { width: 36px; font-weight: 700; font-variant-numeric: tabular-nums; }
    .speed.fast { color: #ff9d5c; }
    .time { flex: none; height: 29px; padding: 0 5px; border-radius: 8px; white-space: nowrap; font-variant-numeric: tabular-nums; }
    .time:hover { background: rgba(255,255,255,.17); }
    .time i { font-style: normal; opacity: .65; }
    .gap { flex: 1 1 0; min-width: 0; }

    .small .b { width: 26px; } .small .speed { width: 33px; } .small .time { padding: 0 3px; font-size: 11px; }
    .small .bar { padding: 3px 4px; left: 6px; right: 6px; }
    .no-frame .frame, .no-pip .pip, .no-shot .shot, .no-total .time i, .no-skip .skip, .no-time .time { display: none; }

    .pop { position: absolute; bottom: calc(100% + 6px); border-radius: 12px; background: rgba(18,18,20,.93);
      box-shadow: 0 2px 14px rgba(0,0,0,.35); }
    .pop.below { bottom: auto; top: calc(100% + 6px); }
    .volume { width: 40px; height: 122px; cursor: pointer; touch-action: none; }
    .volume .vrail { position: absolute; left: 18px; top: 14px; bottom: 14px; width: 4px; border-radius: 2px; background: rgba(255,255,255,.28); }
    .volume .vfill { position: absolute; left: 0; right: 0; bottom: 0; height: 100%; border-radius: 2px; background: #fff;
      transform: scaleY(0); transform-origin: 50% 100%; }
    .volume .vknob { position: absolute; left: 14px; bottom: 8px; width: 12px; height: 12px; border-radius: 50%; background: #fff; }
    .menu { display: grid; grid-template-columns: 1fr 1fr; gap: 2px; width: 118px; padding: 5px; }
    .menu button { height: 27px; border-radius: 7px; font-variant-numeric: tabular-nums; }
    .menu button:hover { background: rgba(255,255,255,.17); }
    .menu button.on { background: #fff; color: #111; }

    .toast { position: absolute; left: 50%; top: 13%; transform: translateX(-50%); max-width: 90%; padding: 9px 15px;
      border-radius: 999px; background: rgba(18,18,20,.82); font-size: 14px; line-height: 1.25; text-align: center;
      opacity: 0; transition: opacity .15s; }
    .toast.on { opacity: 1; }
    @media (prefers-reduced-motion: reduce) { * { transition: none !important; } }
  `;

  const make = (tag, className, ...children) => {
    const el = document.createElement(tag);
    if (className) el.className = className;
    el.append(...children);
    return el;
  };

  const icon = (name) => {
    const NS = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(NS, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    const path = document.createElementNS(NS, "path");
    path.setAttribute("d", ICONS[name]);
    svg.append(path);
    return svg;
  };

  const button = (className, label, ...children) => {
    const el = make("button", className, ...children);
    el.type = "button";
    el.tabIndex = -1;
    el.title = label;
    el.setAttribute("aria-label", label);
    return el;
  };

  const clock = (seconds) => {
    const s = Math.max(0, Math.floor(seconds || 0));
    const two = (n) => String(n).padStart(2, "0");
    const h = Math.floor(s / 3600);
    const m = Math.floor(s / 60) % 60;
    return h ? `${h}:${two(m)}:${two(s % 60)}` : `${m}:${two(s % 60)}`;
  };

  // Only touch the page when something really changed.
  const written = new WeakMap();
  const write = (el, key, value, apply) => {
    let all = written.get(el);
    if (!all) written.set(el, (all = {}));
    if (all[key] === value) return;
    all[key] = value;
    apply(value);
  };
  const text = (el, value) => write(el, "text", value, (v) => (el.textContent = v));
  const move = (el, value) => write(el, "move", value, (v) => (el.style.transform = v));
  const has = (el, name, on) => write(el, `.${name}`, !!on, (v) => el.classList.toggle(name, v));
  const label = (el, value) =>
    write(el, "label", value, (v) => {
      el.title = v;
      el.setAttribute("aria-label", v);
    });
  const face = (el, name) => write(el, "icon", name, (v) => el.replaceChildren(icon(v)));

  let host = null;
  let ui = null;
  let act = null; // what clicks do, given by main.js
  let video = null;
  let dragging = null; // "seek" or "volume"
  let pressedHere = false; // the mouse button went down on the bar
  let volumeTimer = 0;
  let toastTimer = 0;
  let hideTimer = 0;
  let trackWidth = 1;
  let fitted = "";
  let hint = null; // where the mouse is on the seek bar, from 0 to 1

  // ---------------------------------------------------------------------------
  // Building
  // ---------------------------------------------------------------------------

  function build() {
    const skipIcon = () => [icon("turn"), make("span", "", "5")];
    ui = {
      line: make("i", "fill"),
      loaded: make("i", "loaded"),
      fill: make("i", "fill"),
      knob: make("i", "knob"),
      tip: make("b", "tip"),
      play: button("b play", "Play (K)"),
      back: button("b skip", "Back", ...skipIcon()),
      next: button("b skip next", "Forward", ...skipIcon()),
      frameBack: button("b frame", "Previous frame (,)", icon("frameBack")),
      frameNext: button("b frame", "Next frame (.)", icon("frameNext")),
      elapsed: make("span", ""),
      total: make("i", ""),
      sound: button("b sound", "Sound (M)"),
      vfill: make("i", "vfill"),
      vknob: make("i", "vknob"),
      speed: button("b speed", "Speed", "1x"),
      shot: button("b shot", "Save this picture (S)", icon("camera")),
      pip: button("b pip", "Picture in picture (P)", icon("pip")),
      full: button("b full", "Full screen (F)"),
      toast: make("div", "toast"),
    };
    ui.track = make("div", "track", make("div", "rail", ui.loaded, ui.fill), ui.knob, ui.tip);
    ui.time = button("time", "Switch between elapsed and remaining time", ui.elapsed, ui.total);
    ui.row = make(
      "div",
      "row",
      ui.play, ui.back, ui.next, ui.frameBack, ui.frameNext, ui.time,
      make("div", "gap"),
      ui.sound, ui.speed, ui.shot, ui.pip, ui.full
    );
    ui.volume = make("div", "pop volume", make("div", "vrail", ui.vfill), ui.vknob);
    ui.menu = make("div", "pop menu");
    // Two columns, slow on the left and fast on the right, read from the top.
    const half = RC.SPEEDS.length / 2;
    for (let i = 0; i < half; i++) {
      for (const value of [RC.SPEEDS[i], RC.SPEEDS[i + half]]) {
        const option = button("", `Play at ${value}x`, `${value}x`);
        option.dataset.speed = value;
        ui.menu.append(option);
      }
    }
    ui.volume.hidden = ui.menu.hidden = true;
    ui.bar = make("div", "bar", ui.track, ui.row, ui.volume, ui.menu);
    ui.stage = make("div", "stage", make("div", "line", ui.line), ui.bar, ui.toast);
    ui.stage.hidden = true;

    host = document.createElement("div");
    host.setAttribute("data-reel-controls", "");
    host.popover = "manual";
    host.style.cssText =
      "all:initial!important;direction:ltr!important;position:fixed!important;inset:0 auto auto 0!important;" +
      "width:100vw!important;height:100vh!important;" +
      "max-width:none!important;max-height:none!important;margin:0!important;padding:0!important;border:0!important;" +
      "background:transparent!important;overflow:visible!important;pointer-events:none!important;z-index:2147483647!important;";
    const root = host.attachShadow({ mode: "open" });
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(CSS);
    root.adoptedStyleSheets = [sheet];
    root.append(ui.stage);
    RC.host = host;
    listen();
  }

  // ---------------------------------------------------------------------------
  // Mouse
  // ---------------------------------------------------------------------------

  const along = (el, event) => {
    const r = el.getBoundingClientRect();
    return Math.min(1, Math.max(0, (event.clientX - r.left) / r.width));
  };
  const upward = (el, event) => {
    const r = el.getBoundingClientRect();
    return Math.min(1, Math.max(0, (r.bottom - event.clientY) / r.height));
  };

  function listen() {
    const on = (el, type, fn, options) => el.addEventListener(type, RC.guard(`bar ${type}`, fn), options);

    // Keep the keyboard focus where it is, for example in a comment box.
    on(ui.stage, "mousedown", (e) => e.preventDefault());
    // Nothing that happens on the bar is Instagram's business, except letting go
    // of something that began on their side: they are waiting for that.
    for (const type of ["pointerdown", "mousedown", "touchstart", "click", "dblclick"]) {
      on(host, type, (e) => e.stopPropagation(), { passive: true });
    }
    for (const type of ["pointerup", "mouseup", "touchend"]) {
      on(host, type, (e) => pressedHere && e.stopPropagation(), { passive: true });
    }

    // Seek bar
    on(ui.track, "pointerdown", (e) => {
      if (e.button !== 0 || !video) return;
      ui.track.setPointerCapture(e.pointerId);
      dragging = "seek";
      hint = along(ui.track, e);
      has(ui.track, "drag", true);
      act.dragStart(video);
      act.dragTo(video, hint);
    });
    on(ui.track, "pointermove", (e) => {
      hint = along(ui.track, e);
      if (dragging === "seek") act.dragTo(video, hint);
    });
    on(ui.track, "pointerleave", () => {
      if (dragging !== "seek") hint = null;
    });
    on(ui.track, "lostpointercapture", stopDragging); // also comes after pointerup and pointercancel

    // Buttons
    const press = (el, name, ...args) => on(el, "click", () => video && act[name](video, ...args));
    press(ui.play, "toggle");
    press(ui.back, "skip", -1);
    press(ui.next, "skip", 1);
    press(ui.frameBack, "frame", -1);
    press(ui.frameNext, "frame", 1);
    press(ui.time, "switchTime");
    press(ui.sound, "toggleSound");
    press(ui.shot, "savePicture");
    press(ui.pip, "togglePip");
    press(ui.full, "toggleFull");

    // Speed
    on(ui.speed, "click", () => {
      openVolume(false);
      openMenu(ui.menu.hidden);
    });
    on(ui.menu, "click", (e) => {
      const { speed } = e.target.dataset;
      if (speed && video) act.setSpeed(video, Number(speed));
      openMenu(false);
    });

    // Volume: opens above the speaker, so nothing moves under your mouse.
    const keepOpen = () => {
      clearTimeout(volumeTimer);
      if (ui.menu.hidden) openVolume(true);
    };
    const letGo = (e) => {
      clearTimeout(volumeTimer);
      // A finger has to be lifted to get from the speaker to the slider.
      const ms = e.pointerType === "touch" ? 2500 : 350;
      volumeTimer = setTimeout(() => dragging !== "volume" && openVolume(false), ms);
    };
    for (const el of [ui.sound, ui.volume]) {
      on(el, "pointerenter", keepOpen);
      on(el, "pointerleave", letGo);
    }
    const rail = ui.vfill.parentElement;
    on(ui.volume, "pointerdown", (e) => {
      if (e.button !== 0 || !video) return;
      ui.volume.setPointerCapture(e.pointerId);
      dragging = "volume";
      act.setVolume(video, upward(rail, e), "begins");
    });
    on(ui.volume, "pointermove", (e) => dragging === "volume" && act.setVolume(video, upward(rail, e), "goes on"));
    on(ui.volume, "lostpointercapture", (e) => {
      stopDragging();
      const r = ui.volume.getBoundingClientRect();
      const left = e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
      if (left) letGo(e);
    });

    // Mouse wheel: over the open volume slider it changes the volume, anywhere
    // else on the bar it scrolls Instagram as if the bar wasn't there. One notch
    // of a wheel is 5%. A touchpad sends many small movements, so those add up.
    let rolled = 0;
    const rollVolume = (e) => {
      const pixels = e.deltaY * [1, 33, 100][e.deltaMode];
      if (pixels * rolled < 0) rolled = 0;
      rolled += pixels;
      const steps = Math.min(5, Math.max(-5, Math.trunc(rolled / 20)));
      rolled %= 20;
      if (steps) act.nudgeVolume(video, -steps / 100);
    };
    on(
      ui.bar,
      "wheel",
      (e) => {
        if (e.ctrlKey) return; // zoom
        e.preventDefault();
        e.stopPropagation();
        if (!video) return;
        const path = e.composedPath();
        if (path.includes(ui.volume)) rollVolume(e);
        else if (!path.includes(ui.menu)) act.scroll(video, e);
      },
      { passive: false }
    );
  }

  function stopDragging() {
    if (dragging === "seek") {
      has(ui.track, "drag", false);
      hint = null;
      act.dragEnd();
    }
    dragging = null;
  }

  /** Puts a pop-up above its button, but never past the edges of the bar. */
  function placePop(pop, anchor) {
    const max = ui.bar.offsetWidth - pop.offsetWidth;
    const centre = ui.row.offsetLeft + anchor.offsetLeft + anchor.offsetWidth / 2;
    pop.style.left = `${Math.round(Math.min(max, Math.max(0, centre - pop.offsetWidth / 2)))}px`;
    // Close to the top of the window there is no room above the bar.
    const { top, bottom } = ui.bar.getBoundingClientRect();
    has(pop, "below", top < pop.offsetHeight + 8 && innerHeight - bottom > top);
  }

  function openMenu(open) {
    if (ui.menu.hidden === !open) return;
    ui.menu.hidden = !open;
    has(ui.speed, "on", open);
    if (open) placePop(ui.menu, ui.speed);
  }

  function openVolume(open) {
    if (ui.volume.hidden === !open) return;
    ui.volume.hidden = !open;
    if (open) placePop(ui.volume, ui.sound);
  }

  // ---------------------------------------------------------------------------
  // Drawing
  // ---------------------------------------------------------------------------

  /** Shows the state of the video. Called for every frame the bar is visible. */
  function draw(view) {
    const { time, duration, paused, soundOn, level, speed, settings, full, silent } = view;
    const known = Number.isFinite(duration) && duration > 0;
    // Steps of half a pixel. Anything finer is work that nobody can see.
    const x = known ? Math.round(Math.min(1, time / duration) * trackWidth * 2) / 2 : 0;
    const scale = `scaleX(${(x / trackWidth).toFixed(4)})`;
    move(ui.line, scale);
    move(ui.fill, scale);
    move(ui.knob, `translateX(${x}px)`);
    move(ui.loaded, `scaleX(${known ? view.loaded.toFixed(3) : 0})`);
    has(ui.stage, "live", !known);

    if (hint !== null && known) {
      text(ui.tip, clock(hint * duration));
      const half = ui.tip.offsetWidth / 2;
      const x = Math.min(trackWidth - half + 5, Math.max(half - 5, hint * trackWidth));
      move(ui.tip, `translateX(${(x - half).toFixed(1)}px)`);
    }

    text(ui.elapsed, known && settings.showRemaining ? `-${clock(Math.ceil(duration - time))}` : clock(time));
    text(ui.total, known ? ` / ${clock(duration)}` : "");
    face(ui.play, paused ? "play" : "pause");
    label(ui.play, paused ? "Play (K)" : "Pause (K)");
    for (const [el, name, arrow] of [
      [ui.back, "Back", "←"],
      [ui.next, "Forward", "→"],
    ]) {
      text(el.lastChild, String(settings.skipSeconds));
      label(el, `${name} ${settings.skipSeconds} seconds (${arrow})`);
    }

    const shown = soundOn ? level : 0;
    face(ui.sound, shown === 0 ? "muted" : shown < 0.5 ? "soft" : "loud");
    label(ui.sound, silent ? "This video has no sound" : soundOn ? "Mute (M)" : "Turn the sound on (M)");
    move(ui.vfill, `scaleY(${shown.toFixed(2)})`);
    move(ui.vknob, `translateY(${(-94 * shown).toFixed(1)}px)`);

    text(ui.speed, `${speed}x`);
    has(ui.speed, "fast", speed !== 1);
    for (const option of ui.menu.children) has(option, "on", Number(option.dataset.speed) === speed);

    face(ui.full, full ? "small" : "full");
    label(ui.full, full ? "Leave full screen (F)" : "Full screen (F)");
  }

  // Videos and fonts come in all sizes, so the bar measures itself. As long as
  // the buttons don't fit in one row, the least important ones leave.
  const LEAVE_OUT = ["no-frame", "no-pip", "no-shot", "no-total", "no-skip", "no-time"];
  function fit() {
    const width = ui.row.clientWidth;
    const now = `${width} ${ui.time.textContent.length}`;
    if (!width || now === fitted) return;
    fitted = now;
    ui.stage.classList.remove(...LEAVE_OUT);
    for (const name of LEAVE_OUT) {
      if (ui.row.scrollWidth <= width) break;
      ui.stage.classList.add(name);
    }
  }

  /** Puts everything over this part of the window, `lift` pixels above its bottom. */
  function place(area, lift) {
    const width = Math.round(area.width);
    write(ui.stage, "place", `${Math.round(area.left)} ${Math.round(area.top)} ${width} ${Math.round(area.height)} ${lift}`, () => {
      const { style } = ui.stage;
      style.transform = `translate(${Math.round(area.left)}px, ${Math.round(area.top)}px)`;
      style.width = `${width}px`;
      style.height = `${Math.round(area.height)}px`;
      style.setProperty("--lift", `${lift}px`);
    });
    has(ui.stage, "small", width < 350);
    trackWidth = ui.track.offsetWidth || 1;
    fit();
  }

  /** mode: "bar", "line" (only a thin progress line) or "none". */
  function show(mode) {
    const toast = ui.toast.classList.contains("on");
    if (mode !== "none" || toast) {
      clearTimeout(hideTimer);
      hideTimer = 0;
      ui.stage.hidden = false;
    } else if (!hideTimer && !ui.stage.hidden) {
      hideTimer = setTimeout(() => {
        hideTimer = 0;
        ui.stage.hidden = true;
      }, 200);
    }
    has(ui.stage, "bar-on", mode === "bar");
    has(ui.stage, "line-on", mode === "line");
    if (mode !== "bar") {
      openMenu(false);
      openVolume(false);
    }
  }

  function toast(message, ms = 900) {
    text(ui.toast, message);
    ui.toast.classList.add("on");
    ui.stage.hidden = false;
    clearTimeout(hideTimer);
    hideTimer = 0;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => ui.toast.classList.remove("on"), ms);
  }

  /** Our layer must be the last one added, or a full screen video covers it. */
  function raise() {
    if (!host || !host.isConnected) return;
    if (host.matches(":popover-open")) host.hidePopover();
    host.showPopover();
  }

  function mount(actions) {
    act = actions;
    if (!host) build();
    for (const old of document.querySelectorAll("[data-reel-controls]")) if (old !== host) old.remove();
    if (!host.isConnected) document.documentElement.append(host);
    raise();
  }

  function unmount() {
    if (!host) return;
    stopDragging();
    show("none");
    host.remove();
  }

  RC.bar = {
    mount,
    unmount,
    raise,
    draw,
    place,
    show,
    toast,
    openMenu,
    pressStarts: (here) => {
      pressedHere = here;
    },
    attach: (next) => {
      if (video === next) return;
      if (dragging) stopDragging();
      video = next;
      hint = null;
    },
    get busy() {
      return dragging !== null;
    },
    get menuOpen() {
      return !!ui && !ui.menu.hidden;
    },
    get popOpen() {
      return !!ui && (!ui.menu.hidden || !ui.volume.hidden);
    },
    /** Room the bar needs, also while it isn't on screen yet. */
    get height() {
      return Math.max(56, ui.bar.offsetHeight) + 14;
    },
  };
})();
