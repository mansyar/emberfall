# Art licenses

Every asset under `client/public/art` is CC0 1.0. Attribution is **optional**;
the credits below are kept so the source stays traceable. The original license
text for each pack is copied into `licenses/<pack-id>.txt`.

All packs are from [OpenGameArt](https://opengameart.org) and are dedicated to
the public domain under
[Creative Commons Zero 1.0](https://creativecommons.org/publicdomain/zero/1.0/).

| Pack id          | Pack                          | Author          | License | Archive                                                             |
| ---------------- | ----------------------------- | --------------- | ------- | ------------------------------------------------------------------- |
| `tiny-dungeon`   | Tiny Dungeon                  | Kenney          | CC0-1.0 | https://opengameart.org/sites/default/files/kenney_tinydungeon.zip  |
| `tiny-town`      | Tiny Town                     | Kenney          | CC0-1.0 | https://opengameart.org/sites/default/files/kenney_tinytown.zip     |
| `tiny-creatures` | Tiny Creatures                | Clint Bellanger | CC0-1.0 | https://opengameart.org/sites/default/files/tiny-creatures.zip      |
| `particle-pack`  | Particle Pack                 | Kenney          | CC0-1.0 | https://opengameart.org/sites/default/files/kenney_particlePack.zip |
| `pixel-ui`       | Pixel UI Pack                 | Kenney          | CC0-1.0 | https://opengameart.org/sites/default/files/PixelUIpack.zip         |
| `kenney-fonts`   | Kenney Fonts (`kenpixel.ttf`) | Kenney          | CC0-1.0 | https://opengameart.org/sites/default/files/ken_fonts.zip           |

## Notes

- The **Pixel UI Pack** provides the 9-slice panels (`ui/panel.png`,
  `ui/panel_pressed.png`, `ui/panel_grey.png`) and the inset (`ui/inset.png`).
- **Kenney Fonts** provides the pixel typeface `kenpixel.ttf`
  (`fonts/kenpixel.ttf`).
- The **Particle Pack** textures are copied unchanged at their source 512x512
  size; the client scales them at draw time.
- The **Tiny Dungeon**, **Tiny Town**, and **Tiny Creatures** tiles are copied
  unchanged at 16x16. The Warden's cold-tinted full-plate knight body
  (`actors/warden.png`) comes from Tiny Dungeon `Tiles/tile_0097.png`, and its
  separate shield (`actors/warden_shield.png`) from `Tiles/tile_0092.png`.
  The Gaunt's shadow-tinted gargoyle body (`actors/gaunt.png`) comes from Tiny
  Creatures `tiny-creatures/Tiles/tile_0167.png`, distinct from the Warden and
  from every existing enemy tile.
- Optional credit line if desired: "Art by Kenney (kenney.nl) and Clint
  Bellanger, CC0 1.0".
