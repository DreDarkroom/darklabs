# Roadmap

## Hosting

- **Move everything on GitHub Pages to dredarkroom.com.** What is served from
  `dredarkroom.github.io/darklabs` should be treated as fully hosted on
  dredarkroom.com, at either `darklabs.dredarkroom.com` (currently serving the
  instruments from the `darklabs-hub` Cloudflare Worker) or
  `dredarkroom.com/darklabs`. Decision still open; the Pages site stays as an
  archive until then.
- **Put the Worker's config in this repo.** The `darklabs-hub` Worker's
  `wrangler` config (including `assets.run_worker_first`) is not committed here,
  so a normal deploy cannot be reproduced from this repo yet.
- **Remove the temporary override layer** in the Worker's `index.js`. It serves
  `/meowsynth/*` and `/meowmeow/*` from embedded strings. It can go once a
  normal deploy of this repo serves those files from the static asset bundle.

## MeowMeow (in this order)

1. Step sequencer, preset to a standard DnB beat, with quantise.
2. Second row of DnB / neurofunk pad sounds.
3. Hardware-style rotary knobs for Filter, Reverb, Release and Volume.
4. Caps Lock "DnB Meow'd" mode: animated transition to a dark crimson,
   metallic-silver theme.
5. Audio-reactive DMX-style club lighting (purple and yellow, additive mixing).
6. Screen recording.
7. Lossless audio recording (FLAC-style; WAV as the fallback).
8. Stem export: Reaper pack (stems, mix WAV, MIDI, `.RPP`, manifest, README) as
   the main deliverable, plus a best-effort, unverified `.als` Ableton project.
