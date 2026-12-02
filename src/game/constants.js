export const ARENA_RADIUS = 24;
export const WALL_HEIGHT = 7.5;
export const WALL_BOUNCE_THRESHOLD = 9.5;
export const WALL_BOUNCE_RESTITUTION = 0.78;
export const WALL_BOUNCE_DAMAGE = 9;
export const GRAVITY = -32;

export const ELEMENTS = {
  fire: {
    id: 'fire',
    label: 'API',
    fighterName: 'IGNIS',
    role: 'Burst DPS / Aggressor',
    color: '#ff5722',
    accent: '#ffbe0b',
    maxHp: 95,
    maxChi: 100,
    maxGuard: 85,
    moveSpeed: 11.4,
    dashSpeed: 28,
    jumpForce: 13.5,
    attackDamage: 10,
    blastDamage: 14,
    evadeCooldown: 7.0,
    maxEvades: 3,
    summary: 'Damage tinggi & cepat. HP lebih tipis.'
  },
  water: {
    id: 'water',
    label: 'AIR',
    fighterName: 'AQUA',
    role: 'Control / Sustain',
    color: '#06b6d4',
    accent: '#7dd3fc',
    maxHp: 110,
    maxChi: 115,
    maxGuard: 100,
    moveSpeed: 10.6,
    dashSpeed: 25,
    jumpForce: 13.2,
    attackDamage: 8.5,
    blastDamage: 12,
    evadeCooldown: 6.2,
    maxEvades: 3,
    summary: 'Chi melimpah & kontrol stabil.'
  },
  earth: {
    id: 'earth',
    label: 'TANAH',
    fighterName: 'TERRA',
    role: 'Tank / Juggernaut',
    color: '#84cc16',
    accent: '#d97706',
    maxHp: 135,
    maxChi: 95,
    maxGuard: 135,
    moveSpeed: 9.2,
    dashSpeed: 22,
    jumpForce: 12.0,
    attackDamage: 11.5,
    blastDamage: 15,
    evadeCooldown: 8.0,
    maxEvades: 2,
    summary: 'HP & Guard paling tebal, pukulan berat.'
  },
  wind: {
    id: 'wind',
    label: 'UDARA',
    fighterName: 'ZEPHYR',
    role: 'Speedster / Aerial',
    color: '#38bdf8',
    accent: '#e0f2fe',
    maxHp: 92,
    maxChi: 105,
    maxGuard: 85,
    moveSpeed: 12.8,
    dashSpeed: 31,
    jumpForce: 15.0,
    attackDamage: 7.5,
    blastDamage: 10,
    evadeCooldown: 4.8,
    maxEvades: 4,
    summary: 'Tercepat, lompatan tinggi & 4 Evade.'
  }
};

export const ELEMENT_ORDER = ['fire', 'water', 'earth', 'wind'];
