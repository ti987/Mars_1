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


// The research tree: fields from top to bottom, tiers from left to right.
import { FIELDS, FIELD_ORDER, Field, TECHS, TECH_ORDER, TechId } from '../sim/data';
import { Game, has } from '../sim/state';
import { canResearch } from '../sim/actions';
import { ICON } from './icons';

// Sizes in pixels. The lines are drawn in the same units as the cards.
const W = 232, H = 70, GAPX = 58, GAPY = 12, LANE = 46, LEFT = 14;
const HUE: Record<Field, string> = { life: '#6fd0f5', power: '#ffd05a', industry: '#ff9a62', building: '#a9df8d', science: '#d3a8ff' };
const SIGN: Record<Field, string> = { life: 'water', power: 'power', industry: 'mech', building: 'build', science: 'research' };
const LANE_H = LANE + 2 * H + GAPY + 16;
const at = (t: TechId) => { const d = TECHS[t]; return { x: LEFT + (d.tier - 1) * (W + GAPX), y: FIELD_ORDER.indexOf(d.field) * LANE_H + LANE + d.row * (H + GAPY) }; };
const n0 = (v: number) => String(Math.round(v));
/** Everything a technology builds on, however far back. */
function roots(t: TechId, out = new Set<TechId>()): Set<TechId> { for (const n of TECHS[t].needs || []) if (!out.has(n)) { out.add(n); roots(n, out); } return out; }
export const hueOf = (t: TechId) => HUE[TECHS[t].field];

export function tree(g: Game, science: number, chosen: TechId | null, pics: Record<string, string>): string {
  const way = chosen ? roots(chosen) : new Set<TechId>(), width = LEFT * 2 + 4 * W + 3 * GAPX, height = FIELD_ORDER.length * LANE_H;
  const lines: string[] = [];
  for (const t of TECH_ORDER) for (const n of TECHS[t].needs || []) {
    const a = at(n), b = at(t), x = a.x + W, y = a.y + H / 2, y2 = b.y + H / 2, bend = Math.max(34, (b.x - x) * 0.5);
    const lit = way.has(n) && (t === chosen || way.has(t)), state = lit ? 'lit' : has(g, t) ? 'done' : has(g, n) ? 'open' : '';
    lines.push(`<path class="${state}" style="--hue:${HUE[TECHS[n].field]}" d="M${x} ${y}C${x + bend} ${y} ${b.x - bend} ${y2} ${b.x} ${y2}"/>`);
  }
  // Lit lines last, so that nothing crosses over them.
  lines.sort((a, b) => Number(a.includes('"lit"')) - Number(b.includes('"lit"')));
  const lanes = FIELD_ORDER.map((f, i) => { const list = TECH_ORDER.filter(t => TECHS[t].field === f), n = list.filter(t => has(g, t)).length;
    return `<section class="lane" style="--hue:${HUE[f]};top:${i * LANE_H}px;height:${LANE_H - 8}px"><h3>${ICON[SIGN[f]]}${FIELDS[f]} <small>${n} of ${list.length}</small></h3></section>`; }).join('');
  const cards = TECH_ORDER.map(t => {
    const d = TECHS[t], p = at(t), known = has(g, t), why = canResearch(g, t), now = g.research === t, part = Math.min(1, g.science / d.cost);
    const state = known ? 'known' : now ? 'now' : why ? 'shut' : 'ready', text = known ? 'Done' : now ? `${n0(Math.min(g.science, d.cost))} of ${d.cost} points` : d.cost + ' points';
    return `<button data-do="tech:${t}" class="tech ${state} ${way.has(t) ? 'way' : ''}" style="--hue:${HUE[d.field]};--part:${n0(part * 100)}%;left:${p.x}px;top:${p.y}px" aria-pressed="${chosen === t}" aria-label="${d.name}, ${text}${why && !known ? ', ' + why : ''}"><span class="hex"><img src="${pics[t] || ''}" alt=""></span><b>${d.name}</b><small>${text}</small></button>`;
  }).join('');
  return `<div class="treebox" data-scroll="tree"><div class="tree" style="width:${width}px;height:${height}px">${lanes}<svg class="links" viewBox="0 0 ${width} ${height}" style="width:${width}px;height:${height}px" aria-hidden="true">${lines.join('')}</svg>${cards}</div></div>${detail(g, science, chosen, pics)}`;
}
/** What the chosen one does, and what it takes. */
function detail(g: Game, science: number, t: TechId | null, pics: Record<string, string>): string {
  if (!t) return '<div class="about"><p>Select a technology to study it. Lines show what it builds on, and some need knowledge from several fields.</p></div>';
  const d = TECHS[t], left = Math.max(0, d.cost - g.science), months = Math.max(1, Math.ceil(left / Math.max(0.1, science)));
  const chips = (list: TechId[]) => list.map(n => `<button data-do="tech:${n}" class="chip ${has(g, n) ? 'have' : ''}" style="--hue:${hueOf(n)}">${has(g, n) ? '\u2713 ' : ''}${TECHS[n].name}</button>`).join('');
  const next = TECH_ORDER.filter(x => TECHS[x].needs?.includes(t));
  const state = has(g, t) ? '<p class="good">Your colony knows this.</p>' : g.research === t ? `<p class="now">Being studied. About ${months} ${months === 1 ? 'month' : 'months'} to go.</p>` : canResearch(g, t) ? `<p class="warn">${canResearch(g, t)}.</p>` : '';
  return `<div class="about" style="--hue:${hueOf(t)}"><span class="hex big"><img src="${pics[t] || ''}" alt=""></span><div><h3>${d.name} <small>${FIELDS[d.field]}, tier ${d.tier}</small></h3><p>${d.desc}</p>${state}<div class="chips">${d.needs ? `<span>Builds on</span>${chips(d.needs)}` : ''}${next.length ? `<span>Leads to</span>${chips(next)}` : ''}</div></div></div>`;
}
/** A card for a new discovery. `age`: seconds since it was made, so that redrawing does not start it over. */
export function discovery(g: Game, t: TechId, age: number, pics: Record<string, string>): string {
  const next = TECH_ORDER.filter(x => TECHS[x].needs?.includes(t) && !canResearch(g, x));
  const rays = Array.from({ length: 12 }, (_, i) => `<path transform="rotate(${i * 30})" d="M0 0L-9 -120L9 -120z"/>`).join('');
  return `<button class="found" data-do="open:research" style="--hue:${hueOf(t)};--age:-${age.toFixed(2)}s"><span class="art"><svg viewBox="-110 -110 220 220" aria-hidden="true">${rays}</svg><span class="hex big"><img src="${pics[t] || ''}" alt=""></span></span><span><small>New technology</small><b>${TECHS[t].name}</b><span>${TECHS[t].desc}</span>${next.length ? `<small>Now open to study: ${next.map(n => TECHS[n].name).join(', ')}</small>` : ''}</span></button>`;
}
