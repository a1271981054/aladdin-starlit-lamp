/**
 * Boot-time texture manifest.
 *
 * Every image the world loads through `THREE.TextureLoader` at runtime, listed
 * so `src/core/preloader.ts` can warm the HTTP cache and pay the decode cost
 * during the loading screen instead of mid-play.
 *
 * Generated from the directory (regenerate after adding PBR sets):
 *
 *   find public/textures -type f \( -name '*.jpg' -o -name '*.png' \) ! -path "*gen*"
 *
 * Path form matters: it is copied from the runtime call sites so the browser
 * sees the *same* request URL it will request later.
 *  - `/textures/pbr/*.jpg` — `pbrMaterial()` in `src/core/pbrMaterials.ts`
 *  - `./textures/*`        — `OpenWorld.ts` direct `TextureLoader` calls
 * `public/textures/gen/` is intentionally excluded: it is source art that no
 * runtime code references.
 */
export const ALL_TEXTURE_URLS: string[] = [
  './textures/desert_sand.jpg',
  './textures/desert_sand_n.jpg',
  './textures/flying_carpet_uv.png',
  './textures/mural_genie_chimes.jpg',
  './textures/pbr/brick_diff.jpg',
  './textures/pbr/brick_nor.jpg',
  './textures/pbr/brick_rough.jpg',
  './textures/pbr/cobblestone_pave_diff.jpg',
  './textures/pbr/cobblestone_pave_nor.jpg',
  './textures/pbr/cobblestone_pave_rough.jpg',
  './textures/pbr/mahogany_arm.jpg',
  './textures/pbr/mahogany_diff.jpg',
  './textures/pbr/mahogany_nor.jpg',
  './textures/pbr/mahogany_rough.jpg',
  './textures/pbr/marble_arm.jpg',
  './textures/pbr/marble_diff.jpg',
  './textures/pbr/marble_nor.jpg',
  './textures/pbr/marble_rough.jpg',
  './textures/pbr/plaster_arm.jpg',
  './textures/pbr/plaster_diff.jpg',
  './textures/pbr/plaster_nor.jpg',
  './textures/pbr/plaster_rough.jpg',
  './textures/pbr/redrock_arm.jpg',
  './textures/pbr/redrock_diff.jpg',
  './textures/pbr/redrock_nor.jpg',
  './textures/pbr/redrock_rough.jpg',
  './textures/pbr/sand_arm.jpg',
  './textures/pbr/sand_diff.jpg',
  './textures/pbr/sand_nor.jpg',
  './textures/pbr/sand_rough.jpg',
  './textures/pbr/sandstone_arm.jpg',
  './textures/pbr/sandstone_diff.jpg',
  './textures/pbr/sandstone_nor.jpg',
  './textures/pbr/sandstone_rough.jpg',
  './textures/pbr/stonebrick_diff.jpg',
  './textures/pbr/stonebrick_nor.jpg',
  './textures/pbr/stonebrick_rough.jpg',
  './textures/pbr/warmsand_diff.jpg',
  './textures/pbr/warmsand_nor.jpg',
  './textures/red_rock.jpg',
  './textures/red_rock_n.jpg'
];
