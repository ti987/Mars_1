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

// Things that go wrong on the way to Mars.
// A missed course correction is worked out from the ship's real path; the rest is made up.
import { Game, Ship, say } from './state';
import { MARS, daysAt, position } from './orbits';
import { Path, along, flight, fuelFor, steer } from './transfer';
import { Person, firstName } from './people';
import { chance, pick, rand } from './rng';

export interface Way { label: string; note: string; can: boolean;
  /** The technology it still lacks. */
  lacks?: string; go: () => void }
/** Tonnes the small thrusters can manage without spare fuel. */
const THRUSTERS = 2;
const AU_KM = 149.597871;                    // million km

/** The path flown so far and ahead, part by part. */
export function legsOf(s: Ship): (Path & { from: number })[] {
  if (s.legs) return s.legs;
  const f = flight(s.left, s.months);
  return [{ from: s.left, r: f.r, lon: f.lon, vr: f.vr, vt: f.vt }];
}
export function shipAt(s: Ship, turn: number): Path {
  const legs = legsOf(s), leg = legs.filter(l => l.from <= turn).pop() || legs[0];
  return along(leg, daysAt(turn) - daysAt(leg.from));
}
/** The path of a ship whose last burn was off by some speed. */
export function drift(s: Ship, slip: number): Path & { from: number } {
  const l = legsOf(s)[0];
  return { ...l, vt: l.vt + slip };
}
/** What it takes to put a drifting ship right: on time, or in whichever other month costs least. */
export function corrections(g: Game, s: Ship, slip: number) {
  const d = drift(s, slip), now = along(d, daysAt(g.turn) - daysAt(s.left)), load = s.load ?? 40;
  const at = (due: number) => { const x = steer(now, g.turn, due); return { due, path: x.path, fuel: fuelFor(x.dv, load) }; };
  const others = [-1, 1, 2].map(k => s.due + k).filter(due => due > g.turn + 1).map(at).sort((a, b) => a.fuel - b.fuel);
  const m = position(MARS, daysAt(s.due)), p = along(d, daysAt(s.due) - daysAt(s.left));
  const miss = Math.hypot(p.r * Math.cos(p.lon) - m.r * Math.cos(m.lon), p.r * Math.sin(p.lon) - m.r * Math.sin(m.lon)) * AU_KM;
  return { drift: d, onTime: at(s.due), other: others[0], miss };
}

const crewed = (s: Ship) => s.aboard.length > 0;
const skilled = (s: Ship, skill: string) => s.aboard.find(p => p.skill === skill);
const tonnes = (n: number) => n + ' t of spare fuel';
const have = (s: Ship) => s.spare || 0;

interface Trouble {
  title: string; when: (g: Game, s: Ship) => boolean;
  text: (g: Game, s: Ship, p: Person | undefined, slip: number) => string;
  /** At least one way must always be open. */
  ways: (g: Game, s: Ship, p: Person | undefined, slip: number) => Way[];
}
export const TROUBLES: Record<string, Trouble> = {
  course: {
    title: 'Off course', when: (g, s) => g.turn - s.left <= 3,
    text: (g, s, _p, slip) => {
      const c = corrections(g, s, slip);
      return `The engine of ${s.name} cut out ${slip < 0 ? 'early' : 'late'}, and it is flying ${Math.round(Math.abs(slip) * 1000)} m/s too ${slip < 0 ? 'slow' : 'fast'}. On this path it would miss Mars by ${Math.round(c.miss)} million km. The longer it flies like this, the more fuel it takes to put right.`;
    },
    ways: (g, s, _p, slip) => {
      const c = corrections(g, s, slip), other = c.other, extra = other ? Math.max(0, other.fuel - THRUSTERS) : 0;
      const turnTo = (x: { due: number; path: Path }) => { s.legs = [c.drift, { ...x.path, from: g.turn }]; s.due = x.due; };
      const list: Way[] = [{ label: 'Correct it now', note: `Uses ${tonnes(c.onTime.fuel)}, lands on time`, can: have(s) >= c.onTime.fuel,
        go: () => { s.spare = have(s) - c.onTime.fuel; turnTo(c.onTime); say(g, s.name + ' is back on course and on time.', 'good'); } }];
      if (other && extra < c.onTime.fuel) {
        const k = other.due - s.due, when = (Math.abs(k) === 1 ? 'a month ' : Math.abs(k) + ' months ') + (k > 0 ? 'late' : 'early');
        list.push({ label: 'Arrive ' + when, note: extra ? `Uses ${tonnes(extra)}` : 'The small thrusters can manage that', can: have(s) >= extra,
          go: () => { s.spare = have(s) - extra; turnTo(other); say(g, s.name + ' will land ' + when + '.'); } });
      }
      list.push({ label: 'Burn the landing fuel', note: 'Lands on time, but hard: 40% of the cargo is lost', can: true,
        go: () => { s.hard = true; turnTo(c.onTime); say(g, s.name + ' is back on course, but has little fuel left to land with.', 'bad'); } });
      return list;
    },
  },
  valve: {
    title: 'Fuel is leaking', when: (_g, s) => crewed(s) && have(s) >= 2,
    text: (_g, s, p) => `A valve on ${s.name} is stuck open and the spare fuel is streaming into space. ${p!.name} offers to go outside and close it.`,
    ways: (g, s, p) => [
      { label: `Send ${firstName(p!)} outside`, note: 'Saves the fuel. One in four gets hurt', can: true, go: () => {
        if (chance(g, 0.25)) { p!.away = s.due + 3; say(g, `${p!.name} closed the valve on ${s.name}, but was hurt and will need time to heal.`, 'bad'); }
        else say(g, `${p!.name} closed the valve on ${s.name} by hand.`, 'good');
      } },
      { label: 'Let it go', note: `Lose all ${tonnes(have(s))}`, can: true, go: () => { s.spare = 0; say(g, s.name + ' has lost its spare fuel.', 'bad'); } },
    ],
  },
  air: {
    title: 'Stale air', when: (_g, s) => crewed(s),
    text: (_g, s, p) => `The machine that cleans the air on ${s.name} has failed. ${p!.name} reports headaches all round.`,
    ways: (g, s) => {
      const e = skilled(s, 'engineer');
      if (e) return [{ label: `Let ${firstName(e)} rebuild it`, note: 'There is an engineer aboard', can: true, go: () => { e.months += 6; say(g, `${e.name} got the air on ${s.name} clean again, and learned a lot.`, 'good'); } }];
      return [{ label: 'Use parts from the cargo', note: 'Uses 5 mechanical parts', can: (s.cargo.mech || 0) >= 5, go: () => { s.cargo.mech! -= 5; say(g, `The air on ${s.name} is clean again.`, 'good'); } },
      { label: 'Make do', note: 'Passengers land 15% weaker', can: true, go: () => { s.worn = (s.worn || 0) + 15; say(g, `The passengers of ${s.name} make do with bad air.`, 'bad'); } }];
    },
  },
  burst: {
    title: 'Flare ahead of the ship', when: (_g, s) => crewed(s),
    text: (_g, s) => `The Sun has thrown a cloud of radiation straight at ${s.name}. Out there, nothing but the ship itself is in the way.`,
    ways: (g, s) => [
      { label: 'Turn the engines to the Sun', note: `Uses ${tonnes(1)}. The tanks shield everyone`, can: have(s) >= 1, go: () => { s.spare = have(s) - 1; say(g, `${s.name} hid its passengers behind its own tanks.`, 'good'); } },
      { label: 'Ride it out', note: 'Passengers land 12% weaker', can: true, go: () => { s.worn = (s.worn || 0) + 12; say(g, `The passengers of ${s.name} rode out a flare.`, 'bad'); } },
    ],
  },
  ill: {
    title: 'Someone is ill', when: (_g, s) => crewed(s),
    text: (_g, s, p) => { const d = s.aboard.find(x => x.skill === 'doctor' && x !== p); return `${p!.name} has fallen ill on ${s.name}, months from anywhere. ${d ? d.name + ' is a doctor, and aboard.' : 'There is no other doctor aboard.'}`; },
    ways: (g, s, p) => {
      const d = s.aboard.find(x => x.skill === 'doctor' && x !== p);
      if (d) return [{ label: `Leave it to ${firstName(d)}`, note: 'Lands healthy', can: true, go: () => { d.months += 6; say(g, `${d.name} nursed ${p!.name} back to health on ${s.name}.`, 'good'); } }];
      return [{ label: 'Follow advice from Earth', note: 'Even chance of landing healthy', can: true, go: () => {
        if (chance(g, 0.5)) say(g, `${p!.name} has recovered on ${s.name}.`, 'good');
        else { p!.away = s.due + 5; say(g, `${p!.name} got worse, and will need five months to recover on Mars.`, 'bad'); }
      } }, { label: 'Let them rest', note: 'Cannot work for two months after landing', can: true, go: () => { p!.away = s.due + 2; say(g, `${p!.name} is resting on ${s.name}.`); } }];
    },
  },
  cold: {
    title: 'The hold is freezing', when: (_g, s) => (s.cargo.elec || 0) >= 5,
    text: (_g, s) => `The heaters in the hold of ${s.name} have stopped. Electronics do not like deep cold.`,
    ways: (g, s) => {
      const n = Math.ceil(s.cargo.elec! * 0.4);
      return [
        { label: 'Burn fuel for heat', note: `Uses ${tonnes(2)}`, can: have(s) >= 2, go: () => { s.spare = have(s) - 2; say(g, `The hold of ${s.name} is warm again.`, 'good'); } },
        { label: 'Let it freeze', note: `Lose ${n} electrical parts`, can: true, go: () => { s.cargo.elec! -= n; say(g, `The cold ruined ${n} electrical parts on ${s.name}.`, 'bad'); } },
      ];
    },
  },
};

export const inFlight = (g: Game, s: Ship) => s.left < g.turn && s.due > g.turn;
/** Maybe something goes wrong on one ship. Each has at most one such moment; Ares 2 has none. */
export function maybeTrouble(g: Game, p: number) {
  if (g.choice) return;
  const ships = g.ships.filter(s => inFlight(g, s) && !s.troubled && s.name !== 'Ares 2');
  if (!ships.length || !chance(g, p * Math.min(3, ships.length))) return;
  const s = pick(g, ships), id = pick(g, Object.keys(TROUBLES).filter(k => TROUBLES[k].when(g, s)).concat(TROUBLES.course.when(g, s) ? ['course', 'course'] : []));
  if (!id) return;
  s.troubled = true;
  g.choice = { event: id, ship: s.id, person: s.aboard.length ? pick(g, s.aboard).id : undefined };
  if (id === 'course') g.choice.slip = (chance(g, 0.6) ? -1 : 1) * (0.04 + rand(g) * 0.05);
}
