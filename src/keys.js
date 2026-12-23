// Keyboard shortcuts.
//
// The rule is: a key only does something when it is clear which video you mean,
// and never when Instagram needs that key itself or when you are typing.

(() => {
  "use strict";
  const RC = (globalThis.ReelControls = globalThis.ReelControls || {});
  if (RC.running) return;

  // Other alphabets (Hindi, Punjabi, Arabic, ...) don't have a "K" key, so
  // there the position of the key decides.
  const PLACES = { Comma: ",", Period: ".", BracketLeft: "[", BracketRight: "]" };
  function keyName(event) {
    const { key, code } = event;
    if (key.length > 1) return key;
    if (key.charCodeAt(0) < 128) return key.toLowerCase();
    if (/^Key[A-Z]$/.test(code)) return code[3].toLowerCase();
    if (/^Digit\d$/.test(code)) return code[5];
    return PLACES[code] || key;
  }

  // "near": only with the mouse on the video, on a Reels page or in full
  // screen, because these keys normally scroll or move around the page.
  // "arrow": Instagram uses these itself in stories and pop-up posts.
  // "hold": may repeat while you hold the key down.
  function commandFor(event) {
    const { shiftKey } = event;
    const key = keyName(event);
    const full = !!RC.player.full;
    switch (key) {
      case " ":
        return shiftKey ? null : { name: "toggle", near: true, story: true };
      case "k":
        return { name: "toggle" };
      case "ArrowLeft":
      case "ArrowRight": {
        const direction = key === "ArrowLeft" ? -1 : 1;
        if (shiftKey) return { name: "seekBy", args: [direction], near: true, hold: true };
        return { name: "skip", args: [direction], near: true, arrow: true, hold: true };
      }
      case "ArrowUp":
      case "ArrowDown":
        if (!shiftKey && !full) return null; // Instagram: previous and next reel
        return { name: "nudgeVolume", args: [key === "ArrowUp" ? 0.05 : -0.05], near: true, hold: true };
      case "j":
        return { name: "seekBy", args: [-10], hold: true };
      case "l":
        return { name: "seekBy", args: [10], hold: true };
      case ",":
        return { name: "frame", args: [-1], hold: true };
      case ".":
        return { name: "frame", args: [1], hold: true };
      case "Home":
        return { name: "jump", args: [0], near: true };
      case "<":
      case "[":
        return { name: "stepSpeed", args: [-1] };
      case ">":
      case "]":
        return { name: "stepSpeed", args: [1] };
      case "r":
        return { name: "setSpeed", args: [1] };
      case "m":
        return { name: "toggleSound" };
      case "s":
        return { name: "savePicture" };
      case "p":
        return { name: "togglePip" };
      case "f":
        return { name: "toggleFull" };
      case "End":
      case "PageUp":
      case "PageDown":
        return full ? { name: null } : null; // don't scroll the page behind it
      default:
        return /^[0-9]$/.test(key) ? { name: "jump", args: [Number(key) / 10] } : null;
    }
  }

  // Someone who moves through the page with Tab needs Space, Enter and the
  // arrows for the button they are on.
  let tabbing = false;
  const ON_BUTTON = "a[href],button,summary,[role=button],[role=link],[role=tab],[role=menuitem],[role=slider],[role=checkbox]";
  const usingButton = () => tabbing && !!document.activeElement && document.activeElement.matches(ON_BUTTON);

  // Keys we handled on the way down. Instagram shouldn't see them go up either.
  const ours = new Set();
  const swallow = (event) => {
    event.preventDefault();
    event.stopImmediatePropagation();
  };

  RC.keys = {
    /**
     * find() returns { video, near } for the video the key is about, and
     * run(name, video, ...args) does the work.
     */
    down(event, find, run) {
      if (!event.isTrusted || event.isComposing) return;
      if (event.key === "Tab") tabbing = true;
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (RC.ig.isTyping(event) && !RC.player.full) return; // full screen hides every text box

      if (event.key === "Escape" && RC.bar.menuOpen) {
        RC.bar.openMenu(false);
        ours.add(event.code);
        swallow(event);
        return;
      }

      const command = commandFor(event);
      if (!command) return;
      const { video, near } = find();
      if (!video) return;
      if (!RC.player.full) {
        if (command.near && (!near || usingButton())) return;
        if (command.arrow && RC.ig.usesArrows(video)) return;
        if (command.story && RC.ig.kind() === "story") return; // Instagram pauses the whole story
      }

      ours.add(event.code);
      swallow(event);
      if (event.repeat && !command.hold) return;
      if (command.name) run(command.name, video, ...(command.args || []));
    },

    up(event) {
      if (event.isTrusted && ours.delete(event.code)) swallow(event);
    },

    mouseUsed() {
      tabbing = false;
    },
  };
})();
