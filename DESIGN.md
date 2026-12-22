# Low Sun: design

**Direction:** a painting seen from a cockpit. The world is the image; everything
the player reads sits on an ink-coloured instrument panel below it.

- **Subject to interface.** The menu has the same anatomy as the cockpit view:
  picture above, solid panel below. Its colours come from the map on screen (the
  map's `ink` and `paper`), so no colour belongs to the interface alone.
- **One effect:** ordered dither, on real chunky pixels. It is used for clouds,
  spray, flame, trails and the wipe between places. Nowhere else.
- **Type:** Handjet (SIL OFL, file in `public/fonts`), chosen because its letters
  are built from the same dots as the dither. In flight, a hand-drawn 5x7 bitmap
  face on the picture's own pixel grid. Capitals only there, as on instruments.
- **Scale:** 18, 24, 32, 56, 128 px, about 1.333 at reading sizes because the
  panel is dense. Spacing on a 4 px grid. Square corners: pixels have no radius.
- **Motion:** a 420 ms dithered wipe between places. Buttons change colour in
  120 ms and press down 2 px. Reduced motion: plain cut, no camera sway, shake or
  speed streaks.
- **Not used:** glass, glow, gradients on interface, badges, cards, icons.
- **References:** 1990s flight-sim panels, the reel's cockpit frame, *Return of
  the Obra Dinn* (one-effect discipline), *Wild Blue Skies* (jet framing).

| Element | Rule |
|---|---|
| Text on panel | map `paper` on map `ink`, 4.5:1 or better |
| Selected | paper block, ink text |
| Focus | 2 px paper outline, 4 px offset |
