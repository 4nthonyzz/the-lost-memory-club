# Asset Provenance and Licenses

## 1. Zero-Asset Procedural Implementation (`src/world/**` — Merged on `main`)

The 3D exploration module merged into `main` ships **zero external third-party images, video clips, audio files (`.mp3`/`.wav`), 3D models (`.glb`/`.gltf`), or external web fonts**:

- **3D Geometry (`19,988` triangles):** Generated procedurally via TypeScript and React Three Fiber primitives (`src/world/scene/`).
- **Textures (`32` procedural canvases, `7.703 MiB`):** Synthesized at runtime using the HTML5 2D Canvas API (`src/world/scene/proceduralTextures.ts`).
- **24 Hz Arcade Attract Screens:** Rendered procedurally via Canvas 2D (`SNAKE.EXE`, `LAST EXIT`, `DEAD FREQUENCY`).
- **Soundtrack & Sound Effects:** Synthesized 100% procedurally in real time using the browser's native **Web Audio API** (`src/world/audio/`), ensuring original, copyright-safe audio for the YouTube demo and deployed build.

---

## 2. Bundled Media & Starter Assets

Before merging any new external asset from `src/arcade/`, `src/memories/`, or `src/ui/`, team members must record its filename, creator, exact source URL, license, and attribution requirements below.

| File | Creator | Source | License | Attribution / Notes |
| --- | --- | --- | --- | --- |
| `docs/assets/cover.png` | Project Starter Scaffold Authors | Included in initial *The Lost Memory Club* Kiroween 2026 starter scaffold | MIT License (Repository License) | Concept artwork used in `README.md` header; not loaded at runtime |

---

## 2.1 Arcade Recorded Sound Effects (`public/arcade-audio-local/`, local only)

Source of this record: the team inventory `Arcade-Audio-Final/Licencias.txt` (inventory review date December 2, 2026). For this release the team checked the Freesound source page of each of the 12 originally selected recordings; every page displays **CC0 1.0 Universal**. That is the published license; the team has not audited the rights of the uploaders' own source material beyond what each page states. Audio preparation software: Audacity. Asset-specific modifications are **not documented per file** in the inventory and are therefore not listed here.

**Release status:** 11 recordings are approved and enabled. The WAV files live in `public/arcade-audio-local/`, which is excluded from accidental staging by the local `info/exclude` rule `/public/arcade-audio-local/`, so they are added to Git only by an explicit forced add. Every recording is optional: SNAKE.EXE stays procedural only, and LAST EXIT (UNKNOWN OPPONENT) and DEAD FREQUENCY fall back to their original Web Audio procedural sounds when a file is missing or disabled.

Enabled in `src/arcade/shared/audio/localAudioManifest.ts`, `src/arcade/games/unknownOpponent/uoAudioManifest.ts` and `src/arcade/games/deadFrequency/audioManifest.ts`:

| File (under `public/arcade-audio-local/`) | Original title | Author | Source | Published license | Used in | Usage |
| --- | --- | --- | --- | --- | --- | --- |
| `dead-frequency/sfx/breathing.wav` | Breathing, calm, mouth exhale | giddster | https://freesound.org/s/336532/ | CC0 1.0 | DEAD FREQUENCY | Human breathing and atmospheric tension |
| `dead-frequency/sfx/disconnect.wav` | Walkie Talkie - Roger Beep | bruce965 | https://freesound.org/s/321906/ | CC0 1.0 | DEAD FREQUENCY | Radio transmission termination |
| `dead-frequency/sfx/door-creak.wav` | Creaky Door Slow 01 | Rudmer_Rotteveel | https://freesound.org/s/590947/ | CC0 1.0 | DEAD FREQUENCY | Paranormal door opening |
| `shared/entity-breathing.wav` | Breathhorror.mp3 | PeanutbutterIsCute | https://freesound.org/s/681871/ | CC0 1.0 | LAST EXIT (UNKNOWN OPPONENT), DEAD FREQUENCY | Monster breathing and paranormal manifestations |
| `dead-frequency/sfx/final-tone.wav` | Radio beep. | SamsterBirdies | https://freesound.org/s/369867/ | CC0 1.0 | DEAD FREQUENCY | Final electronic radio signal |
| `unknown-opponent/heartbeat.wav` | heartbeat-80bpm-limited.wav | loudernoises | https://freesound.org/s/332819/ | CC0 1.0 | LAST EXIT (UNKNOWN OPPONENT) | Combat tension (reveal heartbeat). Source: synthesized with MATLAB, processed with Ableton Live (per uploader) |
| `dead-frequency/sfx/heavy-breathing.wav` | Female Breathing heavily | OwlStorm | https://freesound.org/s/151206/ | CC0 1.0 | DEAD FREQUENCY | Fear and intense breathing |
| `unknown-opponent/horror-stinger.wav` | Metallic Sting | BennettFilmTeacher | https://freesound.org/s/594989/ | CC0 1.0 | LAST EXIT (UNKNOWN OPPONENT) | Enemy transformations and revelations |
| `dead-frequency/sfx/knocking.wav` | knocking on door | denizozturk5749 | https://freesound.org/s/777656/ | CC0 1.0 | DEAD FREQUENCY | Door knocking |
| `dead-frequency/sfx/urgent-knocking.wav` | Knocking | Rvgerxini | https://freesound.org/s/462317/ | CC0 1.0 | DEAD FREQUENCY | Desperate knocking during horror sequences |
| `shared/whisper.wav` | Four_Voices_Whispering_6_wEcho.wav | geoneo0 | https://freesound.org/s/193818/ | CC0 1.0 | LAST EXIT (UNKNOWN OPPONENT), DEAD FREQUENCY | Paranormal whispers. Source: the author's own layered voice recording with reverberation (per uploader) |

CC0 1.0 Universal: https://creativecommons.org/publicdomain/zero/1.0/ . Credit is given voluntarily. The project's source code license does not apply to these recordings.

### Excluded effects (provenance hold, disabled, not in the repository)

| File | Original title | Author | Source | Published license | Reason for exclusion |
| --- | --- | --- | --- | --- | --- |
| `unknown-opponent/crt-glitch.wav` | Ambient statique - playstation | nic_navr08 | https://freesound.org/s/818673/ | CC0 1.0 (as published) | Described by the uploader as a PlayStation 1 recording; file metadata references Fearful Harmony and DarkTaker1990. Underlying rights not verified |
| `unknown-opponent/dark-drone.wav` | Harsh Dissonant Drone (candidate) | mikiko850 | https://freesound.org/s/848230/ | CC BY 4.0 (source) | Final 60.24 s file was recovered from earlier local assets; its correspondence with the 12.742 s source and its modifications are not confirmed. If confirmed, attribution "Harsh Dissonant Drone by mikiko850, licensed under CC BY 4.0" (https://creativecommons.org/licenses/by/4.0/) and the changes must be stated |
| `shared/footsteps.wav` | Haunted Steps | SWCStudent27 | https://freesound.org/s/594268/ | CC0 1.0 (as published) | The source contains multiple sound components whose individual rights are not verified |
| `dead-frequency/sfx/distant-laugh.wav` | Possessed Laugh.wav | AgentA1cr | https://freesound.org/s/559107/ | CC0 1.0 (page checked) | The uploader combined their own processed voice with additional CC0 recordings, and one of those underlying CC0 source pages is no longer accessible, so the component cannot be verified |

These four entries stay `enabled: false` with `provenanceHold: true`, are not staged, and the games use the procedural sound instead. Earlier Pixabay and Freesound development assets (including "Scary glitch noises" by pipnone and "Horror Ambient W Delay, Chorus & Verb.wav" by Co3) stay in private backups and are not used or distributed.

### Voices (DEAD FREQUENCY)

**This release includes no voice recordings and no AI-generated voices.** The team decided not to ship the planned AI-generated voices. All 24 voice entries (12 English, 12 Spanish) stay `enabled: false`, no voice file is included, and every line is shown as a bilingual (English/Spanish) subtitle. Browser speech synthesis is not used.

---

## 3. Open-Source Runtime & Build Dependencies (`package.json`)

All third-party libraries used by the application are standard open-source packages installed via npm under permissive licenses:

| Package | Purpose | License |
| --- | --- | --- |
| `react` / `react-dom` | UI component architecture and state rendering | MIT |
| `three` / `@react-three/fiber` / `@react-three/drei` | WebGL / Three.js 3D scene rendering | MIT |
| `typescript` | Static type checking | Apache-2.0 |
| `vite` | Development server and production bundler | MIT |
| `vitest` | Automated unit, budget, and module-boundary test runner | MIT |
