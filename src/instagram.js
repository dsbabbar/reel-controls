// Everything this extension knows about Instagram's page lives here: which
// video you mean, whether something is on top of it, and where Instagram keeps
// its own sound controls. When Instagram changes its site, this is the file to
// look at first.

(() => {
  "use strict";
  const RC = (globalThis.ReelControls = globalThis.ReelControls || {});
  if (RC.running) return;

  const box = (el) => el.getBoundingClientRect();
  const allVideos = () => [...document.getElementsByTagName("video")];

  /** What kind of page this is: "reels", "story", "post" or "other". */
  function kind() {
    const path = location.pathname;
    if (/^\/stories\//.test(path)) return "story";
    // /reels/, /reel/abc/ and /someone/reel/abc/, but not the /someone/reels/ grid.
    if (/^\/reels?(\/|$)/.test(path) || /^\/[^/]+\/reel\//.test(path)) return "reels";
    if (/^\/([^/]+\/)?(p|tv)\//.test(path)) return "post";
    return "other";
  }

  // ---------------------------------------------------------------------------
  // Which video
  // ---------------------------------------------------------------------------

  /** Big enough to control, and not one of the small previews in a grid. */
  function isPlayer(video) {
    if (!video.isConnected || video.offsetWidth < 160 || video.offsetHeight < 160) return false;
    return !(video.offsetWidth < 420 && video.closest("a[href]"));
  }

  // Elements that cut off part of the video, such as a scrolling list. Looking
  // them up is slow, so the answer is kept for a second.
  const cutters = new WeakMap();
  function cuttersOf(video) {
    const known = cutters.get(video);
    if (known && performance.now() - known.at < 1000) return known.list;
    const list = [];
    let position = getComputedStyle(video).position;
    for (let el = video.parentElement; el && el !== document.documentElement; el = el.parentElement) {
      const style = getComputedStyle(el);
      const anchors = style.position !== "static" || style.transform !== "none";
      // Absolutely positioned content escapes everything up to its anchor.
      if (position === "absolute" && !anchors) continue;
      if (position === "fixed" && style.transform === "none") continue;
      if (el !== document.body && (style.overflowX !== "visible" || style.overflowY !== "visible")) list.push(el);
      position = style.position;
    }
    cutters.set(video, { at: performance.now(), list });
    return list;
  }

  /** The part of the video you can actually see, in window coordinates. */
  function visibleBox(video) {
    const r = box(video);
    let left = Math.max(0, r.left);
    let top = Math.max(0, r.top);
    let right = Math.min(innerWidth, r.right);
    let bottom = Math.min(innerHeight, r.bottom);
    for (const el of cuttersOf(video)) {
      const c = box(el);
      left = Math.max(left, c.left);
      top = Math.max(top, c.top);
      right = Math.min(right, c.right);
      bottom = Math.min(bottom, c.bottom);
    }
    const width = Math.max(0, right - left);
    const height = Math.max(0, bottom - top);
    return { left, top, right, bottom, width, height, share: (width * height) / (r.width * r.height || 1) };
  }

  const FLOATING = "[role=dialog],[role=alertdialog],[role=menu],[role=listbox],[aria-modal=true],dialog";

  /**
   * Is this element part of the player, or something on top of it, such as a
   * login window or an open menu? Instagram stacks see-through layers on its
   * videos, so the video itself is almost never the topmost element.
   */
  function partOfPlayer(el, video) {
    if (!el || el.contains(video)) return true;
    let shared = el;
    while (shared && !shared.contains(video)) {
      if (shared.matches(FLOATING) || getComputedStyle(shared).position === "fixed") return false;
      shared = shared.parentElement;
    }
    if (!shared) return false;
    const a = box(shared);
    const b = box(video);
    if (a.width <= b.width * 1.15 && a.height <= b.height * 1.15) return true;
    return shared.getElementsByTagName("video").length === 1;
  }

  const under = (x, y) => document.elementsFromPoint(x, y).filter((el) => el !== RC.host);

  /** The video at this point, or null if there is none or something covers it. */
  function videoAt(x, y) {
    const stack = under(x, y);
    const inside = (video) => {
      const v = visibleBox(video);
      return x >= v.left && x < v.right && y >= v.top && y < v.bottom;
    };
    const video =
      stack.find((el) => el.localName === "video" && isPlayer(el)) ||
      allVideos().find((v) => isPlayer(v) && inside(v));
    return video && partOfPlayer(stack[0], video) ? video : null;
  }

  /** Is most of the visible part free of pop-ups? */
  function isUncovered(video, area = visibleBox(video)) {
    if (area.width < 1 || area.height < 1) return false;
    const x = area.left + area.width / 2;
    const free = [0.2, 0.5, 0.8].filter((part) => partOfPlayer(under(x, area.top + area.height * part)[0], video));
    return free.length >= 2;
  }

  /** The video you are most likely watching when the mouse isn't on one. */
  function mainVideo() {
    const found = [];
    for (const video of allVideos()) {
      if (!isPlayer(video) || isPreview(video)) continue;
      const area = visibleBox(video);
      if (area.share < 0.4 && area.height < innerHeight * 0.5) continue;
      found.push({ video, area, score: area.width * area.height * (video.paused ? 1 : 1.6) });
    }
    found.sort((a, b) => b.score - a.score);
    const best = found.find((f) => isUncovered(f.video, f.area));
    return best ? best.video : null;
  }

  /** The largest element around this video that holds no other video. */
  function cardOf(video) {
    let card = video;
    for (let el = video.parentElement; el && el !== document.body; el = el.parentElement) {
      if (el.matches("main,[role=main],[role=dialog]") || el.getElementsByTagName("video").length > 1) break;
      card = el;
    }
    return card;
  }

  // ---------------------------------------------------------------------------
  // Instagram's own sound controls
  // ---------------------------------------------------------------------------

  // The labels are translated and the drawings are not, so we know both.
  function soundIcon(svg) {
    const label = (svg.getAttribute("aria-label") || "").toLowerCase();
    if (label === "audio is muted") return "off";
    if (label === "audio is playing") return "on";
    if (label === "video has no audio") return "none";
    const path = svg.querySelector("path");
    const drawing = (path && path.getAttribute("d")) || "";
    if (drawing.startsWith("M1.5 13.3c-.8")) return "off";
    if (drawing.startsWith("M16.636 7.028")) return "on";
    return null;
  }

  const small = (el) => !!el && el.offsetWidth <= 64;

  /**
   * Instagram's speaker button and volume slider for this video.
   * state: "on", "off", "none" (the video has no sound) or null (can't tell).
   */
  function soundControls(video) {
    const card = cardOf(video);
    const v = box(video);
    const near = (el) => {
      const r = box(el);
      const x = r.left + r.width / 2;
      const y = r.top + r.height / 2;
      return x > v.left - 60 && x < v.right + 60 && y > v.top - 60 && y < v.bottom + 60;
    };
    const slider =
      [...card.querySelectorAll('[role=slider][aria-orientation="vertical"]')].find((el) => near(el.parentElement)) ||
      null;
    let button = null;
    // The slider sits in the same small box as the speaker, in every language.
    for (let el = slider && slider.parentElement; small(el) && !button; el = el.parentElement) {
      button = el.querySelector("[role=button],button");
    }
    let state = null;
    for (const svg of (button || card).querySelectorAll("svg")) {
      state = soundIcon(svg);
      if (!state) continue;
      const owner = button || svg.closest("[role=button],button");
      if (small(owner) && near(owner)) {
        button = owner;
        break;
      }
      state = null;
    }
    return { button, slider, state };
  }

  /**
   * A moving picture that only leads to the real video, such as the large tiles
   * in Explore. It has no speaker, and nobody expects to hear it.
   */
  const isPreview = (video) => !!video.closest("a[href]") && !soundControls(video).button;

  /** The video that one of these controls belongs to. */
  function videoOf(control) {
    for (let el = control; el; el = el.parentElement) {
      const video = el.querySelector("video");
      if (video) return video;
    }
    return null;
  }

  /** Is this point on Instagram's speaker, or on the slider that unfolds from it? */
  function isSoundBox(x, y, video) {
    const el = under(x, y)[0];
    if (!el || el.offsetWidth > 64) return false;
    const { button, slider } = soundControls(video);
    return !!slider && [slider, button, slider.parentElement].some((part) => small(part) && part.contains(el));
  }

  /** The volume Instagram itself saved, or null. */
  function savedVolume() {
    try {
      const { volume } = JSON.parse(localStorage.getItem("ig_volume_settings")) || {};
      return typeof volume === "number" && volume > 0 && volume <= 1 ? volume : null;
    } catch {
      return null;
    }
  }

  /** Lets Instagram start with this volume when it hasn't saved one yet. */
  function suggestVolume(volume) {
    try {
      if (!localStorage.getItem("ig_volume_settings")) {
        localStorage.setItem("ig_volume_settings", JSON.stringify({ volume }));
      }
    } catch {
      /* storage is blocked: the volume is then corrected per video */
    }
  }

  // ---------------------------------------------------------------------------
  // Page layout
  // ---------------------------------------------------------------------------

  const CONTROLS =
    "a[href],button,input,textarea,[role=button],[role=link],[role=slider],[role=textbox],[contenteditable=true]";

  /** Something that lies over the video here without being part of its player. */
  function coverIn(video, area, top, bottom) {
    for (const y of [bottom - 4, (top + bottom) / 2, top + 4]) {
      for (const part of [0.08, 0.5, 0.92]) {
        const el = under(area.left + area.width * part, y)[0];
        if (el && !partOfPlayer(el, video)) return el;
      }
    }
    return null;
  }

  /**
   * How far the bar must move up so it doesn't sit on Instagram's buttons,
   * caption or reply box, or null if there is no room for it. Its speaker is
   * ignored: the bar has its own, and the two always agree.
   */
  function liftFor(video, area, height) {
    const { button, slider } = soundControls(video);
    const boxes = [];
    for (const el of cardOf(video).querySelectorAll(CONTROLS)) {
      if (el === slider || (button && (el.contains(button) || button.contains(el)))) continue;
      const r = box(el);
      if (r.width < 8 || r.height < 8 || r.height > area.height * 0.4) continue;
      if (r.right < area.left + 8 || r.left > area.right - 8) continue;
      if (r.bottom < area.top || r.top > area.bottom - 4) continue;
      if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
      boxes.push(r);
    }
    // Go up from the bottom until there is a gap tall enough for the bar.
    boxes.sort((a, b) => b.bottom - a.bottom);
    let floor = area.bottom;
    for (const r of boxes) {
      if (r.bottom <= floor - height) break;
      floor = Math.min(floor, r.top);
    }
    if (area.bottom - floor > area.height * 0.45) floor = area.bottom;

    // The page can also have something over the video, such as the navigation at
    // the bottom of a narrow window, or a menu. Never put the bar on top of that.
    for (let i = 0; i < 3; i++) {
      let cover = coverIn(video, area, floor - height, floor);
      if (!cover) return Math.round(area.bottom - floor);
      while (cover.parentElement && !cover.parentElement.contains(video)) cover = cover.parentElement;
      floor = Math.min(floor - 1, box(cover).top);
      if (area.bottom - floor > area.height * 0.45) break;
    }
    return null;
  }

  /** The list this video scrolls in. */
  function scrollerOf(video) {
    for (let el = video.parentElement; el && el !== document.body; el = el.parentElement) {
      if (el.scrollHeight > el.clientHeight + 10 && /auto|scroll/.test(getComputedStyle(el).overflowY)) return el;
    }
    return document.scrollingElement || document.documentElement;
  }

  /** Does this list stop at one video at a time, like Reels does? */
  const stopsPerVideo = (scroller) => /y|both|block/.test(getComputedStyle(scroller).scrollSnapType);

  /** Does Instagram itself use the left and right arrow keys here? */
  const usesArrows = (video) => kind() === "story" || !!video.closest("[role=dialog], ul li");

  const TEXT = "input,textarea,select,[contenteditable]:not([contenteditable=false]),[role=textbox],[role=combobox]";
  const NOT_TEXT = /^(button|checkbox|radio|range|submit|reset|file|image|color)$/;

  /** Is this key press meant for a text box? */
  function isTyping(event) {
    const el = event.composedPath()[0];
    const field = el && el.closest && el.closest(TEXT);
    return !!field && !(field.localName === "input" && NOT_TEXT.test(field.type));
  }

  /** The code of the reel or post in the address, for file names. */
  const code = () => (location.pathname.match(/\/(?:reels?|p|tv)\/([\w-]{5,})/) || [])[1] || "video";

  RC.ig = {
    kind,
    allVideos,
    isPlayer,
    isPreview,
    visibleBox,
    videoAt,
    isUncovered,
    mainVideo,
    soundControls,
    videoOf,
    isSoundBox,
    savedVolume,
    suggestVolume,
    liftFor,
    scrollerOf,
    stopsPerVideo,
    usesArrows,
    isTyping,
    code,
  };
})();
