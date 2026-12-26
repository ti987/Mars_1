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

// A plain rule-following player, used to test that the game can be won.
import { CROP_ORDER, CropId, BUILDINGS, BuildingId, SIZE_OUT, SKILL_ORDER, TechId, sizesOf, techsFor } from './data';
import { key } from './hex';
import { domeOver, Building, Game, land, share, siteScore } from './state';
import { anyPlace, fit, places, plots, setCrop, build, canBuildType, canResearch, canUpgrade, jobsFor, launch, Manifest, Team, setResearch, shipCost, upgrade, moveInLine } from './actions';
import { loadOf } from './actions';
import { economy, needs, techLift } from './economy';
import { choose, current } from './events';
import { bestFlight, monthsToWindow, windowOpen } from './transfer';
import { countSkill, mixedSkills } from './people';

const SPARE = 4;                             // tonnes of fuel in every ship, for trouble
export function botLand(g: Game) {
  const best = Object.values(g.tiles).sort((a, b) => siteScore(g, b) - siteScore(g, a))[0];
  land(g, best.q, best.r);
}
/** What it studies first. */
const PLAN: TechId[] = ['methods', 'domes', 'recycling', 'crops', 'machining', 'dustoff', 'electronics', 'robots', 'tubes', 'fission', 'heavy', 'highrise', 'biglife', 'robofab', 'closedair', 'medicine', 'upkeep',
  'drilling', 'grid', 'domes2', 'modular', 'training', 'super', 'fuel', 'farms', 'ai', 'biosphere', 'autofab', 'fusion', 'gravity', 'domes3'];
export function botTurn(g: Game) {
  if (g.choice) choose(g, current(g)!.options.findIndex(o => o.can));
  if (!g.research) { const t = PLAN.find(x => !canResearch(g, x)); if (t) setResearch(g, t); }
  const full = (type: BuildingId) => g.buildings.filter(b => b.type === type);
  const units = (type: BuildingId) => full(type).reduce((n, b) => n + SIZE_OUT[b.level + (b.upgrading ? 1 : 0)], 0);
  const coming = g.ships.filter(s => s.due - g.turn <= 8).reduce((n, s) => n + (s.cargo.crew || 0), 0);
  const people = g.people + coming, per = people / Math.max(1, g.people), need = needs(g);
  const e = economy(g), grown = (c: CropId) => full('green').filter(b => b.crop === c || !b.crop && c === 'potato').length;
  // Vary the diet: a new greenhouse gets the crop grown least.
  for (const b of g.buildings) if (b.type === 'green' && b.todo > 0 && !b.crop && full('green').length > 1) setCrop(g, b, [...CROP_ORDER].sort((x, y) => grown(x) - grown(y))[0]);
  // Out of metals with the mines in the dark: leave the comforts off until they dig again.
  const dark = g.stock.metals < 12 && full('mine').some(b => e.run[b.id].why === 'No power');
  for (const b of g.buildings) if (['lab', 'med', 'fab', 'shop'].includes(b.type) || BUILDINGS[b.type].group === 'Leisure') { if (dark) b.on = false; else if (g.stock.metals > 30) b.on = true; }
  const add = (type: BuildingId): boolean => {
    if (type === 'dome' && g.kits > 0) { const at = places(g, type, 0)[0]; if (at) return !!build(g, type, at.q, at.r, 0); }
    // Bigger ones as the colony grows, or the biggest there is room and money for.
    const most = type === 'dome' ? (g.people < 20 ? 1 : g.people < 45 ? 2 : 3) : g.people < 45 ? 2 : g.people < 70 ? 3 : 4;
    const sizes = sizesOf(type).filter(n => n && n <= most).reverse();
    if (type !== 'dome' && full(type).length >= 3) { const b = full(type).find((b: Building) => b.level < most && !canUpgrade(g, b)); if (b) return upgrade(g, b); }
    for (const size of sizes) {
      if (size === 1 && type !== 'dome' && units(type) >= 1 && canBuildType(g, type, 2)) break;       // save up for a real one
      if (canBuildType(g, type, size)) { if (size === 2 && g.people > 12) break; continue; }
      const kind = BUILDINGS[type].terrain, spots = places(g, type, size).map(t => {
        const f = fit(g, type, t.q, t.r, size), ground = f.tiles.map(h => g.tiles[key(h.q, h.r)].terrain);
        const waste = ground.filter(x => x !== 'plain' && x !== 'rough' && x !== kind).length;      // keep ice and ore free
        return { t, score: (kind ? share(g, f.tiles, kind) * 10 : 0) - (type === 'dome' ? 0 : waste * 2) - ground.filter(x => x === 'rough').length * 0.1 - (type === 'green' && domeOver(g, t.q, t.r) ? 5 : 0) };
      }).filter(x => !kind || kind === 'tube' || x.score >= 5);
      if (!spots.length) continue;
      const best = spots.reduce((a, b) => (b.score > a.score ? b : a)).t;
      return !!build(g, type, best.q, best.r, size);
    }
    const b = full(type).find((b: Building) => !canUpgrade(g, b));
    // An extension of what the colony needs now goes ahead of the rest.
    if (b && type !== 'dome') return upgrade(g, b) && (moveInLine(g, b, 0), true);
    return false;
  };
  const busy = g.buildings.filter(b => b.todo > 0);
  if (busy.reduce((n, b) => n + b.todo, 0) > e.work * 3) return;
  const pending = (t: BuildingId) => busy.some(b => b.type === t);
  const drill = g.techs.includes('drilling') ? 1.4 : 1, crop = techLift(g, 'food');
  const wantFood = (need.food * per * 1.12 + units('cafe') * 1.5) / (6.5 * crop), greens = units('green');
  const wantAir = Math.max(0, need.oxygen * per * 1.12 - greens * 2) / 11;
  const wantWater = (need.water * per * 1.15 + wantFood * 3 + wantAir * 6 + units('park') + units('pool') * 2) / (12 * drill);
  // Leisure of every kind it knows, the one there is least of first.
  const leisure: BuildingId[] = ['park', 'cafe', 'cinema', 'pool', 'gym'], fun = leisure.filter(t => techsFor(t, 1).every(x => g.techs.includes(x))).sort((a, b) => units(a) - units(b))[0];
  const list: [boolean, BuildingId][] = [
    [e.powerMade < e.powerUsed * 1.15 + 5 && !pending('solar') && !pending('reactor'), g.techs.includes('fission') && Math.min(g.stock.mech, g.stock.elec) > 10 ? 'reactor' : units('solar') > 3 * units('wind') + 3 ? 'wind' : 'solar'],
    [units('ice') < wantWater, 'ice'], [units('electro') < wantAir, 'electro'], [units('mine') < 1, 'mine'], [greens < wantFood, 'green'],
    [!pending('dome') && plots(g) < 3 + 3 * Math.min(2, Math.floor(g.people / 20)), 'dome'],
    [e.housing < people && !pending('habitat') && !pending('tube'), g.techs.includes('tubes') && anyPlace(g, 'tube', 2) ? 'tube' : 'habitat'],
    [units('lab') < 1 + Math.floor(g.people / 14), 'lab'],
    [units('mine') < 1 + Math.floor(g.people / 9), 'mine'],
    [units('shop') < Math.ceil(g.people / 35), 'shop'], [units('fab') < Math.ceil(g.people / 35), 'fab'],
    [g.techs.includes('robofab') && units('robofab') < 0.5 && g.robots < 16, 'robofab'],
    [units('battery') < 1 + Math.floor(g.people / 25), 'battery'],
    [units('med') < Math.ceil(g.people / 30), 'med'],
    [units('depot') < Math.floor(g.people / 16), 'depot'], [full('pad').length < 1 && g.people >= 10, 'pad'],
    [leisure.reduce((n, t) => n + units(t), 0) < Math.floor(g.people / 14), fun],
    [e.housing < people + 14 && monthsToWindow(g.turn) < 12, 'habitat'],
  ];
  for (const [want, type] of list) if (want && !add(type)) {
    const c = canBuildType(g, type, Math.min(2, Math.max(...sizesOf(type)))) || (type === 'dome' && g.people >= 20 && plots(g) < 3 ? 'Needs' : '');
    if (c.startsWith('Needs')) break;             // save up for it
  }
  if (windowOpen(g.turn)) for (let n = 0; n < 6; n++) {
    const way = bestFlight(g.turn), most = loadOf(g, way), room = economy(g).housing - g.people - g.ships.reduce((k, s) => k + (s.cargo.crew || 0), 0) + 10;
    const m: Manifest = { crew: Math.max(0, Math.min(15, room)), mech: 0, elec: 0 };
    const lots = Math.min(5, Math.floor((most - SPARE - m.crew! * 2) / 3));
    m.robot = Math.max(0, Math.min(4, 4 + Math.floor((g.people + m.crew!) / 5) - g.robots - g.ships.reduce((k, s) => k + (s.cargo.robot || 0), 0)));
    m.mech = m.elec = Math.max(0, lots - m.robot);
    while (shipCost(g, m, SPARE).mass > most && m.robot) m.robot--;
    while (shipCost(g, m, SPARE).mass > most && m.crew) m.crew--;
    while (shipCost(g, m, SPARE).price > g.funds && m.mech! > 1) { m.mech!--; m.elec!--; }
    while (shipCost(g, m, SPARE).price > g.funds && m.robot) m.robot--;
    // Send first the skills that are short, then a mix.
    const team: Team = {}; let left = m.crew!;
    for (const s of SKILL_ORDER) { const k = Math.min(left, Math.max(0, jobsFor(g, s) - countSkill(g.crew, s))); team[s] = k; left -= k; }
    const rest = mixedSkills(left); for (const s of SKILL_ORDER) team[s] = (team[s] || 0) + (rest[s] || 0);
    if (!launch(g, g.turn, way.months, m, team, SPARE)) break;
  }
}
