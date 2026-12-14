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
export const TERRAIN_COST = [Infinity, Infinity, 1, 1.4, 1.8, 4.5, 1.2];

export enum Res {
  None = 0,
  Metal = 1,
  Uranium = 2,
  Oil = 3,
}

export type BuildingType = 'city' | 'mine' | 'bastion' | 'amd' | 'silo' | 'shelter' | 'battery' | 'oilwell' | 'port';

export interface BuildingDef {
  type: BuildingType;
  name: string;
  icon: string;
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

export const SILO_CAPACITY = 3;
export const SILO_COOLDOWN = 10 * TPS;
export function validSalvo(n: number): boolean {
  return Number.isInteger(n) && n >= 1 && n <= SILO_CAPACITY;
}

/** Valeurs de jeu en cases de carte et en ticks. */
export const samRadius = (level: number) => 24 + 6 * (level - 1);
export const samHeight = (level: number) => 18 + 7 * (level - 1);
export const samReload = (level: number) => (9 - level) * TPS;
/** Interceptions prêtes en même temps : une charge par niveau, rechargées une à une. */
export const samCharges = (level: number) => level;
export const SAM_FLIGHT = 6;

export const BUILDINGS: Record<BuildingType, BuildingDef> = {
  city: {
    type: 'city', name: 'Ville', icon: '🏙️', credits: 1500, metal: 40, escalation: 0.3, time: 8,
    key: 'Digit1', hotkey: '1', desc: '+2 500 de capacité et +12 crédits/s. Évolue jusqu’au niveau VI.',
  },
  mine: {
    type: 'mine', name: 'Mine', icon: '⛏️', credits: 800, metal: 0, escalation: 0.35, time: 6,
    key: 'Digit2', hotkey: '2', desc: 'Extrait métal / uranium des gisements proches (rayon 2).', radius: 2,
  },
  bastion: {
    type: 'bastion', name: 'Bastion', icon: '🏰', credits: 600, metal: 60, escalation: 0.25, time: 6,
    key: 'Digit5', hotkey: '5', desc: 'Conquête ×2.2 plus coûteuse pour l\'ennemi dans un rayon de 7.', radius: 7,
  },
  amd: {
    type: 'amd', name: 'Défense SAM', icon: '🛡️', credits: 2500, metal: 150, escalation: 0.4, time: 10,
    key: 'Digit7', hotkey: '7', desc: 'Intercepte un projectile par charge, avec 1 à 3 charges selon le niveau. Portée de 24 à 36 cases, plafond de 18 à 32.', radius: samRadius(1),
  },
  silo: {
    type: 'silo', name: 'Silo nucléaire', icon: '🚀', credits: 3500, metal: 200, escalation: 0.5, time: 15,
    key: 'Digit9', hotkey: '9', desc: `Jusqu’à ${SILO_CAPACITY} tirs immédiats, A ou H. Récupère un tir toutes les ${SILO_COOLDOWN / TPS} s. Détruit par une frappe proche.`,
  },
  shelter: {
    type: 'shelter', name: 'Abri antiatomique', icon: '🛖', credits: 2000, metal: 120, escalation: 0.4, time: 12,
    key: 'Digit8', hotkey: '8',
    desc: 'Protège la population (rayon 10) : le territoire couvert résiste aux bombes et perd 2× moins de troupes. +500 troupes max, atténue l\'hiver nucléaire.',
    radius: 10,
  },
  battery: {
    type: 'battery', name: 'Batterie côtière', icon: '🎯', credits: 1800, metal: 100, escalation: 0.3, time: 8,
    key: 'Digit6', hotkey: '6',
    desc: 'Protège 20 cases de littoral. Priorité aux débarquements, puis aux croiseurs. Chaque niveau ajoute 3 cases.',
    radius: 20,
  },
  oilwell: {
    type: 'oilwell', name: 'Puits de pétrole', icon: '🛢️', credits: 1200, metal: 60, escalation: 0.3, time: 8,
    key: 'Digit3', hotkey: '3',
    desc: 'À bâtir sur un gisement de pétrole (rayon 2). Rapporte des crédits en continu, même pendant l\'hiver nucléaire.',
    radius: 2,
  },
  port: {
    type: 'port', name: 'Port de commerce', icon: '⚓', credits: 1400, metal: 80, escalation: 0.5, time: 10,
    key: 'Digit4', hotkey: '4',
    desc: 'À bâtir au bord de la mer. Envoie des cargos vers les autres ports : chaque livraison paie selon la distance. Réduit la taxe du marché mondial.',
  },
};

export const BUILDING_TYPES: BuildingType[] = ['city', 'mine', 'oilwell', 'port', 'bastion', 'battery', 'amd', 'shelter', 'silo'];

export const ARCS = ['standard', 'haute', 'basse'] as const;
export type Arc = typeof ARCS[number];

// Hauteur de jeu relative au plateau. Indépendante du relief décoratif et du zoom.
const arcFactor = { basse: .48, standard: 1, haute: 1.65 };
export function arcHeight(distance: number, arc: Arc = 'standard', fraction: number): number {
  return Math.min(60, 5 + distance * .2) * arcFactor[arc] * 4 * fraction * (1 - fraction);
}
export type NukeType = 'tactical' | 'strategic';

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
  key: string;
  desc: string;
}

export const NUKES: Record<NukeType, NukeDef> = {
  tactical: {
    type: 'tactical', name: 'Bombe A', icon: '💣', credits: 5000, metal: 0, uranium: 25, radius: 13, speed: 38,
    radiation: 0.8, winter: 1, shock: 0.03, key: 'a',
    desc: 'Rase la zone et l\'irradie.',
  },
  strategic: {
    type: 'strategic', name: 'Bombe H', icon: '☢️', credits: 14000, metal: 50, uranium: 100, radius: 28, speed: 30,
    radiation: 1, winter: 4, shock: 0.1, key: 'z',
    desc: 'Dévastatrice, fort impact sur l\'hiver nucléaire.',
  },
};

export function nukeCost(type: NukeType, count: number) {
  const d = NUKES[type];
  return { credits: count * d.credits, metal: count * d.metal, uranium: count * d.uranium };
}

export const NUKE_TYPES: NukeType[] = ['tactical', 'strategic'];

// Paramètres divers
/** Durée (ticks) pendant laquelle la trappe du silo reste ouverte après un tir. */
export const SILO_HATCH_TICKS = 2 * TPS;
export const SHELTER_RADIUS = 10;
/** Un abri ne tombe que si l'explosion le frappe à moins de cette fraction du rayon. */
export const SHELTER_HARDNESS = 0.35;
export const BASTION_RADIUS = 7;
export const BATTERY_RANGE = 20;
export const batteryRange = (level: number) => BATTERY_RANGE + (level - 1) * 3;
export const batteryReload = (level: number) => 14 - 2 * (level - 1);
/** Distance maximale entre une batterie et l'eau. */
export const BATTERY_COAST_DIST = 3;
export const SPAWN_RADIUS = 3;
/** Taille minimale d'une masse terrestre pour y démarrer. */
export const SPAWN_MIN_LANDMASS = 220;

// Diplomatie
export const ALLIANCE_SECONDS = 300;
/** Durée de vie d'une demande d'alliance sans réponse. */
export const ALLIANCE_REQUEST_SECONDS = 30;
/** Une alliance se prolonge (nouvelle demande) dans cette dernière fenêtre. */
export const ALLIANCE_RENEW_SECONDS = 60;
/** Durée pendant laquelle celui qui rompt une alliance est marqué comme traître. */
export const TRAITOR_SECONDS = 120;
export const MAX_ALLIES = 2;
/** Aide entre alliés : part du stock envoyée à chaque fois, délai entre deux envois d'une nation, ressources concernées. */
export const AID_SHARE = 0.2;
export const AID_COOLDOWN_SECONDS = 60;
export const AID_KINDS = ['troops', 'credits', 'metal'] as const;
export type AidKind = (typeof AID_KINDS)[number];

// Débarquements
export const BOAT_SPEED = 4; // cases de trajet par seconde
export const MAX_BOATS = 5;
export const BOAT_MIN_TROOPS = 50;
/** Surcoût de la première tuile prise à la descente du bateau. */
export const LANDING_COST_MUL = 1.5;
export const SPAWN_SECONDS = 20;

// Pétrole
/** Crédits par seconde et par tuile de pétrole dans le rayon du puits. */
export const OIL_YIELD = 1.6;
export const OIL_RADIUS = 2;

// Commerce maritime
/** Distance maximale entre un port et la mer. */
export const PORT_COAST_DIST = 2;
/** Taille minimale (tuiles) d'une étendue d'eau pour accueillir un port : pas de port sur un lac. */
export const PORT_MIN_SEA = 400;
/** Délai entre deux cargos d'un même port. */
export const PORT_INTERVAL = 20 * TPS;
export const CARGO_SPEED = 4; // tuiles / seconde
/** Valeur d'une cargaison : base + par tuile parcourue (plafonnée). */
export const CARGO_BASE = 60;
export const CARGO_PER_TILE = 1.6;
export const CARGO_MAX_DIST = 400;
/** Nombre d'obus qu'un cargo encaisse avant de couler. */
export const CARGO_HP = 3;
/** Part de la cargaison touchée par le port d'arrivée quand il appartient à une autre nation. */
export const CARGO_DEST_SHARE = 0.35;
/** Multiplicateurs de la recette selon le port d'arrivée : le sien, celui d'un allié, celui d'un tiers. */
export const CARGO_OWN_MUL = 0.6;
export const CARGO_ALLY_MUL = 1.25;
/** Part de la cargaison saisie par la batterie qui coule un cargo. */
export const CARGO_LOOT = 0.5;

// Marché mondial
export type MarketRes = 'metal' | 'uranium';
export const MARKET_RES: MarketRes[] = ['metal', 'uranium'];
export const MARKET: Record<MarketRes, { name: string; base: number; impact: number; lot: number }> = {
  /** base : prix moyen en crédits ; impact : variation relative du prix par unité échangée ; lot : quantité par clic. */
  metal: { name: 'Métal', base: 5, impact: 0.0004, lot: 50 },
  uranium: { name: 'Uranium', base: 70, impact: 0.004, lot: 5 },
};
/** Taxe du marché : sans port, puis avec au moins un port en service. */
export const MARKET_FEE = 0.25;
export const MARKET_FEE_PORT = 0.1;
export const MARKET_MAX_QTY = 1000;
/** Un point d'historique toutes les 5 s, 48 points gardés (4 min). */
export const MARKET_HISTORY = 48;
/** Part des réserves d'une nation éliminée qui revient à son vainqueur. */
export const ELIMINATION_LOOT = 0.5;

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
  'Hégémonie Polaire', 'Commune d\'Uranie', 'Sultanat Noir', 'Ordre du Rempart',
];

export type Difficulty = 'easy' | 'normal' | 'hard';

export type MapType = 'continents' | 'mixed' | 'archipelago';

export type MapSize = 'small' | 'medium' | 'large' | 'huge' | 'atlas';
export const MAP_SIZE_KEYS: MapSize[] = ['small', 'medium', 'large', 'huge', 'atlas'];
export const MAP_SIZES: Record<MapSize, { w: number; h: number; name: string; desc: string }> = {
  small: { w: 320, h: 200, name: 'Petite', desc: 'Partie rapide, frontières tout de suite.' },
  medium: { w: 480, h: 300, name: 'Moyenne', desc: 'L\'équilibre : de la place pour bâtir.' },
  large: { w: 640, h: 400, name: 'Grande', desc: 'Longue campagne, routes maritimes lointaines.' },
  atlas: { w: 1280, h: 800, name: 'Atlas', desc: '1 024 000 cases. Grande campagne, ordinateur conseillé.' },
  huge: { w: 800, h: 500, name: 'Immense', desc: 'Un monde entier. Prévoyez du temps.' },
};

export const MAP_TYPES: { type: MapType; name: string; icon: string; desc: string }[] = [
  { type: 'continents', name: 'Continents', icon: '🌍', desc: 'Quelques grandes masses de terre : la guerre se joue aux frontières.' },
  { type: 'mixed', name: 'Continent et îles', icon: '🗺️', desc: 'Un continent central entouré d\'îles à coloniser par la mer.' },
  { type: 'archipelago', name: 'Archipel', icon: '🏝️', desc: 'Des dizaines d\'îles : tout passe par les débarquements.' },
];
