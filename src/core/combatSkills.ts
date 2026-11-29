import type { CombatMode } from './types';

export type CombatSkillSlot = 'quick' | 'heavy';
export type CombatAttack = 'normal' | CombatSkillSlot;

interface CombatSkill {
  name: string;
  cooldown: number;
  duration: number;
  damage: number;
  reach: number;
}

export const COMBAT_SKILL_SLOTS = ['quick', 'heavy'] as const;

export const COMBAT_SKILLS: Record<CombatMode, Record<CombatSkillSlot, CombatSkill>> = {
  magic: {
    quick: { name: '弦月波', cooldown: 4, duration: 0.48, damage: 32, reach: 17 },
    heavy: { name: '星潮', cooldown: 11, duration: 0.72, damage: 63, reach: 20 }
  },
  scimitar: {
    quick: { name: '回锋斩', cooldown: 3.5, duration: 0.44, damage: 34, reach: 3.6 },
    heavy: { name: '满月斩', cooldown: 10, duration: 0.64, damage: 57, reach: 4.2 }
  },
  unarmed: {
    quick: { name: '疾风拳', cooldown: 3, duration: 0.41, damage: 29, reach: 2.85 },
    heavy: { name: '震地踢', cooldown: 9, duration: 0.61, damage: 52, reach: 3.6 }
  }
};
