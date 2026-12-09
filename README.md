[![Vue 3.5.13](https://img.shields.io/badge/Vue-3.5.13-42b883?logo=vue.js&logoColor=white)](https://vuejs.org/)
[![Bun 1.2.5](https://img.shields.io/badge/Bun-1.2.5-000000?logo=bun&logoColor=white)](https://bun.sh/)
[![Vite 6.2.4](https://img.shields.io/badge/Vite-6.2.4-646cff?logo=vite&logoColor=white)](https://vitejs.dev/)
[![TypeScript 5.8.0](https://img.shields.io/badge/TypeScript-5.8.0-3178c6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)

# drumpad-v2

## About This Project

**Drumpad 2.0** is a modern recreation and upgrade of my original Drumpad project from high school. The original Drumpad was one of my earliest projects, created between December 2018 and April 2019 as my first official JavaScript project for my high school "Klauzurní Práce" (final project). Despite its age, the original project still works to this day!

You can find the old project code here: [github.com/Jakub-Horacek/drumpad](https://github.com/Jakub-Horacek/drumpad)  
It is also being hosted at: [jakub-horacek.github.io/drumpad](https://jakub-horacek.github.io/drumpad/)

This new version, Drumpad 2.0, is built using the Vue 3 framework with TypeScript, bringing the project up to date with modern web development practices. The core idea remains the same: you can play virtual drums by hitting keys or clicking pads, and the app plays corresponding drum sounds. It's a fun and interactive way to experiment with rhythm and sound.

> [!NOTE]  
> Drumpad 2.0 is still in development. Once this version is finished, I will probably archive the old project.

---

A modern drum pad application built with Vue 3, TypeScript, and Vite. Live at [drumpad-v2.vercel.app](https://drumpad-v2.vercel.app). Features a numpad-style layout, metronome, recording with loop / count-in / WAV export / share links, separate volume controls, multiple themes, and PWA install/offline support.

## Features

- 🥁 **9 drum sounds** — Each with 3 variants for realistic playing
- 🎵 **Web Audio engine** — Low-latency playback via the Web Audio API
- ⏱️ **Metronome** — Adjustable BPM (`/` and `*`, hold to step faster), visual beat bar, Space to start/stop
- 📹 **Recording & playback** — Record beats; playback starts at your first hit (leading silence is trimmed). Optional one-bar **count-in**, **loop** playback, **tap tempo**
- 📤 **Export & share** — Download a recording as a **WAV** file, or copy a **share link** that recreates it
- ⚡ **Latency-tuned** — Sample lead-in silence is trimmed at load, pads fire on press (`pointerdown`), key auto-repeat is ignored, and playback is scheduled on the audio clock
- ⌨️ **Numpad layout** — Grid mirrors a keyboard numpad; full mouse, touch (multi-touch) and keyboard support; pads stay lit while held
- 🎛️ **Drum modes** — Hi-hat open/closed (default closed; a closed hit cuts off a ringing open hi-hat), snare/rimshot toggles beside the grid
- 🔊 **Volume mix** — Separate sliders for overall, metronome, and drumpad output
- 🎨 **Themes** — Dark, light, cyber, OG, sunset, and ocean (theme-colored favicon)
- 📱 **Responsive UI** — Works on mobile, tablet, and desktop; labelled controls for screen readers
- 📲 **PWA** — Install to your home screen; offline use after the first visit; self-hosted fonts
- 🚀 **Vue 3 + Pinia + TypeScript** — Persisted settings, documented codebase, unit tests and CI

## Project Setup

```sh
bun install
```

### Compile and Hot-Reload for Development

```sh
bun dev
```

### Type-Check, Compile and Minify for Production

```sh
bun run build
```

### Lint, format and test

```sh
bun run lint          # ESLint (with --fix)
bun run format        # Prettier (write)
bun run test          # Vitest unit tests
bun run lint:check && bun run format:check   # what CI runs (no writes)
```

CI (`.github/workflows/ci.yml`) runs type-check, lint, format check, tests and a production build on every pull request.

### Site URL for SEO

Canonical / `og:url` / `og:image` / `twitter:image` tags, `robots.txt`'s sitemap line and `sitemap.xml` need the absolute URL of the deployed site. They are generated at build time from `VITE_SITE_URL`, which is committed for production in `.env.production`:

```sh
VITE_SITE_URL=https://drumpad-v2.vercel.app
```

Vite loads `.env.production` automatically for `bun run build`, so no host configuration is needed. Change it there if the domain changes. Without a value (e.g. in dev) those tags and the sitemap are skipped; nothing is guessed. `public/og-image.png` (1200×630) is the social share preview image.

### Debug console

`window.__DRUMPAD_DEBUG__` is available in dev, or on the production site by adding `?debug` to the URL. Run `__DRUMPAD_DEBUG__.help()` for the list; the useful ones are `playAllSounds()`, `getActiveSoundCount()` and `latency()` (see [Latency](#latency)).

## Project Structure

```
.github/workflows/       # CI (type-check, lint, format, test, build)
.env.production          # Public site URL used for SEO tags / sitemap
vitest.config.ts         # Unit test config (pure logic; no Vue/PWA plugins)
src/
├── assets/              # Global CSS and self-hosted @font-face rules (fonts.css)
├── components/          # Vue components (DrumPad, Settings, Info, …)
├── composables/         # useRecorder, useMetronomeControls, accelerating hold, …
├── services/            # AudioService (playback, loading, offline render), MetronomeService, DebugService
├── stores/              # Pinia stores (drumpad facade, config)
├── themes/              # Theme CSS, registry, and favicon generator
├── types/               # TypeScript types, drum list and tips
├── utils/               # Pure helpers (key map, WAV encoder, share links, …) + tests
├── App.vue
└── main.ts
public/
├── sounds/              # Drum sample MP3s
├── og-image.png         # Social share preview (1200×630)
├── favicon.svg          # Default favicon (dark theme)
├── favicons/            # Per-theme SVG favicons (dark, light, …)
├── pwa-192x192.png      # PWA install icon (192×192)
├── pwa-512x512.png      # PWA install icon (512×512)
└── apple-touch-icon.png # iOS home screen icon
```

## Key Controls

### Keyboard shortcuts

| Key                      | Action                                  |
| ------------------------ | --------------------------------------- |
| `1`–`9` / `Numpad 1`–`9` | Play drums                              |
| `-` / `Numpad -`         | Toggle hi-hat open / closed             |
| `+` / `Numpad +`         | Toggle snare / rimshot                  |
| `0` / `Numpad 0`         | Start / stop recording                  |
| `.` / `Numpad .`         | Play / stop recording                   |
| `Numpad Enter`           | Clear recording                         |
| `/` / `Numpad /`         | Decrease metronome BPM (hold to repeat) |
| `*` / `Numpad *`         | Increase metronome BPM (hold to repeat) |
| `Space`                  | Start / stop metronome                  |
| `T`                      | Tap tempo (tap along to set the BPM)    |

Pads fire on press (`pointerdown`), not on release, and holding a key does not retrigger the pad (OS key auto-repeat is ignored). Pads stay lit while held. Numpad control keys work with NumLock on or off. On-screen buttons mirror record, play, clear, metronome, and BPM controls. On non-touch devices a collapsible **Keyboard shortcuts** legend sits under the pad.

### Numpad layout (on-screen grid)

```
[ / ]    [ BPM ]    [ * ]     ← metronome row
7        8        9        [−]   ← hi-hat toggle
4        5        6        [+]   ← snare toggle
1        2        3     [Enter]  ← clear (tall key)
[ 0 Record ]  [ . Play ]         ← bottom row
[ Space — metronome start/stop ]  ← full width below grid
[Tap tempo] [Loop] [Export WAV] [Share link]  ← recording tools row (outside the numpad grid)
```

Drum mapping:

```
7 - Crash    8 - Splash   9 - Ride
4 - Tom 1    5 - Tom 2    6 - Floor Tom
1 - Hi-Hat   2 - Snare    3 - Kick
```

### Recording

- Press **Record** (`0`) when ready; play your pattern.
- Stop recording with **Record** again. Timestamps are trimmed so the first drum hit is at 0 ms.
- **Play** (`.`) starts playback from that first hit, without a long silent intro.
- **Clear** (`Numpad Enter`) removes the recording.
- **Count-in** (Settings, off by default) plays one bar of metronome clicks before recording starts. Skipped if the metronome is already running.
- **Loop** (button below the pads) repeats the recording until you press Play/Stop. Turning Loop off while it plays lets the current pass finish. See [How looping works](#how-looping-works).
- **Tap tempo** (`T` or the button) sets the metronome BPM from the spacing of your taps.
- **Export WAV** renders the recording offline to a stereo 16-bit WAV (current volume settings applied).
- **Share link** copies a URL ending in `#r=…` that recreates the recording and tempo for whoever opens it (up to 400 hits; needs a secure context for the clipboard). Opening such a link loads the recording and then removes the `#r=…` part from the address bar.

#### How looping works

Playback is scheduled on the **audio clock** (`AudioContext.currentTime`), not with `setTimeout`. A 25 ms timer only tops up a queue: whenever the next pass starts within the next 200 ms, every hit of that pass is scheduled with `source.start(when)`. A late timer tick can't delay a hit, and because each pass start is computed as `previous + period` there is no drift however long it loops.

- **Period** = pattern length (first hit → last hit) + one beat at the current BPM. It is not snapped to whole bars.
- **Stop** clears the timer and stops every voice that was scheduled but hasn't played yet.
- Hi-hat open/closed and snare/rimshot are resolved when each hit plays, and each hit replays the same sample variant it was recorded with.

Logic lives in `src/composables/useRecorder.ts`.

### Settings

- **Overall volume** — Master output level
- **Metronome volume** — Click loudness (scaled by overall)
- **Drumpad volume** — Drum sample loudness (scaled by overall)
- **Reset volume to defaults** — Sets all three sliders to 70%
- **Theme** — Dark, light, cyber, OG, sunset, or ocean
- **Count-in before recording** — One bar of clicks before recording starts (off by default)
- **Vibrate on pad tap** — Haptic feedback (Android; iOS Safari has no vibration API)

If a sample file fails to load, the Drumpad view shows a **Retry** banner; meanwhile that drum falls back to another variant of itself.

## Audio Setup

Place samples in `public/sounds/` using this naming convention. Loading is progressive: variant 1 of every sound loads first (the pads become playable), then variants 2–3 load in the background (until they arrive a drum uses variant 1). Leading silence in each sample (20–90 ms in the bundled kit) is detected and skipped automatically at load time, and the same drum never plays the same variant twice in a row:

```
HIHAT_1.mp3, HIHAT_2.mp3, HIHAT_3.mp3       # Closed hi-hat
HIHAT_O_1.mp3, HIHAT_O_2.mp3, HIHAT_O_3.mp3 # Open hi-hat
SNARE_1.mp3, SNARE_2.mp3, SNARE_3.mp3       # Snare drum
RIMSHOT_1.mp3, RIMSHOT_2.mp3, RIMSHOT_3.mp3 # Rimshot
KICK_1.mp3, KICK_2.mp3, KICK_3.mp3          # Kick drum
TOM1_1.mp3, TOM1_2.mp3, TOM1_3.mp3          # Tom 1
TOM2_1.mp3, TOM2_2.mp3, TOM2_3.mp3          # Tom 2
FLOOR_1.mp3, FLOOR_2.mp3, FLOOR_3.mp3       # Floor tom
CRASH_1.mp3, CRASH_2.mp3, CRASH_3.mp3       # Crash cymbal
SPLASH_1.mp3, SPLASH_2.mp3, SPLASH_3.mp3    # Splash cymbal
RIDE_1.mp3, RIDE_2.mp3, RIDE_3.mp3          # Ride cymbal
```

## Theme System

Themes live in `src/themes/` and are registered in `src/themes/index.ts`. Each theme is a CSS file that defines custom properties (background, accent, metronome colors, pad styles, etc.). The active theme class is applied on the document root and app container (`theme-dark`, `theme-light`, `theme-cyber`, `theme-og`, `theme-sunset`, `theme-ocean`).

| Theme      | Description                          |
| ---------- | ------------------------------------ |
| **Dark**   | Default dark theme with blue accents |
| **Light**  | Clean light theme with blue accents  |
| **Cyber**  | Cyberpunk neon green and pink        |
| **OG**     | Original screenshot gray and orange  |
| **Sunset** | Warm dusk tones with coral accents   |
| **Ocean**  | Deep sea blues with teal accents     |

Changing the theme updates browser UI chrome (`theme-color` meta tag) and the favicon.

### Favicons

Each theme has a matching SVG favicon: a simple **3×3 pad grid** (same layout as the numpad drums) with some pads filled (accent color) and others outline-only. Favicons are generated in `src/themes/favicon.ts` and applied at runtime when the theme changes via `applyDocumentTheme()`.

Static copies live in `public/favicons/<theme-id>.svg` for reference and first paint; `public/favicon.svg` is the default (dark). Regenerate them after editing palettes:

```sh
bun -e "
import { writeFileSync, mkdirSync } from 'fs';
import { buildThemeFaviconSvg, THEME_FAVICON_PALETTES } from './src/themes/favicon.ts';
mkdirSync('public/favicons', { recursive: true });
for (const id of Object.keys(THEME_FAVICON_PALETTES)) {
  writeFileSync('public/favicons/' + id + '.svg', buildThemeFaviconSvg(id));
}
writeFileSync('public/favicon.svg', buildThemeFaviconSvg('dark'));
"
```

## Progressive Web App (PWA)

Drumpad is a Progressive Web App powered by [vite-plugin-pwa](https://vite-pwa-org.netlify.app/) and Workbox. After one online visit, the app shell, drum samples, and fonts are cached so you can play offline.

### Install on mobile

| Platform                   | Steps                                                                 |
| -------------------------- | --------------------------------------------------------------------- |
| **iPhone / iPad (Safari)** | Tap **Share**, then **Add to Home Screen**                            |
| **Android (Chrome)**       | Open the browser menu, then **Install app** or **Add to Home screen** |

The installed app opens full-screen (standalone); the manifest allows any orientation. A dedicated native mobile app is planned for the future.

### Configuration

PWA settings live in `vite.config.ts` (`VitePWA` plugin): web app manifest, service worker registration (`registerType: 'autoUpdate'`), precaching of built assets (including `public/sounds/*.mp3` and the self-hosted `.woff2` fonts). The runtime caching rules for Google Fonts are left over from before fonts were self-hosted and are no longer used.

Service worker registration is in `src/main.ts` via `virtual:pwa-register`, with hourly update checks.

To regenerate PNG install icons after changing `public/favicon.svg`, use a tool such as [sharp](https://sharp.pixelplumbing.com/) to produce `pwa-192x192.png`, `pwa-512x512.png`, and `apple-touch-icon.png` (180×180).

### Known limitations (iOS standalone)

Installed PWAs use a different viewport than Safari. [WebKit bug 254868](https://bugs.webkit.org/show_bug.cgi?id=254868) is still open: `100dvh` / `visualViewport` can ignore the home-indicator band while `env(safe-area-inset-bottom)` often returns `0` in standalone mode.

**CSS-only PWAs cannot reliably place tappable UI under the home indicator on every iPhone** — content pushed past the layout viewport gets clipped; the strip below is partly OS shell (`theme-color` / manifest), not normal DOM.

We mitigate with `viewport-fit=cover`, a flex shell + `100vh` on iOS, safe-area padding on the nav, and shell colors matched to the nav bar. Full edge-to-edge control needs a native or Capacitor app.

## Browser Compatibility

- Chrome 66+
- Firefox 60+
- Safari 14+
- Edge 79+

Requires Web Audio API support for optimal experience.

## Performance

- Progressive audio loading: pads are playable after 11 files; the other 22 load in the background
- Sample lead-in silence skipped at playback (computed once per sample at load)
- Pads trigger on `pointerdown` and ignore key auto-repeat
- `AudioContext` runs at the device's native sample rate (no forced resampling)
- Playback, loops and the metronome are scheduled ahead on the audio clock
- Self-hosted variable fonts (Latin + Latin-Extended only, about 190 KB), no third-party font requests
- Vite production builds with tree shaking
- Service worker precaching of app assets, fonts and drum samples for offline playback

### Latency

Total delay between a keypress and sound is a chain: key event → browser → audio scheduling → output buffer → the output **device**. The app removes the parts code can control; the device part (especially Bluetooth headphones, often 100–300 ms) is outside it. To measure yours, open the app with `?debug` and run:

```js
__DRUMPAD_DEBUG__.latency()
// { sampleRate, baseLatencyMs, outputLatencyMs, totalMs }
```

Under about 30 ms total means the audio path is fine. A large `outputLatencyMs` points at the output device. Wired headphones or built-in speakers will feel tighter.

## Architecture

```
Components (DrumPad, PadTile, RecordingTools, Settings, …)
        │  call actions / read state
        ▼
stores/drumpadStore.ts      thin facade: pad visuals, keyboard handling, wiring
        │ uses
        ├── composables/useRecorder.ts            record, count-in, playback + loop, WAV export, share links
        ├── composables/useMetronomeControls.ts   metronome state, BPM, tap tempo, beat visuals
        └── stores/configStore.ts                 persisted settings (localStorage)
        ▼
services/AudioService.ts    AudioContext, sample loading, playback, choke, offline render
services/MetronomeService.ts lookahead click scheduler
utils/                      pure, unit-tested helpers: keyMap, variantPicker, tapTempo,
                            audioOnset, wavEncoder, shareLink
```

Components only talk to the store, and the logic lives in composables and services. The 9 drums are defined once in `DRUM_SAMPLES` (`src/types/index.ts`); the keyboard map is derived from it.

### Testing

```sh
bun run test
```

Vitest covers the pure helpers in `src/utils/` (onset detection, key map, variant picker, tap tempo, WAV encoder, share-link encode/decode including tampered input). CI runs them on every pull request.

## Development

### Code documentation

The project uses JSDoc on services, stores, and major components for IDE hints and maintainability.

### Adding new drum sounds

1. Add MP3 files to `public/sounds/` (`<TYPE>_1.mp3` … `<TYPE>_3.mp3`)
2. Add the type to `SOUND_TYPES` in `src/types/index.ts` (this is what gets preloaded)
3. For a new pad, add it to `DRUM_SAMPLES` in the same file (`id`, `name`, `keyCode`, grid `position`). The keyboard map is derived from it, and the pad plays the sound type equal to `id.toUpperCase()`. Drums with modes (hi-hat, snare) are resolved in `resolveSoundType` in `drumpadStore.ts`
4. Check the numpad grid layout in `DrumPad.vue` if the new pad doesn't fit positions 1–9

### Adding a new theme

1. Add a CSS file under `src/themes/` (e.g. `mytheme.css` with a `.theme-mytheme` class)
2. Import the CSS and register the theme in `src/themes/index.ts` (`THEMES`, `THEME_BG_COLORS`)
3. Add preview swatch styles in `src/components/ThemeSelector.vue`
4. Add a palette in `src/themes/favicon.ts` (`THEME_FAVICON_PALETTES`) and regenerate `public/favicons/` (see [Favicons](#favicons))

## Contributing

1. Fork the repository
2. Create a feature branch
3. Make your changes
4. Submit a pull request

## License

MIT License — feel free to use this project for personal or commercial purposes.

## Credits

- **Developer**: Jakub Horáček
- **Sounds**: KalacSound

## Future Enhancements

- [ ] **iOS PWA bottom safe area** — Revisit when [WebKit #254868](https://bugs.webkit.org/show_bug.cgi?id=254868) is fixed. See [Known limitations (iOS standalone)](#known-limitations-ios-standalone).
- [ ] MIDI support
- [ ] Custom sound upload
- [ ] Advanced effects (reverb, delay)
- [ ] Native mobile app
- [ ] Play a drumroll sound on snare button hold
- [x] Option to export your recordings as an audio file (WAV)
- [ ] Snap loops and recordings to the metronome grid (bar-quantized loop length)
