<div align="center">
  <img src="docs/assets/cover.png" alt="The Lost Memory Club - Retro Horror Concept Artwork" width="100%" />

  <h1>THE LOST MEMORY CLUB</h1>
  <p><em>Some memories should stay forgotten.</em></p>
  <p><strong>Kiroween 2026 · Resurrection Category</strong></p>
</div>

> **Development Status: Full Core Integration on `main`**
>
> All three core pillars—the **3D Archive Exploration World (`src/world/**`)**, the **Haunted Arcade (`src/arcade/**`)**, and the **VHS Narrative, Multi-Ending Progression & Bilingual UI (`src/memories/**`, `src/ui/**`)**—are **integrated and merged into `main`** (`4,038+` passing automated tests across `215` test suites, `19,988 / 20,000` triangles, `403 / 425` draw calls, `4` scene lights, `32` procedural textures, and a hybrid procedural + CC0 Web Audio engine).

---
## Play the Game & Watch the Demo

[![Play the Game](https://img.shields.io/badge/PLAY_THE_GAME-LIVE_DEMO-238636?style=for-the-badge&logo=github)](https://4nthonyzz.github.io/the-lost-memory-club/)
[![Watch the Demo](https://img.shields.io/badge/WATCH_DEMO-YOUTUBE-FF0000?style=for-the-badge&logo=youtube)](https://www.youtube.com/watch?v=IyqZGU2VJ-I)

| Resource | Link |
| :--- | :--- |
| **Live Game** | [Play The Lost Memory Club](https://4nthonyzz.github.io/the-lost-memory-club/) |
| **Official Demo (2:57)** | [Watch on YouTube](https://www.youtube.com/watch?v=IyqZGU2VJ-I) |
| **Source Code** | [GitHub Repository](https://github.com/4nthonyzz/the-lost-memory-club) |
| **Kiro Specifications** | [Specs and Steering](.kiro/) |
| **Hackathon** | [Kiroween 2026](https://kiroween.devpost.com/) |
| **Category** | Resurrection |

No downloads, installation, registration, or API credentials required.

For the best experience, use a modern desktop browser with a keyboard, mouse, and headphones.

---


## About the Project (30-Second Overview)

**The Lost Memory Club** is a browser-based 1990s psychological retro-horror mystery built for **Kiroween 2026** (*Resurrection* category), designed for fans of analog horror, retro arcade culture, and narrative exploration games.

**Resurrecting Obsolete 1990s Tech in the Browser:** Players step into a late-night, abandoned VHS and arcade media archive in first person—flipping through bilingual two-page arcade manuals, spinning eerie vinyl tracks on a working 1990s Hi-Fi turntable, beating three haunted arcade cabinets (`SNAKE.EXE`, `LAST EXIT`, and `DEAD FREQUENCY`), restoring corrupted VHS recordings (`ARCHIVE-09`), and uncovering the hidden `FOR J.` parcel to unlock one of three narrative endings.

### Why It Stands Out
- **"Scare Me, Then Make It Easy" UX:** Combines unsettling 1990s late-night atmosphere (CRT hum, archive technician logs, flickering 24 Hz attract screens, and dynamic room lighting) with immediate, frictionless controls (`WASD` / Arrow keys + exponentially damped mouse look, `E` to inspect, `F` to pick up/insert VHS tapes and evidence, `1–5` turntable hotkeys, `M` mute toggle, and a live `NOTES READ: X / 7` progress counter).
- **Zero-Asset Procedural Craft + Verified CC0 Audio:** All 32 canvas textures, 3D props, 24 Hz arcade attract screens, and the 1990s Hi-Fi synth soundtrack/ambient SFX are generated procedurally in code, paired with **11 verified CC0-licensed arcade SFX** (`docs/THIRD_PARTY_ASSETS.md`) featuring automatic station audio ducking and zero-leak lifecycle cleanup.
- **Full Bilingual Localization (`EN` / `ES`):** Instant runtime switching between English and Spanish across HUD prompts, interactive manuals, arcade cabinets, CRT/VCR interfaces, and memory transcripts.
- **Reusable Open-Source Architecture:** Built with strict module isolation (`src/world/`, `src/arcade/`, `src/memories/`, `src/ui/`, `src/core/`) under the MIT License so other web developers can reuse the Web Audio synth, procedural texture pipeline, and budget-tested React Three Fiber exploration harness.

---

## Built with Kiro

This project was engineered using **Kiro IDE** as the core architectural and verification workflow, with all specifications and steering rules preserved at the root of this repository (`/.kiro`):

- **Spec-Driven Development (`.kiro/specs/`):**
  - `.kiro/specs/game-foundation/` defines the global product requirements, typed station contracts (`StationId = 'vhs' | 'arcade'`), and core state reducer architecture.
  - `.kiro/specs/world-exploration/` & `.kiro/specs/world-documents-and-ci/` document 3D room construction, bilingual archive manuals, `FOR J.` lore notes, and CI worker stability checks.
  - `.kiro/specs/arcade-mechanics/`, `.kiro/specs/arcade-input-and-frame-pacing/`, & `.kiro/specs/last-exit-rename-and-controls/` govern the three arcade engines, dual `WASD` + Arrow bindings, zero-allocation `useFrame` loops, exponential mouse smoothing, and unified `LAST EXIT` branding.
  - `.kiro/specs/vhs-memory-system/` defines VHS tape playback, Polaroid evidence restoration, `LocalStorage` persistence, and the three-ending progression tree.
- **Steering & Module Isolation (`.kiro/steering/`):**
  - `architecture.md` and `product.md` enforce strict module boundaries across team areas.
  - `src/world/boundary.test.ts` and `src/arcade/boundary.test.ts` automatically verify in CI that isolated modules never leak forbidden cross-imports or storage calls.
- **Budget-Verified Procedural Pipeline:**
  - Automated geometry and memory assertions (`modelDetail.test.ts`, `roomLayout.test.ts`, `targeting.test.ts`) enforce hard budgets on every commit: `19,988 / 20,000` triangles, `403 / 425` grouped draw calls, `4` scene lights, and `32` procedural textures (`7.703 MiB <= 7.85 MB`).

```text
.kiro/
├── specs/
│   ├── game-foundation/                # Core architecture, contracts, and global reducer
│   ├── world-exploration/              # 3D archive world spec, audit logs, and benchmarks
│   ├── arcade-mechanics/               # Rules, scoring, and state machines for all 3 cabinets
│   ├── arcade-input-and-frame-pacing/  # Dual WASD/Arrow bindings, mouse damping & frame pacing
│   ├── vhs-memory-system/              # VHS playback, Polaroid clues & 3-ending progression
│   ├── last-exit-rename-and-controls/  # Canonical LAST EXIT naming & unified control hints
│   └── world-documents-and-ci/         # Bilingual EN/ES manuals, FOR J. lore & CI worker tuning
└── steering/
    ├── architecture.md                 # Module isolation & 3D budget rules
    └── product.md                      # 1990s analog horror UX & atmosphere direction
```

---

## Visual Preview

### Concept Artwork

The visual identity of **The Lost Memory Club** draws inspiration from late-night 1990s video rental archives, CRT televisions, VHS recordings, Hi-Fi vinyl consoles, and classic arcade cabinets.

*The cover artwork above illustrates the target atmosphere and visual direction of the archive.*

### Implemented Features in the Current `main` Build

- **1990s Archive Room & Lighting (`src/world/scene/`, `src/world/controller/`, `src/world/layout/`):** First-person navigation with substep collision detection, frame-rate-independent movement + exponential mouse-look damping (`MOUSE_LOOK_LAMBDA = 60`, ~38 ms settle), zero-allocation `useFrame` frame pacing, interactive desk lamps coupled to scene lighting, and a `?worldPerf=1` runtime overlay.
- **Interactive Clues & Bilingual Two-Page Manuals (`src/world/overlay/`, `src/world/logic/`):** 7 readable archive documents (`NOTES READ: X / 7`) in English and Spanish, including two-page illustrated manuals (`SNAKE.EXE`, `LAST EXIT`, `DEAD FREQUENCY`) with `1` / `2` page switching, live `PLAYABLE` status, friend links (Maya, Leo, Sam), audio-cue hints, and the technician notebook detailing the `FOR J.` ("Para Julian") + `ARCHIVE-09` true ending path.
- **Three Playable Haunted Arcade Cabinets (`src/arcade/`):** Full playable retro-horror minigames (`SNAKE.EXE`, `LAST EXIT`, and `DEAD FREQUENCY`) with 24 Hz procedural canvas attract loops, dual `WASD` + Arrow controls, and deterministic rules.
- **VHS Tape Deck, Polaroid Clues & 3 Narrative Endings (`src/memories/`, `src/ui/`):** CRT television and VCR playback (`ARCHIVE-01`–`03`, `ARCHIVE-09`), Polaroid evidence capture, persistent `LocalStorage` save state, instant `EN` / `ES` language toggle, and 3 narrative endings (*October 1st*, *31-09-98 Eternal*, and the hidden *What FOR J. Said* redemption ending).
- **Two-Tier 1990s Hi-Fi Turntable & Hybrid Web Audio (`src/world/audio/`, `src/arcade/shared/audio/`):** Walnut/steel audio console and 3-way floor loudspeaker featuring a 33 1/3 RPM spinning platter, pivoting tonearm, dynamic *NOW PLAYING* LP jacket, 4 selectable procedural 1990s synth tracks + stop (`1`–`5`), procedural room/SFX audio, 11 CC0 arcade SFX, automatic station audio ducking, and `M` mute toggle (`AudioBadge`).

---

## Technology Stack

| Technology | Purpose |
|---|---|
| **Kiro IDE** | Spec-driven architecture (`.kiro/specs/`), steering enforcement (`.kiro/steering/`), and task-by-task implementation |
| **React 18 & TypeScript** | Strict type-safe UI overlays, bilingual (`EN`/`ES`) localization, station routing, and interactive document viewers |
| **Three.js / React Three Fiber** | Real-time 3D archive rendering, procedural materials, damped camera rig, and custom prop geometry |
| **HTML5 Canvas (2D)** | 32 procedural textures and 24 Hz animated arcade attract screens |
| **Web Audio API** | Procedural 1990s synth soundtrack, vinyl needle-drop/VHS SFX, and 11 CC0 arcade audio cues |
| **Vitest & GitHub Actions CI** | 4,038+ unit, property, budget, and boundary tests across 215 suites run automatically on push/PR |
| **Vite** | Fast local development server and optimized production bundling |

---

## Requirements

Before running the project, make sure you have installed:

- **Node.js** `20.19+` (or `22.12+`)
- **npm**

---

## Getting Started

Clone the repository and install dependencies:

```bash
git clone https://github.com/4nthonyzz/the-lost-memory-club.git
cd the-lost-memory-club
npm install
```

Start the development server:

```bash
npm run dev
```

Open the local URL printed by Vite in your browser (append `?worldPerf=1` to inspect live FPS and scene metrics).

### Controls Quick Reference

- **`Enter`:** Capture mouse to look around in the 3D archive
- **`W A S D` / Arrow Keys:** Walk through the archive
- **Mouse / `I J K L`:** Look around
- **`E`:** Inspect CRT TV/VHS, Arcade Cabinets, Clues, Manuals, Lamps, or Turntable
- **`F`:** Pick up nearby VHS tapes, tokens, or the `FOR J.` parcel
- **`1`–`4` / `5`:** Spin tracks 1–4 or stop the 1990s Hi-Fi turntable
- **`M`:** Toggle Web Audio on/off
- **`Esc`:** Close active inspection overlay or release mouse capture

**Arcade cabinet controls** (the manuals in the archive list the same keys):

- **SNAKE.EXE:** `W A S D` or Arrow keys (`Enter` to start)
- **LAST EXIT:** `A` / `D` or `←` / `→` move, `W` or `↑` jump, `J` / `Z` / `1` quick attack, `K` / `X` / `2` heavy attack, `L` / `C` / `3` block
- **DEAD FREQUENCY:** drag the knob, or `A` / `D` or `←` / `→` to tune (hold `Shift` for big steps), `W` / `S` or `↑` / `↓` for fine 0.1 MHz steps, `1`–`4` tones, `Enter` transmit
- **`Esc`:** Exit the cabinet

---

## Testing and Validation

Run the full validation suite locally (mirrored by `.github/workflows/ci.yml`):

```bash
# TypeScript type validation
npm run typecheck

# Automated test suite (4,038+ tests across 215 suites)
npm test -- --maxWorkers=2

# Production bundle build
npm run build
```

---

## Project Structure, Branches & Team Responsibilities

Development is organized into isolated feature directories coordinated through typed contracts in `src/core/`:

| Feature Area | Directory | Status & Responsibility |
|---|---|---|
| **World & Exploration** | `src/world/` | **Completed & Merged (`main`)** — 3D archive room, first-person controls, collisions, bilingual manuals/clues, procedural textures, and Hi-Fi Web Audio engine |
| **Haunted Arcade** | `src/arcade/` | **Completed & Merged (`main`)** — Playable retro horror minigames (`SNAKE.EXE`, `LAST EXIT`, `DEAD FREQUENCY`), scoring, win/loss states, dual `WASD` + Arrow controls, and CC0 SFX |
| **VHS, Narrative & UI** | `src/memories/`, `src/ui/` | **Completed & Merged (`main`)** — VHS tape playback, Polaroid evidence restoration, `EN`/`ES` localization, `LocalStorage` persistence, and 3 narrative endings |
| **Shared Core Contracts** | `src/core/` | Shared typed event contracts (`StationId`, progression rules, reducer state) maintained collaboratively |

### Repository Branch Architecture

| Branch | Purpose & Scope |
|---|---|
| `main` | Primary integration and release branch containing the unified 3D world, playable arcade cabinets, VHS narrative progression, and bilingual documentation |
| `feature/world-exploration` | 3D archive environment, camera smoothing, substep collision physics, 7 interactive `EN`/`ES` manuals/notes, and procedural Web Audio |
| `feature/arcade-mechanics` | Core game loops, deterministic rules, and state machines for `SNAKE.EXE`, `LAST EXIT`, and `DEAD FREQUENCY` |
| `feature/arcade-polish` | Dual `WASD` + Arrow bindings, zero-allocation `useFrame` pacing, 11 CC0 arcade audio cues, and canonical `LAST EXIT` branding |
| `feature/vhs-memory-system` | CRT/VCR tape playback, Polaroid evidence restoration, save persistence, and the 3-ending progression (`FOR J.` + `ARCHIVE-09`) |
| `test/preview-world` | Isolated sandbox branch for 3D scene layout and camera preview experiments |

For team workflow and branching conventions, see [`docs/TEAM_SETUP.md`](docs/TEAM_SETUP.md).

---

## Security, Originality and Licensing

- **Starter Scaffold Disclosure:** Built upon the initial *The Lost Memory Club* project scaffold (`src/core/` typed contracts and foundation specs); all 3D exploration geometry, procedural textures, Web Audio synthesizer/SFX engine, arcade minigame logic, and VHS narrative systems were created during the Kiroween 2026 submission period.
- **Zero Exposed Secrets:** No API keys, tokens, or credentials are stored in source control, and `.env*` files are excluded via `.gitignore`.
- **`.kiro/` Tracked at Root:** Both `.kiro/specs/` and `.kiro/steering/` remain committed and visible at the repository root.
- **Original Code & Verified CC0 Assets:** All 3D geometry, textures, UI, and Web Audio synthesis are original code. Third-party dependencies and CC0 arcade sound effects are documented in [`docs/THIRD_PARTY_ASSETS.md`](docs/THIRD_PARTY_ASSETS.md).
- **License:** Released under the **MIT License** (see [`LICENSE`](LICENSE)).

---

## Kiroween 2026 Submission Checklist

- [x] Public GitHub repository with MIT License.
- [x] `.kiro/` directory with specs and steering tracked at repository root.
- [x] Complete installation instructions, controls, and documentation.
- [x] Automated TypeScript validation, Vitest tests, and production build.
- [x] Complete 3D exploration world and interactive retro technology.
- [x] Three playable arcade games and VHS narrative progression integrated into `main`.
- [x] Successful GitHub Actions continuous integration on the validated game revision.
- [x] Successful GitHub Pages production deployment.
- [x] Publicly accessible playable game.
- [x] Official YouTube demonstration video under three minutes.
- [x] Gameplay and Kiro development workflow demonstrated.
- [x] Third-party assets and licensing documented.
- [x] Final submission to Kiroween 2026 on Devpost.

### Official Project Links

- **Live Game:** https://4nthonyzz.github.io/the-lost-memory-club/
- **Official Demo:** https://www.youtube.com/watch?v=IyqZGU2VJ-I
- **Source Code:** https://github.com/4nthonyzz/the-lost-memory-club
- **Hackathon:** https://kiroween.devpost.com/

---

**The Lost Memory Club — Some memories should stay forgotten.**

Built with Kiro for Kiroween 2026 — Resurrection.

