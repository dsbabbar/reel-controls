# Reel Controls for Instagram

A Chrome extension that gives Instagram on your computer the video controls it leaves out: a **seek bar** you can click and drag, plus playback speed, volume, frame by frame stepping, keyboard shortcuts, pictures, picture in picture and full screen.

Works on reels, feed videos, posts and stories at `www.instagram.com`.

![The control bar on a reel, next to the settings window](docs/screenshot.png)

## Features

- **Seek bar**: click anywhere to jump there, or drag to look for a moment. The picture follows while you drag and stands still while you hold.
- **Skip buttons**: 5 seconds back or forward. You can change that to 2, 3, 10 or 15.
- **Frame by frame**: step one picture back or forward, at any frame rate.
- **Speed**: 0.25x to 3x. It stays the same for the next reels, also when a reel has to load.
- **Volume**: hold the mouse over the speaker for a slider.
- **Sound that stays**: turn the sound on or off once, with this bar or with Instagram's own button, and every next reel follows, at your volume. Instagram's own icons always show the right state.
- **Save a picture**: downloads the current frame in full size.
- **Picture in picture** and **full screen**. Full screen shows the whole video without cropping it.
- **Elapsed or remaining time**: click the time to switch.
- **Out of the way**: the bar shows when you move the mouse over a video and leaves a thin progress line when you stop. It moves up when Instagram has a caption, a button or a reply box at the bottom, and disappears under pop-ups. Prefer to see it all the time? There is a setting for that.
- **Mouse, touchpad or touch screen**: on a touch screen, tap the video to bring up the bar.
- On small videos the less important buttons are left out. Their keyboard shortcuts still work.

## Keyboard shortcuts

Shortcuts are for the video under your mouse, or otherwise the main video on the screen. They do nothing while you type.

| Key | What it does |
| --- | --- |
| `Space` or `K` | Play or pause |
| `←` `→` | Back or forward by the skip amount |
| `Shift` + `←` `→` | Back or forward 1 second |
| `J` `L` | Back or forward 10 seconds |
| `,` `.` | Previous or next frame |
| `0` to `9` | Jump to 0% to 90% |
| `Home` | Back to the start |
| `[` `]` or `<` `>` | Slower or faster |
| `R` | Normal speed |
| `M` | Sound on or off |
| `Shift` + `↑` `↓` | Volume |
| `S` | Save this picture |
| `P` | Picture in picture |
| `F` | Full screen |

Good to know:

- `Space`, the arrow keys and `Home` work on Reels pages, and on other pages while the mouse is on a video. Everywhere else they scroll the page as usual.
- On Reels, `Space` always pauses. Use `↓` and `↑` to go to the next or previous reel, like before.
- In stories, pop-up posts and posts with several slides, `←` and `→` stay Instagram's, so you can still go to the next one. Use `J`, `L` or `Shift` with the arrows to skip there.
- In full screen, `↑` and `↓` change the volume, a click pauses and a double click leaves.

## Install

The extension isn't in the Chrome Web Store, so you load it yourself. You need Chrome 114 or newer.

1. Download this repository with the green **Code** button, then **Download ZIP**, and unzip it.
2. Open `chrome://extensions` in Chrome.
3. Turn on **Developer mode** (top right).
4. Click **Load unpacked** and pick the unzipped folder, the one with `manifest.json` in it.
5. Open Instagram and move the mouse over a video.

To reach the settings quickly, pin the extension: click the puzzle icon in the toolbar, then the pin.

### Update

1. Download the new version and replace the files in your folder.
2. Open `chrome://extensions` and click the round arrow on the Reel Controls card.
3. Refresh your open Instagram tabs.

Your settings stay.

## Settings

Click the extension's icon in the toolbar:

- On or off
- Show the bar on hover, or always
- How far the skip buttons and arrow keys go
- Keep my speed for the next reels
- Remember my sound between visits
- Show the remaining time
- Keyboard shortcuts on or off

Changes work right away in tabs that are already open.

## Something wrong?

Right after it happens, click the extension's icon and then **Copy report**. That copies a short list of what the extension just did in this tab, such as "sound on for v3" or "speed of v3 is 1.5". Paste it into a new [issue](https://github.com/dsbabbar/reel-controls/issues) and add what you saw. The report has no names, links, messages or typed text in it, and nothing is sent by itself.

## Notes

- **Sound on a new visit.** Chrome doesn't let a website play sound until you have clicked or pressed a key on it. If your sound was on last time, it comes back with your first click.
- **Privacy.** Nothing leaves your browser. The extension only runs on `www.instagram.com` and stores its settings in Chrome.
- Instagram changes its site often. If its sound controls can't be found, the extension falls back to changing the video directly.

## Development

There is no build step and there are no dependencies. Every file has one job:

```
src/settings.js     settings and memory, shared with the popup
src/log.js          the short diary behind "Copy report"
src/instagram.js    everything that depends on how Instagram's page is built
src/player.js       jumping, speed, frames, pictures, full screen
src/page.js         makes the jumps, inside Instagram's own page code
src/sound.js        sound, through Instagram's own controls
src/bar.js          the bar: drawing and buttons
src/keys.js         keyboard shortcuts
src/main.js         decides which video gets the bar, and when
src/page.css        styles for a video in full screen
src/background.js   starts the extension in tabs that are already open
popup/              the settings window
icons/              made by scripts/make_icons.py
tests/              see below
```

Four things that are good to know before you change something:

- **Jumping.** Instagram loads longer reels in pieces. When you jump back to a part that isn't loaded while a later part is, its player skips ahead again to that later part. It avoids this for its own jumps with its own version of the video's `currentTime`. Extensions can't see that version, so `page.js` runs inside the page and jumps from there.
- **Sound.** Instagram keeps one sound state for the whole site and gives it to every video that starts playing. Changing `video.muted` directly is forgotten at the next reel and leaves Instagram's icon wrong. `sound.js` therefore uses Instagram's own speaker button and volume slider.
- **Speed.** Instagram sets the speed to 0 while a video loads and to 1 afterwards. `player.js` puts your speed back.
- **Full screen.** Chrome makes everything outside a full screen element unclickable. So the page goes full screen, with the video and the bar in layers above it.

The tests run the extension in Chromium on a stand-in for Instagram that has the same layers and habits as the real site. You need Node, Playwright with Chromium, and ffmpeg.

```bash
node tests/run.js
```

Run only some of them by giving part of a name:

```bash
node tests/run.js sound
```

Two tests do things at random: `monkey` clicks, types and scrolls, and `jumps` jumps around in longer reels. Give them other numbers to try other combinations:

```bash
SEED=101,102,103 STEPS=100 node tests/run.js monkey
```

Run everything with videos that load in pieces, 4 seconds ahead:

```bash
PIECES=4 node tests/run.js
```

## License

MIT
