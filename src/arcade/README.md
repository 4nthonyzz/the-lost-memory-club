# Haunted arcade

## Status

| Cabinet | Game in the application | Where it lives | Status |
| --- | --- | --- | --- |
| `snake-001` SNAKE.EXE | **Custom SNAKE.EXE** (ten fragments, ghost serpent, progressive corruption, procedural cabinet art, synthesized audio, finale) | `src/arcade/` | Integrated. Automated tests cover the lifecycle (see "Tests"). Manual play validation is **not done yet**. |
| `shadow-fight-001` LAST EXIT | **Custom UNKNOWN OPPONENT** (08-B.3: adaptive fighter, four phases, three-second reflection reveal, original cabinet, procedural audio, victory and defeat sequences) | `src/arcade/` | Integrated (Block 07). Automated tests and the original balance benchmarks pass. Manual play validation is **not done yet**. |
| `dead-frequency-001` DEAD FREQUENCY | **DEAD FREQUENCY V3 ‘The Lost Signal’** (five rounds, dynamic tuning, circular knob, CRT waveform, pattern memory, horror events while tuning, corruption, two finales, bilingual hybrid audio) | `src/arcade/` | Integrated (Block 08). Automated tests cover the lifecycle (see the section below). Manual play validation is **not done yet**. **No recorded audio is included**: every recording is optional and disabled until files are supplied and approved. |

The basic Snake engine (`src/memories/minigames/snake.ts`, five apples), the basic stance game (`src/memories/minigames/shadowFight.ts`) and the basic dial game (`src/memories/minigames/deadFrequency.ts`) are kept intact as legacy implementations with their own tests. They are no longer shown.

## LAST EXIT / UNKNOWN OPPONENT (integrated)

Exterior name LAST EXIT, internal title UNKNOWN OPPONENT, game id `shadow-fight-001`. The game is the approved 08-B.3 build of the arcade branch (commit `341474b`), migrated from `src/arcade/games/unknownOpponent/`: engine, fighter, damage, adaptive enemy (`enemyRules.ts`, `enemyScript.ts`, `playerHistory.ts`), sprites, environment, horror effects, renderer, cabinet, control panel, procedural cues and music, narrative tracker and victory/defeat presentation. The combat configuration was not changed: `enemyReactionTicks` 4, `enemyBlockCooldownTicks` 45, `blockWindowTicks` 60, `repetitionThreshold` 3, `reflectionRepetitionThreshold` 3, health 100, damage 4/10, counter 6/15, counter window 60 ticks (1 s), phases at 75/40/10 HP, reveal 180 ticks (3 s), score up to 100.

### Runtime path and results

`ArcadeCabinets` mounts `UnknownOpponentArcade` (`adapters/UnknownOpponentArcade.tsx`) for `shadow-fight-001`, the same way as SNAKE.EXE: the run starts at once (`autoStart`, no second START screen), and the adapter reports only `onWin(score)` and `onLose()`. `adapters/unknownOpponentRunBridge.ts` enforces the host contract:

- First terminal result only, delivered once. A victory is held until the controller's `onFinaleComplete` (the original finale reached its dismissable hold, or the player skipped it with Enter, Space or a canvas click).
- Escape or Back during the finale delivers the earned victory at once; the host then does not close the game itself.
- A defeat keeps the original defeat screen for `UO_DEFEAT_HOLD_MS` (2200 ms), then reports the loss. Unlike Snake, leaving during that hold **delivers** the completed defeat instead of dropping it.
- Leaving an active run delivers nothing. After the unmount the bridge is inert; every retry mounts a fresh game, seed and bridge.

The App keeps unlocks, tokens, retries, Leo's rescue, memory rewards and narrative progression (`src/ui/ArcadeCabinets.lastExit.test.ts` feeds the results to the real reducer).

### Customizing the text

- Phase lines: `games/unknownOpponent/narrative.ts` (`PHASE_LINES`, EN and ES).
- Everything else on screen (title, HUD labels UNKNOWN/YOU and DESCONOCIDO/TÚ, phase names, reveal message, victory and defeat titles, hints, status lines, accessible names): `games/unknownOpponent/uoText.ts`.
- Menu objective, help and controls for LAST EXIT: `src/ui/flowStrings.ts` (`shadow` entries).

The language comes from the application preference (the in-cabinet language selector is hidden when the host passes `language`). The photographic finale is drawn as a procedural visual motif only; no photograph or inventory item is passed in.

### Audio, layout and lifecycle

- Hybrid, procedural first (Block 09-A). Every cue and the music are procedural and always available. The 08-B.1 sample layer (`uoSamples.ts`) was recovered with its original triggers, timing and gains, but its development-only gate was replaced by the local manifest `games/unknownOpponent/uoAudioManifest.ts`. Enabled (Block 09): `heartbeat`, `horror-stinger` and the shared `entity-breathing` and `whisper`. The WAV files are local only and excluded from Git, so a fresh clone requests them, gets no file and keeps the procedural sound. Licenses: `docs/THIRD_PARTY_ASSETS.md`. When an enabled recording actually starts, it replaces its procedural cue (never both); a missing or undecodable file keeps the procedural cue. The sample context is created only inside the start gesture, mirrors the global mute and volume, stops on pause and is closed on unmount. The browser speech player was not migrated.
- Files: `public/arcade-audio-local/unknown-opponent/` (`crt-glitch.wav`, `dark-drone.wav`, `heartbeat.wav`, `horror-stinger.wav`) and the shared `public/arcade-audio-local/shared/` (`entity-breathing.wav`, `footsteps.wav`, `whisper.wav`, also used by DEAD FREQUENCY). `crt-glitch.wav`, `dark-drone.wav` and `footsteps.wav` have unresolved provenance (`provenanceHold`) and must stay disabled. Release total across both games: 11 enabled recordings, four effects on hold (these three plus DEAD FREQUENCY's `distant-laugh.wav`); `src/arcade/shared/audio/arcadeAudioRelease.test.ts` checks it. To enable another file: copy it into that folder, set `enabled: true` (shared effects in `shared/audio/localAudioManifest.ts`, the others in `uoAudioManifest.ts`), and record its license. Gains are in `uoAudioManifest.ts`; drone levels, trigger intervals and the reveal timeline are in `presentationConfig.ts` (`audioSamples`).
- Same audio lifecycle as Snake: one engine per mount, unlocked in the effect that disposes it (StrictMode replay), resumed by any key or pointer press while suspended or idle, muted by the global mute, disposed on unmount. World music ducking is the existing `WorldScene` behaviour.
- `games/unknownOpponent/unknownOpponent.css` holds the original cabinet rules extracted from the shared `arcade.css` (CRT classes renamed to `.arcade-uo-crt`), scoped to `.arcade-uo*`. `adapters/unknownOpponentHost.css` sizes the dialog like Snake (`:has(.lmc-uo-host)`). The canvas stays 600 x 360 (5:3) with an integer backing-store scale and image smoothing disabled.

### Tests

The migrated original tests and benchmarks run unchanged except: the sections that tested the original standalone shell, the local samples and speech synthesis were removed or rewritten against fakes (`lifecycle.test.ts`, `narrativeDelivery.test.ts`, `presentationConfig.test.ts`), and the expected phase lines and victory/defeat titles follow the new canon. `uoSamples.test.ts` was recovered in Block 09-A with an all-enabled manifest fixture. New: `games/unknownOpponent/uoRecordedAudio.test.ts` (controller-level recorded audio: disabled by default, priority, missing-file fallback, mute, pause, cleanup, retry), `adapters/unknownOpponentRunBridge.test.ts`, `adapters/UnknownOpponentArcade.test.ts`, `games/unknownOpponent/lastExitIntegration.test.ts`, `src/ui/ArcadeCabinets.lastExit.test.ts`. CSS sizing cannot be read under Vitest and needs a manual check.

## Custom SNAKE.EXE (integrated)

The game is the original custom Snake of the arcade branch, reused as written: the deterministic seeded engine (`games/snake/engine.ts`, `ghost.ts`, `spawn.ts`, `avoidability.ts`), the ten-fragment objective (score 100 at the win), the progressive difficulty and corruption, the ghost serpent, the pixel renderer, the cabinet artwork and joystick, the procedural audio (`audioCues.ts` plus `shared/audio/`) and the finale. Rules, timings and configuration were not simplified.

### Runtime path

1. E on the world cabinet opens the application's cabinet menu (`src/ui/CabinetMenu.tsx`). START is the player's start input.
2. `App.startArcade` dispatches `ARCADE_STARTED` once and shows the coin cut. Then `src/ui/ArcadeCabinets.tsx` mounts `SnakeArcade` (`src/arcade/adapters/SnakeArcade.tsx`). The run starts by itself, so there is no second start menu.
3. `SnakeArcade` wraps the original `SnakeView` and reports to its host through two callbacks only: `onWin(score)` and `onLose()`. `ArcadeCabinets` maps them to the existing `onWin(gameId, score)` and `onLose(gameId)`. The App dispatches `ARCADE_WON` or `ARCADE_FAILED`. Nothing in `src/arcade` dispatches an event, spends a token or writes storage (a test enforces it).

### Terminal result lifecycle (`adapters/snakeRunBridge.ts`)

- The engine's first terminal result is captured once per run. Later results are ignored.
- **Victory:** the original controller reports the win before its finale starts, and the App leaves the game as soon as it gets the victory. The bridge therefore holds the victory until the controller's explicit `onFinaleComplete` signal (the finale timeline ended, or the player skipped it with Enter, Space or the Skip button). It is not a timer. The victory is then delivered once, with the engine's own score (finite and not negative, never normalized).
- **Leaving during the finale:** Escape and the Back button ask the bridge first (`exitGuardRef`). A pending victory is delivered once and the application moves on to the memory card, so a won run is never lost. Leaving by any other path that unmounts the game (for example clicking outside the dialog) delivers the pending victory once, synchronously, during the unmount, and never later.
- **Defeat:** the custom "SIGNAL LOST" overlay (with the collision reason) stays for `SNAKE_DEFEAT_HOLD_MS` (1500 ms), then the loss is reported once and the application's failure screen and retry menu take over. Leaving during that hold drops the loss: nothing was spent and no failure is recorded.
- After the unmount the bridge is inert: no timer is left and no callback can fire. Every retry mounts a fresh game with a new seed and a fresh bridge.

Escape is handled only by the application (`ArcadeCabinets` and the App). `src/arcade` registers no Escape listener.

### Preferences

Language, global mute and reduced distortion come from the application as props. Reduced motion also follows the system preference (`prefers-reduced-motion`, read once, never stored). Reduced motion and reduced distortion only lighten effects and shorten the finale. Collisions, timing, scoring and the engine are unaffected. The original global settings store is not used and nothing is written to LocalStorage.

### Narrative (target canon)

The player is Julian Reyes at Midnight Rentals, the fragments are edited memories and the ghost serpent is a corrupted memory. Fragment messages (`games/snake/snakeText.ts`, English and Spanish): 3 `THIS MEMORY HAS BEEN EDITED.`, 5 `SOMETHING ELSE WAS RECORDED.`, 7 `YOU CANNOT KEEP ME ON A TAPE.`, 9 `JULIAN... STOP REWINDING.`, 10 `SYSTEM FAILURE. WELCOME BACK.` The finale ends on the impossible date `31-09-98` and `NO ONE LEAVES CLEAN` as atmosphere only. It unlocks nothing, never shows "code unavailable", and reveals nothing about FOR J., ARCHIVE-09, the fire or the friends' fate. All player-facing text lives in `snakeText.ts`.

### Procedural only

Graphics are drawn on canvas and CSS; sound is synthesized with the Web Audio engine (`shared/audio/`). The game requests no file, creates no HTML audio element, uses no speech synthesis and reads no `/arcade-audio-local/` recording. `src/arcade/boundary.test.ts` checks this and the import boundary (no import from `ui`, `memories`, `world`, `core` or the App, and no new dependency).

### Audio lifecycle

`SnakeArcade` owns one engine per mount. It unlocks it in the same effect that disposes it, so under React StrictMode (development), where the mount effects are replayed and the replay's cleanup closes the first context, a fresh context is created right after. The run's start, and any key or pointer press while the context is suspended or missing, unlock it again. A controller that takes over an already started run (the StrictMode replay) resumes the procedural music or the heartbeat. Volume is full scale within the shared gain ceiling; the world already ducks its music to 0.4x while the arcade dialog is open (`WorldScene` `setDucked`, driven by `inputEnabled`), and restores it when the dialog closes.

### Layout

While the game is inside, the arcade dialog grows to the viewport (`.modal-dialog:has(.lmc-snake-host)` in `adapters/snakeHost.css`), the title and help lines are not repeated (the marquee and the cabinet menu already show them) and a single footer keeps the Esc hint and Back. The board is sized to fill the height the host gives the view (`SnakeView` `fillContainerHeight`), square and never stretched. The cabinet START button is hidden because the cabinet menu already started the run.

### Styles

`games/snake/snakeCabinet.css` is the original cabinet stylesheet with every selector prefixed by the host root `.lmc-snake-host`. That keeps it from leaking and raises its specificity above the application's generic `.arcade-cabinets button` and `.arcade-cabinets h2` rules. `adapters/snakeHost.css` holds the few other rules the game needs. The original global `arcade.css` is not imported.

### Reused from the original and what was changed

- Reused as written: the engine, ghost, spawn, avoidability, corruption level, controller, session, presentation model, view, cabinet, control panel and `shared/` clock, input, loop, rng, session, settings types, subtitles, timeline, corruption and audio modules, with their tests.
- Changed (all inside `src/arcade/`): bilingual text table `snakeText.ts`; a `language` option for the renderer, status text, captions, messages and finale; the explicit finale completion signal `onFinaleComplete`; `autoStart` and `getReservedBottomPx` view props; the reveal text without the "code unavailable" sentence; the end hint "Retry is free" instead of "Press Retry or Esc"; selectors of the cabinet stylesheet.
- Not migrated on purpose: the original `ArcadePanel`, ready screen, integration adapter, run guard, world lock, exit shortcut, global settings store, development harness, Dead Frequency and Unknown Opponent modules, and every audio recording.

### Tests

`src/arcade/games/snake/*.test.ts` and `src/arcade/shared/**/*.test.ts` are the original tests, migrated (the sections that tested the removed integration layer were dropped; the reveal text, message and settings sections were adapted; finale completion tests were added). New: `adapters/snakeRunBridge.test.ts`, `adapters/SnakeArcade.test.ts`, `boundary.test.ts`, and the application-level `src/App.snakeArcade.test.ts`.

---

## DEAD FREQUENCY V3 (integrated)

Game id `dead-frequency-001`. The game is the complete DEAD FREQUENCY V3 "The Lost Signal" of the arcade branch (commit `341474b`), migrated from `src/arcade/games/deadFrequency/` without redesign: engine, dynamic tuning and stabilization, circular knob, single CRT waveform with a hidden target, pattern preparation, playback and input, horror scheduler (tuning only), corruption, radio artwork and textures, and both finales. Verified against the original: rounds of 1, 2, 3, 5 and 6 tones, points 10/15/20/25/30 (maximum 100), three combined errors, unlimited retries, zones low 15-30, center 40-60, high 70-85 (rounds 1/2 and 4/5 opposite, round 3 center), minimum initial distance 12, tuning scale 0.1 MHz per unit around the normalized target 62.

### Runtime path and results

`ArcadeCabinets` mounts `DeadFrequencyArcade` (`adapters/DeadFrequencyArcade.tsx`) for `dead-frequency-001`, like the other custom games. The run starts at once (`autoStart`; the cabinet menu START is the start input), the in-game language selector is hidden (the application language drives everything) and the adapter reports only `onWin(score)` and `onLose()`. `adapters/deadFrequencyRunBridge.ts` enforces the host contract:

- First terminal result only, delivered once.
- A victory is held through the original finale (silence, final line, disconnection, whisper, final tone) and delivered when the player leaves the completion screen. Escape or Back during the finale delivers the earned victory at once; the host then does not close the game itself.
- A defeat plays the original defeat finale, is delivered when its final screen appears (the host failure screen and the RETRY menu take over), and a completed defeat is also delivered if the player exits or the game unmounts first.
- Leaving an active run delivers nothing, so no result is invented. The App still owns unlocks, tokens, retries, Sam's rescue, memory rewards and story progression.

### Narrative (target canon)

Julian Reyes is the player. Sam speaks from Midnight Rentals on 89.4 MHz (Tape 03), Maya gives the round 4 warning. The frequency label changed from 104.9 to 89.4 MHz (`config.display.narrativeMHz`); the normalized tuning values did not change. The texts must not reveal ARCHIVE-09, FOR J., Maya's forgiveness, Julian's annual return or unconfirmed deaths (a test enforces this).

### Hybrid audio and bilingual voices

Procedural audio is permanent: pattern tones, tuning static, ambience and every horror layer are synthesized by the shared audio engine and always work. Recordings are optional extras played through the original V3 radio processing (fragmented delivery, signal-dependent clarity, radio filters, static). Block 09 enables 9 sound effects (7 in `dead-frequency/sfx/` plus the shared `entity-breathing` and `whisper`); `footsteps` and `distant-laugh` are on provenance hold and stay disabled. This release includes no voice recordings (no AI-generated voices): all 24 voice entries stay disabled and every line is shown as a bilingual subtitle. The WAV files are local only and excluded from Git (a fresh clone falls back to procedural audio); their sources and published licenses are in `docs/THIRD_PARTY_ASSETS.md`. Browser speech synthesis is not used.

- `games/deadFrequency/audioManifest.ts` is the single local manifest: base path, one table per language for the 12 voices, and one table for the 11 effects. A disabled entry is never requested.
- Voices are looked up only in the current language (`en` or `es`). A missing English voice never becomes the Spanish one, and the other way round. The subtitle is always the localized text; it stays visible while no recording is audible (and always when muted).
- A missing, failing or undecodable file never interrupts gameplay: the line is shown as text for its original fallback time.
- Paths must be local and relative (no scheme, no leading slash, no `..`); anything else is ignored. The architecture test allows the local audio folder only in `shared/audio/localAudioManifest.ts`, media file names only in the audio manifests, and sample decoding only in `dfSamples.ts` and `uoSamples.ts`.
- The shared effects `entity-breathing.wav`, `footsteps.wav` and `whisper.wav` come from `shared/audio/localAudioManifest.ts` (folder `public/arcade-audio-local/shared/`), so DEAD FREQUENCY and LAST EXIT use the same file without a copy.
- Gains, routing, fades and clarity curves are in `presentationConfig.ts` (`audio`), fallback durations in `narrative.fallbackMs`, scene timing in `narrative.scenes`.

To enable a file: copy it to `public/arcade-audio-local/dead-frequency/<path in the table>` (shared effects: `public/arcade-audio-local/shared/<file>`), set `enabled: true` in `audioManifest.ts` (shared effects: in `shared/audio/localAudioManifest.ts`, which enables them for both games), and record its license. To replace a file, change its `file` value.

#### Voice files (12 per language)

Folder `public/arcade-audio-local/dead-frequency/voices/en/` (suffix `_en.wav`) and `.../voices/es/` (suffix `_es.wav`). WAV PCM 16 bit, mono, 44.1 kHz. The slot id is the original V3 id the controller keys on; the character is who speaks it now.

| Slot id | File (EN / ES) | Character | Duration | Context |
| --- | --- | --- | --- | --- |
| `maya-round-01` | `df_round1_sam_en.wav` / `df_round1_sam_es.wav` | Sam | 3-5 s | Round 1, fragmented while tuning, full when stable |
| `maya-round-02` | `df_round2_sam_en.wav` / `df_round2_sam_es.wav` | Sam | 3-5 s | Round 2, after the breathing scene |
| `julian-round-03` | `df_round3_sam_en.wav` / `df_round3_sam_es.wav` | Sam | 2.5-5 s | Round 3, after the knocking scene |
| `sam-round-04` | `df_round4_maya_en.wav` / `df_round4_maya_es.wav` | Maya | 2.5-5 s | Round 4 emergency warning, urgent short fragments |
| `maya-round-05` | `df_round5_sam_en.wav` / `df_round5_sam_es.wav` | Sam | 3.5-6 s | Round 5, after door creak and entity breathing |
| `maya-response-ok` | `df_correct_sam_en.wav` / `df_correct_sam_es.wav` | Sam | 1.5-2.5 s | Reaction to the first correct pattern |
| `maya-error-01` | `df_error1_sam_en.wav` / `df_error1_sam_es.wav` | Sam | 2-3 s | First error |
| `sam-error-02` | `df_error2_maya_en.wav` / `df_error2_maya_es.wav` | Maya | 2-3 s | Second error |
| `maya-defeat` | `df_defeat_sam_en.wav` / `df_defeat_sam_es.wav` | Sam | 2-5 s | Defeat finale, before the disconnection |
| `julian-final` | `df_final_sam_en.wav` / `df_final_sam_es.wav` | Sam | 5-9 s | Victory finale, after the silence |
| `ambient-whisper` | `df_whisper_ambient_en.wav` / `df_whisper_ambient_es.wav` | Entity (no radio filter) | 1.5-3 s | Rounds 4 and 5 while tuning |
| `final-whisper` | `df_whisper_final_en.wav` / `df_whisper_final_es.wav` | Entity (no radio filter) | 2-3.5 s | Victory finale after the disconnection |

Dialogue (text is in `dialogue.ts`, `LOST_SIGNAL_LINES`):

| Slot id | English | Spanish |
| --- | --- | --- |
| `maya-round-01` | Is anyone there? Julian, can you hear me? | ¿Hay alguien ahí? Julian, ¿puedes escucharme? |
| `maya-round-02` | The counter line went dead. Don't lose the signal. | La línea del mostrador se cortó. No pierdas la señal. |
| `julian-round-03` | Something is wrong with the generator. | Hay algo mal con el generador. |
| `sam-round-04` | Get out! The smoke is already inside! | ¡Sal de ahí! El humo ya está dentro. |
| `maya-round-05` | Julian... hold the signal. Don't lose it. | Julian... mantén la señal. No la pierdas. |
| `maya-response-ok` | It worked! I can hear you. | ¡Funcionó! Te escucho. |
| `maya-error-01` | Julian? I can't hear you anymore. | ¿Julian? Ya no te escucho. |
| `sam-error-02` | Julian, the signal is breaking up! Hurry! | ¡Julian, la señal se corta! ¡Date prisa! |
| `maya-defeat` | Julian... the signal is gone... | Julian... la señal se ha ido... |
| `julian-final` | Julian... I can hear you clearly now. Eighty-nine point four. Stay with me. | Julian... ahora te escucho claro. Ochenta y nueve punto cuatro. Quédate conmigo. |
| `ambient-whisper` | Julian... | Julian... |
| `final-whisper` | You shouldn't have answered. | No debiste responder. |

#### Optional sound effects (language independent)

Folder `public/arcade-audio-local/dead-frequency/sfx/`, except the shared rows marked below, which live in `public/arcade-audio-local/shared/`. The procedural horror layers remain the fallback.

| File | Context |
| --- | --- |
| `breathing.wav` | Round 2 scene and optional tuning horror, soft, radio filter |
| `heavy-breathing.wav` | Rounds 3-4 optional tuning horror |
| `entity-breathing.wav` (shared) | Round 5 scene and rounds 4-5 horror, no radio filter |
| `knocking.wav` | Round 3 scene and rounds 2-3 horror, radio filter |
| `urgent-knocking.wav` | Round 4 optional horror |
| `footsteps.wav` (shared, provenance hold: keep disabled) | Round 4 scene and rounds 4-5 horror |
| `door-creak.wav` | Round 5 scene (segment from 5.2 s) and round 5 horror |
| `whisper.wav` (shared) | Rounds 3-5 optional horror |
| `distant-laugh.wav` (provenance hold: keep disabled) | Round 5 optional horror |
| `disconnect.wav` | Finale disconnection |
| `final-tone.wav` | Finale last tone |

### Presentation and layout

The radio artwork, textures and proportions are the original ones. Its stylesheet was recovered verbatim into `games/deadFrequency/deadFrequencyRadio.css` (only the Dead Frequency rules of the original shared stylesheet, all scoped under `.arcade-df`, `.arcade-radio` and `.df-radio`). `adapters/deadFrequencyHost.css` (scoped under `.lmc-df-host` and the dialog that contains it) makes the dialog nearly full viewport and sizes the 16:9 radio from the free height (`cqh`), so the whole radio, the CRT, the circular knob and the pads stay visible without desktop scrolling. The compact help line is one line next to the subtitles toggle. There is no second title, START screen or language selector.

### Audio lifecycle and accessibility

Same lifecycle as the other custom games: one shared audio engine per mount, unlocked on mount and on start, recreated after a StrictMode cleanup, resumed by a key or pointer press when suspended or idle, muted by the global mute (also forwarded to the sample player), disposed on unmount. The sample player is created and disposed with the view, stops everything and invalidates pending loads on dispose. Reduced distortion removes screen noise, corruption and wave distortion; reduced motion (or the system preference) freezes the animations. Pattern tones keep the highest audio priority; horror and narrative audio are scheduled around preparation, playback and input as in the original.

### Files you can edit

`audioManifest.ts` (files, EN/ES), `dialogue.ts` (all narrative text), `dfText.ts` (interface text, EN/ES), `finaleTimeline.ts` (finale titles), `presentationConfig.ts` (gains, routing, timing), `config.ts` (display frequency; gameplay values must not be changed).

### Tests

The original V3 engine, controller, audio, radio and finale tests were migrated (the speech-synthesis voice player and the standalone shell emission cases were not migrated; the voice contract is type-only in `voiceTypes.ts`). New: `adapters/deadFrequencyRunBridge.test.ts`, `adapters/DeadFrequencyArcade.test.ts`, `games/deadFrequency/dfSamplesHybrid.test.ts`, `games/deadFrequency/block08.test.ts`, the Block 08 cases at the end of `games/deadFrequency/lifecycle.test.ts`, `src/ui/ArcadeCabinets.deadFrequency.test.ts` and the narrow audio exception in `boundary.test.ts`.
## Older notes (kept for the other cabinets)

Original placeholder notes. They are superseded for SNAKE.EXE by the sections above; the rules about events and persistence below still apply to every game.

Contract: import `SNAKE_GAME_ID` and `GameEvent` from `src/core/contracts.ts`. Emit `ARCADE_WON` only after a real deterministic, testable win condition. The App shell handles the event and save state.

Never modify world geometry or persist state directly. LAST EXIT is integrated (see above); integrating Dead Frequency is planned and has not started.


---

## Rescue status API (for src/arcade, added by rescue-status spec)

Status: implemented and covered by unit and property tests (`src/core/cabinetStatus.test.ts`, `src/ui/flowStrings.test.ts`, `src/ui/ArcadeCabinets.test.ts`, `src/App.rescueStatus.test.ts`, `src/world/overlay/InteractionPrompt.test.ts`, `src/world/boundary.test.ts`).

### What it is

`src/core/cabinetStatus.ts` derives, for each arcade cabinet, whether it is locked, ready to play or already rescued. It is a pure function of `GameState`.

- It is derived and read-only. It never mutates the state it receives, never touches LocalStorage, SessionStorage or IndexedDB, and is deterministic (a test scans the source for storage references).
- `gameReducer` remains the only writer of `GameState`. Arcade code must not mutate state to change a cabinet's status. It reports results by emitting the existing typed events (for example `ARCADE_WON`) through the App props, and the status updates on the next render.
- The module imports only `src/core/contracts` and `src/core/progression`. Its classification matches `canUnlockArcade` for every cabinet that is not completed, so arcade code never needs to copy a rule from `progression.ts`.

### Exported API

```ts
import type { GameState } from '../core/contracts';
import {
  cabinetStatus,
  cabinetStatuses,
  type CabinetRescueState,
  type CabinetStatus,
  type LockReason,
} from '../core/cabinetStatus';

type CabinetStatus = 'locked' | 'ready' | 'rescued';
type LockReason = 'missing-tape' | 'missing-clue' | 'missing-polaroid' | 'previous-cabinet';

interface CabinetRescueState {
  readonly gameId: string;
  readonly act: 1 | 2 | 3;
  readonly tapeId: string;
  readonly status: CabinetStatus;
  readonly lockReason?: LockReason; // present only when status === 'locked'
}

cabinetStatus(state: GameState, gameId: string): CabinetRescueState | null; // null for an unknown game id
cabinetStatuses(state: GameState): readonly CabinetRescueState[];           // one entry per cabinet, in act order
```

Meaning of each value:

- `rescued`: the game id is in `state.completedArcades`. This takes priority over everything else.
- `ready`: not completed, and `canUnlockArcade(state, gameId)` is true.
- `locked`: not completed and `canUnlockArcade` is false. `lockReason` is the first unmet condition, checked in this order: `missing-tape`, `missing-clue`, `missing-polaroid`, `previous-cabinet`.

Example:

```ts
const rescue = cabinetStatus(state, SNAKE_GAME_ID);
if (rescue?.status === 'ready') {
  // The cabinet may be played. On a win, emit the typed event; do not edit state.
  onEvent({ type: 'ARCADE_WON', gameId: SNAKE_GAME_ID, score });
}
if (rescue?.status === 'locked') {
  console.log(rescue.lockReason); // e.g. 'missing-tape'
}
```

### How src/arcade may consume it

Preferred, per the "integrate through the App shell" rule: let the App compute the status and pass it down as props. Arcade components then take a `CabinetRescueState` (type-only import from `src/core/cabinetStatus`) or a ready-made label string, and need no knowledge of `GameState`.

Also allowed: import `cabinetStatus` / `cabinetStatuses` from `src/core/cabinetStatus` directly, because `src/core` is the shared layer.

Do not import `src/ui`, `src/memories` or `src/world` from `src/arcade`. Localized text lives in `src/ui/flowStrings.ts`, so if the arcade view needs a sentence, have the App pass the string in (for example the output of `cabinetStatusLabel(rescue, language)`).

### Game id, friend and tape mapping

From `ACT_LINKS` in `src/core/progression.ts` and `FRIEND_BY_ACT` in `src/ui/flowStrings.ts`:

| Act | Game id (constant in `contracts.ts`) | Cabinet label (EN and ES) | Friend | Tape id |
| --- | --- | --- | --- | --- |
| 1 | `snake-001` (`SNAKE_GAME_ID`) | `SNAKE.EXE` | Maya | `tape-001` (Tape 01) |
| 2 | `shadow-fight-001` (`SHADOW_FIGHT_GAME_ID`) | `LAST EXIT / SHADOW FIGHT` | Leo | `tape-002` (Tape 02) |
| 3 | `dead-frequency-001` (`DEAD_FREQUENCY_GAME_ID`) | `DEAD FREQUENCY` | Sam | `tape-003` (Tape 03) |

Helpers in `src/ui/flowStrings.ts` (UI layer, not importable from arcade): `friendForGame(gameId)`, `friendForTape(tapeId)`, `tapeFriendLine(tapeId, language)` and `cabinetLabel(gameId, language)`. The friend lookups return `null` for unknown ids.

### Where the status already shows

The App computes `cabinetStatuses(state)` once per render and feeds three places:

1. **Cabinet list** (`src/ui/ArcadeCabinets.tsx`): the `statuses` prop is looked up per cabinet and rendered through `cabinetStatusLabel`.
2. **Arcade lock notice** (`src/App.tsx`, `handleArcadeInspect`): when the player inspects a locked cabinet, the notice detail is the same `cabinetStatusLabel` text, so it agrees with the list.
3. **World cabinet prompt chip** (`src/world/overlay/InteractionPrompt.tsx`): the App passes `cabinetStatusLines` (a `Record<gameId, string>`) through `WorldScene` and `WorldOverlay`. `src/world/` imports nothing from `cabinetStatus`, `src/ui` or `src/arcade`; a boundary test enforces this.

Label strings, from `cabinetStatusLabel(rescue, language)` in `src/ui/flowStrings.ts`:

| Status | English | Spanish |
| --- | --- | --- |
| `locked` | existing `arcade.lockedBy(act)` text (see caveats) | existing `arcade.lockedBy(act)` text |
| `ready` | `Not yet rescued` | `Aún sin rescatar` |
| `rescued` | `Memory recovered — <Friend> rescued` | `Recuerdo recuperado — <Friend> rescatada` (Maya) or `rescatado` (Leo, Sam) |

Example: `Memory recovered — Maya rescued` / `Recuerdo recuperado — Maya rescatada`.

### Known caveats

- The `locked` text reuses `arcade.lockedBy(act)`, which varies by act only. It does not vary by `LockReason` yet, so a cabinet locked for a missing Polaroid and one locked for a missing tape show the same sentence for the same act. `lockReason` is available on `CabinetRescueState` if arcade code wants finer text. Any new text must be added to `src/ui/flowStrings.ts` in both languages, not in `src/arcade/`.
- The `ready` label (`Not yet rescued`) says only that the cabinet is playable and unbeaten. It does not describe a game in progress.
- `cabinetStatus` returns `null` for an id that is not in `ACT_LINKS`. Callers must handle that case.
- The API reports state only. It does not start games, award tokens or emit events.

### Cabinet menu handoff

Pressing E on an unlocked cabinet that the player has a token for opens a pre-game menu before any game starts.

- **Where it lives:** `src/ui/CabinetMenu.tsx`, in the UI layer. It is presentational. `src/arcade/` does not import it and it does not import `src/arcade/`.
- **Who opens the game:** `src/App.tsx`. The menu's Start button calls `startFromMenu`, which runs the same `startArcade(gameId)` flow as before: `ARCADE_STARTED` is dispatched once (the reducer spends the token only on `ARCADE_WON`; `ARCADE_FAILED` is free and only counts the failure), the coin cut plays, then `ArcadeCabinets` mounts the game. Back and Escape spend nothing.
- **Props the menu takes (all from the App):** `language`, `kind` (`'snake' | 'shadow' | 'dead'`), `title` (`cabinetLabel`), `friend` (`friendForGame`), `statusLabel` (`cabinetStatusLabel`), `tokens`, `retry`, `reducedDistortion`, `onStart`, `onBack`.
- **Look and keys:** a CRT title screen themed per cabinet (green for SNAKE.EXE, crimson and amber for LAST EXIT, cyan and amber for DEAD FREQUENCY) with an inline SVG pixel emblem. Two buttons, START and EXIT. Up/Down or W/S move the selection (it wraps), Enter or Space activates the selected button, Escape is EXIT. START is selected on open.
- **Loss and retry flow:** a lost run is reported by the minigame through `onLose()`, and the App dispatches `ARCADE_FAILED` as before (it spends nothing). `ArcadeCabinets` shows its failure screen, then calls `onRetryRequested(gameId)` when the player presses Continue or after about 2.6 seconds. The App then closes the game and reopens this menu with `retry` set: the first button reads RETRY and a line says the retry is free. RETRY runs the same `startFromMenu` launch flow as START. EXIT or Escape spends nothing and returns to the room, and the existing `panelOpen` to `inputEnabled` path clears held keys. Only `ARCADE_WON` spends a token. The `ARCADE_WON` and `ARCADE_FAILED` payloads and `src/arcade/` are unchanged.
- **What Anahi's minigames plug into:** nothing new. The game components keep the existing `onWin(score)` and `onLose()` callbacks, and `ARCADE_WON` is unchanged. A new or replaced minigame only needs a `GameKind` entry in `ArcadeCabinets` plus its objective and controls lines in `cabinetMenu.objective` and `cabinetMenu.controls` in `src/ui/flowStrings.ts` (EN and ES). If a minigame is not playable yet, say so plainly in those two lines, because the menu shows them as written.
- **Zero tokens:** no menu opens. The App shows the existing no-token notice instead.
