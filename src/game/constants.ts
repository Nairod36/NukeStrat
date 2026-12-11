export const TPS = 10; // ticks de simulation par seconde
export const TICK_MS = 1000 / TPS;

export enum Terrain {
  DeepWater = 0,
  Water = 1,
  Plains = 2,
  Forest = 3,
  Hills = 4,
  Mountains = 5,
  Desert = 6,
}

export const TERRAIN_NAMES = ['Océan', 'Eaux côtières', 'Plaine', 'Forêt', 'Collines', 'Montagnes', 'Désert'];
/** Coût de conquête relatif par type de terrain. */
export const TERRAIN_COST = [Infinity, Infinity, 1, 1.4, 1.8, 2.6, 1.2];

export enum Res {
  None = 0,
  Metal = 1,
  Uranium = 2,
}

export type Layer = 'surface' | 'underground';
export type BuildingType = 'city' | 'mine' | 'bastion' | 'amd' | 'silo' | 'bunker' | 'deepmine' | 'usilo';

export interface BuildingDef {
  type: BuildingType;
  name: string;
  icon: string;
  layer: Layer;
  credits: number;
  metal: number;
  /** Augmentation du coût par exemplaire déjà possédé. */
  escalation: number;
  /** Temps de construction (secondes). */
  time: number;
  key: string; // code clavier (Digit1…)
  hotkey: string; // libellé affiché
  desc: string;
  /** Rayon d'effet affiché en aperçu (tuiles). */
  radius?: number;
}

export const BUILDINGS: Record<BuildingType, BuildingDef> = {
  city: {
    type: 'city', name: 'Ville', icon: '🏙️', layer: 'surface', credits: 1500, metal: 40, escalation: 0.6, time: 8,
    key: 'Digit1', hotkey: '1', desc: '+2500 troupes max, +12 crédits/s. Cible prioritaire des bombes.',
  },
  mine: {
    type: 'mine', name: 'Mine', icon: '⛏️', layer: 'surface', credits: 800, metal: 0, escalation: 0.35, time: 6,
    key: 'Digit2', hotkey: '2', desc: 'Extrait métal / uranium des gisements de surface (rayon 2).', radius: 2,
  },
  bastion: {
    type: 'bastion', name: 'Bastion', icon: '🏰', layer: 'surface', credits: 600, metal: 60, escalation: 0.25, time: 6,
    key: 'Digit3', hotkey: '3', desc: 'Conquête ×2.2 plus coûteuse pour l\'ennemi dans un rayon de 7.', radius: 7,
  },
  amd: {
    type: 'amd', name: 'Défense antimissile', icon: '🛡️', layer: 'surface', credits: 2500, metal: 150, escalation: 0.4, time: 10,
    key: 'Digit4', hotkey: '4', desc: 'Tente d\'intercepter les missiles ennemis passant à portée (rayon 24). Recharge 8 s.', radius: 24,
  },
  silo: {
    type: 'silo', name: 'Silo de surface', icon: '🚀', layer: 'surface', credits: 3500, metal: 200, escalation: 0.5, time: 15,
    key: 'Digit5', hotkey: '5', desc: 'Permet de lancer des bombes. Vulnérable aux frappes.',
  },
  bunker: {
    type: 'bunker', name: 'Bunker', icon: '🛖', layer: 'underground', credits: 2000, metal: 120, escalation: 0.4, time: 12,
    key: 'Digit6', hotkey: '6',
    desc: 'Abrite la population (rayon 10) : le territoire résiste aux bombes. Réduit pertes et hiver nucléaire. Point de départ des tunnels.',
    radius: 10,
  },
  deepmine: {
    type: 'deepmine', name: 'Mine profonde', icon: '⚒️', layer: 'underground', credits: 2200, metal: 80, escalation: 0.35, time: 10,
    key: 'Digit7', hotkey: '7', desc: 'Exploite les filons profonds (rayon 3). Insensible aux bombes classiques.', radius: 3,
  },
  usilo: {
    type: 'usilo', name: 'Silo enterré', icon: '⚛️', layer: 'underground', credits: 7000, metal: 450, escalation: 0.5, time: 25,
    key: 'Digit8', hotkey: '8', desc: 'Silo durci : seule une bombe anti-bunker peut le détruire.',
  },
};

export const SURFACE_BUILDINGS: BuildingType[] = ['city', 'mine', 'bastion', 'amd', 'silo'];
export const UNDERGROUND_BUILDINGS: BuildingType[] = ['bunker', 'deepmine', 'usilo'];

export type NukeType = 'tactical' | 'strategic' | 'buster';

export interface NukeDef {
  type: NukeType;
  name: string;
  icon: string;
  credits: number;
  metal: number;
  uranium: number;
  radius: number;
  speed: number; // tuiles / seconde
  radiation: number; // intensité au centre
  winter: number; // contribution à l'hiver nucléaire
  shock: number; // part des troupes tuées en plus (avant abris)
  intercept: number; // probabilité d'interception par une défense
  buster: boolean;
  key: string;
  desc: string;
}

export const NUKES: Record<NukeType, NukeDef> = {
  tactical: {
    type: 'tactical', name: 'Bombe A', icon: '💣', credits: 5000, metal: 0, uranium: 25, radius: 9, speed: 30,
    radiation: 0.8, winter: 1, shock: 0.03, intercept: 0.45, buster: false, key: 'a',
    desc: 'Rayon 9. Rase la surface et irradie la zone.',
  },
  strategic: {
    type: 'strategic', name: 'Bombe H', icon: '☢️', credits: 14000, metal: 50, uranium: 100, radius: 20, speed: 22,
    radiation: 1, winter: 4, shock: 0.1, intercept: 0.3, buster: false, key: 'z',
    desc: 'Rayon 20. Dévastatrice, fort impact sur l\'hiver nucléaire.',
  },
  buster: {
    type: 'buster', name: 'Anti-bunker', icon: '🎯', credits: 6000, metal: 150, uranium: 40, radius: 5, speed: 34,
    radiation: 0.5, winter: 0.5, shock: 0.02, intercept: 0.4, buster: true, key: 'e',
    desc: 'Rayon 5. Pénètre le sol : détruit bunkers, mines profondes et silos enterrés.',
  },
};

export const NUKE_TYPES: NukeType[] = ['tactical', 'strategic', 'buster'];

// Paramètres divers
export const SILO_COOLDOWN = 10 * TPS;
export const AMD_RELOAD = 8 * TPS;
export const AMD_RANGE = 24;
export const BUNKER_SHELTER_RADIUS = 10;
export const BUNKER_DETECT_RADIUS = 14;
export const BASTION_RADIUS = 7;
export const BUNKER_DEFENSE_RADIUS = 6;
export const TUNNEL_MAX = 80;
export const TUNNEL_SPEED = 3; // tuiles / seconde
export const TUNNEL_COST_CREDITS = 25; // par tuile
export const TUNNEL_COST_METAL = 4; // par tuile
export const MAX_TUNNELS = 3;
export const SPAWN_RADIUS = 3;
export const SPAWN_SECONDS = 20;
export const VICTORY_SHARE = 0.6;

export const PLAYER_COLORS: [number, number, number][] = [
  [63, 167, 255], // joueur humain
  [230, 70, 70],
  [250, 190, 40],
  [170, 90, 230],
  [60, 200, 140],
  [240, 120, 200],
  [255, 140, 50],
  [120, 220, 230],
  [180, 230, 70],
  [150, 110, 80],
  [210, 210, 210],
  [90, 110, 230],
  [230, 100, 120],
  [110, 170, 90],
  [200, 160, 255],
  [255, 220, 140],
];

export const BOT_NAMES = [
  'Union Boréale', 'Empire du Sel', 'Ligue d\'Acier', 'Front Austral', 'Concorde Rouge', 'Pacte Cobalt',
  'République Ocre', 'Dominion Vert', 'Khanat Gris', 'Fédération Azur', 'Confrérie du Silo', 'Directoire Ambre',
  'Hégémonie Polaire', 'Commune d\'Uranie', 'Sultanat Noir', 'Ordre du Bunker',
];

export type Difficulty = 'easy' | 'normal' | 'hard';
