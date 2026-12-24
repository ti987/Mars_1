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
import { CROP_ORDER, CropId, BUILDINGS, BuildingId, SKILL_ORDER, TECH_ORDER } from './data';
import { domeOver, Building, Game, land, siteScore } from './state';
import { plots, setCrop, build, canBuildType, canPlace, canResearch, canUpgrade, jobsFor, launch, Manifest, Team, setResearch, shipCost, upgrade } from './actions';
import { economy, needs } from './economy';
import { choose, current } from './events';
import { bestFlight, monthsToWindow, windowOpen } from './transfer';
import { countSkill, mixedSkills } from './people';

const SPARE = 4;                             // tonnes of fuel in every ship, for trouble
export function botLand(g: Game) {
  const best = Object.values(g.tiles).sort((a, b) => siteScore(g, b) - siteScore(g, a))[0];
  land(g, best.q, best.r);
}
export function botTurn(g: Game) {
  if (g.choice) choose(g, current(g)!.options.findIndex(o => o.can));
  if (!g.research) { const t = TECH_ORDER.find(x => !canResearch(g, x)); if (t) setResearch(g, t); }
  const full = (type: BuildingId) => g.buildings.filter(b => b.type === type);
  const units = (type: BuildingId) => full(type).reduce((n, b) => n + b.level + (b.upgrading ? 1 : 0), 0);
  const coming = g.ships.filter(s => s.due - g.turn <= 8).reduce((n, s) => n + (s.cargo.crew || 0), 0);
  const people = g.people + coming, per = people / Math.max(1, g.people), need = needs(g);
  const e = economy(g), grown = (c: CropId) => full('green').filter(b => b.crop === c || !b.crop && c === 'potato').length;
  // Vary the diet: a new greenhouse gets the crop grown least.
  for (const b of g.buildings) if (b.type === 'green' && b.todo > 0 && !b.crop && full('green').length > 1) setCrop(g, b, [...CROP_ORDER].sort((x, y) => grown(x) - grown(y))[0]);
  // Out of metals with the mines in the dark: leave the comforts off until they dig again.
  const dark = g.stock.metals < 12 && full('mine').some(b => e.run[b.id].why === 'No power');
  for (const b of g.buildings) if (['lab', 'med', 'park', 'fab', 'shop'].includes(b.type)) { if (dark) b.on = false; else if (g.stock.metals > 30) b.on = true; }
  const add = (type: BuildingId): boolean => {
    let size = 1;
    const room = (n: number) => Object.values(g.tiles).filter(t => !canPlace(g, type, t.q, t.r, n));
    let spots = room(1);
    // Bigger domes as the colony grows, where there is room for one.
    if (type === 'dome') for (let n = g.people < 20 ? 1 : g.people < 45 ? 2 : 3; n > 1; n--) { const s = room(n); if (s.length) { spots = s; size = n; break; } }
    const flat = spots.filter(t => BUILDINGS[type].terrain || t.terrain === 'plain' || t.terrain === 'rough' || BUILDINGS[type].indoor || type === 'dome');
    flat.sort((a, b) => (type === 'green' ? Number(!!domeOver(g, a.q, a.r)) - Number(!!domeOver(g, b.q, b.r)) : 0) || b.rich - a.rich || (a.terrain === 'rough' ? 1 : 0) - (b.terrain === 'rough' ? 1 : 0));
    const ups = full(type).filter((b: Building) => !canUpgrade(g, b));
    if (ups.length && type !== 'dome' && (!flat.length || full(type).length >= 3)) return upgrade(g, ups[0]);
    if (flat.length && !canBuildType(g, type, size)) return !!build(g, type, flat[0].q, flat[0].r, size);
    return false;
  };
  const busy = g.buildings.filter(b => b.todo > 0);
  if (busy.reduce((n, b) => n + b.todo, 0) > e.work * 3) return;
  const pending = (t: BuildingId) => busy.some(b => b.type === t);
  const drill = g.techs.includes('drilling') ? 1.4 : 1, crop = g.techs.includes('crops') ? 1.35 : 1;
  const wantFood = need.food * per * 1.12 / (6.5 * crop), greens = units('green');
  const wantAir = Math.max(0, need.oxygen * per * 1.12 - greens * 2) / 11;
  const wantWater = (need.water * per * 1.15 + wantFood * 3 + wantAir * 6 + units('park')) / (12 * drill);
  const list: [boolean, BuildingId][] = [
    [e.powerMade < e.powerUsed * 1.15 + 5 && !pending('solar') && !pending('reactor'), g.techs.includes('fission') && Math.min(g.stock.mech, g.stock.elec) > 10 ? 'reactor' : units('solar') > 3 * units('wind') + 3 ? 'wind' : 'solar'],
    [units('ice') < wantWater, 'ice'], [units('electro') < wantAir, 'electro'], [units('mine') < 1, 'mine'], [greens < wantFood, 'green'],
    [!pending('dome') && plots(g) < 1 + Math.min(2, Math.floor(g.people / 20)), 'dome'],
    [e.housing < people && !pending('habitat') && !pending('tube'), g.techs.includes('tubes') && Object.values(g.tiles).some(t => !canPlace(g, 'tube', t.q, t.r)) ? 'tube' : 'habitat'],
    [units('lab') < 1 + Math.floor(g.people / 14), 'lab'],
    [units('mine') < 1 + Math.floor(g.people / 9), 'mine'],
    [units('shop') < Math.ceil(g.people / 35), 'shop'], [units('fab') < Math.ceil(g.people / 35), 'fab'],
    [units('battery') < 1 + Math.floor(g.people / 25), 'battery'],
    [units('med') < Math.ceil(g.people / 30), 'med'],
    [units('depot') < Math.floor(g.people / 16), 'depot'], [full('pad').length < 1 && g.people >= 10, 'pad'],
    [units('park') < Math.floor(g.people / 14), 'park'],
    [e.housing < people + 14 && monthsToWindow(g.turn) < 12, 'habitat'],
  ];
  for (const [want, type] of list) if (want && !add(type)) {
    const c = canBuildType(g, type, 1) || (type === 'dome' && g.people >= 20 && plots(g) < 1 ? 'Needs' : '');
    if (c.startsWith('Needs')) break;             // save up for it
  }
  if (windowOpen(g.turn)) for (let n = 0; n < 6; n++) {
    const way = bestFlight(g.turn), room = economy(g).housing - g.people - g.ships.reduce((k, s) => k + (s.cargo.crew || 0), 0) + 10;
    const m: Manifest = { crew: Math.max(0, Math.min(15, room)), mech: 0, elec: 0 };
    const lots = Math.min(5, Math.floor((way.cargo - SPARE - m.crew! * 2) / 3));
    m.mech = m.elec = Math.max(0, lots);
    while (shipCost(g, m, SPARE).price > g.funds && m.mech! > 1) { m.mech!--; m.elec!--; }
    // Send first the skills that are short, then a mix.
    const team: Team = {}; let left = m.crew!;
    for (const s of SKILL_ORDER) { const k = Math.min(left, Math.max(0, jobsFor(g, s) - countSkill(g.crew, s))); team[s] = k; left -= k; }
    const rest = mixedSkills(left); for (const s of SKILL_ORDER) team[s] = (team[s] || 0) + (rest[s] || 0);
    if (!launch(g, g.turn, way.months, m, team, SPARE)) break;
  }
}
