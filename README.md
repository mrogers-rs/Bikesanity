# BikeSanity

An original 80s-arcade-style bike jump game for the browser.

Hold **GAS** to build speed down the run-up, launch off the ramp, clear the crevasse and land on the far ramp. Every level the crevasse is a different width, so you need a different launch speed: too slow and you fall in, too fast and you overshoot the landing ramp and crash. Land near the green pennant for a bonus, and nail it for a PERFECT LANDING.

## Controls

| Action | Desktop | Mobile |
| --- | --- | --- |
| Gas | Hold Space, Up, Right, W, D or Enter | Hold the GAS button (or the screen) |
| Slow down | Let go of the gas | Let go |
| Sound on/off | M | SOUND button |

You get 3 bikes. Your high score is saved in the browser.

## Run locally

It's a plain static site with no build step. Open `public/index.html` in a browser, or serve the folder:

```sh
python3 -m http.server -d public 8000
```

## Deploy (Cloudflare Pages)

Workers & Pages → Create → **Pages** tab → Connect to Git → pick this repo, then:

- Production branch: `main`
- Framework preset: **None**
- Build command: *(empty)*
- Build output directory: **`public`**

## Files

- `public/index.html`: page and on-screen controls
- `public/style.css`: layout, retro styling, mobile landscape layout
- `public/game.js`: game loop, physics, pixel sprites, bitmap font and synthesized sound (no image or audio files)
