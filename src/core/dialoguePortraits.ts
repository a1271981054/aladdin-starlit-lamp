const portraits = {
  magician: ['神秘“叔叔”', 0, 0],
  genie: ['星夜灯神', 1, 0],
  princess: ['公主', 2, 0],
  merchant: ['香料商贾法尔', 3, 0],
  ferryman: ['绿洲摆渡老人', 0, 1],
  astronomer: ['天文学家莱拉', 1, 1],
  guard: ['王宫卫士', 2, 1],
  bard: ['吟游诗人阿米尔', 3, 1],
  weaver: ['织毯大师哈桑', 0, 2],
  citizen: ['阿格拉巴居民', 1, 2],
  citizenWoman: ['阿格拉巴居民', 2, 2],
  aladdin: ['阿拉丁', 3, 2]
} as const;

type PortraitId = keyof typeof portraits;
export type DialogueSpeaker = PortraitId | { portrait: PortraitId; name: string };

export const citizenSpeakers: DialogueSpeaker[] = [
  'citizenWoman',
  { portrait: 'ferryman', name: '阿格拉巴居民' },
  'citizen',
  'citizenWoman',
  'citizen'
];

export function dialoguePortrait(speaker: DialogueSpeaker): { name: string; position: string } {
  const [name, col, row] = portraits[typeof speaker === 'string' ? speaker : speaker.portrait];
  return {
    name: typeof speaker === 'string' ? name : speaker.name,
    position: `${col * 100 / 3}% ${row * 50}%`
  };
}
