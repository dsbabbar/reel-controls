// Reel Controls for Instagram: content script.
//
// Instagram stacks several transparent layers on top of each <video>, so a
// control bar placed inside its DOM would be hidden or swallow clicks in odd
// ways. Instead we keep a single fixed-position bar in our own root element
// (outside Instagram's React tree) and move it over whichever video the mouse
// is on, every animation frame.

(() => {
  "use strict";

  if (window.__reelControlsLoaded) return;
  window.__reelControlsLoaded = true;

  // ---------------------------------------------------------------------------
  // Settings
  // ---------------------------------------------------------------------------

  const DEFAULTS = {
    enabled: true,
    showMode: "hover", // "hover" | "always"
    skipSeconds: 5,
    rememberSpeed: true,
    speed: 1,
    rememberVolume: true,
    volume: 1,
    keepSound: true, // carry "sound on" over to the next reel
    soundOn: false, // last sound state the user chose
    shortcuts: true,
    showRemaining: false,
  };

  const SPEEDS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.5, 3];
  const FRAME = 1 / 30;

  const settings = { ...DEFAULTS };
  // Speed for this page session. Persisted only when rememberSpeed is on.
  let sessionSpeed = 1;

  const hasStorage = typeof chrome !== "undefined" && chrome.storage && chrome.storage.sync;

  function loadSettings() {
    if (!hasStorage) return Promise.resolve();
    return new Promise((resolve) => {
      chrome.storage.sync.get(DEFAULTS, (items) => {
        Object.assign(settings, items || {});
        sessionSpeed = settings.rememberSpeed ? clampSpeed(settings.speed) : 1;
        resolve();
      });
    });
  }

  // Writes are batched: chrome.storage.sync allows ~120 writes a minute and a
  // dragged volume slider would blow through that.
  let pendingSave = null;
  let saveTimer = 0;
  function saveSetting(patch) {
    Object.assign(settings, patch);
    if (!hasStorage) return;
    pendingSave = Object.assign(pendingSave || {}, patch);
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      const p = pendingSave;
      pendingSave = null;
      try {
        chrome.storage.sync.set(p);
      } catch (_) {
        /* extension reloaded */
      }
    }, 300);
  }

  if (hasStorage) {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== "sync") return;
      for (const [key, { newValue }] of Object.entries(changes)) {
        settings[key] = newValue === undefined ? DEFAULTS[key] : newValue;
      }
      if (changes.speed && settings.rememberSpeed) setSpeed(settings.speed, { persist: false, quiet: true });
      if (changes.rememberSpeed && !settings.rememberSpeed) {
        // keep the current speed for this session, just stop persisting it
      }
      renderTime();
    });
  }

  // ---------------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------------

  const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
  const clampSpeed = (s) => clamp(Number(s) || 1, 0.0625, 16);

  function fmt(sec) {
    if (!isFinite(sec) || sec < 0) sec = 0;
    sec = Math.floor(sec);
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    const ss = String(s).padStart(2, "0");
    return h ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
  }

  function fmtSpeed(s) {
    return `${Number(s.toFixed(2))}x`;
  }

  function isEditable(el) {
    if (!el || el === document.body) return false;
    if (el.isContentEditable) return true;
    const tag = el.tagName;
    if (tag === "TEXTAREA" || tag === "SELECT") return true;
    if (tag === "INPUT") {
      const type = (el.type || "text").toLowerCase();
      return !["button", "checkbox", "radio", "range", "submit", "reset", "file", "color", "image"].includes(type);
    }
    return el.getAttribute && el.getAttribute("role") === "textbox";
  }

  function usableDuration(v) {
    return v && isFinite(v.duration) && v.duration > 0 ? v.duration : 0;
  }

  function svg(path) {
    return `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg>`;
  }

  const ICONS = {
    play: svg("M8 5.14v13.72a1 1 0 0 0 1.5.86l11-6.86a1 1 0 0 0 0-1.72l-11-6.86A1 1 0 0 0 8 5.14z"),
    pause: svg("M6 4h4v16H6zM14 4h4v16h-4z"),
    replay: svg("M12 5V1L7 6l5 5V7c3.31 0 6 2.69 6 6s-2.69 6-6 6-6-2.69-6-6H4c0 4.42 3.58 8 8 8s8-3.58 8-8-3.58-8-8-8z"),
    frameBack: svg("M6 6h2v12H6zM9.5 12 18 6v12z"),
    frameFwd: svg("M16 6h2v12h-2zM6 6l8.5 6L6 18z"),
    volHigh: svg("M3 9v6h4l5 5V4L7 9H3zm13.5 3A4.5 4.5 0 0 0 14 7.97v8.05A4.5 4.5 0 0 0 16.5 12zM14 3.23v2.06a7 7 0 0 1 0 13.42v2.06A9 9 0 0 0 14 3.23z"),
    volLow: svg("M5 9v6h4l5 5V4L9 9H5zm13.5 3A4.5 4.5 0 0 0 16 7.97v8.05A4.5 4.5 0 0 0 18.5 12z"),
    volMute: svg("M16.5 12A4.5 4.5 0 0 0 14 7.97v2.21l2.45 2.45c.03-.2.05-.41.05-.63zM19 12c0 .94-.2 1.82-.54 2.64l1.51 1.51A8.8 8.8 0 0 0 21 12a9 9 0 0 0-7-8.77v2.06A7 7 0 0 1 19 12zM4.27 3 3 4.27 7.73 9H3v6h4l5 5v-6.73l4.25 4.25c-.67.52-1.42.93-2.25 1.18v2.06a9 9 0 0 0 3.69-1.81L19.73 21 21 19.73l-9-9L4.27 3zM12 4 9.91 6.09 12 8.18V4z"),
    camera: svg("M9 3 7.17 5H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-3.17L15 3H9zm3 15a5 5 0 1 1 0-10 5 5 0 0 1 0 10zm0-2a3 3 0 1 0 0-6 3 3 0 0 0 0 6z"),
    pip: svg("M19 11h-8v6h8v-6zm4 8V4.98C23 3.88 22.1 3 21 3H3c-1.1 0-2 .88-2 1.98V19c0 1.1.9 2 2 2h18c1.1 0 2-.9 2-2zm-2 .02H3V4.97h18v14.05z"),
    fullscreen: svg("M7 14H5v5h5v-2H7v-3zm-2-4h2V7h3V5H5v5zm12 7h-3v2h5v-5h-2v3zM14 5v2h3v3h2V5h-5z"),
    exitFullscreen: svg("M5 16h3v3h2v-5H5v2zm3-8H5v2h5V5H8v3zm6 11h2v-3h3v-2h-5v5zm2-11V5h-2v5h5V8h-3z"),
  };

  // ---------------------------------------------------------------------------
  // DOM
  // ---------------------------------------------------------------------------

  const root = document.createElement("div");
  root.id = "rc-root";
  root.innerHTML = `
    <div class="rc-bar" role="group" aria-label="Video controls">
      <div class="rc-track" aria-label="Seek" role="slider" aria-valuemin="0">
        <div class="rc-rail">
          <div class="rc-buffered"></div>
          <div class="rc-hoverfill"></div>
          <div class="rc-played"></div>
          <div class="rc-thumb"></div>
        </div>
        <div class="rc-tooltip">0:00</div>
      </div>
      <div class="rc-row">
        <button class="rc-btn rc-play" title="Play / pause (K)">${ICONS.play}</button>
        <button class="rc-btn rc-skip rc-back" title="Back (←)">${ICONS.replay}<span class="rc-skipnum">5</span></button>
        <button class="rc-btn rc-skip rc-fwd" title="Forward (→)">${ICONS.replay}<span class="rc-skipnum">5</span></button>
        <button class="rc-btn rc-frame-back rc-hide-narrow" title="Previous frame (,)">${ICONS.frameBack}</button>
        <button class="rc-btn rc-frame-fwd rc-hide-narrow" title="Next frame (.)">${ICONS.frameFwd}</button>
        <span class="rc-time" title="Click to toggle remaining time">0:00 / 0:00</span>
        <span class="rc-spacer"></span>
        <div class="rc-vol">
          <button class="rc-btn rc-mute" title="Mute (M)">${ICONS.volHigh}</button>
          <span class="rc-vol-slider rc-hide-compact"><input type="range" min="0" max="1" step="0.01" aria-label="Volume"></span>
        </div>
        <div class="rc-speed-wrap">
          <button class="rc-btn rc-speed" title="Playback speed (&lt; / &gt;)">1x</button>
          <div class="rc-speed-menu" role="menu"></div>
        </div>
        <button class="rc-btn rc-shot rc-hide-compact" title="Save frame as PNG (S)">${ICONS.camera}</button>
        <button class="rc-btn rc-pip rc-hide-compact" title="Picture-in-picture (P)">${ICONS.pip}</button>
        <button class="rc-btn rc-fs" title="Full screen (F)">${ICONS.fullscreen}</button>
      </div>
    </div>
    <div class="rc-toast"></div>
  `;

  const $ = (sel) => root.querySelector(sel);
  const bar = $(".rc-bar");
  const track = $(".rc-track");
  const rail = $(".rc-rail");
  const elBuffered = $(".rc-buffered");
  const elPlayed = $(".rc-played");
  const elHoverFill = $(".rc-hoverfill");
  const elThumb = $(".rc-thumb");
  const elTooltip = $(".rc-tooltip");
  const btnPlay = $(".rc-play");
  const btnMute = $(".rc-mute");
  const volWrap = $(".rc-vol");
  const volInput = $(".rc-vol-slider input");
  const btnSpeed = $(".rc-speed");
  const speedMenu = $(".rc-speed-menu");
  const elTime = $(".rc-time");
  const btnFs = $(".rc-fs");
  const btnPip = $(".rc-pip");
  const toast = $(".rc-toast");
  const skipNums = root.querySelectorAll(".rc-skipnum");

  for (const s of SPEEDS) {
    const b = document.createElement("button");
    b.className = "rc-btn";
    b.dataset.speed = String(s);
    b.textContent = fmtSpeed(s);
    b.setAttribute("role", "menuitemradio");
    speedMenu.appendChild(b);
  }

  function mountRoot() {
    const host = document.fullscreenElement || document.body || document.documentElement;
    if (root.parentNode !== host) host.appendChild(root);
  }

  // Keep every pointer/mouse/click event that starts on our UI away from
  // Instagram, which would otherwise pause, mute or open the post.
  for (const type of ["pointerdown", "pointerup", "mousedown", "mouseup", "click", "dblclick", "contextmenu"]) {
    root.addEventListener(type, (e) => e.stopPropagation());
  }

  // ---------------------------------------------------------------------------
  // Video tracking
  // ---------------------------------------------------------------------------

  let videos = [];
  let lastScan = 0;
  const prepared = new WeakSet();
  let current = null; // video the bar is attached to
  let mouse = null; // {x, y} in viewport coords, null when outside window
  let dragging = false;
  let keyFlashUntil = 0; // show bar briefly after keyboard actions
  let menuOpen = false;

  function scanVideos(now) {
    if (now - lastScan < 400) return;
    lastScan = now;
    videos = Array.from(document.querySelectorAll("video"));
    for (const v of videos) prepare(v);
  }

  // ---------------------------------------------------------------------------
  // Sound memory
  // ---------------------------------------------------------------------------
  //
  // Instagram starts every reel muted. When the user has turned sound on
  // (with our controls or Instagram's own speaker button) we unmute each new
  // reel as it starts playing, at the remembered volume.

  let lastPointer = null; // {x, y, t} of the last real click
  let soundPending = false; // waiting for the first click/key before unmuting

  const canPlayAudio = () => !navigator.userActivation || navigator.userActivation.hasBeenActive;

  // Volume/mute changes we make ourselves are ignored by the volumechange
  // listener for a moment, so they aren't mistaken for the user's choice.
  function quietly(v, fn) {
    v.__rcQuietUntil = performance.now() + 150;
    fn();
  }

  function rememberSound(on) {
    if (settings.keepSound && on !== settings.soundOn) saveSetting({ soundOn: on });
  }

  function applySound(v) {
    if (!settings.enabled || !settings.keepSound || !settings.soundOn) return;
    if (!v.isConnected || v.paused) return;
    if (!canPlayAudio()) {
      // Chrome would pause an unmuted video before the user interacts.
      soundPending = true;
      return;
    }
    if (!v.muted && v.volume > 0) return;
    quietly(v, () => {
      v.muted = false;
      if (v.volume === 0) v.volume = settings.volume > 0 ? settings.volume : 1;
    });
    v.__rcSoundAt = performance.now();
    // Only one reel should be heard at a time.
    for (const o of videos) {
      if (o !== v && o.isConnected && !o.paused && !o.muted) quietly(o, () => (o.muted = true));
    }
  }

  function onSoundChange(v) {
    const now = performance.now();
    if (now < (v.__rcQuietUntil || 0)) return;
    const audible = !v.muted && v.volume > 0;

    // A click on this video (e.g. Instagram's speaker button) within the last
    // second, while it has been playing a while: that's the user's choice.
    // Requiring the click to be on the video keeps Instagram's own muting of
    // the previous reel (after clicking its next arrow) from counting.
    if (lastPointer && now - lastPointer.t < 1000 && !v.paused && now - (v.__rcPlayingSince || 0) > 600) {
      const r = v.getBoundingClientRect();
      if (lastPointer.x >= r.left && lastPointer.x <= r.right && lastPointer.y >= r.top && lastPointer.y <= r.bottom) {
        rememberSound(audible);
        return;
      }
    }

    // Instagram muting a reel right after we turned its sound on: undo it,
    // but stop if something keeps fighting us.
    if (!audible && settings.keepSound && settings.soundOn && !v.paused && now - (v.__rcSoundAt || 0) < 3000) {
      v.__rcFights = (v.__rcFights || 0) + 1;
      if (v.__rcFights <= 3) setTimeout(() => applySound(v), 0);
    }
  }

  window.addEventListener(
    "pointerdown",
    (e) => {
      if (!e.isTrusted) return;
      lastPointer = { x: e.clientX, y: e.clientY, t: performance.now() };
    },
    true
  );

  // Media events don't bubble, but they can be caught on the way down. This
  // sees every video the moment it starts, even one Instagram added since our
  // last scan.
  document.addEventListener(
    "playing",
    (e) => {
      const v = e.target;
      if (!(v instanceof HTMLVideoElement)) return;
      prepare(v);
      if (v.__rcApply) v.__rcApply();
      v.__rcPlayingSince = performance.now();
      v.__rcFights = 0;
      applySound(v);
      // Instagram sometimes sets muted just after playback starts.
      setTimeout(() => applySound(v), 350);
    },
    true
  );
  document.addEventListener(
    "volumechange",
    (e) => {
      if (e.target instanceof HTMLVideoElement) onSoundChange(e.target);
    },
    true
  );

  // After the first click or key press Chrome allows sound, so apply it to
  // whatever is playing if we had to hold off.
  for (const type of ["pointerup", "keyup"]) {
    window.addEventListener(
      type,
      (e) => {
        if (!e.isTrusted || !soundPending) return;
        soundPending = false;
        setTimeout(() => {
          const v = mostVisibleVideo();
          if (v) applySound(v);
        }, 50);
      },
      true
    );
  }

  function prepare(v) {
    if (prepared.has(v)) return;
    prepared.add(v);

    let ourRateChange = false;
    let fights = 0;
    let fightWindow = 0;

    const applyPrefs = () => {
      if (!settings.enabled) return;
      if (Math.abs(v.playbackRate - sessionSpeed) > 0.001) {
        ourRateChange = true;
        v.playbackRate = sessionSpeed;
      }
      if (settings.rememberVolume && Math.abs(v.volume - settings.volume) > 0.001) {
        quietly(v, () => (v.volume = clamp(settings.volume, 0, 1)));
      }
    };
    v.__rcApply = applyPrefs;

    v.addEventListener("loadedmetadata", applyPrefs);
    v.addEventListener("playing", applyPrefs);

    v.addEventListener("ratechange", () => {
      if (ourRateChange) {
        ourRateChange = false;
        return;
      }
      // Instagram sometimes resets the rate when it swaps sources. Put ours
      // back, but give up if something keeps fighting us.
      if (!settings.enabled || Math.abs(v.playbackRate - sessionSpeed) < 0.001) return;
      const now = performance.now();
      if (now - fightWindow > 2000) {
        fightWindow = now;
        fights = 0;
      }
      if (++fights > 5) return;
      setTimeout(() => {
        ourRateChange = true;
        v.playbackRate = sessionSpeed;
      }, 0);
    });
    if (v.readyState >= 1) applyPrefs();
  }

  function rectOf(v) {
    const r = v.getBoundingClientRect();
    if (r.width < 80 || r.height < 60) return null;
    if (r.bottom <= 0 || r.right <= 0 || r.top >= innerHeight || r.left >= innerWidth) return null;
    const cs = getComputedStyle(v);
    if (cs.visibility === "hidden" || cs.display === "none" || Number(cs.opacity) === 0) return null;
    return r;
  }

  function videoAt(x, y) {
    // The last matching video wins: later elements tend to be on top.
    let found = null;
    let foundArea = Infinity;
    for (const v of videos) {
      if (!v.isConnected) continue;
      const r = rectOf(v);
      if (!r) continue;
      if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) {
        // Prefer the smallest one containing the point (e.g. a modal over the feed).
        const area = r.width * r.height;
        if (area <= foundArea) {
          found = v;
          foundArea = area;
        }
      }
    }
    return found;
  }

  function mostVisibleVideo() {
    let best = null;
    let bestArea = 0;
    for (const v of videos) {
      if (!v.isConnected) continue;
      const r = rectOf(v);
      if (!r) continue;
      const w = Math.min(r.right, innerWidth) - Math.max(r.left, 0);
      const h = Math.min(r.bottom, innerHeight) - Math.max(r.top, 0);
      const area = Math.max(0, w) * Math.max(0, h);
      if (area / (r.width * r.height) < 0.5) continue;
      // Prefer playing videos.
      const score = area * (v.paused ? 0.5 : 1);
      if (score > bestArea) {
        best = v;
        bestArea = score;
      }
    }
    return best;
  }

  function pointInBar(x, y) {
    if (!bar.classList.contains("rc-visible")) return false;
    const r = bar.getBoundingClientRect();
    return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
  }

  // The video keyboard shortcuts act on.
  function keyboardTarget() {
    if (mouse) {
      const v = videoAt(mouse.x, mouse.y);
      if (v) return v;
    }
    if (current && current.isConnected && rectOf(current)) return current;
    return mostVisibleVideo();
  }

  // ---------------------------------------------------------------------------
  // Frame loop
  // ---------------------------------------------------------------------------

  function tick(now) {
    requestAnimationFrame(tick);
    if (!settings.enabled) {
      bar.classList.remove("rc-visible");
      current = null;
      return;
    }
    mountRoot();
    scanVideos(now);

    let target = null;
    let hovering = false;

    if (dragging || menuOpen) {
      target = current;
      hovering = true;
    } else {
      if (mouse) {
        if (current && pointInBar(mouse.x, mouse.y)) {
          target = current;
          hovering = true;
        } else {
          target = videoAt(mouse.x, mouse.y);
          hovering = !!target;
        }
      }
      if (!target && (settings.showMode === "always" || now < keyFlashUntil)) {
        target = now < keyFlashUntil && current && current.isConnected ? current : mostVisibleVideo();
      }
    }

    if (target && (!target.isConnected || !rectOf(target))) target = null;

    if (target !== current) {
      current = target;
      closeSpeedMenu();
    }

    const show = !!current && (hovering || settings.showMode === "always" || now < keyFlashUntil);
    bar.classList.toggle("rc-visible", show);
    if (!current) return;

    position(current);
    render(current);
  }

  function position(v) {
    const r = v.getBoundingClientRect();
    const left = Math.max(r.left, 0);
    const right = Math.min(r.right, innerWidth);
    const width = Math.max(0, right - left);
    const bottom = Math.min(r.bottom, innerHeight);
    const h = bar.offsetHeight || 70;
    const top = Math.max(bottom - h, Math.max(r.top, 0));
    bar.style.transform = `translate(${left}px, ${top}px)`;
    bar.style.width = `${width}px`;
    bar.classList.toggle("rc-narrow", width < 440);
    bar.classList.toggle("rc-compact", width < 330);
  }

  // ---------------------------------------------------------------------------
  // Rendering
  // ---------------------------------------------------------------------------

  let lastPaused = null;
  let lastVolIcon = null;
  let lastSpeedLabel = null;

  function render(v) {
    const d = usableDuration(v);
    const t = dragging && pendingSeek != null ? pendingSeek : v.currentTime;
    const pct = d ? clamp(t / d, 0, 1) * 100 : 0;
    elPlayed.style.width = `${pct}%`;
    elThumb.style.left = `${pct}%`;
    track.setAttribute("aria-valuemax", String(Math.round(d)));
    track.setAttribute("aria-valuenow", String(Math.round(t)));

    let bufEnd = 0;
    try {
      const b = v.buffered;
      for (let i = 0; i < b.length; i++) {
        if (b.start(i) <= t + 0.5 && b.end(i) > bufEnd) bufEnd = b.end(i);
      }
    } catch (_) {
      /* ignore */
    }
    elBuffered.style.width = d ? `${clamp(bufEnd / d, 0, 1) * 100}%` : "0%";

    if (v.paused !== lastPaused) {
      lastPaused = v.paused;
      btnPlay.innerHTML = v.paused ? ICONS.play : ICONS.pause;
      btnPlay.title = v.paused ? "Play (K)" : "Pause (K)";
    }

    const vol = v.muted ? 0 : v.volume;
    const icon = vol === 0 ? "volMute" : vol < 0.5 ? "volLow" : "volHigh";
    if (icon !== lastVolIcon) {
      lastVolIcon = icon;
      btnMute.innerHTML = ICONS[icon];
      btnMute.title = v.muted ? "Unmute (M)" : "Mute (M)";
    }
    if (document.activeElement !== volInput) volInput.value = String(vol);
    volInput.style.background = `linear-gradient(to right, #fff ${vol * 100}%, rgba(255,255,255,0.35) ${vol * 100}%)`;

    const label = fmtSpeed(v.playbackRate);
    if (label !== lastSpeedLabel) {
      lastSpeedLabel = label;
      btnSpeed.textContent = label;
      for (const b of speedMenu.children) {
        b.classList.toggle("rc-current", Math.abs(Number(b.dataset.speed) - v.playbackRate) < 0.001);
      }
    }

    const fsOn = !!document.fullscreenElement;
    if (btnFs.dataset.on !== String(fsOn)) {
      btnFs.dataset.on = String(fsOn);
      btnFs.innerHTML = fsOn ? ICONS.exitFullscreen : ICONS.fullscreen;
      btnFs.title = fsOn ? "Exit full screen (F)" : "Full screen (F)";
    }
    btnPip.style.display = document.pictureInPictureEnabled ? "" : "none";

    const skip = String(settings.skipSeconds);
    for (const n of skipNums) if (n.textContent !== skip) n.textContent = skip;

    renderTime(v, t);
  }

  function renderTime(v = current, t) {
    if (!v) return;
    const d = usableDuration(v);
    if (t == null) t = v.currentTime;
    const text = settings.showRemaining ? `-${fmt(d - t)} / ${fmt(d)}` : `${fmt(t)} / ${fmt(d)}`;
    if (elTime.textContent !== text) elTime.textContent = text;
  }

  let toastTimer = 0;
  function showToast(text, v = current) {
    if (!v) return;
    const r = v.getBoundingClientRect();
    const cx = (Math.max(r.left, 0) + Math.min(r.right, innerWidth)) / 2;
    const cy = (Math.max(r.top, 0) + Math.min(r.bottom, innerHeight)) / 2;
    toast.textContent = text;
    toast.style.left = `${cx}px`;
    toast.style.top = `${cy}px`;
    toast.classList.add("rc-show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove("rc-show"), 700);
  }

  function flash() {
    keyFlashUntil = performance.now() + 1800;
  }

  // ---------------------------------------------------------------------------
  // Actions
  // ---------------------------------------------------------------------------

  function togglePlay(v) {
    if (v.paused) {
      const p = v.play();
      if (p && p.catch) p.catch(() => {});
    } else {
      v.pause();
    }
  }

  function seekTo(v, t) {
    const d = usableDuration(v);
    if (!d) return;
    v.currentTime = clamp(t, 0, Math.max(0, d - 0.05));
  }

  function seekBy(v, delta) {
    seekTo(v, v.currentTime + delta);
    showToast(`${delta > 0 ? "+" : "−"}${Math.abs(delta)}s`, v);
  }

  function stepFrame(v, dir) {
    if (!v.paused) v.pause();
    seekTo(v, v.currentTime + dir * FRAME);
    showToast(dir > 0 ? "Next frame" : "Previous frame", v);
  }

  function setSpeed(s, { persist = true, quiet = false, v = current } = {}) {
    sessionSpeed = clampSpeed(s);
    for (const vid of videos) {
      if (vid.isConnected && Math.abs(vid.playbackRate - sessionSpeed) > 0.001 && vid.__rcApply) vid.__rcApply();
    }
    if (v && Math.abs(v.playbackRate - sessionSpeed) > 0.001) v.playbackRate = sessionSpeed;
    if (persist && settings.rememberSpeed) saveSetting({ speed: sessionSpeed });
    if (!quiet) showToast(fmtSpeed(sessionSpeed), v);
  }

  function stepSpeed(dir) {
    const cur = sessionSpeed;
    let next;
    if (dir > 0) next = SPEEDS.find((s) => s > cur + 0.001) ?? SPEEDS[SPEEDS.length - 1];
    else next = [...SPEEDS].reverse().find((s) => s < cur - 0.001) ?? SPEEDS[0];
    setSpeed(next);
  }

  function setVolume(v, vol, { toastIt = false } = {}) {
    vol = clamp(Math.round(vol * 100) / 100, 0, 1);
    v.volume = vol;
    v.muted = vol === 0;
    if (settings.rememberVolume && vol > 0) saveSetting({ volume: vol });
    rememberSound(vol > 0);
    if (toastIt) showToast(`Volume ${Math.round(vol * 100)}%`, v);
  }

  function toggleMute(v) {
    if (v.muted || v.volume === 0) {
      v.muted = false;
      if (v.volume === 0) v.volume = settings.volume > 0 ? settings.volume : 1;
      showToast(`Volume ${Math.round(v.volume * 100)}%`, v);
      rememberSound(true);
    } else {
      v.muted = true;
      showToast("Muted", v);
      rememberSound(false);
    }
  }

  async function togglePip(v) {
    try {
      if (document.pictureInPictureElement === v) {
        await document.exitPictureInPicture();
      } else {
        v.disablePictureInPicture = false;
        v.removeAttribute("disablepictureinpicture");
        await v.requestPictureInPicture();
      }
    } catch (err) {
      showToast("Picture-in-picture not available", v);
    }
  }

  async function toggleFullscreen(v) {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else {
        // Fullscreen the video's container (not the <video> itself) so our
        // controls can live inside the fullscreen element.
        const host = v.parentElement || v;
        await host.requestFullscreen();
      }
    } catch (_) {
      showToast("Full screen not available", v);
    }
  }

  document.addEventListener("fullscreenchange", () => {
    mountRoot();
  });

  // ---------------------------------------------------------------------------
  // Screenshot
  // ---------------------------------------------------------------------------

  function shotFilename(v) {
    const m = location.pathname.match(/\/(reels?|p|stories)\/([^/?#]+)(?:\/([^/?#]+))?/);
    const id = m ? (m[1] === "stories" && m[3] ? `${m[2]}-${m[3]}` : m[2]) : "video";
    const t = fmt(v.currentTime).replace(/:/g, "-");
    return `instagram-${id}-${t}.png`;
  }

  function download(blob, name) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    a.style.display = "none";
    root.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }

  function canvasToBlob(canvas) {
    return new Promise((resolve, reject) => {
      try {
        canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("empty"))), "image/png");
      } catch (err) {
        reject(err);
      }
    });
  }

  async function screenshot(v) {
    if (!v) return;
    const name = shotFilename(v);

    // 1) Draw the frame directly. Full resolution, no UI in the image.
    if (v.videoWidth && v.videoHeight) {
      try {
        const c = document.createElement("canvas");
        c.width = v.videoWidth;
        c.height = v.videoHeight;
        c.getContext("2d").drawImage(v, 0, 0, c.width, c.height);
        const blob = await canvasToBlob(c); // throws SecurityError if tainted
        download(blob, name);
        showToast("Frame saved", v);
        return;
      } catch (_) {
        /* fall through to tab capture */
      }
    }

    // 2) Capture the visible tab and crop to the video.
    if (!(typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.id)) {
      showToast("Screenshot failed", v);
      return;
    }
    const wasVisible = bar.classList.contains("rc-visible");
    root.style.visibility = "hidden";
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    let res;
    try {
      res = await chrome.runtime.sendMessage({ type: "rc-capture-tab" });
    } catch (err) {
      res = { ok: false };
    }
    root.style.visibility = "";
    if (wasVisible) flash();
    if (!res || !res.ok) {
      showToast("Screenshot blocked. Use Alt+Shift+S", v);
      return;
    }
    try {
      const img = new Image();
      img.src = res.dataUrl;
      await img.decode();
      const scale = img.naturalWidth / innerWidth;
      const r = v.getBoundingClientRect();
      const sx = Math.max(r.left, 0) * scale;
      const sy = Math.max(r.top, 0) * scale;
      const sw = (Math.min(r.right, innerWidth) - Math.max(r.left, 0)) * scale;
      const sh = (Math.min(r.bottom, innerHeight) - Math.max(r.top, 0)) * scale;
      const c = document.createElement("canvas");
      c.width = Math.round(sw);
      c.height = Math.round(sh);
      c.getContext("2d").drawImage(img, sx, sy, sw, sh, 0, 0, c.width, c.height);
      download(await canvasToBlob(c), name);
      showToast("Frame saved", v);
    } catch (_) {
      showToast("Screenshot failed", v);
    }
  }

  if (typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.onMessage) {
    chrome.runtime.onMessage.addListener((msg) => {
      if (msg && msg.type === "rc-screenshot") {
        const v = keyboardTarget();
        if (v) screenshot(v);
      }
    });
  }

  // ---------------------------------------------------------------------------
  // Seek bar interaction
  // ---------------------------------------------------------------------------

  let pendingSeek = null;
  let seekRaf = 0;

  function timeAtX(clientX) {
    const r = rail.getBoundingClientRect();
    const frac = clamp((clientX - r.left) / r.width, 0, 1);
    return { frac, time: frac * usableDuration(current) };
  }

  function flushSeek() {
    seekRaf = 0;
    if (current && pendingSeek != null) seekTo(current, pendingSeek);
  }

  track.addEventListener("pointermove", (e) => {
    if (!current) return;
    const { frac, time } = timeAtX(e.clientX);
    elTooltip.textContent = fmt(time);
    const trackR = track.getBoundingClientRect();
    const railR = rail.getBoundingClientRect();
    const half = (elTooltip.offsetWidth || 40) / 2;
    const x = clamp(railR.left - trackR.left + frac * railR.width, half, trackR.width - half);
    elTooltip.style.left = `${x}px`;
    elHoverFill.style.width = `${frac * 100}%`;
    if (dragging) {
      pendingSeek = time;
      if (!seekRaf) seekRaf = requestAnimationFrame(flushSeek);
    }
  });

  track.addEventListener("pointerdown", (e) => {
    if (!current || e.button !== 0 || !usableDuration(current)) return;
    e.preventDefault();
    dragging = true;
    bar.classList.add("rc-dragging");
    track.setPointerCapture(e.pointerId);
    pendingSeek = timeAtX(e.clientX).time;
    seekTo(current, pendingSeek);
  });

  const endDrag = (e) => {
    if (!dragging) return;
    dragging = false;
    bar.classList.remove("rc-dragging");
    if (current && pendingSeek != null) seekTo(current, pendingSeek);
    pendingSeek = null;
    try {
      track.releasePointerCapture(e.pointerId);
    } catch (_) {
      /* ignore */
    }
  };
  track.addEventListener("pointerup", endDrag);
  track.addEventListener("pointercancel", endDrag);

  // ---------------------------------------------------------------------------
  // Buttons
  // ---------------------------------------------------------------------------

  const onClick = (el, fn) =>
    el.addEventListener("click", (e) => {
      e.preventDefault();
      if (current) fn(current, e);
    });

  onClick(btnPlay, (v) => togglePlay(v));
  onClick($(".rc-back"), (v) => seekBy(v, -settings.skipSeconds));
  onClick($(".rc-fwd"), (v) => seekBy(v, settings.skipSeconds));
  onClick($(".rc-frame-back"), (v) => stepFrame(v, -1));
  onClick($(".rc-frame-fwd"), (v) => stepFrame(v, 1));
  onClick(btnMute, (v) => toggleMute(v));
  onClick($(".rc-shot"), (v) => screenshot(v));
  onClick(btnPip, (v) => togglePip(v));
  onClick(btnFs, (v) => toggleFullscreen(v));
  onClick(elTime, () => {
    saveSetting({ showRemaining: !settings.showRemaining });
    renderTime();
  });

  volInput.addEventListener("input", () => {
    if (current) setVolume(current, Number(volInput.value));
  });
  volInput.addEventListener("pointerdown", () => volWrap.classList.add("rc-vol-active"));
  volInput.addEventListener("pointerup", () => volWrap.classList.remove("rc-vol-active"));
  volWrap.addEventListener(
    "wheel",
    (e) => {
      if (!current) return;
      e.preventDefault();
      setVolume(current, (current.muted ? 0 : current.volume) + (e.deltaY < 0 ? 0.05 : -0.05), { toastIt: true });
    },
    { passive: false }
  );

  function openSpeedMenu() {
    menuOpen = true;
    speedMenu.classList.add("rc-open");
  }
  function closeSpeedMenu() {
    menuOpen = false;
    speedMenu.classList.remove("rc-open");
  }
  btnSpeed.addEventListener("click", (e) => {
    e.preventDefault();
    menuOpen ? closeSpeedMenu() : openSpeedMenu();
  });
  speedMenu.addEventListener("click", (e) => {
    const b = e.target.closest("button[data-speed]");
    if (!b) return;
    setSpeed(Number(b.dataset.speed));
    closeSpeedMenu();
  });
  document.addEventListener(
    "pointerdown",
    (e) => {
      if (menuOpen && !root.contains(e.target)) closeSpeedMenu();
    },
    true
  );

  // ---------------------------------------------------------------------------
  // Mouse tracking
  // ---------------------------------------------------------------------------

  document.addEventListener(
    "mousemove",
    (e) => {
      mouse = { x: e.clientX, y: e.clientY };
    },
    { capture: true, passive: true }
  );
  document.addEventListener(
    "mouseout",
    (e) => {
      if (!e.relatedTarget) mouse = null;
    },
    { capture: true, passive: true }
  );
  window.addEventListener("blur", () => {
    if (!dragging) mouse = null;
  });

  // ---------------------------------------------------------------------------
  // Keyboard shortcuts
  // ---------------------------------------------------------------------------

  window.addEventListener(
    "keydown",
    (e) => {
      if (!settings.enabled || !settings.shortcuts) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.isComposing) return;
      if (isEditable(e.target) || isEditable(document.activeElement)) return;

      const v = keyboardTarget();
      if (!v) return;

      const hovered = mouse && (videoAt(mouse.x, mouse.y) === v || pointInBar(mouse.x, mouse.y));
      const key = e.key;
      let handled = true;

      switch (key) {
        case " ":
          // Only take Space when the mouse is on a video, so page scrolling
          // with Space still works elsewhere.
          if (!hovered) {
            handled = false;
            break;
          }
          togglePlay(v);
          break;
        case "k":
        case "K":
          togglePlay(v);
          break;
        case "ArrowLeft":
          seekBy(v, -(e.shiftKey ? 1 : settings.skipSeconds));
          break;
        case "ArrowRight":
          seekBy(v, e.shiftKey ? 1 : settings.skipSeconds);
          break;
        case "j":
        case "J":
          seekBy(v, -10);
          break;
        case "l":
        case "L":
          seekBy(v, 10);
          break;
        case ",":
          stepFrame(v, -1);
          break;
        case ".":
          stepFrame(v, 1);
          break;
        case "<":
        case "[":
          stepSpeed(-1);
          break;
        case ">":
        case "]":
          stepSpeed(1);
          break;
        case "r":
        case "R":
          setSpeed(1);
          break;
        case "m":
        case "M":
          toggleMute(v);
          break;
        case "ArrowUp":
          if (!e.shiftKey) {
            handled = false;
            break;
          }
          setVolume(v, (v.muted ? 0 : v.volume) + 0.1, { toastIt: true });
          break;
        case "ArrowDown":
          if (!e.shiftKey) {
            handled = false;
            break;
          }
          setVolume(v, (v.muted ? 0 : v.volume) - 0.1, { toastIt: true });
          break;
        case "s":
        case "S":
          screenshot(v);
          break;
        case "p":
        case "P":
          togglePip(v);
          break;
        case "f":
        case "F":
          toggleFullscreen(v);
          break;
        case "Home":
          seekTo(v, 0);
          showToast("Start", v);
          break;
        case "End":
          seekTo(v, usableDuration(v) - 0.1);
          break;
        default:
          if (/^[0-9]$/.test(key) && !e.shiftKey) {
            const d = usableDuration(v);
            if (d) {
              seekTo(v, (Number(key) / 10) * d);
              showToast(`${Number(key) * 10}%`, v);
            }
          } else {
            handled = false;
          }
      }

      if (handled) {
        e.preventDefault();
        e.stopImmediatePropagation();
        current = v;
        flash();
      }
    },
    true
  );

  // ---------------------------------------------------------------------------
  // Start
  // ---------------------------------------------------------------------------

  loadSettings().then(() => {
    mountRoot();
    requestAnimationFrame(tick);
  });
})();
