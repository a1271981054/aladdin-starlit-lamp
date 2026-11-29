export interface QuestArtwork {
  src: string;
  alt: string;
}

function scene(file: string, alt: string): QuestArtwork {
  return { src: `./scenes/${file}.jpg`, alt };
}

const bazaar = scene('scene_ch1_dusk_bazaar', '暮色集市东口');
const cave = scene('scene_ch2_treasure_cave', '奇迹狮窟宝库');
const terrace = scene('scene_ch3_rooftop_genie', '月光露台的灯神与神灯');
const sky = scene('scene_ch3_magic_carpet_sky', '飞毯与云海光环');
const nightPalace = scene('scene_ch4b_cliff_palace_heist', '星夜下的白玉王宫');
const palace = scene('scene_ch4a_sunset_palace', '夕阳下的白玉王宫');
const dawn = scene('scene_ch5_dawn_finale', '公主与阿拉丁共赏破晓');

const main: Record<string, readonly QuestArtwork[]> = {
  m1_uncle: [bazaar],
  m2_road: [cave],
  m3_lamp: [cave],
  m4_escape: [
    cave,
    { src: './ui/postcard_wind.jpg', alt: '借风路线，驾飞毯穿过洞窟气流' },
    { src: './ui/postcard_light.jpg', alt: '借光路线，沿着壁画与月牙暗门离开' }
  ],
  m5_terrace: [terrace, sky],
  m6_royal_date: [sky, palace],
  m7_lamp_heist: [bazaar, nightPalace],
  m8_day_night: [palace, nightPalace],
  m9_palace_breach: [palace, nightPalace],
  m10_princess_coop: [palace],
  m11_boss_climax: [nightPalace],
  m12_dawn: [dawn]
};

const side: Record<string, readonly QuestArtwork[]> = {
  s1_fountain: [],
  s2_saffron: [],
  s3_shards: [bazaar, cave, sky],
  s4_rings: [sky],
  s5_chests: [cave],
  s6_bandits: [],
  s7_sentinels: [cave],
  s8_shadow_boss: [nightPalace],
  s9_delivery: [],
  s10_skyrace: [sky],
  s11_stars: [],
  s12_leader: []
};

const mainAliases: Record<string, string> = {
  m2_oasis: 'm2_road',
  m4_genie: 'm5_terrace',
  m5_herb: 'm8_day_night',
  m6_palace: 'm9_palace_breach',
  m7_dawn: 'm12_dawn'
};

export function questArtwork(id: string, title: string, category: 'main' | 'side'): QuestArtwork[] {
  const key = category === 'main' ? mainAliases[id] ?? id : id;
  const details = (category === 'main' ? main : side)[key];
  if (!details) return [category === 'main' ? bazaar : cave];
  return [{ src: `./quests/${key}.webp`, alt: title }, ...details];
}
