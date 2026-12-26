//  This file is part of Mars 1 - a Mars colony strategy game
//
//    Mars 1 is free software: you can redistribute it and/or modify
//    it under the terms of the GNU General Public License as published by
//    the Free Software Foundation, either version 3 of the License, or
//    (at your option) any later version.
//
//    Mars 1 is distributed in the hope that it will be useful,
//    but WITHOUT ANY WARRANTY; without even the implied warranty of
//    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
//    GNU General Public License for more details.
//
//    You should have received a copy of the GNU General Public License
//    along with Mars 1.  If not, see <https://www.gnu.org/licenses/>.
//
//  Copyright (C) 2026 Toshi Isogai

export type Stock = 'water' | 'oxygen' | 'food' | 'metals' | 'mech' | 'elec';
export const STOCKS: Stock[] = ['water', 'oxygen', 'food', 'metals', 'mech', 'elec'];
export type Amounts = Partial<Record<Stock, number>>;
export type Terrain = 'plain' | 'rough' | 'ice' | 'ore' | 'tube' | 'crater' | 'mountain';

export const TERRAIN_NAME: Record<Terrain, string> = {
  plain: 'Plain', rough: 'Boulder field', ice: 'Buried ice', ore: 'Metal ore',
  tube: 'Lava tube', crater: 'Crater', mountain: 'Mountain',
};
export const TERRAIN_NOTE: Record<Terrain, string> = {
  plain: 'Flat and easy to build on.',
  rough: 'Buildable, but clearing it takes half as much work again.',
  ice: 'An ice mine needs at least one of these under it. More is better.',
  ore: 'An ore mine needs at least one of these under it. More is better.',
  tube: 'A cave roof keeps out radiation and dust. A lava tube habitat needs at least one of these.',
  crater: 'Too steep to build on.', mountain: 'Too steep to build on.',
};

export interface BuildingDef {
  name: string; desc: string; group: 'Life support' | 'Power' | 'Industry' | 'People' | 'Leisure';
  metals: number; mech: number; elec: number; work: number;
  power?: number;           // made (+) or used (-) each month
  solar?: boolean;          // power follows sunlight and dust
  wind?: boolean;           // power rises in a dust storm
  workers?: number;
  uses?: Amounts; makes?: Amounts;
  housing?: number; battery?: number; storage?: number;
  robots?: number;          // made each month
  science?: number; morale?: number; health?: number; pad?: number;
  terrain?: Terrain; tech?: TechId;
  indoor?: boolean;         // stands inside an air dome
  sheltered?: boolean;
  priority: number;         // low number = staffed and powered first
}
export type BuildingId = 'hub' | 'dome' | 'ice' | 'electro' | 'green' | 'solar' | 'wind' | 'battery' | 'reactor' | 'mine'
  | 'shop' | 'fab' | 'robofab' | 'depot' | 'lab' | 'habitat' | 'tube' | 'med' | 'park' | 'cafe' | 'pool' | 'gym' | 'cinema' | 'pad' | 'road';

export const BUILDINGS: Record<BuildingId, BuildingDef> = {
  hub: { name: 'Lander', desc: 'Your first home, with a small reactor, stores and construction robots.', group: 'People',
    metals: 0, mech: 0, elec: 0, work: 0, power: 16, housing: 6, battery: 15, storage: 100, priority: 0 },
  electro: { name: 'Oxygen plant', desc: 'Splits water into oxygen. Slows down when the tanks are full.', group: 'Life support',
    metals: 12, mech: 2, elec: 2, work: 8, power: -5, uses: { water: 6 }, makes: { oxygen: 11 }, priority: 1 },
  ice: { name: 'Ice mine', desc: 'Melts buried ice into water. The more of its tiles have ice, the more it makes.', group: 'Life support',
    metals: 12, mech: 2, elec: 1, work: 8, power: -4, workers: 1, makes: { water: 12 }, terrain: 'ice', priority: 2 },
  green: { name: 'Greenhouse', desc: 'Grows a crop of your choice from water and light.', group: 'Life support',
    metals: 14, mech: 1, elec: 1, work: 10, power: -5, workers: 1, uses: { water: 3 }, makes: { food: 7, oxygen: 2 }, priority: 3 },
  solar: { name: 'Solar array', desc: 'Cheap power, but weak in a dust storm and when Mars is far from the Sun.', group: 'Power',
    metals: 10, mech: 0, elec: 2, work: 5, power: 10, solar: true, priority: 0 },
  wind: { name: 'Wind turbine', desc: 'A big, light rotor for thin air. Weak on most days, but it makes the most in a dust storm.', group: 'Power',
    metals: 12, mech: 3, elec: 1, work: 6, power: 5, wind: true, priority: 0 },
  battery: { name: 'Fuel cells', desc: 'Store spare power for storms.', group: 'Power',
    metals: 10, mech: 0, elec: 3, work: 5, battery: 50, priority: 0 },
  reactor: { name: 'Fission reactor', desc: 'Steady power in any weather.', group: 'Power',
    metals: 30, mech: 8, elec: 8, work: 18, power: 42, tech: 'fission', priority: 0 },
  mine: { name: 'Ore mine', desc: 'Digs and smelts metals for building. The more of its tiles have ore, the more it makes.', group: 'Industry',
    metals: 10, mech: 2, elec: 1, work: 8, power: -4, workers: 1, makes: { metals: 6 }, terrain: 'ore', priority: 6 },
  shop: { name: 'Machine shop', desc: 'Makes mechanical parts from metals: pumps, bearings, seals.', group: 'Industry',
    metals: 24, mech: 6, elec: 2, work: 16, power: -5, workers: 2, uses: { metals: 5 }, makes: { mech: 2.5 }, tech: 'machining', priority: 7 },
  fab: { name: 'Electronics shop', desc: 'Makes electrical parts from metals: wiring, chips, solar cells.', group: 'Industry', indoor: true,
    metals: 18, mech: 3, elec: 7, work: 16, power: -7, workers: 2, uses: { metals: 3 }, makes: { elec: 2.5 }, tech: 'electronics', priority: 7 },
  robofab: { name: 'Robot factory', desc: 'Builds construction robots, slowly and with great care.', group: 'Industry',
    metals: 36, mech: 10, elec: 10, work: 26, power: -8, workers: 2, uses: { metals: 4, mech: 0.5, elec: 0.5 }, robots: 0.25, tech: 'robofab', priority: 8 },
  road: { name: 'Road', desc: 'Packed ground that robots and people cross in half the time. It needs no materials. Click where it starts, then where it ends.', group: 'Industry',
    metals: 0, mech: 0, elec: 0, work: 0.3, priority: 9 },
  depot: { name: 'Depot', desc: 'Adds room for every kind of store. Robots fetch materials from the nearest one, so put it where you build.', group: 'Industry',
    metals: 12, mech: 0, elec: 0, work: 6, storage: 100, priority: 9 },
  pad: { name: 'Landing pad', desc: 'Ships land safely, and unload a fifth more cargo.', group: 'Industry',
    metals: 22, mech: 0, elec: 1, work: 12, pad: 1, priority: 9 },
  dome: { name: 'Air dome', desc: 'A great bubble of air with a square in the middle and plots around it. Homes, clinics, laboratories and gardens stand inside.', group: 'People',
    metals: 26, mech: 3, elec: 2, work: 16, power: -4, morale: 6, priority: 1 },
  habitat: { name: 'Habitat', desc: 'Homes. The taller the house, the more people for its ground.', group: 'People', indoor: true,
    metals: 14, mech: 1, elec: 1, work: 8, power: -1, housing: 8, priority: 4 },
  tube: { name: 'Lava tube habitat', desc: 'Homes safe from solar flares and storms.', group: 'People',
    metals: 16, mech: 2, elec: 1, work: 14, power: -2, housing: 14, morale: 2, terrain: 'tube', tech: 'tubes', sheltered: true, priority: 4 },
  lab: { name: 'Laboratory', desc: 'Its scientists unlock new technology.', group: 'People', indoor: true,
    metals: 12, mech: 1, elec: 4, work: 10, power: -3, workers: 1, science: 3, priority: 8 },
  med: { name: 'Clinic', desc: 'Keeps people healthy and makes births possible.', group: 'People', indoor: true,
    metals: 12, mech: 2, elec: 3, work: 10, power: -2, workers: 1, health: 3, priority: 5 },
  park: { name: 'Garden', desc: 'Trees, grass and a place to meet.', group: 'Leisure', indoor: true,
    metals: 12, mech: 1, elec: 1, work: 12, power: -3, uses: { water: 1 }, morale: 9, priority: 8 },
  cafe: { name: 'Restaurant', desc: 'A real cook and a table for two. The more crops you grow, the better the menu.', group: 'Leisure', indoor: true,
    metals: 14, mech: 1, elec: 1, work: 12, power: -2, workers: 1, uses: { food: 1.5 }, morale: 14, priority: 9 },
  pool: { name: 'Swimming pool', desc: 'In a third of the weight, every dive is a high dive.', group: 'Leisure', indoor: true,
    metals: 18, mech: 3, elec: 1, work: 14, power: -4, uses: { water: 2 }, morale: 14, health: 1, tech: 'closedair', priority: 9 },
  gym: { name: 'Sports hall', desc: 'Basketball with a hoop four metres up. Keeps people healthy, too.', group: 'Leisure', indoor: true,
    metals: 18, mech: 1, elec: 1, work: 14, power: -2, morale: 11, health: 2, tech: 'medicine', priority: 9 },
  cinema: { name: '3D cinema', desc: 'Forests, seas and cities, close enough to touch.', group: 'Leisure', indoor: true,
    metals: 16, mech: 1, elec: 6, work: 14, power: -6, morale: 20, tech: 'electronics', priority: 9 },
};
export const BUILD_ORDER: BuildingId[] = ['dome', 'ice', 'electro', 'green', 'solar', 'wind', 'battery', 'reactor',
  'mine', 'shop', 'fab', 'robofab', 'depot', 'pad', 'road', 'habitat', 'tube', 'lab', 'med', 'park', 'cafe', 'pool', 'gym', 'cinema'];

/** What a greenhouse can grow, each month at medium size. */
export type CropId = 'potato' | 'wheat' | 'soy' | 'salad' | 'mushroom';
export interface CropDef { name: string; note: string; power: number; uses: Amounts; makes: Amounts; health?: number; morale?: number }
export const CROPS: Record<CropId, CropDef> = {
  potato: { name: 'Potatoes', note: 'Reliable and filling.', power: -5, uses: { water: 3 }, makes: { food: 7, oxygen: 2 } },
  wheat: { name: 'Dwarf wheat', note: 'The most food, but it needs a lot of light and water.', power: -7, uses: { water: 4.5 }, makes: { food: 8.5, oxygen: 2 } },
  soy: { name: 'Soybeans', note: 'Protein that keeps people healthy.', power: -5, uses: { water: 3 }, makes: { food: 6, oxygen: 2 }, health: 1.5 },
  salad: { name: 'Salad and tomatoes', note: 'Fresh food lifts spirits, and the leaves make air.', power: -5, uses: { water: 3 }, makes: { food: 5, oxygen: 4 }, morale: 2 },
  mushroom: { name: 'Mushrooms', note: 'Grow in the dark on little water. They make no air.', power: -2, uses: { water: 1.5 }, makes: { food: 5.5 } },
};
export const CROP_ORDER = Object.keys(CROPS) as CropId[];
/** Months from sowing a new crop to its first harvest. */
export const SOW = 2;
/** Morale by the number of different crops on the table. */
export const VARIETY = [0, -5, 0, 4, 6, 8];

/** How well a restaurant does by the number of different crops, and morale by the number of different kinds of leisure. */
export const MENU = [0.6, 0.7, 1, 1.2, 1.35, 1.5], FUN = [0, 0, 3, 6, 8, 10];

/** Oxygen a dome loses each month when it is broken or has no power, times its size. */
export const LEAK = 6;
/** Goods that lie outside the mine or workshop that makes them until robots bring them in. Water, air and food go by pipe and passage. */
export const HAULED: Stock[] = ['metals', 'mech', 'elec'];
/** Sizes of buildings: this is a building's `level`. Only domes have level 0, and names of their own: see `sizeWord`. A few facilities come in one size only, which counts as medium. */
export const SIZE = ['Tiny', 'Small', 'Medium', 'Large', 'Huge'], DOME_SIZE = ['Small', 'Medium', 'Large', 'Extra large', 'Huge'];
export const sizeWord = (t: BuildingId, size: number) => (t === 'dome' ? DOME_SIZE : SIZE)[size];
/** How many tiles each size covers; 0 where there is no such size. Domes are in DOMES. */
export const TILES: Record<BuildingId, number[]> = {
  hub: [0, 0, 7], pad: [0, 0, 7], road: [0, 0, 1], dome: [1, 1, 1, 1, 1],
  ice: [0, 2, 3, 7, 10], mine: [0, 2, 3, 7, 10], electro: [0, 1, 2, 4, 7], green: [0, 2, 4, 7, 10],
  solar: [0, 2, 4, 7, 10], wind: [0, 1, 2, 3], battery: [0, 1, 2, 3], reactor: [0, 3, 5, 7, 10],
  shop: [0, 2, 4, 7], fab: [0, 2, 4, 7], robofab: [0, 2, 4, 7], depot: [0, 2, 3, 5, 7],
  habitat: [0, 2, 3, 5, 7], tube: [0, 2, 4, 7], lab: [0, 2, 3, 5, 7], med: [0, 2, 3, 5], park: [0, 1, 2, 4, 7],
  cafe: [0, 1, 2, 4], pool: [0, 2, 3, 5], gym: [0, 2, 3, 5], cinema: [0, 2, 3, 5],
};
export const sizesOf = (t: BuildingId) => [0, 1, 2, 3, 4].filter(n => TILES[t][n]);
/** The size meant where none is given: small, or the only one there is. */
export const usual = (t: BuildingId) => (TILES[t][1] ? 1 : 2);
/** Air domes by size: round, reaching this many steps in a straight line. One tile in the middle is the square. */
export const DOMES = [{ reach: 1, metals: 14, mech: 2, elec: 1, work: 9 }, { reach: 2, metals: 26, mech: 3, elec: 2, work: 16 }, { reach: 3.61, metals: 58, mech: 6, elec: 5, work: 32 },
  { reach: 5.3, metals: 95, mech: 11, elec: 9, work: 52 }, { reach: 7, metals: 150, mech: 17, elec: 14, work: 80 }] as const;
/** Radius of a dome's wall, in steps between tiles. */
export const domeWall = (size: number) => DOMES[size].reach + 0.66;
/** Crops in the open air of a dome do better than under their own glass. */
export const FIELD = 1.15;
// By size. Small ones are cheap, but need a whole crew for half the work.
export const SIZE_OUT = [0, 0.5, 1, 2.1, 3.6];
export const SIZE_POWER = [0.25, 0.5, 1, 1.9, 3];
export const SIZE_CREW = [0, 0.5, 1, 2, 3];
export const SIZE_COST = [0, 0.55, 1, 1.9, 3];

export type TechId = 'recycling' | 'crops' | 'closedair' | 'biglife' | 'farms' | 'biosphere'
  | 'dustoff' | 'grid' | 'fission' | 'super' | 'fusion'
  | 'machining' | 'electronics' | 'heavy' | 'upkeep' | 'drilling' | 'autofab' | 'robofab'
  | 'domes' | 'tubes' | 'highrise' | 'robots' | 'domes2' | 'modular' | 'domes3'
  | 'methods' | 'medicine' | 'training' | 'fuel' | 'ai' | 'gravity';
export type Field = 'life' | 'power' | 'industry' | 'building' | 'science';
export const FIELDS: Record<Field, string> = { life: 'Life support', power: 'Power', industry: 'Industry', building: 'Construction', science: 'Science' };
export const FIELD_ORDER = Object.keys(FIELDS) as Field[];
/** `tier` 1 to 4 is its column in the tree, `row` 0 or 1 its line within the field. It needs all of `needs`, from lower tiers of any field. */
export interface TechDef { name: string; desc: string; cost: number; field: Field; tier: number; row: number; needs?: TechId[] }
export const TECHS: Record<TechId, TechDef> = {
  recycling: { name: 'Water recycling', desc: 'People use 30% less water.', cost: 25, field: 'life', tier: 1, row: 0 },
  crops: { name: 'Martian crops', desc: 'Greenhouses grow 35% more food.', cost: 35, field: 'life', tier: 1, row: 1 },
  closedair: { name: 'Closed-loop air', desc: 'People use 30% less oxygen. Unlocks the swimming pool.', cost: 70, field: 'life', tier: 2, row: 0, needs: ['recycling'] },
  biglife: { name: 'Industrial life support', desc: 'Unlocks large ice mines, oxygen plants and greenhouses.', cost: 60, field: 'life', tier: 2, row: 1, needs: ['recycling', 'crops'] },
  farms: { name: 'Stacked farming', desc: 'Greenhouses grow another 25% more food.', cost: 110, field: 'life', tier: 3, row: 1, needs: ['biglife', 'grid'] },
  biosphere: { name: 'Living biosphere', desc: 'People use another 20% less water and oxygen, and life among the plants lifts morale.', cost: 190, field: 'life', tier: 4, row: 0, needs: ['closedair', 'farms', 'domes2'] },

  dustoff: { name: 'Dust-shedding panels', desc: 'Solar arrays make 20% more power and lose less in storms.', cost: 40, field: 'power', tier: 1, row: 0 },
  grid: { name: 'Power grid', desc: 'Unlocks large solar arrays, wind turbines and fuel cells.', cost: 55, field: 'power', tier: 2, row: 0, needs: ['dustoff'] },
  fission: { name: 'Compact fission', desc: 'Unlocks the fission reactor.', cost: 80, field: 'power', tier: 2, row: 1, needs: ['dustoff', 'machining'] },
  super: { name: 'Cold superconductors', desc: 'Fuel cells hold twice as much. Unlocks large reactors.', cost: 110, field: 'power', tier: 3, row: 0, needs: ['grid', 'electronics'] },
  fusion: { name: 'Fusion', desc: 'Reactors make 60% more power.', cost: 210, field: 'power', tier: 4, row: 1, needs: ['super', 'fission'] },

  machining: { name: 'Machining', desc: 'Unlocks the machine shop, which makes mechanical parts.', cost: 45, field: 'industry', tier: 1, row: 0 },
  electronics: { name: 'Electronics', desc: 'Unlocks the electronics shop, which makes electrical parts, and the 3D cinema.', cost: 45, field: 'industry', tier: 2, row: 0, needs: ['machining'] },
  heavy: { name: 'Heavy industry', desc: 'Unlocks large ore mines, machine shops, electronics shops and depots.', cost: 60, field: 'industry', tier: 2, row: 1, needs: ['machining'] },
  upkeep: { name: 'Predictive upkeep', desc: 'Half as many breakdowns.', cost: 75, field: 'industry', tier: 3, row: 0, needs: ['electronics'] },
  drilling: { name: 'Deep drilling', desc: 'Ice and ore mines produce 40% more.', cost: 85, field: 'industry', tier: 3, row: 1, needs: ['heavy'] },
  autofab: { name: 'Automated factories', desc: 'Machine and electronics shops make 50% more from the same metals.', cost: 170, field: 'industry', tier: 4, row: 0, needs: ['upkeep', 'robots'] },
  robofab: { name: 'Robots building robots', desc: 'Unlocks the robot factory.', cost: 120, field: 'industry', tier: 4, row: 1, needs: ['heavy', 'electronics', 'robots'] },

  domes: { name: 'Dome building', desc: 'Unlocks large air domes, with three times the room of a medium one.', cost: 30, field: 'building', tier: 1, row: 0 },
  tubes: { name: 'Cave engineering', desc: 'Unlocks lava tube habitats.', cost: 50, field: 'building', tier: 1, row: 1 },
  highrise: { name: 'Tall buildings', desc: 'Unlocks large habitats, lava tube habitats, laboratories, clinics and everything for leisure.', cost: 60, field: 'building', tier: 2, row: 0, needs: ['domes'] },
  robots: { name: 'Smart robots', desc: 'Robots that think ahead: everyone can supervise two more of them.', cost: 55, field: 'building', tier: 2, row: 1, needs: ['machining'] },
  domes2: { name: 'Great domes', desc: 'Unlocks extra large air domes.', cost: 95, field: 'building', tier: 3, row: 0, needs: ['highrise', 'heavy'] },
  modular: { name: 'Modular expansion', desc: 'Unlocks huge facilities, wherever you already know how to build large ones.', cost: 110, field: 'building', tier: 3, row: 1, needs: ['robots', 'heavy'] },
  domes3: { name: 'City domes', desc: 'Unlocks huge air domes: a whole town under one roof.', cost: 190, field: 'building', tier: 4, row: 0, needs: ['domes2', 'modular'] },

  methods: { name: 'Field science', desc: 'Laboratories do 25% more research.', cost: 30, field: 'science', tier: 1, row: 0 },
  training: { name: 'Simulators', desc: 'People learn their trade twice as fast.', cost: 55, field: 'science', tier: 2, row: 0, needs: ['methods'] },
  medicine: { name: 'Low-gravity medicine', desc: 'Better health and twice as many births. Unlocks the sports hall.', cost: 85, field: 'science', tier: 2, row: 1, needs: ['methods', 'crops'] },
  ai: { name: 'Colony computer', desc: 'It plans the day: everyone gets 8% more done.', cost: 120, field: 'science', tier: 3, row: 0, needs: ['training', 'electronics'] },
  fuel: { name: 'Fuel from thin air', desc: 'Ships refuel on Mars. Every launch costs a third less.', cost: 110, field: 'science', tier: 3, row: 1, needs: ['closedair', 'fission'] },
  gravity: { name: 'Spin beds', desc: 'Sleeping under full Earth weight keeps people healthier, with half again as many births.', cost: 180, field: 'science', tier: 4, row: 1, needs: ['medicine', 'ai'] },
};
export const TECH_ORDER = Object.keys(TECHS) as TechId[];
/** What large ones of each kind need. Huge ones need `modular` as well. */
const LARGE: Partial<Record<BuildingId, TechId>> = { ice: 'biglife', electro: 'biglife', green: 'biglife', solar: 'grid', wind: 'grid', battery: 'grid', reactor: 'super',
  mine: 'heavy', shop: 'heavy', fab: 'heavy', robofab: 'heavy', depot: 'heavy', habitat: 'highrise', tube: 'highrise', lab: 'highrise', med: 'highrise', park: 'highrise', cafe: 'highrise', pool: 'highrise', gym: 'highrise', cinema: 'highrise' };
/** All it takes to build one of this size. */
export function techsFor(type: BuildingId, size: number): TechId[] {
  if (type === 'dome') return size > 3 ? ['domes3'] : size > 2 ? ['domes2'] : size > 1 ? ['domes'] : [];
  const list: TechId[] = [], own = BUILDINGS[type].tech, large = LARGE[type];
  if (own) list.push(own); if (size > 2 && large) list.push(large); if (size > 3) list.push('modular');
  return list;
}

/** What a ship can carry. Mass in tonnes, price in millions. */
export type CargoId = 'crew' | 'robot' | Stock;
export const CARGO: Record<CargoId, { name: string; lot: number; mass: number; price: number }> = {
  crew: { name: 'Colonists', lot: 1, mass: 2, price: 3 },
  robot: { name: 'Robots', lot: 1, mass: 3, price: 12 },
  mech: { name: 'Mechanical parts', lot: 5, mass: 2, price: 7 },
  elec: { name: 'Electrical parts', lot: 5, mass: 1, price: 9 },
  metals: { name: 'Metals', lot: 10, mass: 4, price: 4 },
  food: { name: 'Food', lot: 10, mass: 3, price: 3 },
  water: { name: 'Water', lot: 10, mass: 4, price: 2 },
  oxygen: { name: 'Oxygen', lot: 10, mass: 4, price: 2 },
};
export const CARGO_ORDER: CargoId[] = ['crew', 'robot', 'mech', 'elec', 'metals', 'food', 'water', 'oxygen'];
export const SHIP_PRICE = 50;

/** What people are trained for. `at` lists the buildings where it counts. */
export type SkillId = 'engineer' | 'botanist' | 'geologist' | 'scientist' | 'doctor' | 'builder';
export const SKILLS: Record<SkillId, { name: string; many: string; at: BuildingId[]; desc: string }> = {
  engineer: { name: 'Engineer', many: 'Engineers', at: ['shop', 'fab', 'robofab'], desc: 'Machine shops and factories. Every engineer also prevents some breakdowns.' },
  botanist: { name: 'Botanist', many: 'Botanists', at: ['green'], desc: 'Greenhouses.' },
  geologist: { name: 'Geologist', many: 'Geologists', at: ['ice', 'mine'], desc: 'Ice and ore mines.' },
  scientist: { name: 'Scientist', many: 'Scientists', at: ['lab'], desc: 'Laboratories.' },
  doctor: { name: 'Doctor', many: 'Doctors', at: ['med'], desc: 'Clinics.' },
  builder: { name: 'Builder', many: 'Builders', at: [], desc: 'Supervise robots: 4 when trained, 6 when experienced, 8 as a master. Anyone else manages 2.' },
};
export const SKILL_ORDER = Object.keys(SKILLS) as SkillId[];
export const RANK = ['', 'trained', 'experienced', 'master'];
/** Output of a person at work: outside their field, then by rank. */
export const RANK_WORK = [0.9, 1.1, 1.2, 1.3];
/** Robots one person can supervise: anyone but a builder, then builders by rank. */
export const LEADS = [2, 4, 6, 8];
/** Construction work of one robot in a month, robots at the start, and the most a colony can use. */
export const ROBOT_WORK = 2.5, ROBOTS = 4, ROBOT_MAX = 40;
/** How many robots find room at one site. */
export const roomFor = (t: BuildingId, size: number) => (t === 'dome' ? 4 : 2) + 2 * size;
/** Months of work in their own field to reach ranks 2 and 3. */
export const RANK_MONTHS = [0, 0, 18, 48];

/** What makes a level easier or harder: all of them factors. Tuned with tools/sweep.mjs, see CLAUDE.md. */
export interface Difficulty {
  name: string; desc: string;
  trouble: number;          // storms, breakdowns, bad events
  funds: number;            // the first money, and what comes in each month
  stores: number;           // what the lander brings
  load: number;             // what a ship can carry
  prices: number;           // ships and what they carry
}
export const DIFFICULTY: Record<'easy' | 'normal' | 'hard', Difficulty> = {
  easy: { name: 'Calm', desc: 'More money and stores, cheaper ships that carry more, fewer accidents.', trouble: 0.5, funds: 1.3, stores: 1.4, load: 1, prices: 1 },
  normal: { name: 'Standard', desc: 'The intended challenge.', trouble: 1, funds: 0.84, stores: 0.85, load: 0.85, prices: 1.2 },
  hard: { name: 'Harsh', desc: 'Dear ships that carry little, thin budgets, long storms, frequent breakdowns.', trouble: 1.9, funds: 0.84, stores: 0.7, load: 0.75, prices: 1.2 },
};
export const GOAL_PEOPLE = 100, GOAL_MONTHS = 6;
