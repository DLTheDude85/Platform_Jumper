# Platform Jumper

> Bounce higher and higher up an endless tower of platforms.

![Platform Jumper screenshot](screenshot.webp)

**Play it live:** <https://devinleetech.com/games/platform-jumper/index.html>  
Part of my [browser games collection](https://devinleetech.com/games.html) · Category: Arcade action · Build level: Intermediate to advanced

## How to play

- You bounce on your own. Steer left and right with the mouse, a finger drag, **arrow keys** or **A / D**.
- Leave one side of the screen and you come back on the other.
- Grab stars, use springs for super jumps, and avoid falling off the bottom.

| Difficulty | What changes |
|---|---|
| Easy | Smaller gaps, fewer moving and crumbling platforms, more bonus platforms |
| Normal | A balanced mix |
| Hard | Bigger gaps, more moving and crumbling platforms, no bonus platforms |

## Features

- Endless climb with platforms generated as you rise
- Normal, moving and crumbling platforms, springs and stars
- Best height and stats per difficulty
- Sunny cartoon look

## What I built and what it shows

- Built an **infinite world**: platforms are created above you as you climb and removed below.
- Added a camera that follows the player, using world coordinates that keep growing upward.
- Tuned the jump and spring physics so every platform is always reachable.
- On a laptop or desktop the menus and buttons move into one side column so the play area can use most of the screen; on a phone held upright everything stacks.

## Tech

Everything is drawn in code on an HTML5 `<canvas>` with a fixed logical size that is scaled to the screen, so the same game logic works on a phone and on a big monitor. There are no image or sound files: the art is drawn with canvas commands and the sounds are generated with the Web Audio API. It is a static site: no server, no build step and no external libraries, so it runs from any static host (I use GitHub and Cloudflare Pages).

## Files

```text
index.html  Page layout
style.css   All styling
script.js   World generation, physics, camera, drawing, input, scoreboard
```

## Run it on your own computer

Open `index.html` in a browser. Nothing else is needed. (Optional: run `python3 -m http.server 8000` in this folder and open <http://localhost:8000/index.html>.)

## Customising

Jump and spring strengths, platform mix and the difficulty table near the top of `script.js`. Each file starts with comments explaining how it is organised.

## Saved data

Preferences and the scoreboard, in `localStorage`. If the browser blocks storage (for example in private mode) the game still works, it just won't remember anything.

## Notes

- The **Back to Games** link in `index.html` points to `../../games.html`, the Games page of my website. If you run this folder on its own, change or remove that link.
- Works with mouse, touch and keyboard where the game allows it, on both phones and desktops.
