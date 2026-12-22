# Low Sun

A jet game set inside oil paintings, played in your browser. Four places, each at one hour of
the day, seen through a 1990s flight-sim screen.

**[Play it now](https://low-sun-game.vercel.app/)**, nothing to install.

![Shooting down an enemy jet over the autumn hills of Ember Isles](docs/sortie.png)

Built with **Claude Opus 5.6** at medium effort, in Claude Code, from one prompt and one question
about scope. [How it was made](#how-it-was-made) is below.

## Four maps

| | |
|---|---|
| ![Autumn forest and dark blue water](docs/ember.png) | ![Red canyon walls over turquoise water](docs/saltglass.png) |
| **Ember Isles.** Autumn islands at sunset. | **Saltglass.** Flooded salt canyons in the morning. |
| ![A dark fjord with snowy peaks and an aurora](docs/fjord.png) | ![A river of lava through green jungle](docs/cinder.png) |
| **Hollow Fjord.** Blue hour, under an aurora. | **Cinder Coast.** A volcano, jungle and rain at dusk. |

## Three ways to fly

- **Free flight.** No clock. Five landmarks to find on every map.
- **Slipstream.** Race 24 gates. Flying low fills your boost, and your best run comes back as a ghost.
- **Sortie.** Guns, lock-on missiles and flares against four waves, with an ace in the last one.

| | |
|---|---|
| ![Flying at a striped gate under a sea arch](docs/race.png) | ![Cockpit with green glass, dials and amber radar](docs/cockpit.png) |
| **Slipstream**, lined up on a gate. | **The cockpit.** The amber radar scans the real land ahead. |

## Play

The quickest way is the [live game](https://low-sun-game.vercel.app/). To run it yourself, you need Node 22, [pnpm](https://pnpm.io) and a browser with WebGL2. It was tested in Chrome.

```bash
git clone https://github.com/Tanveer-rajpurohit/low-sun.git
cd low-sun
pnpm install
pnpm dev
```

Then open http://localhost:5180.

| Action | Keyboard and mouse | Gamepad |
|---|---|---|
| Steer | Mouse, or WASD | Left stick |
| Boost / brake | Shift / Space | Right / left trigger |
| Roll left / right | Q / E | Left / right bumper |
| Guns / missile / flares | Left click / right click / F | A / B / X |
| Cockpit view | C | Y |
| Pause | P or Esc | Start |
| Start over / mute | R / M | |

On a phone, drag to steer and use the buttons on screen.

## How it works

- **The paint is on the world, not on the screen.** Full-screen paint filters flicker when the
  camera moves fast. Here the brush strokes are fixed to the hills, trees and clouds.
- **Real chunky pixels.** The scene is drawn at a low resolution and enlarged. Anything
  see-through, such as clouds, spray and trails, is drawn with ordered dots.
- **The rules know nothing about the graphics.** Flight, racing and combat run at a fixed 120
  steps a second, so the jet handles the same on slow and fast screens and can be tested without a
  browser.
- **What you see is what you hit.** Buildings are drawn and collided with from the same list.
- **Almost everything is made here.** Land comes from code, the jets from a Blender script, and all
  sound is synthesised. Players download one library (three.js) and one font.

```text
src/sim      flight, race and combat rules
src/world    the four maps, land, water, forest, weather, landmarks
src/render   shaders, brush textures, the pixel pipeline
src/jet      the aircraft and their moving parts
src/ui       HUD, cockpit and pixel lettering
src/audio    engine, weapons, warnings and music
blender      the script that builds the jets
```

On an RTX 2050 at 1920x1080 and High quality, a frame took a median of 2.5 to 3.9 ms depending on
the map. On slower machines the picture quality steps down by itself.

## How it was made

The starting point was a short reel of a painterly flight sim by alex2learn, and a prompt asking
for a full game in that spirit: different maps, neat code, research first. Claude asked one
question, how big to go. The answer was "full game". Claude then wrote the code and tests.

The setup did a lot of the work. It is a set of standing instructions, skills and tools that make
the model follow the same steps each time:

1. **Research first.** What makes painterly shaders flicker, and how other flight games handle the
   camera. This is what ruled out the full-screen filter.
2. **Write the goals down.** Eleven goals in [SPEC.md](SPEC.md), each with its own check, and the
   look in [DESIGN.md](DESIGN.md).
3. **Test the rules.** Flight, race, combat and world generation have unit tests, and browser tests
   play each mode.
4. **Look at it.** The model opened the game in Chrome, took screenshots and fixed what looked wrong.
5. **Get a second opinion.** A fresh agent that had not written the code compared it with the spec.

One prompt does not mean right first time. That review found 15 problems, including lost roll
presses on fast screens, buildings you could fly through, and rain that was promised but missing.
All were fixed before the first commit. The commits were split by part afterwards, to make the code
easier to read.

## Checks

```bash
pnpm test       # 60 unit tests
pnpm e2e        # browser tests at desktop and phone size, needs Chrome installed
pnpm typecheck
pnpm lint
```

## Credits

The look is inspired by a reel by alex2learn. No files from it were used. The lettering is
[Handjet](https://fonts.google.com/specimen/Handjet), under the
[SIL Open Font License](public/fonts/Handjet-OFL.txt).
