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

// Rule checks: npm test
import { cubes, homes, lying, materials, stepCost, units, vigour, muster, robotsHour, botStatus, walk, WALK, whereIs, lastHour, bonus, pour, BATTERY } from '../src/sim/robots';
import { awayFrom, beside, blocked } from '../src/sim/ways';
import { Person, hurt, lose, moraleOf } from '../src/sim/people';
import { advice } from '../src/sim/advice';
import { buildingAt, domeOver, sizedName, newGame, land, share, siteScore, tilesOf, Game, Ship, queue } from '../src/sim/state';
import { fit, places, buildCost, plots, setCrop, repair, canBuildType, build, canPlace, canUpgrade, demolish, keep, buildRoad, routeRoad, finish, launch, canLaunch, cancelShip, sendTo, setResearch, upgrade, moveInLine, loadOf, shipCost } from '../src/sim/actions';
import { dietMorale, endTurn, feelingsIn, nextDay, nextHour } from '../src/sim/turn';
import { outputFactor, cropOf, powerOf, economy } from '../src/sim/economy';
import { botLand, botTurn } from '../src/sim/bot';
import { DIFFICULTY, BUILDINGS, BuildingId, CropId, DOMES, TILES, sizesOf, TECHS, TechId, TECH_ORDER } from '../src/sim/data';
import { EVENTS, choose, current, maybeEvent } from '../src/sim/events';
import { phase, sunlight } from '../src/sim/orbits';
import { along, bestFlight, flight, goodFlight, lambert, windowOpen, windowsAhead } from '../src/sim/transfer';
import { position, MARS, daysAt } from '../src/sim/orbits';
import { TROUBLES, corrections, shipAt } from '../src/sim/trouble';
import { STEP_SIZE, cannotYet, follow, readStep, stepOf } from '../src/sim/guide';
import { TILE, apart, dist, footprint, key, neighbours } from '../src/sim/hex';
import { fits, leads } from '../src/sim/economy';
import { migrate, touch } from '../src/sim/state';
declare const process: { exitCode: number };
let bad = 0, n = 0;
const ok = (name: string, pass: boolean, got?: unknown) => { n++; if (!pass) { bad++; console.log('FAIL', name, got ?? ''); } };
const spot = (g: Game, t: BuildingId, size?: number) => { const kind = BUILDINGS[t].terrain, all = places(g, t, size), rich = (x: { q: number; r: number }) => share(g, fit(g, t, x.q, x.r, size).tiles, kind!); return kind ? all.sort((a, b) => rich(b) - rich(a))[0] : all[0]; };
const started = (seed = 4242, level: keyof typeof DIFFICULTY = 'normal') => { const g = newGame(seed, level); botLand(g); return g; };

// Orbits: windows about 26 months apart, sunlight swinging about 0.83 to 1.21
const opens = [...Array(200).keys()].filter(t => windowOpen(t) && !windowOpen(t - 1)), gaps = opens.slice(1).map((t, i) => t - opens[i]);
ok('launch windows 24-27 months apart', gaps.every(x => x >= 24 && x <= 27), gaps);
ok('Mars leads Earth in a window', opens.every(t => phase(t) > 25 && phase(t) < 85), opens.map(phase));
const light = [...Array(48).keys()].map(sunlight);
ok('sunlight range', Math.min(...light) > 0.8 && Math.max(...light) < 1.25, [Math.min(...light), Math.max(...light)]);

// Landing and building
let g = newGame(1);
const steep = Object.values(g.tiles).find(t => siteScore(g, t) < 0)!;
ok('no landing on bad ground', !land(g, steep.q, steep.r) && g.phase === 'landing');
g = started();
const m0 = g.stock.metals, t = spot(g, 'solar')!, b = build(g, 'solar', t.q, t.r)!;
ok('a small one costs about half', g.stock.metals === m0 - 6 && b.level === 1);
ok('one building per tile', !build(g, 'solar', t.q, t.r));
ok('cancel refunds all', demolish(g, b) && g.stock.metals === m0);
ok('locked until researched', !build(g, 'reactor', t.q, t.r));
ok('ice mine needs ice', Object.values(g.tiles).every(x => { const f = fit(g, 'ice', x.q, x.r, 2); return f.why !== '' || f.tiles.some(h => g.tiles[key(h.q, h.r)].terrain === 'ice'); }));
const s = build(g, 'solar', t.q, t.r)!;
for (let i = 0; i < 3 && s.todo; i++) endTurn(g);
ok('construction finishes', s.todo === 0);
g.stock.metals = g.stock.mech = g.stock.elec = 90;
ok('grow to medium', upgrade(g, s) && s.upgrading);
for (let i = 0; i < 4 && s.todo; i++) endTurn(g);
ok('medium', s.level === 2 && !s.upgrading);

// A saved game carries on exactly like the original
const a = started(7, 'easy'); for (let i = 0; i < 40; i++) { botTurn(a); endTurn(a); }
const c = JSON.parse(JSON.stringify(a)) as Game;
for (let i = 0; i < 30; i++) for (const x of [a, c]) { botTurn(x); endTurn(x); }
ok('save replays exactly', JSON.stringify(a) === JSON.stringify(c));

// Ships
const AU = 149597870.7, hoh = lambert(AU, 1.524 * AU, Math.PI * 0.99999, 258.9 * 86400);
ok('Hohmann transfer needs 2.945 km/s', Math.abs(hoh.vt1 - 29.785 - 2.945) < 0.01 && Math.abs(hoh.vr1) < 0.01, hoh);
let miss = 0;
for (let t = 0; t < 120; t++) for (let m = 3; m <= 11; m++) {
  const f = flight(t, m); if (!f.cargo) continue;
  const d = daysAt(t + m), p = along(f, d - daysAt(t)), q = position(MARS, d);
  miss = Math.max(miss, Math.hypot(p.r * Math.cos(p.lon) - q.r * Math.cos(q.lon), p.r * Math.sin(p.lon) - q.r * Math.sin(q.lon)));
}
ok('every flight on offer really meets Mars', miss < 1e-6, miss + ' AU');
const k = started(); k.funds = 500;
ok('no launch far from a window', canLaunch(k, 3, 8, { crew: 5 }) !== '');
k.turn = opens[0];
const w = bestFlight(k.turn);
const ahead = windowsAhead(0, 8);
ok('windows differ: quick flights in 2050 carry far more than in 2041', ahead.length === 8 && ahead[6].quick > 3 * ahead[2].quick, ahead.map(x => x.quick));
ok('quick flights carry less', flight(w.depart, 5).cargo < w.cargo);
ok('too heavy refused', canLaunch(k, k.turn, w.months, { crew: 40 }).startsWith('Too heavy'));
ok('launch', launch(k, k.turn, w.months, { crew: 5, mech: 2 }, { doctor: 2, builder: 3 }) && k.ships[1].due === k.turn + w.months && k.ships[1].aboard.filter(p => p.skill === 'doctor').length === 2);
const cash = k.funds;
ok('book ahead and call off', launch(k, k.turn + 1, 8, { elec: 2 }) && cancelShip(k, k.ships[2].id) && k.funds === cash && !cancelShip(k, k.ships[1].id));

// People
const v = started(10, 'easy'); for (let i = 0; i < 60; i++) { botTurn(v); endTurn(v); }
const all = v.crew.map(p => p.name), jobs = economy(v).jobs, busy = Object.values(jobs).reduce<number[]>((l, x) => l.concat(x.map(p => p.id)), []);
ok('names differ', new Set(all).size === all.length, all.length);
ok('nobody has two jobs, children have none', new Set(busy).size === busy.length && !v.crew.some(p => p.born && busy.includes(p.id)));
ok('people learn', v.crew.some(p => p.rank > 1 && p.since > 0));
const green = v.buildings.find(x => x.type === 'green' && jobs[x.id])!, geo = v.crew.find(p => p.skill === 'geologist' && !p.born)!;
geo.away = 0; const was = economy(v).run[green.id].boost;
sendTo(v, geo.id, green.id);
ok('sent by hand', economy(v).jobs[green.id].includes(geo) && !fits(geo, green) && economy(v).run[green.id].boost < was + 1e-9);
ok('saves from before the small tiles are not opened', [1, 2, 3, 4, 5].every(version => migrate({ ...v, version }) === null) && migrate(JSON.parse(JSON.stringify(v))) !== null);
{
const all = Object.keys(TECHS) as TechId[], place = (x: TechId) => [TECHS[x].field, TECHS[x].tier, TECHS[x].row].join();
ok('every technology builds on lower tiers', all.every(x => (TECHS[x].tier === 1) === !TECHS[x].needs?.length && (TECHS[x].needs || []).every(y => TECHS[y].tier < TECHS[x].tier)));
ok('no two share a place in the tree', new Set(all.map(place)).size === all.length);
ok('some need several fields', all.filter(x => new Set([...(TECHS[x].needs || []).map(y => TECHS[y].field), TECHS[x].field]).size > 1).length >= 8);
const t = started(3); t.guide = undefined; Object.assign(t.stock, { metals: 900, mech: 90, elec: 90 });
ok('small and medium domes need no research, others do', [0, 1].every(n => !canBuildType(t, 'dome', n)) && canBuildType(t, 'dome', 2).includes('Dome building')); t.kits = 0;
ok('nor without the kit', [0, 1].every(n => !canBuildType(t, 'dome', n))); t.techs = ['domes'];
ok('medium domes', !canBuildType(t, 'dome', 2) && canBuildType(t, 'dome', 3).includes('Great domes') && canBuildType(t, 'dome', 4).includes('City domes'));
ok('large ones need the technology of their field', !canBuildType(t, 'solar', 2) && canBuildType(t, 'solar', 3).includes('Power grid') && canBuildType(t, 'lab', 3).includes('Tall buildings'));
t.techs = ['modular']; ok('huge needs large first', canBuildType(t, 'solar', 4).includes('Power grid')); t.techs = ['grid']; ok('and modular', canBuildType(t, 'solar', 4).includes('Modular') && !canBuildType(t, 'solar', 3));
ok('locked until its needs are known', !setResearch(t, 'fission')); t.techs = ['dustoff', 'machining']; ok('needs from two fields', setResearch(t, 'fission'));
t.techs = []; const thirst = economy(t).delta; t.techs = ['recycling', 'closedair', 'biosphere']; ok('biosphere saves water and air', economy(t).delta.water > thirst.water && economy(t).delta.oxygen > thirst.oxygen);
}
// Trouble on the way
const y = started(11); y.funds = 900; y.turn = opens[0];
const go = goodFlight(y.turn);
ok('spare fuel counts as weight, not as cargo', canLaunch(y, y.turn, go.months, {}, 4) === 'The ship is empty' && canLaunch(y, y.turn, go.months, { mech: 1 }, go.cargo).startsWith('Too heavy'));
launch(y, y.turn, go.months, { crew: 6, elec: 4 }, { doctor: 1, engineer: 1, builder: 4 }, 6);
const lost = y.ships[1], fuels: number[] = [], fresh = JSON.stringify(y);
for (const k of [1, 2, 3]) { y.turn = lost.left + k; fuels.push(corrections(y, lost, -0.08).onTime.fuel); }
ok('waiting makes a correction dearer', fuels[0] < fuels[1] && fuels[1] < fuels[2], fuels);
const gapTo = (s: Ship) => { const p = shipAt(s, s.due), q = position(MARS, daysAt(s.due)); return Math.hypot(p.r * Math.cos(p.lon) - q.r * Math.cos(q.lon), p.r * Math.sin(p.lon) - q.r * Math.sin(q.lon)); };
for (const w of windowsAhead(0, 8)) for (const slip of [-0.09, -0.04, 0.04, 0.09]) for (const k of [1, 2, 3]) {
  const z: Game = JSON.parse(fresh), f = goodFlight(w.from), sh = z.ships[1];
  sh.left = w.from; sh.months = f.months; sh.due = w.from + f.months; sh.spare = 99; z.turn = w.from + k;
  const before = corrections(z, sh, slip).miss, n = 3;
  for (let i = 0; i < n; i++) {
    const zz: Game = JSON.parse(JSON.stringify(z)); zz.choice = { event: 'course', ship: sh.id, slip };
    const legs = zz.ships[1], had = current(zz)!.options.length;
    if (i >= had) continue;
    if (!(choose(zz, i) && before > 1 && gapTo(legs) < 1e-6)) ok('corrected ships meet Mars', false, [w.from, slip, k, i, before, gapTo(legs)]);
  }
}
for (const id of Object.keys(TROUBLES)) for (const spare of [0, 9]) for (const crew of [0, 6]) {
  const z: Game = JSON.parse(fresh), sh = z.ships[1]; z.turn++; sh.spare = spare; if (!crew) sh.aboard = [];
  if (!TROUBLES[id].when(z, sh)) continue;
  z.choice = { event: id, ship: sh.id, person: sh.aboard[0]?.id, slip: id === 'course' ? 0.06 : undefined };
  const c = current(z)!;
  ok('trouble ' + id + ' always has a way out', c.options.some(o => o.can) && !/undefined|NaN/.test(c.text + c.options.map(o => o.label + o.note).join()) && choose(z, c.options.findIndex(o => o.can)) && !z.choice);
}
// Levels: ships carry less and cost more on the harder ones
{ const at = (l: keyof typeof DIFFICULTY) => started(4, l), f = bestFlight(windowsAhead(0, 1)[0].from), [x, y, z] = (['easy', 'normal', 'hard'] as const).map(at);
  ok('harder ships carry less', loadOf(x, f) === f.cargo && loadOf(x, f) > loadOf(y, f) && loadOf(y, f) > loadOf(z, f), [x, y, z].map(g => loadOf(g, f)));
  ok('and cost more', shipCost(x, { crew: 5, mech: 2 }).price < shipCost(y, { crew: 5, mech: 2 }).price && shipCost(y, { crew: 5, mech: 2 }).price <= shipCost(z, { crew: 5, mech: 2 }).price); z.funds = 999;
  const extra = loadOf(z, f) + 1; ok('the limit counts at launch', !canLaunch(z, f.depart, f.months, { mech: 1 }, loadOf(z, f) - 2) && canLaunch(z, f.depart, f.months, { mech: 1 }, extra - 2).startsWith('Too heavy')); }
// The guide: someone who does just what it says, on ordinary sites with ice and ore near
let calm = 0; const trips: string[] = [];
for (const d of ['easy', 'normal', 'hard'] as const) for (let i = 0; i < 12; i++) {
  const z = newGame(9000 + i * 7, d), near = (t: { q: number; r: number }, k: string) => Object.values(z.tiles).some(o => o.terrain === k && dist(o, t) <= 4);
  const spot = Object.values(z.tiles).filter(t => siteScore(z, t) >= 0 && near(t, 'ice') && near(t, 'ore')).sort((a, b) => siteScore(z, a) - siteScore(z, b))[0];
  land(z, spot.q, spot.r); z.guide = 0;
  for (let n = 0; n < 600 && stepOf(z) && z.phase === 'play'; n++) {
    const s = stepOf(z)!, said = s.text(z) + (s.inside?.(z) || '');
    if (!said || /undefined|NaN/.test(said)) trips.push(s.id + ': ' + said);
    if (s.build && !cannotYet(z, s)) { const size = STEP_SIZE[s.build], kind = BUILDINGS[s.build].terrain, free = places(z, s.build, size).filter(t => !kind || share(z, fit(z, s.build!, t.q, t.r, size).tiles, kind) > 0).sort((a, b) => (kind ? share(z, fit(z, s.build!, b.q, b.r, size).tiles, kind) - share(z, fit(z, s.build!, a.q, a.r, size).tiles, kind) : 0)); const t = free[n % (kind ? Math.min(3, free.length) : free.length)]; if (!t || !build(z, s.build, t.q, t.r, size)) { trips.push(`${d} ${i}: no place for ${s.build}`); break; } follow(z); }
    else if (s.id === 'research') { setResearch(z, 'recycling'); follow(z); }
    else if (!s.done) readStep(z);
    else { nextDay(z); if (z.choice) choose(z, current(z)!.options.findIndex(o => o.can)); follow(z); }
  }
  if (z.guide === undefined && z.turn <= 8 && z.people === 10 && economy(z).housing >= 10 && !z.deaths && Math.min(z.stock.water, z.stock.oxygen, z.stock.food) > 5) calm++; else trips.push(`${d} ${i}: step ${stepOf(z)?.id}, month ${z.turn}`);
}
ok('following the guide always works out', calm === 36 && !trips.length, trips);
// Crops
{
const c = started(3); c.stock.metals = c.stock.mech = c.stock.elec = 90; c.stock.water = c.stock.oxygen = c.stock.food = 60;
const farm = (kind?: CropId) => { const at = spot(c, 'green')!, x = build(c, 'green', at.q, at.r)!; if (kind) setCrop(c, x, kind); x.todo = 0; return x; };
const f1 = farm(), plain = economy(c).delta;
ok('a new greenhouse grows potatoes', cropOf(f1) === 'potato' && economy(c).variety.join() === 'potato');
ok('sowing again means no harvest yet', setCrop(c, f1, 'wheat') && f1.grow === 2 && economy(c).delta.food < plain.food - 3 && economy(c).delta.water <= plain.water);
ok('changing back the same month is free', setCrop(c, f1, 'potato') && !f1.grow && Math.abs(economy(c).delta.food - plain.food) < 1e-9);
const hush = (x: Game) => { x.choice = null; }; setCrop(c, f1, 'wheat'); endTurn(c, hush); ok('young plants grow day by day', Math.abs(f1.grow! - 1) < 1e-6, f1.grow); endTurn(c, hush);
ok('then the harvest starts', !f1.grow && economy(c).variety.join() === 'wheat');
const f2 = farm('soy'), f3 = farm('mushroom');
for (let i = 0; i < 4; i++) { const at = spot(c, 'solar')!; build(c, 'solar', at.q, at.r)!.todo = 0; }
ok('unbuilt greenhouses change for free', !f2.grow && !f3.grow);
ok('three crops count as a varied diet', economy(c).variety.length === 3 && dietMorale(c, economy(c)) > 0);
c.turn = 20; const one = economy(c); one.variety = ['potato']; ok('one crop wears people down', dietMorale(c, one) < 0);
c.choice = { event: 'blight', building: f2.id, person: c.crew[0].id }; choose(c, 0);
ok('a fungus stays in its own crop', f2.grow === 2 && !f1.grow && !f3.grow);
// Two kinds of parts
const sun = c.buildings.find(x => x.type === 'solar')!; sun.broken = true; sun.fault = 'elec'; c.stock.metals = 90; c.stock.mech = 50; c.stock.elec = 0;
ok('electrical faults need electrical parts', !repair(c, sun)); c.stock.elec = 1; ok('and then a robot brings one', repair(c, sun) && c.stock.elec === 0 && c.stock.mech === 50 && sun.broken && !repair(c, sun)); { let h = 0; while (sun.broken && h++ < 400) { c.choice = null; nextHour(c); } ok('and the repair works', !sun.broken && h > 5, h); c.stock.elec = 0; }
ok('no electrical parts, no solar array', canBuildType(c, 'solar').includes('electrical'));
c.stock.elec = 20; const mast = spot(c, 'wind')!, w1 = build(c, 'wind', mast.q, mast.r)!; w1.todo = 0; c.storm = null; const still = powerOf(c, w1); c.storm = { left: 2, strength: 0.8 };
ok('wind is strongest in a storm', powerOf(c, w1) > still * 2 && powerOf(c, sun) < 5);
}
// Air domes
{
const d = started(3); d.guide = undefined; Object.assign(d.stock, { metals: 200, mech: 90, elec: 90, water: 80, oxygen: 80, food: 80 });
const put = (type: BuildingId, size?: number) => { const at = spot(d, type, size)!; return build(d, type, at.q, at.r, size)!; };
ok('homes need a dome', !spot(d, 'habitat') && !spot(d, 'lab') && !spot(d, 'park'));
const kits = d.kits, metals = d.stock.metals, dome = put('dome', 0);
ok('the first dome is free', kits === 1 && d.kits === 0 && d.stock.metals === metals && plots(d) === 6, plots(d)); ok('a bigger one is not', canBuildType({ ...d, kits: 1, stock: { ...d.stock, metals: 0 } }, 'dome', 1).startsWith('Needs') && !canBuildType({ ...d, kits: 1, stock: { ...d.stock, metals: 0 } }, 'dome', 0));
ok('taking back the kit', demolish(d, dome) && d.kits === 1); d.kits = 0; d.stock.metals += buildCost('dome', 1).metals; const shed = put('solar', 2); ok('a dome does not cover what stands outside', places(d, 'dome').length > 0 && places(d, 'dome').every(t => [d.buildings[0], shed].every(x => tilesOf(x).every(h => apart(h, t) > 3)))); demolish(d, shed); const top = put('dome');
const all = Object.values(d.tiles);
ok('outdoor buildings stay outside, clear of the wall', places(d, 'solar', 2).every(t => fit(d, 'solar', t.q, t.r, 2).tiles.every(h => apart(h, top) > 3)));
ok('homes go only inside', places(d, 'habitat').length > 8 && places(d, 'habitat').every(t => fit(d, 'habitat', t.q, t.r).tiles.every(h => domeOver(d, h.q, h.r) === top)));
ok('domes keep their distance', places(d, 'dome').every(t => apart(t, top) > 5.9));
const home = put('habitat', 2), left = home.todo; ok('a dome in use cannot go', !demolish(d, top));
endTurn(d); d.choice = null; ok('the dome goes up before what is in it', home.todo === left || top.todo === 0);
for (let i = 0; i < 8; i++) { endTurn(d); d.choice = null; } ok('then the home is built', !home.todo && economy(d).housing === 14);
top.broken = false; Object.assign(d.stock, { water: 80, oxygen: 60, food: 80 }); const fine = economy(d).delta.oxygen; top.broken = true; const bad = economy(d);
ok('a broken dome leaks', Math.abs(fine - bad.delta.oxygen - 6) < 1e-6 && bad.short.oxygen === 0 && advice(d, bad).some(a => a.text.includes('escaping'))); top.broken = false;
const inside = all.find(t => domeOver(d, t.q, t.r) && !canPlace(d, 'green', t.q, t.r, 2))!, field = build(d, 'green', inside.q, inside.r, 2)!; field.todo = 0;
ok('fields in a dome yield more', Math.abs(outputFactor(d, field) - 1.15) < 1e-9);
}
// Sizes
{
const e = [3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map(x => started(x)).find(g => { g.techs = ['domes', 'domes2']; Object.assign(g.stock, { metals: 900, mech: 90, elec: 90 }); return places(g, 'dome', 3).some(t => !canPlace(g, 'dome', t.q, t.r, 2)); })!; e.guide = undefined;
const at = places(e, 'dome', 3).find(t => !canPlace(e, 'dome', t.q, t.r, 2))!, m = e.stock.metals;
ok('the land has small tiles', Object.keys(e.tiles).length === 1801);
const b = build(e, 'dome', at.q, at.r, 2)!; finish(e, b);
ok('a large dome is paid for and has 54 plots', b.level === 2 && e.kits === 1 && e.stock.metals === m - 58 && plots(e) === 54 && powerOf(e, b) === -4, plots(e));
ok('it can grow', !canUpgrade(e, b) && upgrade(e, b) && e.stock.metals === m - 95 && plots(e) === 54);
ok('nothing gets in the way of growth', places(e, 'solar').every(t => fit(e, 'solar', t.q, t.r).tiles.every(h => apart(h, b) > DOMES[3]!.reach + 0.6)));
b.todo = 0.5; endTurn(e); e.choice = null; ok('grown', b.level === 3 && !b.upgrading && plots(e) === 108 && canUpgrade(e, b).includes('City domes'), plots(e));
b.broken = true; e.stock.oxygen = 80; const l = economy(e).delta.oxygen; b.broken = false; ok('a large dome leaks more', Math.abs(economy(e).delta.oxygen - l - 18) < 1e-6);
// Every kind in every size: right number of tiles, none shared, and turned as asked
e.techs = Object.keys(TECHS) as TechId[];
for (const type of Object.keys(BUILDINGS) as BuildingId[]) if (type !== 'hub' && type !== 'dome') for (const size of sizesOf(type)) {
  Object.assign(e.stock, { metals: 900, mech: 90, elec: 90 });
  if (type === 'cafe') { e.buildings = e.buildings.filter(x => !BUILDINGS[x.type].indoor); touch(e); }      // make room
  const p = spot(e, type, size); if (!p) { if (!['tube', 'ice', 'mine'].includes(type)) ok('room for ' + type + size, false); continue; }
  const x = build(e, type, p.q, p.r, size)!, own = tilesOf(x); finish(e, x);
  ok(type + size + ' stands on its own tiles', own.length === TILES[type][size] && own.every(h => buildingAt(e, h.q, h.r) === x) && canPlace(e, 'depot', own[own.length - 1].q, own[own.length - 1].r) !== '');
}
const total = e.buildings.filter(x => x.type !== 'dome').reduce((n, x) => n + tilesOf(x).length, 0), distinct = new Set(e.buildings.filter(x => x.type !== 'dome').flatMap(x => tilesOf(x).map(h => key(h.q, h.r)))).size;
ok('no tile has two buildings', total === distinct, [total, distinct]);
ok('shapes hang together at every turn', [2, 3, 4, 5, 7, 10].every(n => [0, 1, 2, 3, 4, 5].every(a => { const f = footprint({ q: 4, r: -2 }, n, a); return new Set(f.map(h => key(h.q, h.r))).size === n && f.every(h => f.some(o => dist(o, h) === 1)); })));
// Growing keeps the old tiles, and the new ones are taken from the start
const f = started(4); Object.assign(f.stock, { metals: 900, mech: 90, elec: 90 }); f.techs = ['modular', 'grid'];
const p = places(f, 'solar').find(t => { const c: Game = JSON.parse(JSON.stringify(f)); const x = build(c, 'solar', t.q, t.r)!; for (let i = 0; i < 3; i++) { finish(c, x); if (!upgrade(c, x)) return false; } return true; })!;
const x = build(f, 'solar', p.q, p.r)!; finish(f, x);
for (const size of [2, 3, 4]) {
  const was = tilesOf(x); upgrade(f, x); const plan = [...Object.values(f.tiles)].filter(h => buildingAt(f, h.q, h.r) === x).length;
  finish(f, x); ok('grown to size ' + size, x.level === size && plan === TILES.solar[size] && was.every(h => buildingAt(f, h.q, h.r) === x) && !x.next);
}
ok('growing costs the difference', f.stock.metals === 900 - buildCost('solar', 4).metals, f.stock.metals);
// Boxed in, it cannot grow
const h = started(4); Object.assign(h.stock, { metals: 900, mech: 90, elec: 90 }); const w1 = spot(h, 'wind')!, w = build(h, 'wind', w1.q, w1.r)!; finish(h, w);
for (const o of neighbours(w)) build(h, 'wind', o.q, o.r, 1); ok('boxed in, it cannot grow', neighbours(w).every(o => canPlace(h, 'wind', o.q, o.r) !== '') && canUpgrade(h, w).startsWith('No room beside it'), canUpgrade(h, w));
// Mines: one tile with ice is enough, but yields less
const poor = [4, 5, 6, 7].map(x => started(x)).flatMap(z => places(z, 'ice', 2).map(t => { const c = fit(z, 'ice', t.q, t.r, 2).tiles; return { z, t, n: c.filter(o => z.tiles[key(o.q, o.r)].terrain === 'ice').length }; }));
ok('a mine needs only one tile of ice', [1, 2, 3].every(n => poor.some(o => o.n === n)));
const rate = (n: number) => { const o = poor.find(x => x.n === n)!; Object.assign(o.z.stock, { metals: 90, mech: 9, elec: 9 }); const y = build(o.z, 'ice', o.t.q, o.t.r, 2)!; finish(o.z, y); const v = outputFactor(o.z, y); demolish(o.z, y); finish(o.z, y); o.z.heaps = []; return v; };
ok('and makes less then', rate(1) < 0.45 && rate(1) < rate(2) && rate(2) < rate(3) && rate(3) >= 0.8, [rate(1), rate(2), rate(3)]);
}
for (const id of Object.keys(EVENTS)) ok('event ' + id + ' always has a way out', EVENTS[id].options.some(o => !o.can && !o.tech));
// Events that depend on research
{ const g = started(4); Object.assign(g, { people: g.crew.length, turn: 30, births: 1, techs: [] });
  for (const id of Object.keys(EVENTS)) { const e = EVENTS[id]; g.techs = []; g.choice = { event: id, building: g.buildings[0].id, person: g.crew[0].id };
    const cut = current(g)!.options.map(o => !!o.lacks); ok(id + ' locks what is not known', cut.every((x, i) => x === !!e.options[i].tech)); g.techs = TECH_ORDER.slice(); ok(id + ' opens it', current(g)!.options.every(o => !o.lacks) && !!current(g)!.text); }
  const seen = (techs: TechId[]) => { const out = new Set<string>(); g.techs = techs; g.seen = {}; for (let i = 0; i < 80; i++) { g.choice = null; maybeEvent(g, 1); if (g.choice) out.add((g.choice as { event: string }).event); } return out; };
  const none = seen([]), some = seen(['methods', 'fuel']); ok('events wait for their technology', none.size > 1 && [...none].every(x => !EVENTS[x].tech)); ok('and come with it', some.has('paper') && some.has('fuelsale') && !some.has('games'), [...some]); }
// Robots build, people supervise
{ const g = started(4); Object.assign(g.stock, { metals: 400, mech: 60, elec: 60, water: 90, oxygen: 90, food: 90 }); ok('four robots at the start', g.robots === 4);
  ok('supervisors by skill', leads(g, { ...g.crew[0], skill: 'botanist', rank: 3 }) === 2 && [1, 2, 3].every(r => leads(g, { ...g.crew[0], skill: 'builder', rank: r }) === 2 + 2 * r));
  const a = spot(g, 'solar', 2)!, b = build(g, 'solar', a.q, a.r, 2)!; let e = economy(g); ok('robots go to the site with a supervisor', e.sites[b.id] === 4 && e.bosses[b.id].length === 2, e.sites);
  for (const p of g.crew) p.away = 99; e = economy(g); ok('without people nothing is built', e.work === 0 && !e.sites[b.id]); const todo = b.todo; endTurn(g); g.choice = null; ok('and it stays as it was', b.todo === todo);
  for (const p of g.crew) p.away = 0; g.robots = 0; ok('nor without robots', economy(g).work === 0); g.robots = 1; endTurn(g); ok('one robot is slow', b.todo < todo && todo - b.todo < 3.5, todo - b.todo);
  g.robots = 2; g.ships = []; g.funds = 999; const w = windowsAhead(g.turn, 1)[0]; ok('robots can be ordered', launch(g, w.from, bestFlight(w.from).months, { robot: 2 }) && g.ships[0].cargo.robot === 2);
  g.ships[0].left = g.turn - 5; g.ships[0].due = g.turn + 1; g.choice = null; endTurn(g); ok('and come by ship', g.robots >= 3 && !g.ships.length, g.robots); g.choice = null;
  ok('the factory needs several technologies', TECHS.robofab.needs!.length === 3 && canBuildType(g, 'robofab').startsWith('Research'));
  g.techs = ['robofab']; g.robots = 4; g.people = g.crew.length; const f = spot(g, 'robofab', 2)!, fab = build(g, 'robofab', f.q, f.r, 2)!; finish(g, fab); finish(g, b); for (let i = 0; i < 4; i++) { const p = spot(g, 'solar', 2)!; finish(g, build(g, 'solar', p.q, p.r, 2)!); }
  const made = economy(g).robots; ok('and takes months for each robot', made > 0.1 && made < 0.4, made); g.making = 0.99; endTurn(g); ok('one is done', g.robots === 5, g.robots);
  const old = JSON.parse(JSON.stringify(g)); delete old.robots; delete old.making; ok('old colonies get robots', migrate(old)!.robots >= 4); }
// Supervisors: robots beyond their reach work at half speed, and a better one on site helps more
{ const make = (n: number, rank: number) => { const g = started(4); g.guide = undefined; Object.assign(g.stock, { metals: 400, mech: 60, elec: 60, water: 90, oxygen: 90, food: 90 }); g.crew.forEach((p, i) => { p.away = i ? 99 : 0; p.skill = rank ? 'builder' : 'botanist'; p.rank = rank || 1; });
    g.robots = n; const a = spot(g, 'solar', 2)!, b = build(g, 'solar', a.q, a.r, 2)!; delete b.need; b.todo = b.total = 100; g.bots = []; muster(g); g.bots.forEach(r => { r.at = b.id; r.site = b.id; }); g.crew[0].trip = { at: b.id, far: 0, gone: 0 }; g.hour = 10; return { g, b }; };
  const hour = (n: number, rank: number, led: number) => { const { g, b } = make(n, rank); robotsHour(g, led, 2.5); return 100 - b.todo; }, one = hour(1, 0, 1), near = (a: number, x: number) => Math.abs(a / one - x) < 1e-6;
  ok('speed goes with the number of robots', near(hour(2, 0, 2), 2) && near(hour(4, 0, 4), 4)); ok('robots nobody watches work at half speed', near(hour(4, 0, 2), 3) && hour(4, 0, 0) === 0, hour(4, 0, 2) / one);
  ok('better supervisors help more', near(hour(1, 1, 1), 1.15 / 1.1) && near(hour(1, 3, 1), 1.25 / 1.1));
  const { g, b } = make(4, 0), e = economy(g), s = botStatus(g, e.led, 2.5); ok('all four get work', e.led === 2 && e.sites[b.id] === 4 && e.force[b.id] === 3 && s.length === 4 && s.every(x => !x.idle && x.text.startsWith('Building the ')), [e.led, e.sites, e.force, s]);
  b.todo = 0; ok('and are free without', botStatus(g, e.led, 2.5).every(x => x.idle)); }
// Ships that arrive together
for (const pads of [0, 1, 2]) {
  const g = JSON.parse(JSON.stringify(c)) as Game; Object.assign(g.stock, { metals: 400, mech: 90, elec: 90 }); g.choice = null; g.storm = null; g.heaps = []; g.buildings = g.buildings.filter(b => b.type !== 'pad');
  for (let i = 0; i < pads; i++) { const n = sizesOf('pad')[0], p = spot(g, 'pad', n)!; finish(g, build(g, 'pad', p.q, p.r, n)!); }
  g.ships = [1, 2, 3].map(i => ({ id: 9000 + i, name: 'Ares ' + (90 + i), left: g.turn - 6, months: 7, due: g.turn + 1, paid: 0, aboard: [], cargo: { metals: 10 }, troubled: true }));
  let down: Ship[] = []; for (let i = 0; i < 24 * 31 && !down.length; i++) { down = nextHour(g).landed; g.choice = null; }
  const at = down.map(s => [...g.buildings, ...g.heaps].find(p => p.id === s.at)!);
  ok(`three ships land apart, ${pads} pads`, down.length === 3 && at.every((a, i) => !!a && at.every((b, j) => i === j || dist(a, b) >= 2)), at.map(a => a && [a.id, a.q, a.r]));
  ok(`every pad is used, ${pads}`, at.filter(a => 'type' in a).length === pads && at.every(a => !!a.out?.metals && a.out.metals >= (pads ? 12 : 6)));
}
// Leisure
{ const g = JSON.parse(JSON.stringify(c)) as Game; Object.assign(g.stock, { metals: 400, mech: 90, elec: 90, food: 95, water: 95, oxygen: 95 }); g.kits = 0; g.robots = 4; g.storm = null; g.choice = null; g.charge = 1e6;
  const put = (t: BuildingId, size = 1) => { const p = spot(g, t, size); if (!p) return undefined; const b = build(g, t, p.q, p.r, size); if (b) finish(g, b); return b; };
  g.techs = []; ok('fun needs research, a restaurant does not', canBuildType(g, 'cafe', 1) === '' && (['pool', 'gym', 'cinema'] as const).every(t => canBuildType(g, t, 1).startsWith('Research')), [g.techs, canBuildType(g, 'cafe', 1)]);
  g.techs = [...TECH_ORDER]; const roomy = put('dome', 2); for (const t of ['solar', 'solar', 'solar'] as const) put(t, 3); for (const x of g.buildings) { x.broken = false; x.on = true; }
  const before = economy(g), had = before.fun.filter(t => t === 'park').length, seen: number[] = [before.morale]; for (const t of ['cafe', 'pool', 'gym', 'cinema'] as const) { ok('there is room for a ' + t, !!put(t)); seen.push(economy(g).morale); }
  ok('each lifts morale', !!roomy && seen.every((x, i) => !i || x > seen[i - 1]), seen); ok('kinds are counted once', economy(g).fun.length === had + 4 && (put('cafe'), economy(g).fun.length === had + 4), [had, before.fun, economy(g).fun]);
  const cafe = g.buildings.find(b => b.type === 'cafe')!, all = economy(g).morale; cafe.on = false; ok('a closed one does not', economy(g).morale < all); }
// Everyone has a health and a morale of their own, and the colony's are the averages
{ const g = started(6, 'easy'); for (let i = 0; i < 9; i++) { botTurn(g); endTurn(g); } const mean = (f: (p: Person) => number) => g.crew.reduce((n, p) => n + f(p), 0) / g.crew.length;
  ok('people differ', new Set(g.crew.map(p => moraleOf(g, p))).size > 1 && new Set(g.crew.map(p => Math.round((p.dh || 0) * 10))).size > 1, g.crew.map(p => [p.dh, p.dm])); ok('around the average', Math.abs(mean(p => p.dh!)) < 1e-6 && Math.abs(mean(p => p.dm!)) < 1e-6);
  const weak = g.crew[3]; hurt(weak, 60); ok('the weakest go first', lose(g, 1)[0] === weak); const why = feelingsIn(g, economy(g)); ok('and each has reasons', g.crew.every(p => why(p).length > 0)); }
ok('names of dome sizes', [0, 1, 2, 3, 4].map(n => sizedName('dome', n)).join() === 'Small air dome,Medium air dome,Large air dome,Extra large air dome,Huge air dome' && sizedName('solar', 1) === 'Small solar array');
// The smallest dome
{ const g = started(4); Object.assign(g.stock, { metals: 200, mech: 30, elec: 30 }); g.kits = 0; const at = spot(g, 'dome', 0)!, m = g.stock.metals, b = build(g, 'dome', at.q, at.r, 0)!; finish(g, b);
  ok('a small dome has six plots', b.level === 0 && plots(g) === 6 && g.stock.metals === m - 14 && powerOf(g, b) === -1, [plots(g), powerOf(g, b)]);
  ok('a habitat fits inside', places(g, 'habitat', 1).length > 0); const why = canUpgrade(g, b); if (!why) { upgrade(g, b); finish(g, b); } ok('it grows to a medium one', !!why || b.level === 1 && plots(g) === 18, why); }
// The building queue
{ const g = started(4); Object.assign(g.stock, { metals: 400, mech: 60, elec: 60, water: 90, oxygen: 90, food: 90 });
  const put = (t: BuildingId, n = 1) => { const p = places(g, t, n)[0]; return build(g, t, p.q, p.r, n)!; };
  const a = put('solar'), b = put('depot'), c = put('mine'), ids = () => queue(g).map(x => x.id).join();
  ok('things wait in the order they were started', ids() === [a, b, c].map(x => x.id).join());
  ok('the last can go first', moveInLine(g, c, 0) && ids() === [c, a, b].map(x => x.id).join()); ok('no move is no change', !moveInLine(g, c, -3) && !moveInLine(g, b, 99));
  const sent = economy(g).sites; ok('and gets the robots', (sent[c.id] || 0) >= (sent[a.id] || 0) && sent[c.id] > 0, sent);
  const was = c.todo; for (let i = 0; i < 5; i++) nextDay(g); ok('which build it', c.todo < was);
  finish(g, a); ok('finished ones leave the line', a.line === undefined && queue(g).length === 2);
  ok('nothing else moves', !moveInLine(g, a, 0)); const why = canUpgrade(g, a); if (!why) { upgrade(g, a); ok('an extension joins the end', queue(g)[2] === a); }
  const old = JSON.parse(JSON.stringify(g)) as Game; old.buildings.forEach(x => { delete x.line; }); ok('old colonies keep their order', queue(migrate(old)!).every((x, i, l) => !i || old.buildings.indexOf(l[i - 1]) < old.buildings.indexOf(x)));
  // A room in a dome that is still going up waits, wherever it stands in line.
  const h = started(5), at = places(h, 'dome', 1)[0], dome = build(h, 'dome', at.q, at.r, 1)!, in1 = places(h, 'habitat', 1)[0];
  if (in1) { const r = build(h, 'habitat', in1.q, in1.r, 1)!; moveInLine(h, r, 0); const s = economy(h).sites; ok('a room waits for its dome', !s[r.id] && s[dome.id] > 0, s); } }
// Robots walk, fetch and carry
{ const g = started(4); Object.assign(g.stock, { metals: 100, mech: 30, elec: 30, water: 90, oxygen: 90, food: 90 }); g.kits = 0;
  const p = spot(g, 'solar', 2)!, b = build(g, 'solar', p.q, p.r, 2)!, cost = buildCost('solar', 2), hub = g.buildings[0], all = cost.metals + cost.mech + cost.elec;
  ok('what is paid for still lies in the stores', g.stock.metals === 100 - cost.metals && lying(g).metals === 100 && materials(g, b).left === all);
  let early = false, most = 0, hours = 0; const far = walk(g, hub, b);
  while (!materials(g, b).ready && hours < 500) { nextHour(g); hours++; if (b.todo < b.total) early = !materials(g, b).ready; for (const r of g.bots) most = Math.max(most, cubes(r.load || {}).length); const m = materials(g, b); if (Math.abs(m.all - all) > 1e-6) early = true; }
  ok('no work before everything is there', !early && materials(g, b).here === all, materials(g, b)); ok('two cubes at most', most > 0 && most <= 2, most);
  ok('carrying takes the time to walk', hours >= far && hours <= far * 4 + 2, [hours, far]);
  let n = 0; while (b.todo > 0 && n < 5000) { nextHour(g); n++; } const quick = n; ok('then it gets built', b.todo === 0 && !b.got && n > 24, n);
  // The same again with only one robot there: it takes longer.
  const c = build(g, 'solar', ...((s: { q: number; r: number }) => [s.q, s.r] as const)(spot(g, 'solar', 2)!), 2)!; for (let i = 0; i < 30; i++) nextHour(g); const m = lying(g).metals!; demolish(g, c);
  ok('calling it off gives everything back', Math.abs(lying(g).metals! - g.stock.metals) < 1e-6 && g.stock.metals >= m - 1e-6, [m, g.stock.metals]); for (let i = 0; i < 96; i++) { g.choice = null; nextHour(g); } ok('and what was on the way comes back', g.bots.every(r => !r.load) && !g.heaps.length, g.bots); ok('one build took days', quick < 24 * 40, quick);
  ok('goods come in cubes of five', cubes({ metals: 12, elec: 3 }).map(x => x.kind + x.n).join() === 'metals5,metals5,metals2,elec3');
  // The nearest store is used.
  const far2 = places(g, 'depot', 1).sort((x, y) => dist(y, hub) - dist(x, hub))[0], d = build(g, 'depot', far2.q, far2.r, 1)!; finish(g, d); g.stock.metals = 60; g.choice = null;
  const at = places(g, 'solar', 1).sort((x, y) => dist(x, d) - dist(y, d))[0], s = build(g, 'solar', at.q, at.r, 1)!; let used = false; for (let i = 0; i < 200 && s.todo > 0; i++) { g.choice = null; nextHour(g); used ||= g.bots.some(r => r.at === d.id && !!r.load); } ok('robots use the nearest depot', used);
  g.choice = null; const saved = JSON.stringify(g), one = JSON.parse(saved) as Game, two = JSON.parse(saved) as Game; for (let i = 0; i < 100; i++) { nextHour(one); nextHour(two); one.choice = two.choice = null; } ok('the same again gives the same', one.day * 24 + one.hour !== g.day * 24 + g.hour && JSON.stringify(one) === JSON.stringify(two)); }
// Everything that has to be carried
{ const g = started(4); Object.assign(g.stock, { metals: 300, mech: 40, elec: 40, water: 90, oxygen: 90, food: 90 }); g.kits = 0; const hub = g.buildings[0], hours = (n: number, until = () => false) => { let i = 0; while (i < n && !until()) { g.choice = null; g.storm = null; g.health = 90; Object.assign(g.stock, { water: 80, oxygen: 80, food: 80 }); nextHour(g); i++; } return i; };
  const p = spot(g, 'mine', 2)!, mine = build(g, 'mine', p.q, p.r, 2)!; finish(g, mine); g.stock.metals = 20; const m0 = g.stock.metals; hours(24 * 5);
  ok('ore waits at the mine', (mine.out?.metals || 0) > 0 && g.stock.metals === m0, [mine.out, g.stock.metals]); hours(24 * 60, () => g.stock.metals > m0); ok('until robots bring it in', g.stock.metals > m0);
  mine.out = { metals: 60 }; ok('a full yard stops the mine', economy(g).run[mine.id].why.includes('yard')); delete mine.out;
  g.robots = 0; hours(24 * 3); ok('without robots people carry', g.stock.metals > m0 && !mine.out); g.robots = 4;
  // A ship: cargo on the ground, people on foot
  const ship = g.ships[0], due = ship.due; Object.assign(g, { turn: due - 1, day: 29 }); g.autoRepair = false; const food = g.stock.food, was = g.crew.length; hours(24 * 2, () => !g.ships.length); const heap = g.heaps[0];
  ok('cargo lies where the ship came down', !!heap && units(heap.out) > 40 && g.stock.metals < 60 && g.stock.food <= food, [heap, g.stock]); const fresh = g.crew.slice(was);
  ok('newcomers walk', fresh.length === 6 && fresh.every(x => x.trip?.arriving) && !Object.values(economy(g).jobs).flat().some(x => fresh.includes(x))); hours(72); ok('and get home', fresh.every(x => !x.trip?.arriving));
  ok('nothing is built on cargo', !g.heaps.length || !units(g.heaps[0].out) || canPlace(g, 'solar', heap.q, heap.r, 1).startsWith('Cargo')); hours(24 * 40, () => !g.heaps.length); ok('robots clear it', !g.heaps.length, g.heaps);
  // Taking down
  const s0 = spot(g, 'solar', 2)!; g.stock.metals = 60; const sun = build(g, 'solar', s0.q, s0.r, 2)!; finish(g, sun); const had = g.stock.metals; demolish(g, sun);
  ok('taking down takes time', g.buildings.includes(sun) && !economy(g).run[sun.id].rate && sun.todo > 0 && g.stock.metals === had); ok('and can be stopped', keep(g, sun) && economy(g).run[sun.id].why !== 'Being taken down'); demolish(g, sun); const back = Math.floor(buildCost('solar', 2).metals / 2);
  delete mine.out; mine.on = false; hours(24 * 90, () => !g.buildings.includes(sun)); ok('it goes', !g.buildings.includes(sun)); ok('half the metals lie there', g.heaps.some(x => x.id === sun.id && x.out?.metals === back)); hours(24 * 20, () => !g.heaps.length && g.bots.every(r => !r.load)); ok('and come back', Math.abs(g.stock.metals - had - back) < 1e-6, [g.stock.metals, had, back]);
  // Roads
  // Trips take as long as the way they really go.
  { const x = JSON.parse(JSON.stringify(g)) as Game; let legs = 0, wrong = 0, inside = 0, near = 0, still = 0, kept = 0; const seen = new Set<string>(), times: number[] = [];
    Object.assign(x.stock, { metals: 200, mech: 60, elec: 60 }); for (const type of ['solar', 'depot', 'solar'] as const) { const t = spot(x, type, 1)!; build(x, type, t.q, t.r, 1); }
    x.robots = 8; for (let i = 0; i < 24 * 12; i++) {
      x.choice = null; x.storm = null; x.health = 90; const was = x.bots.map(r => whereIs(x, r)); nextHour(x); const top = vigour(x) * WALK * TILE * 2 + 0.03;
      x.bots.forEach((r, j) => {
        const t = lastHour(r)!, end = whereIs(x, r); if (was[j] && Math.hypot(t[0].x - was[j].x, t[0].z - was[j].z) > 0.02 || Math.hypot(t[t.length - 1].x - end.x, t[t.length - 1].z - end.z) > 0.02) still++;
        let run = 0; for (let k = 1; k < t.length; k++) { run += Math.hypot(t[k].x - t[k - 1].x, t[k].z - t[k - 1].z); if (t[k].t < t[k - 1].t - 1e-9) wrong++; } if (run > top) wrong++;
        const id = j + ':' + JSON.stringify(r.way); if (!r.way || seen.has(id)) return; seen.add(id); legs++; if (blocked(x, r.way)) inside++;
        const long = r.way.reduce((n, p, k) => (k ? n + Math.hypot(p[0] - r.way![k - 1][0], p[1] - r.way![k - 1][1]) : 0), 0), slow = r.far * WALK * TILE; if (slow < long * 0.49 || slow > long * 1.51 + 0.05) wrong++; times.push(r.far);
      });
      // As a colony saved before 0.18.1, with robots on their way.
      const goal = x.bots.map(r => r.to); if (goal.filter(t => t !== undefined).length > 3 && !kept++) {
        const old = migrate(JSON.parse(JSON.stringify(x)) as Game)!; for (const r of old.bots) { delete r.way; delete r.spot; delete r.next; }
        nextHour(old); ok('old colonies go on', old.bots.every((r, k) => goal[k] === undefined || r.at === goal[k] || r.to === goal[k] && !!r.way), { goal, now: old.bots.map(r => [r.at, r.to, r.far]) });
      }
      const at = x.bots.map(r => r.next || r.spot!).filter(Boolean); at.forEach((a, j) => at.slice(j + 1).forEach(c => { if (Math.hypot(a.x - c.x, a.z - c.z) < 0.45) near++; }));
    }
    ok('robots keep their speed', legs > 10 && kept > 0 && !wrong, { legs, wrong, kept }); ok('they go around buildings', !inside, inside); ok('they never jump', !still, still); ok('each has a place to stand', !near, near); }
  { const x = started(4), h = x.buildings[0]; muster(x); const b = build(x, 'solar', ...(t => [t.q, t.r] as const)(Object.values(x.tiles).filter(t => !canPlace(x, 'solar', t.q, t.r, 1)).sort((a, b) => dist(a, h) - dist(b, h))[0]), 1)!;
    const all = beside(x, h).map(n => awayFrom(x, { n: n.id, x: n.x, z: n.z }, b)!); ok('it is further from the far side of the lander', Math.max(...all) > Math.min(...all) + 3, [Math.min(...all), Math.max(...all)]); }
  const far = Object.values(g.tiles).filter(t => !canPlace(g, 'solar', t.q, t.r, 1)).sort((a, b) => dist(b, hub) - dist(a, hub))[0], shed = build(g, 'solar', far.q, far.r, 1)!, slow = walk(g, hub, shed), path = routeRoad(g, hub, shed);
  ok('a road finds its way', path.length > 0 && path.every((h, i) => !i || dist(h, path[i - 1]) === 1), path); const road = buildRoad(g, path)!; ok('it costs no materials', !road.need && road.todo > 0); finish(g, road); const now = walk(g, hub, shed); ok('and is quicker', now < slow, [slow, now]);
  ok('only one road at a place', !routeRoad(g, hub, shed).length && stepCost(g, path[0]) === 1); const on = path.find(h => !canPlace(g, 'wind', h.q, h.r, 1)); if (on) { const n = road.path!.length; build(g, 'wind', on.q, on.r, 1); ok('buildings may take its place', !road.path!.some(h => h.q === on.q && h.r === on.r) && road.path!.length === n - 1); }
  // Night, dust and batteries
  g.hour = 12; const day = vigour(g); g.hour = 23; const night = vigour(g); g.storm = { left: 1, strength: 0.8 }; ok('slower at night and in dust', day === 1 && night < 1 && vigour(g) < night); g.storm = null;
  for (const r of g.bots) r.used = BATTERY; hours(30, () => g.bots.every(r => r.low)); ok('empty robots charge', g.bots.some(r => r.low)); hours(24 * 6, () => !g.bots.some(r => r.low)); ok('and go on', !g.bots.some(r => r.low));
  // A supervisor on the spot
  g.stock.metals = 90; const t = spot(g, 'solar', 2)!, b = build(g, 'solar', t.q, t.r, 2)!; moveInLine(g, b, 0); ok('nobody there yet', !bonus(g, b)); hours(24 * 8, () => bonus(g, b) > 0); ok('a supervisor walks over', bonus(g, b) > 0);
  while (!materials(g, b).ready) hours(1); hours(24); const one = JSON.parse(JSON.stringify(g)) as Game, two = JSON.parse(JSON.stringify(g)) as Game, sb = (x: Game) => x.buildings.find(y => y.id === b.id)!; const a0 = b.todo; nextHour(one); for (const x of two.crew) delete x.trip; nextHour(two);
  ok('work goes faster beside them', a0 - sb(one).todo > (a0 - sb(two).todo) * 1.1 && sb(two).todo < a0, [a0 - sb(one).todo, a0 - sb(two).todo]); ok('everyone has a home', homes(g).size === g.crew.length);
  // Robots see a building through: nobody leaves in the last hours, even with an empty battery
  { const x = JSON.parse(JSON.stringify(g)) as Game, s = x.buildings.find(y => y.id === b.id)!, at = () => x.bots.filter(r => r.at === s.id && r.to === undefined).length; let left = 0, h = 0, crew = at(); const first = crew;
    s.todo = Math.min(s.todo, 0.3); for (const r of x.bots) if (r.at === s.id) r.used = BATTERY; for (; h < 72 && s.todo > 0; h++) { nextHour(x); x.choice = null; if (s.todo > 0 && at() < crew) left++; crew = at(); }
    ok('robots stay until it is done', first > 0 && !left && s.todo <= 0, { first, left, h, todo: s.todo }); }
  const sum: Record<string, number> = {}; pour({ metals: 3 }, sum); pour({ metals: 2, elec: 1 }, sum); ok('loads add up', sum.metals === 5 && sum.elec === 1); }
console.log(bad ? bad + ' of ' + n + ' checks failed' : 'all ' + n + ' checks passed');
process.exitCode = bad ? 1 : 0;
