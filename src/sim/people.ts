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

// The people of the colony: who they are, what they know, and how they learn.
import { RANK_MONTHS, SKILLS, SkillId } from './data';
import { Game, say } from './state';
import { pick, rand } from './rng';
import type { Trip } from './robots';

export interface Person {
  id: number; name: string; home: string;
  skill: SkillId | null;                    // null for children
  rank: number; months: number;             // months worked in their own field
  since: number; born?: boolean;            // turn they arrived, or were born here
  pin?: number;                             // building the player sent them to
  away?: number;                            // cannot work before this turn
  /** On foot: home from the ship (no work until then), or out to the building site to supervise. */
  trip?: Trip & { arriving?: boolean };
  /** How far their health and morale are above or below those of the colony, which are the average. */
  dh?: number; dm?: number;
}
// Family names go with given names from the same place.
const PLACES: { homes: string; given: string; family: string }[] = [
  { homes: 'Nairobi|Mombasa', given: 'Wanjiru|Kamau|Achieng|Otieno|Njeri|Baraka|Zawadi|Kiptoo', family: 'Mwangi|Odhiambo|Kariuki|Wambui|Cheruiyot|Kimani' },
  { homes: 'Lagos|Accra', given: 'Adaeze|Chidi|Folake|Emeka|Ama|Kofi|Ngozi|Tunde', family: 'Okonkwo|Adeyemi|Mensah|Balogun|Boateng|Eze' },
  { homes: 'Osaka|Sapporo|Yokohama', given: 'Haruka|Ren|Yuki|Kaito|Aoi|Sota|Mio|Daichi', family: 'Tanaka|Mori|Fujita|Okada|Shimizu|Hayashi' },
  { homes: 'Pune|Chennai|Kolkata', given: 'Ananya|Arjun|Meera|Rohan|Kavya|Vikram|Isha|Nikhil', family: 'Iyer|Deshpande|Banerjee|Nair|Kulkarni|Reddy' },
  { homes: 'Recife|Curitiba|Lisbon', given: 'Beatriz|Rafael|Camila|Thiago|Larissa|Mateus|Ines|Duarte', family: 'Almeida|Barbosa|Ferreira|Nogueira|Teixeira|Moreira' },
  { homes: 'Lima|Oaxaca|Valencia', given: 'Lucia|Diego|Ximena|Mateo|Paloma|Andres|Elena|Joaquin', family: 'Quispe|Herrera|Salazar|Mendoza|Fuentes|Navarro' },
  { homes: 'Bergen|Uppsala|Tampere', given: 'Astrid|Leif|Sanna|Eero|Ingrid|Nils|Freja|Aksel', family: 'Lindqvist|Halvorsen|Korhonen|Dahl|Nyberg|Solberg' },
  { homes: 'Leeds|Halifax|Dunedin', given: 'Imogen|Callum|Freya|Rory|Tessa|Owen|Hazel|Ewan', family: 'Whitaker|MacLeod|Ashworth|Pryce|Fraser|Holloway' },
  { homes: 'Tucson|Detroit|Tulsa', given: 'Maya|Isaiah|Naomi|Wyatt|Jada|Caleb|Ruth|Darnell', family: 'Whitfield|Begay|Carter|Hollis|Freeman|Sutton' },
  { homes: 'Chengdu|Xiamen|Taipei', given: 'Meilin|Haoran|Yating|Junjie|Xinyi|Zihan|Shufen|Kai', family: 'Zhao|Lin|Huang|Xu|Deng|Guo' },
  { homes: 'Amman|Alexandria|Tunis', given: 'Layla|Karim|Noor|Tariq|Salma|Yusuf|Dina|Omar', family: 'Haddad|Mansour|Khoury|Nasser|Saleh|Aziz' },
  { homes: 'Krakow|Lyon|Trieste', given: 'Zofia|Marek|Colette|Luc|Chiara|Matteo|Hanna|Emil', family: 'Nowak|Zielinski|Marchand|Lefevre|Conti|Moretti' },
  { homes: 'Busan|Hanoi|Cebu', given: 'Jiwoo|Minh|Linh|Hyun|Lan|Rafa|Seoyeon|Tala', family: 'Park|Nguyen|Tran|Yoon|Santos|Reyes' },
];

export function makePerson(g: Game, skill: SkillId | null, rank = 1): Person {
  const taken = new Set([...g.crew, ...g.ships.reduce<Person[]>((l, s) => l.concat(s.aboard), [])].map(p => p.name).concat(g.lost.map(p => p.name)));
  let name = '', home = '';
  for (let i = 0; i < 40 && (!name || taken.has(name)); i++) {
    const p = pick(g, PLACES);
    home = pick(g, p.homes.split('|'));
    name = pick(g, p.given.split('|')) + ' ' + pick(g, p.family.split('|'));
  }
  return { id: g.nextId++, name, home, skill, rank: skill ? rank : 0, months: RANK_MONTHS[rank], since: g.turn };
}
/** New arrivals are mostly freshly trained; one in five has done this before. */
export const recruit = (g: Game, skill: SkillId) => makePerson(g, skill, rand(g) < 0.2 ? 2 : 1);
export const firstName = (p: Person) => p.name.split(' ')[0];
export const canWork = (g: Game, p: Person) => !p.born && !p.trip?.arriving && (p.away || 0) <= g.turn;

/** A sensible mix for when nobody chose. */
export function mixedSkills(n: number): Partial<Record<SkillId, number>> {
  const order: SkillId[] = ['botanist', 'geologist', 'engineer', 'scientist', 'builder', 'botanist', 'geologist', 'doctor'], out: Partial<Record<SkillId, number>> = {};
  for (let i = 0; i < n; i++) { const s = order[i % order.length]; out[s] = (out[s] || 0) + 1; }
  return out;
}
export function add(g: Game, list: Person[]) {
  for (const p of list) { p.since = g.turn; g.crew.push(p); }
  g.people = g.crew.length;
}
const within = (n: number) => Math.round(Math.max(0, Math.min(100, n)));
export const healthOf = (g: Game, p: Person) => within(g.health + (p.dh || 0));
export const moraleOf = (g: Game, p: Person) => within(g.morale + (p.dm || 0));
export const hurt = (p: Person, n: number) => { p.dh = (p.dh || 0) - n; };
/** What lifts or lowers this person's spirits, next to what everyone shares. */
export function feelings(g: Game, p: Person, at: { field?: boolean; job?: boolean; boss?: boolean; homeless?: boolean }): [string, number][] {
  const out: [string, number][] = [], put = (t: string, n: number) => out.push([t, n]);
  if (at.homeless) put('has no bed of their own', -14);
  if (p.born) put('knows no other world', 8);
  else if ((p.away || 0) > g.turn) put('is away from their work', -4);
  else if (at.job) put(...(at.field ? ['works in their own field', 5] : ['works outside their field', -6]) as [string, number]);
  else if (at.boss) put('is out with the robots', 3);
  else put('has no work of their own', -5);
  if (!p.born && g.turn - p.since < 4 && p.since > 0) put('is still settling in', -4);
  if (healthOf(g, p) < 50) put('feels unwell', -8);
  return out;
}
/** One more day: everyone drifts to how their own life is, and the average stays that of the colony. */
export function daily(g: Game, of: (p: Person) => [string, number][]) {
  for (const p of g.crew) { p.dh = (p.dh || 0) * 0.98; p.dm = (p.dm || 0) + (of(p).reduce((n, x) => n + x[1], 0) - (p.dm || 0)) * 0.05; }
  settle(g);
}
export function settle(g: Game) {
  for (const k of ['dh', 'dm'] as const) { const mean = g.crew.reduce((n, p) => n + (p[k] || 0), 0) / Math.max(1, g.crew.length); for (const p of g.crew) p[k] = (p[k] || 0) - mean; }
}
/** Take people away for good, the weakest first. Their names are kept. */
export function lose(g: Game, n: number): Person[] {
  const gone: Person[] = [];
  for (let i = 0; i < n && g.crew.length; i++) {
    const least = Math.min(...g.crew.map(p => healthOf(g, p))), p = pick(g, g.crew.filter(x => healthOf(g, x) <= least));
    g.crew.splice(g.crew.indexOf(p), 1); gone.push(p); g.lost.push({ name: p.name, turn: g.turn });
  }
  g.people = g.crew.length;
  return gone;
}
/** One more month in their own field; true when it raised their rank. */
export function learn(g: Game, p: Person): boolean {
  p.months += g.techs.includes('training') ? 2 : 1;
  if (!p.skill || p.rank >= 3 || p.months < RANK_MONTHS[p.rank + 1]) return false;
  p.rank++;
  if (p.rank === 3) say(g, p.name + ' is now a master ' + SKILLS[p.skill].name.toLowerCase() + '.', 'good');
  return true;
}
export function namesOf(list: Person[], most = 3): string {
  const n = list.slice(0, most).map(p => p.name), more = list.length - n.length;
  if (more) return n.join(', ') + ' and ' + more + (more === 1 ? ' other' : ' others');
  return n.length > 1 ? n.slice(0, -1).join(', ') + ' and ' + n[n.length - 1] : n[0] || '';
}
export const countSkill = (list: Person[], s: SkillId) => list.filter(p => p.skill === s).length;
