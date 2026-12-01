/**
 * Shipped GLB models.
 *
 * The model loader uses this list to choose between optional character models
 * and their shipped substitutes. Regenerate it from the public directory:
 *
 *   ls public/models/*.glb | xargs -n1 basename | sed 's/\.glb$//'
 */
export const ALL_MODEL_NAMES: string[] = [
  'aladdin',
  'arabian_house',
  'arch_bazaar_sandstone',
  'bandit_barricade',
  'bandit_barricade_b',
  'bazaar_stall',
  'bazaar_stall_carpet',
  'canyon_bandit_camp',
  'cave_tiger_gate',
  'cave_vault_interior',
  'cloud_garden_pavilion',
  'desert_palm',
  'fake_lamp_cart',
  'fake_oil_lamp',
  'fake_oil_lamp_b',
  'genie',
  'golden_wind_chime',
  'harbor_dhow_ship',
  'harbor_lighthouse',
  'harbor_wooden_pier',
  'lamp',
  'lantern',
  'magic_barrier_pillar',
  'magic_barrier_pillar_b',
  'magician',
  'magician_colossus',
  'marble_bench',
  'npc_astronomer',
  'npc_elder',
  'npc_guard',
  'npc_merchant',
  'oasis_fountain',
  'palace_balcony_pavilion',
  'palace_cage_prism',
  'palace_cage_prism_b',
  'palace_courtyard_deck',
  'palace_dome',
  'plant_oasis_reeds',
  'plant_oasis_reeds_b',
  'princess',
  'rock_desert_cluster',
  'ruins_astro_temple',
  'scimitar',
  'street_lantern',
  'sundial_pedestal',
  'tea_tray_sleeping',
  'terrain_canyon_cliff',
  'terrain_cloud_island',
  'terrain_dune_ridge_a',
  'terrain_dune_ridge_b',
  'terrain_harbor_coast',
  'terrain_oasis_basin',
  'treasure_chest',
  'tree_acacia_desert',
  'tree_acacia_desert_b',
  'tree_date_palm_tall',
  'tree_olive_courtyard'
];

/** Models used in the opening camera view or awaited by world construction. */
export const ENTRY_MODEL_NAMES = [
  'aladdin',
  'arabian_house',
  'bazaar_stall',
  'magician',
  'npc_elder',
  'npc_merchant',
  'oasis_fountain',
  'scimitar',
  'street_lantern'
];
