# keyboard-orchestra

Every key on your keyboard plays a note, so typing sounds like ambient music.

**Live: https://jdoseph.github.io/keyboard-orchestra/**

![keyboard-orchestra performing the Gettysburg Address](docs/demo.gif)

The gif is silent. [docs/demo.mp4](docs/demo.mp4) has the audio (30 seconds of the Gettysburg Address preset).

## How it works

- Notes follow the physical key position (`KeyboardEvent.code`), so the layout works on QWERTY, AZERTY, Dvorak and so on. The bottom row is the lowest register and the number row the highest. Moving right along a row climbs the scale.
- Everything is locked to one scale, so mashing keys still sounds fine. Pick D minor pentatonic, F Lydian, D Dorian or C major pentatonic.
- Space plays the bass root. Enter plays a root and fifth together.
- The sound is synthesized in the browser with the Web Audio API: layered oscillators, a generated reverb and a feedback delay. There are no samples and no runtime dependencies.
- Typed letters float up and glow in the colour of their pitch.
- **Perform / Paste** plays any text at a typing rhythm, with longer pauses at punctuation and line breaks. Presets: an excerpt of the Gettysburg Address, a pangram set, and Emily Dickinson's "Hope" is the thing with feathers (all public domain). Tempo is adjustable.
- **Copy Share Link** puts the text, scale and tempo in the URL hash. Opening the link shows a tap-to-start screen (browsers block audio until you interact), then the performance starts.
- **Export WAV** renders the performance offline with the same synth code.

## Run it locally

Needs Node 20 or newer.

```sh
npm install
npm run dev      # dev server
npm test         # unit tests (vitest)
npm run build    # type-check and build into dist/
npm run preview  # serve the production build
```

## Testing hooks

`window.__orchestra` exposes the note count, audio state, last notes and an offline renderer, so a headless browser can check that audio is firing:

```js
await window.__orchestra.renderOffline("Hello, world.", 3) // { samples, wavBlob, rms, peak }
```

Opening `/?render=gettysburg&seconds=4` renders a preset without a click and sets `document.body.dataset.renderState` to `ready`.

## Deploying

Pushes to `main` run `.github/workflows/pages.yml`, which tests, builds and publishes `dist/` to GitHub Pages.

## License

MIT
