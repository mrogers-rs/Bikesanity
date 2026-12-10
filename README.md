# BikeSanity

An original 80s-arcade-style bike jump game for the browser.

Hold **GAS** to build speed over the rolling hills of the run-up, launch off the ramp, clear the crevasse and land on the far ramp. Every level the crevasse is a different width and the hills are reshuffled (and get bigger), so you have to feather the gas to hit the right launch speed: too slow and you fall in, too fast and you overshoot the landing ramp and crash. Land near the green pennant for a bonus, and nail it for a PERFECT LANDING.

As you reach the ramp the camera zooms in, and the jump plays in slow motion. Watch the rider: what they do in mid-air gives away how the landing is going to go.

## Controls

| Action | Desktop | Mobile |
| --- | --- | --- |
| Gas | Hold Space, Up, Right, W, D or Enter | Hold the GAS button (or the screen) |
| Slow down | Let go of the gas | Let go |
| Sound on/off | M | SOUND button |

You get 3 bikes. Your own best is saved in the browser, and if your score makes the world Top 10 you can enter your 3-letter initials.

## Global high scores

- `functions/api/scores.js` is a Cloudflare Pages Function: `GET /api/scores` returns the Top 10, `POST /api/scores` with `{ initials, score, level }` adds one.
- Scores live in the D1 database `bikesanity-scores`, bound to the Pages project as `DB` (production and preview). Schema: `migrations/0001_scores.sql`.
- Guards against junk: initials must be 3 letters A-Z and not on a small blocklist, the score must be possible for the level reached, posts from other sites are refused, and each IP can submit 5 scores per 10 minutes. The table keeps the best 100.
- These checks stop casual junk, not a determined cheater, since the score is reported by the browser.

To test locally, make a `wrangler.toml` in the repo root that you **don't commit** (the live binding is set on the Pages project, not in a file):

```toml
name = "bikesanity"
pages_build_output_dir = "public"
compatibility_date = "2026-11-01"
[[d1_databases]]
binding = "DB"
database_name = "bikesanity-scores"
database_id = "4d1e6e51-0832-4379-93f1-a562f20905aa"
```

Then:

```sh
npx wrangler d1 execute bikesanity-scores --local --file migrations/0001_scores.sql
npx wrangler pages dev
```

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
- `public/icons/`, `public/manifest.webmanifest`: app icon (SVG source plus PNG sizes) and home-screen install info
- `public/style.css`: layout, retro styling, mobile landscape layout
- `functions/api/scores.js`: global high score API
- `public/game.js`: game loop, physics, camera and slow motion, vector-drawn bike and rider poses, bitmap font, and a synthesized motorcycle engine (no image or audio files)
