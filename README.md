> **DarkLabs has moved.** The new home is https://darklabs.dredarkroom.com . This repository and its GitHub Pages site are kept as an archive of where DarkLabs used to be.

# Dre DarkLabs

Browser-based music and sound instruments. No frameworks, no build step, no
backend for the instruments themselves — static pages running on the Web
Audio API, live at **[dredarkroom.github.io/darklabs](https://dredarkroom.github.io/darklabs/)**.

```
    /\_/\
   ( o.o )   D R E   D A R K L A B S
    > ^ <
```

## Live

- **ChungusCello** — a physically-modelled cello. Every note is a bowed-string
  simulation (a digital waveguide with a stick–slip bow, after McIntyre,
  Schumacher & Woodhouse and Smith) running in an AudioWorklet, through a
  synthesised cello body and four sympathetic open strings. Nine
  articulations (arco, spiccato, pizz, tremolo, **chug** through the Chungus
  amp, harmonics, col legno, ponticello, sul tasto), a fretless multi-touch
  fingerboard, a bow pad you can stroke to bow, sections of up to eight
  players, double stops, a loop station, sing-to-play, a tuner, a
  MeowSynth-style sampler for any sound, MIDI/MPE in and out, WAV/MIDI/stems +
  Reaper exports, share links, offline install, and a WebXR mode for playing a
  life-size cello on Meta Quest 2/3. See [`chunguscello/`](chunguscello/).
- **MeowSynth** — the original, classic instrument: seven mood pads and the chromatic meow keyboard. See [`meowsynth/`](meowsynth/).
- **MeowMeow** (the next version of MeowSynth, under its own name — another site already used the old one)
  — a chromatic synth built entirely from two human "meow" voice memos,
  sliced into one-shots and pitch-shifted across a typing-piano layout, plus
  seven one-shot mood pads and a synthesised Bass pad with a DnB wobble, a
  nod to drum & bass DJ meowylive.
- **MonkeyBeat** — a 16-step drum machine, 8 patterns with song chain, built
  from slices of a monkey-impression recording.
- **DeckDJ** — a modelled acoustic drum kit with a 16-step sequencer,
  a two-deck DJ mixer (EQ, filter, loops, hot cues, sync, crossfader), an
  8-pad sampler (files, mic, resample), a master FX rack and an SFX maker
  that exports WAV. Everything is synthesised; bring your own audio to DJ.
  A **Beta** lives at [`drumdj/beta/`](drumdj/beta/) (lower latency, keyboard
  shortcuts, guided tour, colour coding, in-page feedback prompts). The
  original stays the default at `drumdj/` until the Beta is tested. Beta
  feedback arrives as GitHub issues labelled `beta-feedback`, or privately if
  `FB.endpoint` in `drumdj/beta/index.html` is set to a form URL.
- **Both Together** — MeowMeow and MonkeyBeat side by side on one page.
- **KlartextKit** — a small modular toolkit for learning the German gamers
  use (strategy chat, VR team-shooter callouts, heist talk): big colour-coded
  callout buttons you tap to hear, spaced-repetition flashcards, quiz, chat
  practice, timers that call out in German, a VR break guard, and a stress lab
  that ramps a device until it breaks and records where. About 21 KB to start,
  each tool loads on demand, white-label via `brand.json`, big-button layout
  for the Quest Browser. See [`klartext/`](klartext/).

## Work in progress

- **CircuitStomp** — a drum & bass machine made entirely of synthesised
  robot voices, no samples anywhere. Full sequencer with pitch/chance per
  step, live play, MIDI in and out, and exports (stems, MIDI, a ready-made
  Reaper project). Built, tested, the most finished thing in this section.
- **Darklabs Radio** — a cleared-for-use station with a TTS presenter
  between tracks, built to be hosted or broadcast.
- **ThroatTapper** — percussion from throat taps and a chromatic hum across
  the QWERTY row. Works, not yet promoted or styled to match the rest.
- **Sonic Smithy** — the SFX counterpart to CrateCall: audition and
  auto-rate CC0 sound packs (with a live in-app fetcher for more), layer and
  slice/loop them, generate new sci-fi SFX from scratch (Pistol Lab, Rail
  Lab), then export a Godot-ready folder with a manifest and autoload script.

## Coming soon

- **Contact Sheet** — live now, its own repo: a pipeline that pulls VR
  headset clips and stills, renames them, and preps them for publishing.
- **Safelight // Slow Future** — preview: a futuristic turntable homepage
  that runs on analogue time. Playable, scratchable record with synthesised
  vinyl crackle and a crate of mix sleeves. Side A is Safelight (calm,
  melodic, strings), side B is SquidgySqueegee (bouncy, electroswing).
- **Dre Darkroom // Obscura** — preview: an experimental take on the Dre
  Darkroom homepage. Camera obscura hero (drop a timelapse at
  `obscura/hero.mp4` and it replaces the drawn scene), four developer trays,
  a crimson safelight switch, a print-developing timing game, two micro games
  (Silver Rush, Light Dash) and a roll of 24 hidden frames to find.
- **Earshot** and **Crate Capture** — Crate Capture is a local-only tool to find CC0 music, verify licenses, and generate provenance sheets. Earshot is an audition tool for sorting and rating new material.

## Running any of it locally

Static files — any static file server works:

```
python3 -m http.server 8000
# then open http://localhost:8000
```

## Credits

Built by [Dre](https://github.com/DreDarkroom).


## Names, robots and plain words

Darklabs has little robots on its home page, named with **portmanteaus**: two simple words joined into one, with a capital letter in the middle (ClankCog, WobbleWire, SparkSprocket, PixelPatch, GlitchGizmo, BeepBolt). The **Word Lab** (`learn/`) explains what a portmanteau is, has a name maker, and defines the words used across the labs in plain English with read-aloud and easy-reading settings.
`learn/README.md` explains the idea and how the words are written. `kit/prefs.js` holds the shared reading and motion settings (Calm, Easy reading, High contrast, text size); `kit/ctx.js` is the Darklabs right-click menu (Shift + right-click always gives the browser's own). The home page's build script is `tools/hub/`.

## Testing

See `TESTING.md` for information on how to run tests and the link checker.
