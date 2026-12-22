# LOW SUN (working title)

A browser jet game set inside oil paintings, shown through a 1990s flight-sim
screen. Every map is one painting at one hour, and the sun is always low.

Status: **approved and built 2026-12-22**.

## What the research changed

| Finding | Decision |
|---|---|
| Full-screen painterly (Kuwahara) filters flicker in motion. *What the Rain Saw* needs a frozen world plus temporal reprojection to hide it, and still measured 29 ms per frame on an Intel laptop at 720p. | No full-screen paint filter. Brush strokes live in the world: terrain, trees, clouds and sky are shaded with stroke textures fixed to their surfaces, so they cannot swim. |
| Pope reworked Obra Dinn's dither because screen-locked patterns flickered when the camera moved. | Dither only where something is see-through or fading (clouds, spray, distance fades, the jet when it blocks the view). The painted image itself stays clean. |
| *Wild Blue Skies* cut its view distance on purpose, and dithers the plane so it frames the view without blocking it. | Dense, smaller maps with haze as part of the painting. The jet dithers when it covers a target. |
| *Island Flight Courier* felt stiff with the plane locked to screen centre. A mouse-follow model with automatic roll fixed it. | Mouse sets where you want to go, and the jet banks itself. The jet moves around the frame and the camera lags. Keyboard, gamepad and touch use the same flight model. |
| Most browser jet games found are grey military sims on satellite terrain or flat-shaded low poly. | The world is the reason to play: places worth flying low through, not empty ground under a dogfight. |

## The maps

Four places with different land shapes, not one terrain recoloured.

| Map | Hour | Land | What you fly through |
|---|---|---|---|
| **Ember Isles** | Sunset, peach and violet | Autumn islands, purple rock, deep blue sea | Sea arches, river mouths, forest valleys |
| **Saltglass** | White-gold morning | Flooded salt flats, coral mesas, turquoise pools | Slot canyons, stone bridges, mirror water |
| **Hollow Fjord** | Blue hour, aurora | Ice walls, black water, snow pines, lit villages | A long fjord, an ice cave, a glacier edge |
| **Cinder Coast** | Storm dusk | Volcano, black sand, lava, jade jungle | The crater, lava gorge, rain curtains |

## Ways to play

- **Free flight:** no enemies or timer. Hidden landmarks to find on every map.
- **Slipstream:** a timed run through gates. Flying close to land or water fills
  boost, so the risky line is the fast one. Your best run flies as a ghost.
- **Sortie:** air combat in waves with guns, lock-on missiles, flares, two enemy
  types and an ace at the end.

## Goals

- [x] **G1 Start fast.** From the menu, pick a map and mode and be flying.
      Check: e2e `start.spec.ts`.
- [x] **G2 Flight feels good.** Mouse, keyboard, gamepad and touch all fly the
      jet, with auto-bank, boost, brake and roll. Same feel at 30 and 144 fps.
      Check: unit `flight.test.ts`, plus a flown browser check.
- [x] **G3 Four maps.** Each loads, has its own land, sky, plants and landmarks,
      and every route is flyable. Check: unit `world.test.ts` proves gates and
      spawns clear the ground; e2e loads all four; screenshots reviewed.
- [x] **G4 The look.** Painted world, dithered clouds, low-res pixels, detailed
      jet with moving surfaces, afterburner and wing trails. Check: screenshots
      compared with the two reference frames.
- [x] **G5 Two cameras.** Chase, and a cockpit with a working HUD (pitch ladder,
      heading, speed, height, G, weapons), dials and an amber terrain radar that
      shows the real land. Check: e2e `camera.spec.ts`, unit `hud.test.ts`.
- [x] **G6 Free flight** with landmarks that stay found after a reload.
      Check: e2e `landmarks.spec.ts`.
- [x] **G7 Slipstream** with gates, low-flying boost, saved best time and ghost.
      Check: unit `race.test.ts`, e2e `race.spec.ts`.
- [x] **G8 Sortie** can be won and lost: lock, missiles, flares, damage, waves,
      ace, results. Check: unit `combat.test.ts`, e2e `sortie.spec.ts`.
- [x] **G9 Sound.** Engine, wind, weapons, warnings and a quiet score per map, all
      synthesised, with volume and mute. Check: e2e plus manual listen. Heard and approved by Tanveer.
- [x] **G10 Runs well.** 60 fps at 1080p on the RTX 2050. Quality steps down by
      itself on weaker machines. Check: measured frame times.
      Measured 2026-12-22 at 1920x1080, High: median 2.5 to 3.9 ms, 95% under 4.7 ms.
- [x] **G11 Finished edges.** Pause, restart, settings, crash and respawn, reduced
      motion, phone layout, a clear message without WebGL2, no console errors.
      Check: e2e `shell.spec.ts` at desktop and phone width.

## Edge cases

Lost pointer lock or window focus pauses the game. Leaving the map turns you
back gently. Hitting water or land crashes, then restarts from the last safe
point. Blocked storage still lets you play. A lost graphics context offers a
reload.

## Technology

| Option | For | Against |
|---|---|---|
| **three.js + TypeScript (chosen)** | Full control of shaders, small download, instant reload | I write the game loop myself |
| Rust + Bevy to WebAssembly | One language, fast simulation | Large download, slow builds, harder shader work, Rust not installed |
| Unity or Godot web export | Editor and physics included | Heavy load time, weak on phones |

**No Rust server yet.** Nothing here needs one: the work is on the graphics card
and scores are saved in the browser. Online leaderboards or multiplayer would
justify it. Game rules stay separate from rendering so one can be added later.

### Packages

| Package | Why |
|---|---|
| `three` | 3D rendering, the only package shipped to players |
| `@types/three`, `typescript` | Type checking |
| `vite` | Dev server and build |
| `vitest` | Unit tests |
| `@playwright/test` | Browser tests, using the Chrome already installed |
| `@biomejs/biome` | Lint and formatting |

The jet and other models are original, built by script in the installed Blender
5.3. Terrain, brush textures and sound are generated. Menu type is one open
licence font stored in the project, with its licence beside it.

## Out of scope

Multiplayer, accounts, online leaderboards, landing and take-off, real aircraft
or real places, and copying the reel's own files. The style is matched with
original work.
