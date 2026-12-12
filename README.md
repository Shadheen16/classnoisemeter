# ClassNoiseMeter.com

A free classroom noise meter that teachers project in class. Tap Start, put
it on the projector or smartboard, and students see when the room is quiet,
getting loud or too loud.

- Live site: https://classnoisemeter.com/
- Free voice-level chart (printable poster): https://classnoisemeter.com/voice-level-chart/

**Privacy:** audio never leaves the device. No accounts, no sign-up.

This repository is a read-only mirror of the site's source. For feedback,
contact hello@classnoisemeter.com.

## Features
- Homepage is the meter: pick a voice level (0 Silent to 4 Presenting) and a scene, tap Start
- Start opens full screen (fills the window on iPhone) and listens to the room for 5 s;
  a tip appears if the empty room is already near the limit
- Three states with colour + word + icon: Quiet / Getting loud / Too loud
- Scenes: aurora, traffic light, living reef (younger classes), calm constellation (older students),
  and a goal path
- 1.5-second hold so short spikes don't change the state; no flashing
- Auto-hiding teacher control bar; keys: Space pause, R reset, 0-4 level, F full screen, Esc exit
- Settings: fine-tune (+/-10 dB per device), microphone, chime (off by default, max once per 10 s),
  projector mode, show decibels (off by default). Saved in localStorage only
- URL params: `/?level=1`, `/?scene=calm` (override saved choices for that visit)
- Screen wake lock, light/dark mode, installable as a PWA
- Quiet-time goal (5 / 10 / 15 / custom min, or `/?goal=10`): counts only while within the limit,
  pauses when too loud, calm silent celebration when reached
- Goal path scene: stepping stones fill in with quiet time
- Lesson summary on Stop: duration, % within the limit, loud moments, goal, levels used;
  copy or print, never stored
- Teacher pages: printable voice-level chart (`/voice-level-chart/`, Print, PNG download, PDF via
  Save as PDF), how-to guide, quiet-time challenge, calm mode
- Original logo mark, social preview image, app icons and manifest, structured data,
  security and cache headers

## Voice-level chart PNG
The poster is one SVG in `src/components/VoiceLevelPoster.astro`. Two PNGs come from it:
- **Download PNG** on the chart page: drawn in the browser at 2480x3508 (A4, 300 dpi) by
  `src/scripts/poster-download.ts`. Always matches the current poster.
- **Static PNG** `public/images/classroom-voice-level-chart.png` (1240 px wide): the `<img>` on the chart
  page and its og:image, rendered with `npm run poster` (resvg, system Arial font).

## Brand images
The mark (a speech bubble holding three rising level bars) is drawn once in `scripts/brand/mark.svg`;
`src/components/Logo.astro` uses the same shapes. `npm run brand` renders the favicons, app icons
and social preview image into `public/`.

## Tech
Astro (static output), Tailwind CSS 4, plain TypeScript, Web Audio API
(getUserMedia + AnalyserNode). Hosted as Cloudflare Workers static assets (`wrangler.toml`).
No backend, no database.

## Project layout
```text
public/              static files: icons, fonts, manifest, sw.js, robots.txt, _headers
src/components/      meter/ (NoiseMeter, scenes, icons), VoiceLevelPoster, GuidePage, MeterCta,
                     RelatedGuides, Faq, Breadcrumb, Container, Logo, ErrorPage
src/layouts/         Layout.astro: head, SEO tags, nav, footer
src/lib/             audio-engine (mic to dBA), voice-levels, zone-tracker, meter-settings, chime, screen,
                     quiet-goal, session-stats, analytics, teacher-pages, scenes/
src/scripts/         noise-meter.ts: meter controller; poster-download.ts: chart Print + PNG download
scripts/             render-poster.mjs, render-brand.mjs, render-pinterest.mjs
src/pages/           one .astro file per route
src/styles/          global.css: design tokens (light + dark); meter.css: projected view
src/site-config.ts   site name, URL, contact email, analytics ID
```

## Commands
| Command | What it does |
| --- | --- |
| `npm install` | Install dependencies |
| `npm run dev` | Dev server at http://localhost:4321 (mic works on localhost) |
| `npm run build` | Build the static site to `dist/` |
| `npm run preview` | Serve the built site locally |
| `npm run poster` | Rebuild and re-render the static voice-level chart PNG |
| `npm run brand` | Re-render the favicons, app icons and social preview image |

## Licence
All rights reserved, see [LICENSE](LICENSE). The source is published for reference.

> Readings are estimates from uncalibrated device microphones. This is a
> classroom behaviour tool, not a hearing-safety instrument.
