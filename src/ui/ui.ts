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

import { BUILDINGS, BUILD_ORDER, BuildingId, CARGO, CARGO_ORDER, CargoId, DIFFICULTY, GOAL_MONTHS, GOAL_PEOPLE, MAX_LEVEL, ROUTES, RouteId, STOCKS, Stock, TECHS, TECH_ORDER, TERRAIN_NAME, TERRAIN_NOTE, TechId } from '../sim/data';
import { Game, Tile, buildingAt, has, land, newGame, running, siteScore } from '../sim/state';
import { Economy, crewOf, economy, outputFactor, powerOf } from '../sim/economy';
import { Manifest, build, buildCost, canBuildType, canLaunch, canPlace, canResearch, canUpgrade, demolish, launch, repair, repairCost, setResearch, shipCost, upgrade } from '../sim/actions';
import { MILESTONE_LIST, Report, endTurn, income, selfSufficient } from '../sim/turn';
import { EVENTS, choose } from '../sim/events';
import { dateText, monthsToWindow, windowOpen } from '../sim/orbits';
import { advice } from '../sim/advice';
import { dist } from '../sim/hex';
import { Scene } from '../gfx/scene';
import { Sound } from '../audio/music';
import { ICON } from './icons';
import { orbitMap } from './orbitmap';

const SAVE = 'mars1.save', PREF = 'mars1.prefs';
const n0 = (v: number) => String(Math.round(v));
const signed = (v: number) => (v > 0.05 ? '+' : v < -0.05 ? '\u2212' : '\u00b1') + (Math.abs(v) < 9.95 ? Math.abs(v).toFixed(1).replace(/\.0$/, '') : Math.round(Math.abs(v)));
const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
const months = (n: number) => n + (n === 1 ? ' month' : ' months');
type Sheet = 'title' | 'research' | 'earth' | 'log' | 'menu' | 'help' | null;

export class UI {
  g: Game; e: Economy;
  sheet: Sheet = 'title';
  private placing: BuildingId | null = null;
  private selected: Tile | null = null;
  private hovered: Tile | null = null;
  private route: RouteId = 'slow';
  private cargo: Manifest = {};
  private buildOpen = window.innerWidth > 900;
  private skipping = 0;
  private level: keyof typeof DIFFICULTY = 'normal';
  private prefs = { music: 0.6, sfx: 0.7, night: true };
  private thumbs: Record<string, string>;
  private toast = ''; private toastTimer = 0;
  private confirmNew = false;

  constructor(private root: HTMLElement, private canvas: HTMLCanvasElement, private scene: Scene, private sound: Sound) {
    try { Object.assign(this.prefs, JSON.parse(localStorage.getItem(PREF) || '{}')); } catch { /* private window */ }
    this.sound.volumes(this.prefs.music, this.prefs.sfx); this.scene.daylight = this.prefs.night;
    this.thumbs = scene.thumbnails();
    this.g = this.load() || newGame(this.seed()); this.e = economy(this.g);
    scene.setGame(this.g);
    scene.onLand = s => this.sound.play(s === 'start' ? 'rocket' : 'thud');
    root.addEventListener('click', ev => this.click(ev));
    root.addEventListener('input', ev => this.input(ev));
    this.mouse(); this.keys(); this.draw();
  }
  private seed() { return Math.floor(Math.random() * 2 ** 31); }
  private load(): Game | null {
    try { const g = JSON.parse(localStorage.getItem(SAVE) || 'null'); return g && g.version === 1 && g.phase !== 'landing' && g.phase !== 'lost' ? g : null; } catch { return null; }
  }
  private save() { try { if (this.g.phase !== 'landing') localStorage.setItem(SAVE, JSON.stringify(this.g)); } catch { /* full or blocked */ } }
  private savePrefs() { try { localStorage.setItem(PREF, JSON.stringify(this.prefs)); } catch { /* blocked */ } }

  // ---- input ----
  private mouse() {
    let x = 0, y = 0, moved = false;
    this.canvas.addEventListener('pointerdown', ev => { x = ev.clientX; y = ev.clientY; moved = false; });
    this.canvas.addEventListener('pointermove', ev => {
      if (Math.hypot(ev.clientX - x, ev.clientY - y) > 7) moved = true;
      if (this.sheet || ev.buttons) return;
      const t = this.scene.pick(ev.clientX, ev.clientY);
      if (t !== this.hovered) { this.hovered = t; this.showHover(); }
    });
    this.canvas.addEventListener('pointerup', ev => {
      if (moved || this.sheet) return;
      if (ev.button === 2) { this.cancel(); return; }
      if (ev.button === 0) this.tile(this.scene.pick(ev.clientX, ev.clientY), ev.shiftKey);
    });
    this.canvas.addEventListener('pointerleave', () => { this.hovered = null; this.showHover(); });
    this.canvas.addEventListener('contextmenu', ev => ev.preventDefault());
  }
  private keys() {
    window.addEventListener('keydown', ev => {
      if (ev.ctrlKey || ev.metaKey || ev.altKey || (ev.target as HTMLElement).tagName === 'INPUT' && ev.key !== 'Escape') return;
      const k = ev.key.toLowerCase();
      if (k === 'escape') { this.cancel(); return; }
      if (this.sheet === 'title' || this.g.choice) return;
      const open: Record<string, Sheet> = { r: 'research', e: 'earth', l: 'log', h: 'help', '?': 'help' };
      if (open[k]) { this.open(this.sheet === open[k] ? null : open[k]); return; }
      if (this.sheet || this.g.phase !== 'play') return;
      if (k === ' ' || k === 'enter') { if ((ev.target as HTMLElement).tagName !== 'BUTTON' || k === ' ') { ev.preventDefault(); this.month(); } }
      else if (k === 'f') this.skip(); else if (k === 'b') { this.buildOpen = !this.buildOpen; this.draw(); }
    });
  }
  private cancel() {
    if (this.placing) this.setPlacing(null);
    else if (this.sheet && this.sheet !== 'title') this.open(null);
    else if (this.selected) { this.selected = null; this.scene.select(null); }
    this.draw();
  }
  private open(s: Sheet) { this.sheet = s; this.confirmNew = false; this.stopSkip(); this.setPlacing(null); this.sound.play('click'); this.draw(); }
  private setPlacing(b: BuildingId | null) {
    this.placing = b;
    this.scene.zone(b ? Object.values(this.g.tiles).filter(t => !canPlace(this.g, b, t.q, t.r)) : this.g.phase === 'landing' ? this.sites() : null);
    this.showHover();
  }
  private sites() { return Object.values(this.g.tiles).filter(t => siteScore(this.g, t) >= 0); }
  private showHover() {
    const t = this.hovered, g = this.g;
    if (g.phase === 'landing') this.scene.hover(t, 'hub', !!t && siteScore(g, t) >= 0);
    else this.scene.hover(t, this.placing, !!t && !!this.placing && !canPlace(g, this.placing, t.q, t.r));
    const tip = this.root.querySelector('#tip');
    if (tip) tip.innerHTML = this.tip();
  }
  private tile(t: Tile | null, more: boolean) {
    this.hovered = t; const g = this.g;
    if (!t) { this.cancel(); return; }
    if (g.phase === 'landing') {
      if (siteScore(g, t) < 0) { this.say('The lander needs a plain with open ground around it.'); return; }
      if (this.selected !== t) { this.selected = t; this.scene.select(t); this.draw(); return; }
      this.touchdown(); return;
    }
    if (this.placing) {
      const type = this.placing, why = canPlace(g, type, t.q, t.r) || canBuildType(g, type);
      if (why) { this.say(why + '.'); return; }
      build(g, type, t.q, t.r); this.sound.play('place'); this.changed();
      this.setPlacing(more && !canBuildType(g, type) ? type : null); this.draw();
      return;
    }
    this.selected = t; this.scene.select(t); this.sound.play('click'); this.draw();
  }
  private touchdown() {
    const t = this.selected; if (!t || !land(this.g, t.q, t.r)) return;
    this.selected = null; this.scene.select(null); this.scene.touring = false; this.sound.play('thud');
    this.changed(); this.setPlacing(null); this.scene.flyTo(t, true); this.buildOpen = window.innerWidth > 900; this.draw();
  }
  private say(text: string) {
    this.toast = text; this.sound.play('no'); clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => { this.toast = ''; this.drawToast(); }, 3200); this.drawToast();
  }
  private drawToast() { const t = this.root.querySelector('#toast'); if (t) { t.textContent = this.toast; t.classList.toggle('on', !!this.toast); } }
  private changed() {
    this.e = economy(this.g); this.scene.sync(this.e); this.save();
    const bad = this.g.storm || this.e.short.oxygen + this.e.short.water + this.e.short.food > 0.01 || this.g.health < 45;
    this.sound.mood(bad ? 'tense' : this.g.people >= 25 && this.g.morale > 55 ? 'hope' : 'calm');
  }

  // ---- time ----
  private month(): Report | null {
    if (this.g.phase !== 'play' || this.g.choice) return null;
    const rep = endTurn(this.g);
    this.changed();
    rep.landed.forEach(() => this.scene.land());
    const bad = rep.died || rep.shortage.length || rep.broke.length;
    this.sound.play((this.g.phase as string) === 'won' ? 'win' : rep.stormStart ? 'storm' : bad ? 'bad' : rep.tech.length || rep.milestone.length ? 'tech' : rep.built.length ? 'done' : 'month');
    if ((this.g.phase as string) !== 'play') this.stopSkip();
    if (this.selected) this.scene.select(this.selected);
    if (this.placing) this.setPlacing(this.placing);
    this.draw();
    return rep;
  }
  /** Run months until something needs a decision. */
  private skip() {
    if (this.skipping) { this.stopSkip(); this.draw(); return; }
    let left = 12;
    const urgent = () => advice(this.g, this.e).filter(a => a.tone === 'bad').length;
    const before = urgent();
    const step = () => {
      const r = this.month();
      const idle = r && r.built.length && !this.g.buildings.some(b => b.todo > 0);
      if (!r || --left <= 0 || this.g.choice || this.g.phase !== 'play' || idle || r.landed.length || r.broke.length || r.tech.length || r.stormStart || r.windowOpened || r.died || r.shortage.length || urgent() > before) { this.stopSkip(); this.draw(); return; }
      this.skipping = window.setTimeout(step, 420);
    };
    this.skipping = window.setTimeout(step, 0); this.draw();
  }
  private stopSkip() { clearTimeout(this.skipping); this.skipping = 0; }

  private start(g: Game) {
    this.g = g; this.e = economy(g); this.selected = null; this.placing = null; this.cargo = {}; this.sheet = null; this.confirmNew = false;
    this.scene.setGame(g); this.scene.touring = false; this.setPlacing(null); this.changed(); this.draw();
  }

  // ---- clicks on the panels ----
  private click(ev: MouseEvent) {
    const el = (ev.target as HTMLElement).closest<HTMLElement>('[data-do]');
    if (!el) return;
    this.sound.start();
    const [what, arg] = el.dataset.do!.split(':'), g = this.g;
    const b = this.selected && buildingAt(g, this.selected.q, this.selected.r);
    if (el.getAttribute('aria-disabled') === 'true') { if (el.title) this.say(el.title + '.'); return; }
    switch (what) {
      case 'level': this.level = arg as typeof this.level; this.sound.play('click'); this.draw(); break;
      case 'new': this.start(newGame(this.seed(), this.level)); break;
      case 'continue': this.sheet = null; this.scene.touring = false; this.changed(); this.setPlacing(null); this.draw(); break;
      case 'asknew': this.confirmNew = true; this.draw(); break;
      case 'title': this.sheet = 'title'; this.scene.touring = true; this.draw(); break;
      case 'land': this.touchdown(); break;
      case 'map': this.start(newGame(this.seed(), g.difficulty)); break;
      case 'open': this.open(arg as Sheet); break;
      case 'close': this.open(null); break;
      case 'palette': this.buildOpen = !this.buildOpen; this.sound.play('click'); this.draw(); break;
      case 'pick': {
        const why = canBuildType(g, arg as BuildingId);
        if (why) { this.say(why + '.'); break; }
        this.sound.play('click'); this.setPlacing(this.placing === arg ? null : arg as BuildingId);
        if (window.innerWidth <= 900 && this.placing) this.buildOpen = false;
        if (this.placing && !Object.values(g.tiles).some(t => !canPlace(g, this.placing!, t.q, t.r))) { this.setPlacing(null); this.say('No free spot in reach. Build toward the right ground first.'); }
        this.draw(); break;
      }
      case 'month': this.month(); break;
      case 'skip': this.skip(); break;
      case 'unselect': this.selected = null; this.scene.select(null); this.draw(); break;
      case 'onoff': if (b) { b.on = !b.on; this.sound.play('click'); this.changed(); this.draw(); } break;
      case 'upgrade': if (b && upgrade(g, b)) { this.sound.play('place'); this.changed(); this.draw(); } break;
      case 'repair': if (b && repair(g, b)) { this.sound.play('done'); this.changed(); this.draw(); } break;
      case 'demolish': if (b && demolish(g, b)) { this.sound.play('thud'); this.changed(); this.draw(); } break;
      case 'goto': { const [q, r] = arg.split('_').map(Number), t = g.tiles[q + ',' + r]; if (t) { this.selected = t; this.scene.select(t); this.scene.flyTo(t); this.draw(); } break; }
      case 'tech': if (setResearch(g, arg as TechId)) { this.sound.play('click'); this.changed(); this.draw(); } break;
      case 'route': this.route = arg as RouteId; this.sound.play('click'); this.draw(); break;
      case 'more': this.lots(arg as CargoId, ev.shiftKey ? 5 : 1); break;
      case 'less': this.lots(arg as CargoId, ev.shiftKey ? -5 : -1); break;
      case 'launch': if (launch(g, this.route, this.cargo)) { this.cargo = {}; this.sound.play('rocket'); this.changed(); this.draw(); } break;
      case 'choose': if (choose(g, Number(arg))) { this.sound.play('click'); this.changed(); this.draw(); } break;
      case 'endless': g.phase = 'play'; g.endless = true; this.changed(); this.draw(); break;
      case 'auto': g.autoRepair = !g.autoRepair; this.save(); this.draw(); break;
      case 'night': this.prefs.night = !this.prefs.night; this.scene.daylight = this.prefs.night; this.savePrefs(); this.draw(); break;
    }
  }
  private lots(c: CargoId, d: number) {
    const v = Math.max(0, (this.cargo[c] || 0) + d), next = { ...this.cargo, [c]: v };
    if (d > 0 && shipCost(this.g, this.route, next).mass > ROUTES[this.route].mass) { this.say('That would be too heavy.'); return; }
    this.cargo = next; this.sound.play('click'); this.draw();
  }
  private input(ev: Event) {
    const el = ev.target as HTMLInputElement;
    if (el.id !== 'music' && el.id !== 'sfx') return;
    this.prefs[el.id] = Number(el.value) / 100; this.sound.start(); this.sound.volumes(this.prefs.music, this.prefs.sfx); this.savePrefs();
  }

  // ---- drawing ----
  draw() {
    const g = this.g, keep = [...this.root.querySelectorAll<HTMLElement>('[data-scroll]')].map(x => [x.dataset.scroll!, x.scrollTop] as const);
    const act = document.activeElement as HTMLElement | null, focus = act?.dataset?.do;
    let html = '';
    if (this.sheet === 'title') html = this.title();
    else if (g.phase === 'landing') html = this.landing();
    else html = this.top() + this.palette() + this.side() + this.dock() + this.overlay();
    this.root.innerHTML = html + `<div id="toast" role="status" class="${this.toast ? 'on' : ''}">${esc(this.toast)}</div>`;
    document.body.classList.toggle('placing', !!this.placing);
    keep.forEach(([id, y]) => { const x = this.root.querySelector(`[data-scroll="${id}"]`); if (x) x.scrollTop = y; });
    if (focus) this.root.querySelector<HTMLElement>(`[data-do="${focus}"]`)?.focus({ preventScroll: true });
  }
  private title() {
    const saved = this.load();
    return `<div class="title"><div class="name"><h1>Mars 1</h1><p>Four people. One lander. The next launch window is 16 months away.</p></div>
      <div class="start">${saved ? `<button class="go" data-do="continue">Continue <small>${dateText(saved.turn)}, ${saved.people} people</small></button>` : ''}
      <div class="levels" role="group" aria-label="Difficulty">${(Object.keys(DIFFICULTY) as (keyof typeof DIFFICULTY)[]).map(d => `<button data-do="level:${d}" aria-pressed="${this.level === d}"><b>${DIFFICULTY[d].name}</b><span>${DIFFICULTY[d].desc}</span></button>`).join('')}</div>
      <button class="${saved ? 'plain' : 'go'}" data-do="new">${saved ? 'Start over with a new colony' : 'Choose a landing site'}</button></div></div>`;
  }
  private landing() {
    const t = this.selected, near = (k: string, d: number) => Object.values(this.g.tiles).filter(o => o.terrain === k && dist(o, t!) <= d).length;
    const row = (label: string, n: number, good: number, note: string) => `<li class="${n >= good ? 'good' : n ? 'warn' : 'bad'}"><b>${n}</b><span>${label}</span><small>${note}</small></li>`;
    return `<section class="card brief"><h2>Choose a landing site</h2>
      ${t ? `<ul class="site">${row('ice within 2 tiles', near('ice', 2), 2, 'water, and air made from it')}${row('ore within 2 tiles', near('ore', 2), 2, 'metals for building')}${row('lava tubes within 3 tiles', near('tube', 3), 1, 'safe homes later on')}</ul>
      <button class="go" data-do="land">Land here</button>` : '<p>You can build only close to what you already have, so land near <b class="ice">white ice</b> and <b class="ore">dark ore</b>. Select a highlighted tile to survey it.</p>'}
      <button class="plain" data-do="map">Try another region</button></section><p id="tip" class="tip">${this.tip()}</p>`;
  }
  private tip(): string {
    const t = this.hovered, g = this.g;
    if (this.placing) {
      const why = t ? canPlace(g, this.placing, t.q, t.r) : '';
      return `<b>${BUILDINGS[this.placing].name}</b> ${t ? (why ? '<span class="bad">' + why + '</span>' : 'Click to build here' + this.yieldText(this.placing, t)) : 'Choose a highlighted tile'}. <i>Shift keeps building, Esc cancels.</i>`;
    }
    if (!t) return 'Drag to move, right-drag to turn, scroll to zoom.';
    const b = buildingAt(g, t.q, t.r);
    return `<b>${b ? BUILDINGS[b.type].name : TERRAIN_NAME[t.terrain]}</b> ${b ? esc(this.e.run[b.id]?.why || 'Running') : (t.terrain === 'ice' || t.terrain === 'ore' ? n0(t.rich * 100) + '% yield. ' : '') + TERRAIN_NOTE[t.terrain]}`;
  }
  private yieldText(type: BuildingId, t: Tile) { return type === 'ice' || type === 'mine' ? ` for ${n0(t.rich * 100)}% yield` : t.terrain === 'rough' ? ' (slow, boulders)' : ''; }

  private top() {
    const g = this.g, e = this.e;
    const cell = (icon: string, label: string, value: string, sub: string, tone = '', title = '') => `<div class="cell ${tone}" title="${esc(title || label)}">${ICON[icon]}<div><b>${value}</b><small>${sub}</small></div><span>${label}</span></div>`;
    const stock = (s: Stock) => {
      const life = s === 'water' || s === 'oxygen' || s === 'food', d = e.delta[s], left = d < 0 ? g.stock[s] / -d : 99;
      return cell(s, CARGO[s].name, n0(g.stock[s]) + `<i>/${n0(e.cap[s])}</i>`, signed(d), life && (left < 3 || e.short[s as 'water'] > 0.01) ? 'bad' : life && left < 8 ? 'warn' : '', `${CARGO[s].name}: ${n0(g.stock[s])} of ${n0(e.cap[s])}, ${signed(d)} a month`);
    };
    const spare = e.powerMade - e.powerUsed;
    return `<header class="bar"><div class="when"><b>${dateText(g.turn)}</b><small>Month ${g.turn}${g.storm ? ', dust storm' : ''}</small></div>
      ${STOCKS.map(stock).join('')}
      ${cell('power', 'Power', n0(e.powerUsed) + `<i>/${n0(e.powerMade)}</i>`, e.chargeMax ? n0(g.charge) + ' stored' : signed(spare), spare < -0.01 ? (g.charge > 0 ? 'warn' : 'bad') : '', `Using ${n0(e.powerUsed)} of ${n0(e.powerMade)} made. Fuel cells hold ${n0(g.charge)} of ${n0(e.chargeMax)}.`)}
      ${cell('people', 'People', g.people + `<i>/${e.housing}</i>`, e.crewNeeded > g.people ? (e.crewNeeded - g.people) + ' short' : e.idle + ' free', g.people > e.housing || e.crewNeeded > g.people ? 'warn' : '', `${g.people} people, homes for ${e.housing}. Jobs need ${e.crewNeeded}. Free people help with construction.`)}
      ${cell('health', 'Health', n0(g.health), '', g.health < 40 ? 'bad' : g.health < 65 ? 'warn' : '', 'Below 30, people start to die')}
      ${cell('morale', 'Morale', n0(g.morale), '', g.morale < 35 ? 'bad' : g.morale < 50 ? 'warn' : '', 'Happy people work faster and have children')}
      ${cell('funds', 'Funds', n0(g.funds) + '<i> M</i>', signed(income(g)), '', 'Money on Earth, used to buy ships and cargo')}</header>`;
  }
  private palette() {
    if (!this.buildOpen) return '';
    const g = this.g, groups = ['Life support', 'Power', 'People', 'Industry'];
    return `<nav class="card palette" aria-label="Build"><header><h2>Build</h2><button class="x" data-do="palette" aria-label="Close">${ICON.close}</button></header><div class="scroll" data-scroll="build">${groups.map(k => `<h3>${k}</h3><div class="tiles">${BUILD_ORDER.filter(b => BUILDINGS[b].group === k).map(b => {
      const d = BUILDINGS[b], locked = !!d.tech && !has(g, d.tech), why = canBuildType(g, b);
      return `<button data-do="pick:${b}" class="${why ? 'off' : ''} ${locked ? 'locked' : ''}" aria-pressed="${this.placing === b}" title="${esc(d.desc + ' ' + this.facts(b) + (why ? ' (' + why + ')' : ''))}"><img src="${this.thumbs[b]}" alt=""><b>${d.name}</b><small>${locked ? 'Needs research' : `<span class="${g.stock.metals < d.metals ? 'bad' : ''}">${ICON.metals}${d.metals}</span><span class="${g.stock.parts < d.parts ? 'bad' : ''}">${ICON.parts}${d.parts}</span>`}</small></button>`;
    }).join('')}</div>`).join('')}</div></nav>`;
  }
  /** One line of numbers for a new building. */
  private facts(t: BuildingId): string {
    const d = BUILDINGS[t], out: string[] = [];
    for (const s of Object.keys(d.makes || {}) as Stock[]) out.push('+' + d.makes![s] + ' ' + s);
    for (const s of Object.keys(d.uses || {}) as Stock[]) out.push('\u2212' + d.uses![s] + ' ' + s);
    if (d.power) out.push((d.power > 0 ? '+' : '\u2212') + Math.abs(d.power) + ' power');
    if (d.workers) out.push(d.workers + ' crew');
    if (d.housing) out.push('homes for ' + d.housing);
    if (d.battery) out.push('stores ' + d.battery + ' power');
    if (d.storage) out.push('+' + d.storage + ' storage');
    if (d.science) out.push('+' + d.science + ' research');
    return out.join(', ') + '.';
  }
  private side() {
    const g = this.g, t = this.selected;
    if (t) return this.tileCard(t);
    const list = advice(g, this.e);
    return `<aside class="card side"><h2>Needs attention</h2>${list.length ? `<ul class="advice">${list.slice(0, 5).map(a => { const to = a.tile ? `goto:${a.tile.q}_${a.tile.r}` : a.open === 'build' ? (this.buildOpen ? '' : 'palette') : a.open ? 'open:' + a.open : ''; return `<li class="${a.tone}">${to ? `<button data-do="${to}">${esc(a.text)}</button>` : esc(a.text)}</li>`; }).join('')}</ul>` : '<p>All is well. Time to grow.</p>'}
      <div class="goalbox">${this.goals()}</div></aside>`;
  }
  private goals() {
    const g = this.g, ok = selfSufficient(g, this.e), goal = (done: boolean, text: string) => `<li class="${done ? 'done' : ''}">${text}</li>`;
    return `<h2>Goal: live without Earth</h2><ul class="goals">${goal(g.people >= GOAL_PEOPLE, `${g.people} of ${GOAL_PEOPLE} people`)}${goal(ok.food, 'Water, air and food hold steady')}${goal(ok.power, 'Power covers every need')}${goal(ok.parts, 'A machine shop makes parts')}${goal(g.selfStreak >= GOAL_MONTHS, `All of it for ${GOAL_MONTHS} months${g.selfStreak ? ` (${Math.min(g.selfStreak, GOAL_MONTHS)} so far)` : ''}`)}</ul>`;
  }
  private tileCard(t: Tile) {
    const g = this.g, b = buildingAt(g, t.q, t.r), x = `<button class="x" data-do="unselect" aria-label="Close">${ICON.close}</button>`;
    if (!b) {
      const fit = canPlace(g, 'solar', t.q, t.r);
      return `<aside class="card side"><header><h2>${TERRAIN_NAME[t.terrain]}</h2>${x}</header><p>${TERRAIN_NOTE[t.terrain]}</p>${t.terrain === 'ice' || t.terrain === 'ore' ? `<p>Yield here is ${n0(t.rich * 100)}% of normal.</p>` : ''}${fit && t.terrain !== 'mountain' && t.terrain !== 'crater' ? `<p class="warn">${fit}.</p>` : ''}</aside>`;
    }
    const d = BUILDINGS[b.type], run = this.e.run[b.id], live = running(b), upWhy = canUpgrade(g, b), up = b.level < MAX_LEVEL ? buildCost(b.type, b.level + 1) : null;
    const f = outputFactor(g, b) * (run?.rate ?? 0), crew = crewOf(b), p = powerOf(g, b), rows: string[] = [];
    const row = (k: string, v: string) => rows.push(`<dt>${k}</dt><dd>${v}</dd>`);
    if (live) {
      for (const s of Object.keys(d.makes || {}) as Stock[]) row(CARGO[s].name, '+' + (d.makes![s]! * f * (crew ? this.e.productivity : 1) * (s === 'food' && has(g, 'crops') ? 1.35 : 1)).toFixed(1));
      for (const s of Object.keys(d.uses || {}) as Stock[]) row(CARGO[s].name + ' used', '\u2212' + (d.uses![s]! * f).toFixed(1));
      if (p) row('Power', signed(p)); if (crew) row('Crew', String(crew));
      const k = [0, 1, 2.1, 3.3][b.level];
      if (d.housing) row('Homes', n0(d.housing * k)); if (d.battery) row('Holds', n0(d.battery * k) + ' power'); if (d.storage) row('Storage', '+' + n0(d.storage * k)); if (d.science) row('Research', '+' + (d.science * k * this.e.productivity * (run?.rate ? 1 : 0)).toFixed(1));
    }
    const can = b.type !== 'hub' && b.type !== 'pad' && b.type !== 'depot' && live;
    return `<aside class="card side"><header><img src="${this.thumbs[b.type]}" alt=""><div><h2>${d.name}</h2><small>${live ? 'Level ' + b.level : 'Under construction'}</small></div>${x}</header>
      <p>${d.desc}</p>${b.todo > 0 ? `<div class="work"><i style="width:${n0(100 * (1 - b.todo / b.total))}%"></i><span>${b.upgrading ? 'Upgrade' : 'Construction'}: ${Math.ceil(b.todo)} work left</span></div>` : ''}
      ${live && run?.why ? `<p class="${run.why === 'Stores full' ? 'info' : 'warn'}">${esc(run.why)}.</p>` : ''}<dl>${rows.join('')}</dl><div class="acts">
      ${b.broken ? `<button class="go" data-do="repair" ${g.stock.parts < repairCost(b) ? `aria-disabled="true" title="Needs ${repairCost(b)} parts"` : ''}>Repair <small>${ICON.parts}${repairCost(b)}</small></button>` : ''}
      ${up && live && b.type !== 'hub' && b.type !== 'pad' && !b.upgrading ? `<button data-do="upgrade" ${upWhy ? `aria-disabled="true" title="${upWhy}"` : ''}>Upgrade <small>${ICON.metals}${up.metals} ${ICON.parts}${up.parts}</small></button>` : ''}
      ${can ? `<button data-do="onoff">${b.on ? 'Switch off' : 'Switch on'}</button>` : ''}
      ${b.type !== 'hub' ? `<button data-do="demolish">${b.todo > 0 && !b.upgrading ? 'Cancel, full refund' : 'Take down, half refund'}</button>` : ''}</div></aside>`;
  }
  private dock() {
    const g = this.g, wait = monthsToWindow(g.turn), b = (go: string, icon: string, label: string, sub: string, on = false) => `<button data-do="${go}" class="${on ? 'hot' : ''}">${ICON[icon]}<span><b>${label}</b><small>${sub}</small></span></button>`;
    const site = this.placing || this.hovered;
    return `<footer class="dock"><p id="tip" class="tip ${site ? '' : 'dim'}">${this.tip()}</p><div class="row">
      ${b('palette', 'build', 'Build', this.g.buildings.filter(x => x.todo > 0).length + ' under way')}
      ${b('open:research', 'research', 'Research', g.research ? n0(Math.min(99, 100 * g.science / TECHS[g.research].cost)) + '% done' : TECH_ORDER.every(t => has(g, t)) ? 'All done' : 'Choose', !g.research && !TECH_ORDER.every(t => has(g, t)))}
      ${b('open:earth', 'earth', 'Earth', wait ? 'Window in ' + wait + ' mo' : 'Window open', !wait)}
      ${b('open:log', 'log', 'Log', g.ships.length ? 'Ship in ' + Math.max(1, Math.min(...g.ships.map(s => s.due)) - g.turn) + ' mo' : 'History')}
      ${b('open:menu', 'menu', 'Menu', 'Sound, help')}
      <div class="turn"><button class="skip" data-do="skip" title="Run until something happens (F)">${ICON.skip}<span>${this.skipping ? 'Stop' : 'Skip ahead'}</span></button><button class="go" data-do="month" title="Space">${ICON.next}<span>Next month</span></button></div></div></footer>`;
  }
  private frame(title: string, body: string, wide = false) {
    return `<div class="veil"><section class="sheet ${wide ? 'wide' : ''}" role="dialog" aria-label="${title}"><header><h2>${title}</h2><button class="x" data-do="close" aria-label="Close">${ICON.close}</button></header><div class="scroll" data-scroll="sheet">${body}</div></section></div>`;
  }
  private overlay(): string {
    const g = this.g;
    if (g.phase === 'won') return `<div class="veil"><section class="sheet end"><h2>Mars is home</h2><p>${dateText(g.turn)}. ${g.people} people live on Mars, ${g.births} of them born there, and the colony no longer needs Earth. It took ${Math.floor(g.turn / 12)} years and ${months(g.turn % 12)}.${g.deaths ? ` ${g.deaths} did not live to see it.` : ' Nobody was lost.'}</p><div class="acts"><button class="go" data-do="endless">Keep playing</button><button data-do="title">New colony</button></div></section></div>`;
    if (g.phase === 'lost') return `<div class="veil"><section class="sheet end"><h2>The colony has fallen silent</h2><p>It lasted ${months(g.turn)}. ${esc([...g.log].reverse().find(l => l.text.includes('died'))?.text.replace(/^.*died\. /, '') || '')} Next time, keep an eye on the numbers under water, oxygen and food: they show what next month will bring.</p><div class="acts"><button class="go" data-do="title">Try again</button></div></section></div>`;
    if (g.choice) {
      const ev = EVENTS[g.choice.event], b = g.buildings.find(x => x.id === g.choice!.building);
      return `<div class="veil"><section class="sheet end" role="dialog" aria-label="${ev.title}"><h2>${ev.title}</h2><p>${ev.text(g, b)}</p><div class="choices">${ev.options.map((o, i) => { const no = o.can && !o.can(g); return `<button data-do="choose:${i}" ${no ? 'aria-disabled="true" title="You do not have enough"' : ''}><b>${o.label}</b><small>${o.note}</small></button>`; }).join('')}</div></section></div>`;
    }
    switch (this.sheet) {
      case 'research': return this.frame('Research', `<p>${n0(g.science)} points saved, ${signed(this.e.science)} a month. Laboratories speed this up.</p><div class="techs">${TECH_ORDER.map(t => {
        const d = TECHS[t], why = canResearch(g, t), known = has(g, t), now = g.research === t;
        return `<button data-do="tech:${t}" class="${known ? 'known' : now ? 'now' : ''}" ${why ? `aria-disabled="true" title="${known ? '' : why}"` : ''} aria-pressed="${now}"><b>${d.name}</b><span>${d.desc}</span><small>${known ? 'Done' : why ? why : now ? `${n0(Math.min(g.science, d.cost))} of ${d.cost}` : d.cost + ' points'}</small>${now ? `<i style="width:${Math.min(100, 100 * g.science / d.cost)}%"></i>` : ''}</button>`;
      }).join('')}</div>`, true);
      case 'earth': return this.frame('Ships from Earth', this.earth(), true);
      case 'log': return this.frame('Log', `${this.goals()}<h3>What happened</h3><ol class="log">${[...g.log].reverse().map(l => `<li class="${l.tone}"><time>${dateText(l.turn)}</time>${esc(l.text)}</li>`).join('')}</ol><h3>Milestones</h3><ul class="goals two">${MILESTONE_LIST.map(m => `<li class="${g.milestones.includes(m.id) ? 'done' : ''}">${m.text} <small>${m.funds} M</small></li>`).join('')}</ul>`);
      case 'menu': return this.frame('Menu', `<div class="set"><label for="music">Music</label><input type="range" id="music" min="0" max="100" value="${n0(this.prefs.music * 100)}"><label for="sfx">Sounds</label><input type="range" id="sfx" min="0" max="100" value="${n0(this.prefs.sfx * 100)}">
        <span>Day and night</span><button data-do="night" aria-pressed="${this.prefs.night}">${this.prefs.night ? 'On' : 'Off, always day'}</button><span>Repair breakdowns</span><button data-do="auto" aria-pressed="${g.autoRepair}">${g.autoRepair ? 'Automatically' : 'I decide'}</button></div>
        <p>The game saves itself in this browser every month.</p><div class="acts"><button data-do="open:help">How to play</button>${this.confirmNew ? '<button class="danger" data-do="title">Leave this colony</button>' : '<button data-do="asknew">New colony</button>'}</div>`);
      case 'help': return this.frame('How to play', this.help());
    }
    return '';
  }
  private earth() {
    const g = this.g, open = windowOpen(g.turn), c = shipCost(g, this.route, this.cargo), r = ROUTES[this.route], why = canLaunch(g, this.route, this.cargo), wait = monthsToWindow(g.turn);
    const going = g.ships.map(s => `<li><b>${s.name}</b> ${(Object.keys(s.cargo) as CargoId[]).map(k => s.cargo[k] + ' ' + CARGO[k].name.toLowerCase()).join(', ')}<small>arrives in ${months(Math.max(1, s.due - g.turn))}</small></li>`).join('');
    const coming = g.ships.reduce((n, s) => n + (s.cargo.crew || 0), 0);
    return `<div class="earth"><div>${orbitMap(g)}<p>${open ? '<b class="good">The launch window is open.</b> Mars is far enough ahead for a ship to meet it.' : `The next launch window opens in <b>${months(wait)}</b>, when Mars is about 44\u00b0 ahead of Earth. This happens every 26 months or so.`}</p>${going ? `<h3>On the way</h3><ul class="going">${going}</ul>` : ''}</div>
      <div><div class="routes">${(Object.keys(ROUTES) as RouteId[]).map(k => `<button data-do="route:${k}" aria-pressed="${this.route === k}"><b>${ROUTES[k].name}</b><small>${ROUTES[k].months} months, ${ROUTES[k].mass} t, ${n0(ROUTES[k].price * (has(g, 'fuel') ? 0.67 : 1))} M</small></button>`).join('')}</div>
      <table>${CARGO_ORDER.map(k => `<tr><th>${CARGO[k].name}<small>${CARGO[k].lot > 1 ? CARGO[k].lot + ' for ' : ''}${CARGO[k].price} M, ${CARGO[k].mass} t</small></th><td><button data-do="less:${k}" aria-label="Fewer ${CARGO[k].name}">\u2212</button><b>${(this.cargo[k] || 0) * CARGO[k].lot}</b><button data-do="more:${k}" aria-label="More ${CARGO[k].name}">+</button></td></tr>`).join('')}</table>
      <div class="work ${c.mass > r.mass ? 'bad' : ''}"><i style="width:${Math.min(100, 100 * c.mass / r.mass)}%"></i><span>${c.mass} of ${r.mass} t</span></div>
      <p>Homes: ${this.e.housing}. People here or on the way: ${g.people + coming}.</p>
      <button class="go" data-do="launch" ${why ? `aria-disabled="true" title="${why}"` : ''}>Launch for ${c.price} M <small>of ${n0(g.funds)} M</small></button>${why ? `<p class="${open ? 'warn' : 'info'}">${why}.</p>` : ''}</div></div>`;
  }
  private help() {
    return `<p>Grow a landing party of four into a colony of ${GOAL_PEOPLE} that needs nothing from Earth. Each turn is one month.</p>
      <h3>Staying alive</h3><p>Every person needs 1 water, 1 oxygen and 1 food a month. <b>Ice mines</b> give water, <b>oxygen plants</b> turn water into air, and <b>greenhouses</b> turn it into food. All of them need power. The small number under each store is next month's change.</p>
      <h3>Your first months</h3><p>Start with a solar array, an ice mine, an oxygen plant and a greenhouse. Six more people land in month 6, so add a habitat before then. An ore mine keeps you building.</p>
      <h3>People and work</h3><p>Most buildings need crew. Life support is staffed and powered first, laboratories and gardens last. Anyone without a job helps with construction.</p>
      <h3>Earth</h3><p>Ships can leave only when the planets line up, for two or three months every 26. Save money for that, and make sure there are homes ready. Parts come from Earth until you research machining.</p>
      <h3>Dust storms</h3><p>They come mostly while Mars is near the Sun, and starve solar arrays. Fuel cells and reactors carry you through.</p>
      <h3>Keys</h3><dl class="keys"><dt>Space</dt><dd>Next month</dd><dt>F</dt><dd>Skip ahead</dd><dt>B, R, E, L</dt><dd>Build, research, Earth, log</dd><dt>Shift-click</dt><dd>Keep building the same thing</dd><dt>Esc</dt><dd>Cancel or close</dd></dl>`;
  }
}
