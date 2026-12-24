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
  ice: 'The only place an ice mine works.',
  ore: 'The only place an ore mine works.',
  tube: 'A cave roof keeps out radiation and dust. Lava tube habitats go here.',
  crater: 'Too steep to build on.', mountain: 'Too steep to build on.',
};

export interface BuildingDef {
  name: string; desc: string; group: 'Life support' | 'Power' | 'Industry' | 'People';
  metals: number; mech: number; elec: number; work: number;
  power?: number;           // made (+) or used (-) each month
  solar?: boolean;          // power follows sunlight and dust
  wind?: boolean;           // power rises in a dust storm
  workers?: number;
  uses?: Amounts; makes?: Amounts;
  housing?: number; battery?: number; storage?: number;
  science?: number; morale?: number; health?: number; pad?: number;
  terrain?: Terrain; tech?: TechId;
  indoor?: boolean;         // stands inside an air dome
  sheltered?: boolean;
  priority: number;         // low number = staffed and powered first
}
export type BuildingId = 'hub' | 'dome' | 'ice' | 'electro' | 'green' | 'solar' | 'wind' | 'battery' | 'reactor' | 'mine'
  | 'shop' | 'fab' | 'depot' | 'lab' | 'habitat' | 'tube' | 'med' | 'park' | 'pad';

export const BUILDINGS: Record<BuildingId, BuildingDef> = {
  hub: { name: 'Lander', desc: 'Your first home, with a small reactor, stores and construction robots.', group: 'People',
    metals: 0, mech: 0, elec: 0, work: 0, power: 16, housing: 6, battery: 15, storage: 100, priority: 0 },
  electro: { name: 'Oxygen plant', desc: 'Splits water into oxygen. Slows down when the tanks are full.', group: 'Life support',
    metals: 12, mech: 2, elec: 2, work: 8, power: -5, uses: { water: 6 }, makes: { oxygen: 11 }, priority: 1 },
  ice: { name: 'Ice mine', desc: 'Melts buried ice into water.', group: 'Life support',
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
  mine: { name: 'Ore mine', desc: 'Digs and smelts metals for building.', group: 'Industry',
    metals: 10, mech: 2, elec: 1, work: 8, power: -4, workers: 1, makes: { metals: 6 }, terrain: 'ore', priority: 6 },
  shop: { name: 'Machine shop', desc: 'Makes mechanical parts from metals: pumps, bearings, seals.', group: 'Industry',
    metals: 24, mech: 6, elec: 2, work: 16, power: -5, workers: 2, uses: { metals: 5 }, makes: { mech: 2.5 }, tech: 'machining', priority: 7 },
  fab: { name: 'Electronics shop', desc: 'Makes electrical parts from metals: wiring, chips, solar cells.', group: 'Industry', indoor: true,
    metals: 18, mech: 3, elec: 7, work: 16, power: -7, workers: 2, uses: { metals: 3 }, makes: { elec: 2.5 }, tech: 'electronics', priority: 7 },
  depot: { name: 'Depot', desc: 'Adds room for every kind of store.', group: 'Industry',
    metals: 12, mech: 0, elec: 0, work: 6, storage: 100, priority: 9 },
  pad: { name: 'Landing pad', desc: 'Ships land safely, and unload a fifth more cargo.', group: 'Industry',
    metals: 22, mech: 0, elec: 1, work: 12, pad: 1, priority: 9 },
  dome: { name: 'Air dome', desc: 'A great bubble of air with a square in the middle and plots around it. Homes, clinics, laboratories and gardens stand inside.', group: 'People',
    metals: 26, mech: 3, elec: 2, work: 16, power: -2, morale: 3, priority: 1 },
  habitat: { name: 'Habitat', desc: 'Homes for 8 people.', group: 'People', indoor: true,
    metals: 14, mech: 1, elec: 1, work: 8, power: -1, housing: 8, priority: 4 },
  tube: { name: 'Lava tube habitat', desc: 'Homes for 14 people, safe from solar flares and storms.', group: 'People',
    metals: 16, mech: 2, elec: 1, work: 14, power: -2, housing: 14, morale: 2, terrain: 'tube', tech: 'tubes', sheltered: true, priority: 4 },
  lab: { name: 'Laboratory', desc: 'Its scientists unlock new technology.', group: 'People', indoor: true,
    metals: 12, mech: 1, elec: 4, work: 10, power: -3, workers: 1, science: 3, priority: 8 },
  med: { name: 'Clinic', desc: 'Keeps people healthy and makes births possible.', group: 'People', indoor: true,
    metals: 12, mech: 2, elec: 3, work: 10, power: -2, workers: 1, health: 3, priority: 5 },
  park: { name: 'Garden', desc: 'Trees, grass and a place to meet. Lifts morale.', group: 'People', indoor: true,
    metals: 12, mech: 1, elec: 1, work: 12, power: -3, uses: { water: 1 }, morale: 9, priority: 8 },
};
export const BUILD_ORDER: BuildingId[] = ['dome', 'ice', 'electro', 'green', 'solar', 'wind', 'battery', 'reactor',
  'mine', 'shop', 'fab', 'depot', 'pad', 'habitat', 'tube', 'lab', 'med', 'park'];

/** What a greenhouse can grow, each month at level 1. */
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

/** What goes wrong when a dome is broken or has no power: oxygen lost each month. */
export const LEAK = 6;
/** Air domes by size, which is also their level: how many steps they reach from the middle. */
export const DOMES = [null, { name: 'Small', plots: 6, metals: 26, mech: 3, elec: 2, work: 16 },
  { name: 'Medium', plots: 18, metals: 58, mech: 6, elec: 5, work: 32 }, { name: 'Large', plots: 36, metals: 95, mech: 11, elec: 9, work: 52 }] as const;
/** Radius of a dome's wall, in steps between tiles. */
export const domeWall = (size: number) => 0.468 + 0.86 * size;
/** Crops in the open air of a dome do better than under their own glass. */
export const FIELD = 1.15;
export const MAX_LEVEL = 3;
export const LEVEL_OUT = [0, 1, 2.1, 3.3];
export const LEVEL_POWER = [0, 1, 1.9, 2.8];
export const LEVEL_CREW = [0, 1, 2, 3];
export const LEVEL_COST = [0, 1, 1.1, 1.4];

export type TechId = 'recycling' | 'crops' | 'machining' | 'electronics' | 'dustoff' | 'tubes' | 'robots' | 'fission'
  | 'modular' | 'closedair' | 'drilling' | 'upkeep' | 'medicine' | 'fuel';
export interface TechDef { name: string; desc: string; cost: number; needs?: TechId[] }
export const TECHS: Record<TechId, TechDef> = {
  recycling: { name: 'Water recycling', desc: 'People use 30% less water.', cost: 25 },
  crops: { name: 'Martian crops', desc: 'Greenhouses grow 35% more food.', cost: 35 },
  machining: { name: 'Machining', desc: 'Unlocks the machine shop, which makes mechanical parts.', cost: 45 },
  dustoff: { name: 'Dust-shedding panels', desc: 'Solar arrays make 20% more power and lose less in storms.', cost: 40 },
  electronics: { name: 'Electronics', desc: 'Unlocks the electronics shop, which makes electrical parts.', cost: 45, needs: ['machining'] },
  tubes: { name: 'Cave engineering', desc: 'Unlocks lava tube habitats.', cost: 50 },
  robots: { name: 'Builder robots', desc: 'Adds 5 construction work a month.', cost: 55, needs: ['machining'] },
  fission: { name: 'Compact fission', desc: 'Unlocks the fission reactor.', cost: 80, needs: ['dustoff'] },
  modular: { name: 'Modular expansion', desc: 'Buildings can be upgraded to level 3.', cost: 90, needs: ['robots'] },
  closedair: { name: 'Closed-loop air', desc: 'People use 30% less oxygen.', cost: 75, needs: ['recycling'] },
  drilling: { name: 'Deep drilling', desc: 'Ice and ore mines produce 40% more.', cost: 85, needs: ['machining'] },
  upkeep: { name: 'Predictive upkeep', desc: 'Half as many breakdowns.', cost: 70, needs: ['machining'] },
  medicine: { name: 'Low-gravity medicine', desc: 'Better health and twice as many births.', cost: 90, needs: ['crops'] },
  fuel: { name: 'Fuel from thin air', desc: 'Ships refuel on Mars. Every launch costs a third less.', cost: 110, needs: ['closedair'] },
};
export const TECH_ORDER = Object.keys(TECHS) as TechId[];

/** What a ship can carry. Mass in tonnes, price in millions. */
export type CargoId = 'crew' | Stock;
export const CARGO: Record<CargoId, { name: string; lot: number; mass: number; price: number }> = {
  crew: { name: 'Colonists', lot: 1, mass: 2, price: 3 },
  mech: { name: 'Mechanical parts', lot: 5, mass: 2, price: 7 },
  elec: { name: 'Electrical parts', lot: 5, mass: 1, price: 9 },
  metals: { name: 'Metals', lot: 10, mass: 4, price: 4 },
  food: { name: 'Food', lot: 10, mass: 3, price: 3 },
  water: { name: 'Water', lot: 10, mass: 4, price: 2 },
  oxygen: { name: 'Oxygen', lot: 10, mass: 4, price: 2 },
};
export const CARGO_ORDER: CargoId[] = ['crew', 'mech', 'elec', 'metals', 'food', 'water', 'oxygen'];
export const SHIP_PRICE = 50;

/** What people are trained for. `at` lists the buildings where it counts. */
export type SkillId = 'engineer' | 'botanist' | 'geologist' | 'scientist' | 'doctor' | 'builder';
export const SKILLS: Record<SkillId, { name: string; many: string; at: BuildingId[]; desc: string }> = {
  engineer: { name: 'Engineer', many: 'Engineers', at: ['shop', 'fab'], desc: 'Machine shops. Every engineer also prevents some breakdowns.' },
  botanist: { name: 'Botanist', many: 'Botanists', at: ['green'], desc: 'Greenhouses.' },
  geologist: { name: 'Geologist', many: 'Geologists', at: ['ice', 'mine'], desc: 'Ice and ore mines.' },
  scientist: { name: 'Scientist', many: 'Scientists', at: ['lab'], desc: 'Laboratories.' },
  doctor: { name: 'Doctor', many: 'Doctors', at: ['med'], desc: 'Clinics.' },
  builder: { name: 'Builder', many: 'Builders', at: [], desc: 'Construction, whenever they have no other job.' },
};
export const SKILL_ORDER = Object.keys(SKILLS) as SkillId[];
export const RANK = ['', 'trained', 'experienced', 'master'];
/** Output of a person at work: outside their field, then by rank. */
export const RANK_WORK = [0.9, 1.1, 1.2, 1.3];
export const RANK_BUILD = [1, 1.5, 1.8, 2.1];
/** Months of work in their own field to reach ranks 2 and 3. */
export const RANK_MONTHS = [0, 0, 18, 48];

export interface Difficulty { name: string; desc: string; trouble: number; funds: number; stores: number }
export const DIFFICULTY: Record<'easy' | 'normal' | 'hard', Difficulty> = {
  easy: { name: 'Calm', desc: 'More money and stores, fewer accidents.', trouble: 0.5, funds: 1.3, stores: 1.4 },
  normal: { name: 'Standard', desc: 'The intended challenge.', trouble: 1, funds: 1, stores: 1 },
  hard: { name: 'Harsh', desc: 'Thin budgets, long storms, frequent breakdowns.', trouble: 1.9, funds: 0.75, stores: 0.75 },
};
export const GOAL_PEOPLE = 100, GOAL_MONTHS = 6;
