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

import { LEAK, sizeWord, SIZE_CREW, SIZE_OUT, SIZE_POWER, TILES, sizesOf, CROPS, CROP_ORDER, CropId, SOW, BUILDINGS, BUILD_ORDER, BuildingId, CARGO, CARGO_ORDER, CargoId, DIFFICULTY, GOAL_MONTHS, GOAL_PEOPLE, RANK, SKILLS, SKILL_ORDER, STOCKS, SkillId, Stock, TECHS, TECH_ORDER, TERRAIN_NAME, TERRAIN_NOTE, TechId } from '../sim/data';
import { Building, Game, Tile, buildingAt, cover, domeOver, has, indoors, land, nameOf, newGame, queue, running, waitsForDome, share, siteScore, sizedName, tilesOf } from '../sim/state';
import { cropOf, recipe, Economy, crewOf, economy, fits, leads, outputFactor, powerOf, techLift } from '../sim/economy';
import { AHEAD, Manifest, SPARE_PRICE, Team, anyPlace, fit, lacks, places, build, buildCost, canBuildType, canLaunch, canPlace, canUpgrade, cancelShip, demolish, jobsFor, launch, moveInLine, repair, repairCost, sendTo, setResearch, shipCost, teamSize, setCrop, plotsIn, upgradeCost, cannotRemove, faultOf, upgrade, buildRoad, routeRoad, keep, loadOf, priceOf } from '../sim/actions';
import { MILESTONE_LIST, Report, feelingsIn, income, nextHour, selfSufficient } from '../sim/turn';
import { choose, current } from '../sim/events';
import { DAYS, clock, dateText, dayText } from '../sim/orbits';
import { FLIGHT_MAX, FLIGHT_MIN, QUICK, bestBetween, bestFlight, flight, goodFlight, landingHealth, monthsToWindow, windowOpen, windowsAhead } from '../sim/transfer';
import { Person, canWork, countSkill, firstName, healthOf, moraleOf } from '../sim/people';
import { ALONE, CUBE, HOURS, Load, isNight, bonus, botStatus, chargeOf, fixing, hoursLeft, materials, muster, pace, placeOf } from '../sim/robots';
import { advice } from '../sim/advice';
import { STEPS, STEP_SIZE, cannotYet, early, follow, readStep, stepOf } from '../sim/guide';
import { Hex, dist } from '../sim/hex';
import { Scene } from '../gfx/scene';
import { Sound } from '../audio/music';
import { face } from './faces';
import { patch } from './patch';
import { ICON } from './icons';
import { discovery, hueOf, tree } from './tree';
import { SLOTS, freeSlot, load, remove, saved, store } from './saves';
import { flightChart, orbitMap } from './orbitmap';

const PREF = 'mars1.prefs';
const n0 = (v: number) => String(Math.round(v));
const signed = (v: number) => (v > 0.05 ? '+' : v < -0.05 ? '\u2212' : '\u00b1') + (Math.abs(v) < 9.95 ? Math.abs(v).toFixed(1).replace(/\.0$/, '') : Math.round(Math.abs(v)));
const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
/** The named stops on the bar for the speed of time, and how lively the map is there. Any speed in between will do, too. */
const SPEEDS = [{ name: 'Pause', pace: 0 }, { name: 'Slow', pace: 1 }, { name: 'Normal', pace: 1.8 }, { name: 'Fast', pace: 3 }, { name: 'Extra fast', pace: 4 }];
/** Seconds for an hour on Mars: each stop is four times as fast as the one before. */
const secsOf = (n: number) => 4 ** (1 - n);
const paceOf = (n: number) => { const a = Math.floor(n), b = Math.min(4, a + 1); return SPEEDS[a].pace + (SPEEDS[b].pace - SPEEDS[a].pace) * (n - a); };
const speedText = (n: number) => { if (!n) return 'Pause'; const near = SPEEDS[Math.round(n)].name, s = secsOf(n) * 720; return `${n === Math.round(n) ? near : 'About ' + near.toLowerCase()}: a month in ${s < 60 ? Math.round(s) + ' seconds' : Math.round(s / 6) / 10 + ' minutes'}`; };
/** From a place on the bar to a speed: it holds on to the named stops, and there is nothing slower than slow but standing still. */
const speedAt = (v: number) => (v < 0.5 ? 0 : v < 1 ? 1 : Math.abs(v - Math.round(v)) < 0.13 ? Math.round(v) : v);
const plural = (n: number, one: string) => n + ' ' + one + (n === 1 ? '' : 's');
/** A stretch of time, in days when it is short. */
const span = (m: number) => (m < 1.95 ? plural(Math.max(1, Math.ceil(m * DAYS - 0.01)), 'day') : Math.round(m) + ' months');
const months = (n: number) => n + (n === 1 ? ' month' : ' months');
type Sheet = 'title' | 'research' | 'earth' | 'log' | 'menu' | 'help' | 'people' | null;

export class UI {
  g: Game; e: Economy;
  sheet: Sheet = 'title';
  private placing: BuildingId | null = null;
  /** The size to place, the last one used of each kind, and how it is turned; null: whichever way fits best. */
  private size = 1; private sizes: Partial<Record<BuildingId, number>> = {}; private turn: number | null = null;
  private selected: Tile | null = null;
  private hovered: Tile | null = null;
  private roadFrom: Tile | null = null;     // where the road being drawn starts
  private plan = { depart: -1, months: 8 };
  private team: Team = {};
  private spare = 0;                 // tonnes of fuel on the ship being loaded
  private tab: 'people' | 'robots' = 'people'; private person = 0;                // the one opened in the people list
  private cargo: Manifest = {};
  private buildOpen = window.innerWidth > 900;
  /** 0 is paused, then slow to extra fast; the part of an hour gone by, and seconds since the screen and the save were brought up to date. */
  speed = 0; private sliding = false; private part = 0; private stale = 0; private unsaved = 0;
  /** News that stopped the clock, and when, so that it does not do so again and again. */
  private told = new Map<string, number>();
  private level: keyof typeof DIFFICULTY = 'normal';
  private prefs = { music: 0.6, sfx: 0.7, night: true, guided: false, slot: 0, speed: 2, halt: true };
  private guiding = true;            // offer the guide with a new colony
  private pointed = -1;              // step whose button was last brought into view
  private cropsOpen = false;
  private thumbs: Record<string, string>;
  private pics: Record<string, string> | null = null;      // of technologies, made when first needed
  private tech: TechId | null = null;                      // the one chosen in the tree
  private found: { tech: TechId; at: number; from: number } | null = null; private foundTimer = 0;
  private toast = ''; private toastTimer = 0;
  private slot = 0;                  // where this colony is kept; 0 before it has landed
  private kept = true;               // the browser took the last save
  private dragging = 0; private allSites = false;   // the building site being moved in the queue; show them all
  private dropping = 0;              // slot about to be deleted, asking first

  constructor(private root: HTMLElement, private canvas: HTMLCanvasElement, private scene: Scene, private sound: Sound) {
    try { Object.assign(this.prefs, JSON.parse(localStorage.getItem(PREF) || '{}')); } catch { /* private window */ }
    this.sound.volumes(this.prefs.music, this.prefs.sfx); this.scene.daylight = this.prefs.night; this.guiding = !this.prefs.guided;
    const keep = () => { if (this.unsaved) this.save(); };
    document.addEventListener('visibilitychange', () => { if (document.hidden) keep(); }); window.addEventListener('pagehide', keep);
    this.thumbs = scene.thumbnails();
    // The colony last played is behind the title screen.
    const old = this.colonies()[0]; this.slot = old?.n || 0;
    this.g = old?.g || newGame(this.seed()); this.e = economy(this.g);
    scene.setGame(this.g);
    scene.onLand = s => this.sound.play(s === 'start' ? 'rocket' : 'thud');
    root.addEventListener('click', ev => this.click(ev));
    root.addEventListener('change', ev => this.pickJob(ev));
    root.addEventListener('input', ev => this.input(ev));
    this.mouse(); this.keys(); this.reorder(); this.slider(); this.draw();
  }
  private seed() { return Math.floor(Math.random() * 2 ** 31); }
  /** Saved colonies, the one last played first. */
  private colonies() { return saved().sort((a, b) => Number(b.n === this.prefs.slot) - Number(a.n === this.prefs.slot)); }
  private save(): boolean { this.unsaved = 0; return this.g.phase === 'landing' || !this.slot || (this.kept = store(this.slot, this.g)); }
  private play(slot: number) { this.slot = this.prefs.slot = slot; this.savePrefs(); }
  /** To the title screen. The colony stays in its slot. */
  private quit() {
    this.speed = 0; this.setPlacing(null);
    if (!this.save()) { this.say('This browser would not save the colony, so it stays open'); return; }
    this.sheet = 'title'; this.dropping = 0; this.scene.touring = true; this.selected = null; this.scene.select(null); this.draw();
  }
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
  /** Drag a building site up or down its list; or move it with the arrow keys. The list is redrawn while this goes on, so go by the site and not by its row. */
  private reorder() {
    const site = (t: EventTarget | null) => { const x = (t as HTMLElement).closest?.<HTMLElement>('[data-grip]'); return x ? Number(x.dataset.grip) : 0; };
    const move = (id: number, to: number) => { const b = this.g.buildings.find(x => x.id === id); if (!b || !moveInLine(this.g, b, to)) return false; this.changed(false); this.draw(); return true; };
    let y0 = 0;
    this.root.addEventListener('pointerdown', ev => { if (ev.button === 0 && site(ev.target)) { this.dragging = site(ev.target); y0 = ev.clientY; this.draw(); } });
    window.addEventListener('pointermove', ev => {
      if (!this.dragging || Math.abs(ev.clientY - y0) < 4) return;
      y0 = -99;
      const others = [...this.root.querySelectorAll<HTMLElement>('.queue li')].filter(x => site(x.querySelector('[data-grip]')) !== this.dragging);
      move(this.dragging, others.filter(x => { const r = x.getBoundingClientRect(); return r.top + r.height / 2 < ev.clientY; }).length);
    });
    const drop = () => { if (this.dragging) { this.dragging = 0; this.sound.play('click'); this.save(); this.draw(); } };
    window.addEventListener('pointerup', drop); window.addEventListener('pointercancel', drop);
    this.root.addEventListener('keydown', ev => {
      const id = site(ev.target), by = ev.key === 'ArrowUp' ? -1 : ev.key === 'ArrowDown' ? 1 : 0;
      if (!id || !by) return;
      ev.preventDefault();
      const at = queue(this.g).findIndex(b => b.id === id) + by;
      if (at >= 5) this.allSites = true;
      if (move(id, at)) { this.save(); this.root.querySelector<HTMLElement>(`[data-grip="${id}"]`)?.focus(); }
    });
  }
  private keys() {
    window.addEventListener('keydown', ev => {
      if (ev.ctrlKey || ev.metaKey || ev.altKey || (ev.target as HTMLElement).tagName.match(/INPUT|SELECT/) && (ev.target as HTMLElement).id !== 'speed' && ev.key !== 'Escape') return;
      const k = ev.key.toLowerCase();
      if (k === 'escape') { this.cancel(); return; }
      if (this.sheet === 'title' || this.g.choice) return;
      const open: Record<string, Sheet> = { r: 'research', e: 'earth', p: 'people', l: 'log', h: 'help', '?': 'help' };
      if (open[k]) { this.open(this.sheet === open[k] ? null : open[k]); return; }
      if (this.sheet || this.g.phase !== 'play') return;
      if (k === ' ') { ev.preventDefault(); this.setSpeed(this.speed ? 0 : this.prefs.speed); }
      else if (k >= '1' && k <= '4') this.setSpeed(Number(k));
      else if (k === 't') this.rotate(); else if (k === 'b') { this.buildOpen = !this.buildOpen; this.draw(); }
    });
  }
  private cancel() {
    if (this.placing) this.setPlacing(null);
    else if (this.sheet && this.sheet !== 'title') this.open(null);
    else if (this.selected) { this.selected = null; this.scene.select(null); }
    this.draw();
  }
  private open(s: Sheet) {
    if (s !== this.sheet) this.leaving();
    if (s === 'earth') this.replan(); if (s === 'people') this.person = 0; if (s === 'research') { this.tech = this.g.research || this.found?.tech || null; this.forget(); } this.sheet = s; this.setPlacing(null); this.sound.play('click'); this.draw();
    if (s === 'research') this.root.querySelector('.tech[aria-pressed=true]')?.scrollIntoView({ block: 'center', inline: 'center' });
  }
  /** Closing a panel the guide asked to look at finishes that step. */
  private leaving() { const step = stepOf(this.g); if (step?.sheet && step.sheet === this.sheet && !step.done) this.nextStep(); }
  private nextStep() { readStep(this.g); if (this.g.guide === undefined) this.endGuide(); this.save(); }
  private endGuide() { delete this.g.guide; this.guiding = false; this.prefs.guided = true; this.savePrefs(); this.save(); }
  private setPlacing(b: BuildingId | null) {
    if (b !== 'road' || this.placing !== b) this.roadFrom = null;
    this.placing = b;
    this.scene.zone(b ? places(this.g, b, this.size, this.turn ?? undefined) : this.g.phase === 'landing' ? this.sites() : null);
    this.showHover();
  }
  private sites() { return Object.values(this.g.tiles).filter(t => siteScore(this.g, t) >= 0); }
  private showHover() {
    const t = this.hovered, g = this.g;
    if (g.phase === 'landing') this.scene.hover(t, 'hub', !!t && siteScore(g, t) >= 0);
    else if (this.placing === 'road') this.scene.hover(t || this.roadFrom, 'road', !!this.road(t).length || !!this.roadFrom && !t, 2, 0, this.road(t));
    else if (t && this.placing) { const f = this.fits(t); this.scene.hover(t, this.placing, !f.why, this.size, f.turn); }
    else this.scene.hover(t);
    const tip = this.root.querySelector('#tip');
    if (tip) tip.innerHTML = this.tip();
  }
  /** The tiles of the road that a click here would build, or start. */
  private road(t: Tile | null): Hex[] { return t && this.roadFrom ? routeRoad(this.g, this.roadFrom, t) : !t ? (this.roadFrom ? [this.roadFrom] : []) : canPlace(this.g, 'road', t.q, t.r) && !buildingAt(this.g, t.q, t.r) ? [] : [t]; }
  private fits(t: Tile) { return fit(this.g, this.placing!, t.q, t.r, this.size, this.turn ?? undefined); }
  private rotate() {
    if (!this.placing || !this.turns()) return;
    const now = this.turn ?? (this.hovered ? this.fits(this.hovered).turn : 0);
    this.turn = (now + 1) % 6; this.sound.play('click'); this.setPlacing(this.placing); this.draw();
  }
  /** Does it matter how this is turned? */
  private turns() { const n = this.placing ? TILES[this.placing][this.size] : 1; return this.placing !== 'dome' && n !== 1 && n !== 7; }
  private tile(t: Tile | null, more: boolean) {
    this.hovered = t; const g = this.g;
    if (!t) { this.cancel(); return; }
    if (g.phase === 'landing') {
      if (siteScore(g, t) < 0) { this.say('The lander needs a plain with open ground around it.'); return; }
      if (this.selected !== t) { this.selected = t; this.scene.select(t); this.draw(); return; }
      this.touchdown(); return;
    }
    if (this.placing === 'road') {
      const path = this.road(t);
      if (!this.roadFrom) { if (!path.length) { this.say(canPlace(g, 'road', t.q, t.r) + '.'); return; } this.roadFrom = t; this.sound.play('click'); this.showHover(); this.draw(); return; }
      if (!path.length) { this.say(this.roadFrom === t ? 'There is something here already.' : 'No room for a new road between these.'); this.roadFrom = null; this.showHover(); this.draw(); return; }
      buildRoad(g, path); this.sound.play('place'); this.changed();
      this.setPlacing(more ? 'road' : null); this.roadFrom = more ? t : null; this.showHover(); this.draw();
      return;
    }
    if (this.placing) {
      const type = this.placing, size = this.size, f = this.fits(t), why = f.why || canBuildType(g, type, size);
      if (why) { this.say(why + '.'); return; }
      build(g, type, t.q, t.r, size, f.turn); this.sound.play('place'); this.changed();
      this.setPlacing(more && !canBuildType(g, type, size) ? type : null); this.draw();
      return;
    }
    this.selected = t; this.scene.select(t); this.sound.play('click'); this.draw();
  }
  private touchdown() {
    const t = this.selected; if (!t || !land(this.g, t.q, t.r)) return;
    if (this.guiding) this.g.guide = 0;
    this.play(freeSlot());
    this.selected = null; this.scene.select(null); this.scene.touring = false; this.sound.play('thud'); this.speed = 0;
    this.changed(); this.setPlacing(null); this.scene.flyTo(t, true); this.buildOpen = window.innerWidth > 900; this.draw();
  }
  private say(text: string, bad = true) {
    this.toast = text; if (bad) this.sound.play('no'); clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => { this.toast = ''; this.drawToast(); }, 3200); this.drawToast();
  }
  private drawToast() { const t = this.root.querySelector('#toast'); if (t) { t.textContent = this.toast; t.classList.toggle('on', !!this.toast); } }
  private changed(keep = true) {
    follow(this.g); this.e = economy(this.g); this.scene.sync(this.e); if (keep) this.save();
    const bad = this.g.storm || this.e.short.oxygen + this.e.short.water + this.e.short.food > 0.01 || this.g.health < 45;
    this.sound.mood(bad ? 'tense' : this.g.people >= 25 && this.g.morale > 55 ? 'hope' : 'calm');
  }

  // ---- time ----
  /** Time waits while something covers the map or asks for an answer. */
  private held() { return !!this.sheet || !!this.g.choice || this.g.phase !== 'play'; }
  setSpeed(n: number, quiet = false) {
    if (this.g.phase !== 'play') return;
    this.speed = n; if (n) { this.prefs.speed = n; this.savePrefs(); this.troubles().forEach(([k]) => this.told.set(k, clock(this.g))); } else if (!quiet) this.save();
    if (!quiet) this.sound.play('click'); this.draw();
  }
  /** The bar for the speed: time follows while it is dragged, and it settles where the speed is when let go. */
  private slider() {
    const bar = (ev: Event) => ((ev.target as HTMLElement).id === 'speed' ? ev.target as HTMLInputElement : null);
    this.root.addEventListener('pointerdown', ev => { if (bar(ev)) this.sliding = true; });
    this.root.addEventListener('input', ev => { const b = bar(ev); if (b) { const n = speedAt(Number(b.value)); if (n !== this.speed) this.setSpeed(n, true); } });
    this.root.addEventListener('keydown', ev => {
      const b = bar(ev), by = ['ArrowRight', 'ArrowUp'].includes(ev.key) ? 1 : ['ArrowLeft', 'ArrowDown'].includes(ev.key) ? -1 : 0; if (!b || !by) return;
      ev.preventDefault(); this.setSpeed(Math.max(0, Math.min(4, by > 0 ? Math.floor(this.speed) + 1 : Math.ceil(this.speed) - 1)));
    });
    const drop = () => { if (!this.sliding) return; this.sliding = false; this.setSpeed(this.speed); };
    window.addEventListener('pointerup', drop); window.addEventListener('pointercancel', drop);
  }
  /** Called for every picture drawn, with the seconds since the last one. */
  tick(dt: number) {
    const on = this.g.phase === 'play' && this.sheet !== 'title', go = on && this.speed > 0 && !this.held();
    // The sun follows the clock, unless days pass so fast that it would flicker.
    this.scene.hour = !on ? undefined : this.speed > 1 ? null : this.g.hour + Math.min(1, this.part);
    this.scene.pace = !on ? 1 : go ? paceOf(this.speed) : 0;
    if (!go) return;
    dt = Math.min(dt, 0.5); this.part += dt / secsOf(this.speed); this.stale += dt; this.unsaved += dt;
    let fresh = false;
    while (this.part >= 1 && this.speed && !this.held()) { this.part--; fresh = this.hour() || fresh; }
    this.scene.walkers.part = Math.min(1, this.part);
    if (!fresh && this.stale > 0.3) { this.stale = 0; this.changed(this.unsaved > 5); this.draw(); }
  }
  /** What is left of the day. */
  day() { do this.hour(); while (this.g.hour && !this.held()); }
  /** One hour. True if something happened that was shown at once. */
  private hour(): boolean {
    const rep = nextHour(this.g), over = (this.g.phase as string) !== 'play';
    const news = over || this.g.choice || rep.landed.length || rep.built.length || rep.fixed.length || rep.broke.length || rep.tech.length || rep.milestone.length || rep.stormStart || rep.stormEnd || rep.windowOpened || rep.died || rep.born;
    if (this.g.hour && !news) return false;
    this.e = economy(this.g);
    const stop = !over && !this.g.choice ? this.alarm(rep) : '';
    if (!news && !stop) return false;
    this.stale = 0; this.changed();
    rep.landed.forEach(s => this.scene.land(s.at));
    const bad = rep.died || rep.broke.length || stop;
    this.sound.play((this.g.phase as string) === 'won' ? 'win' : rep.stormStart ? 'storm' : bad ? 'bad' : rep.tech.length || rep.milestone.length || rep.windowOpened ? 'tech' : 'done');
    if (over) this.speed = 0;
    if (this.selected) this.scene.select(this.selected);
    if (this.placing) this.setPlacing(this.placing);
    if (rep.tech.length) {
      this.forget(); this.pictures(); this.found = { tech: rep.tech[0], at: performance.now(), from: 0 };
      this.foundTimer = window.setTimeout(() => { this.found = null; this.draw(); }, 9000);
    }
    if (stop) { this.speed = 0; this.say('Paused. ' + stop, false); }
    this.draw();
    return true;
  }
  private troubles(): [string, string][] { return advice(this.g, this.e).filter(a => a.tone === 'bad').map(a => [a.text.replace(/\d+|months?|buildings?/g, ''), a.text]); }
  /** News that should stop the clock, or nothing. The same news stops it once in three months. */
  private alarm(rep: Report): string {
    if (!this.prefs.halt) return '';
    const now = clock(this.g), list: [string, string][] = [];
    if (rep.died) list.push(['died', this.g.log[this.g.log.length - 1].text]);
    if (rep.stormStart) list.push(['storm', 'A dust storm rolls in.']);
    if (rep.windowOpened) list.push(['window', 'A good time to launch ships from Earth.']);
    for (const b of rep.broke) list.push(['broke' + b.id, nameOf(b) + ' has broken down.']);
    const fresh = list.concat(this.troubles()).filter(([k]) => !(now - (this.told.get(k) ?? -99) < 3));
    fresh.forEach(([k]) => this.told.set(k, now));
    return fresh[0]?.[1] || '';
  }
  private pictures() { return (this.pics ||= this.scene.techPictures()); }
  private forget() { clearTimeout(this.foundTimer); this.found = null; }

  private start(g: Game) {
    this.forget(); this.g = g; this.e = economy(g); this.selected = null; this.placing = null; this.cargo = {}; this.team = {}; this.spare = 0; this.plan.depart = -1; this.sheet = null; this.speed = 0; this.part = 0; this.told.clear();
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
      case 'new': this.slot = 0; this.start(newGame(this.seed(), this.level)); break;
      case 'continue': { const n = Number(arg), old = load(n); if (!old) { this.draw(); break; } this.play(n); this.start(old); const hub = old.buildings[0]; this.scene.flyTo(old.tiles[hub.q + ',' + hub.r], true); break; }
      case 'copy': {
        const n = freeSlot(), done = n > 0 && store(n, g);
        if (done) this.sound.play('click'); this.draw(); this.say(done ? 'A copy is saved. Find it on the title screen' : 'This browser would not save a copy', !done); break;
      }
      case 'erase': this.dropping = Number(arg); this.sound.play('click'); this.draw(); break;
      case 'erased': if (this.dropping) { remove(this.dropping); if (this.slot === this.dropping) this.slot = 0; } this.dropping = 0; this.sound.play('click'); this.draw(); break;
      case 'title': this.quit(); break;
      case 'land': this.touchdown(); break;
      case 'offer': this.guiding = !this.guiding; this.sound.play('click'); this.draw(); break;
      case 'guide':
        if (arg === 'start') { g.guide = 0; this.pointed = -1; this.sheet = null; follow(g); this.save(); } else if (arg === 'end') this.endGuide(); else this.nextStep();
        this.sound.play('click'); this.draw(); break;
      case 'map': this.start(newGame(this.seed(), g.difficulty)); break;
      case 'open': this.open(arg as Sheet); break;
      case 'close': this.open(null); break;
      case 'palette': this.buildOpen = !this.buildOpen; this.sound.play('click'); this.draw(); break;
      case 'pick': {
        const type = arg as BuildingId, why = canBuildType(g, type);
        if (why) { this.say(why + '.'); break; }
        // The size the guide asks for, else the last one used, else small; and never one there is no money for.
        const step = stepOf(g), can = sizesOf(type).filter(n => !canBuildType(g, type, n)), want = step?.build === type ? STEP_SIZE[type]! : this.sizes[type] ?? (type === 'dome' && g.kits > 0 ? 0 : 1);
        this.sound.play('click'); this.turn = null; this.size = [...can].reverse().find(n => n <= want) ?? can[0];
        if (!anyPlace(g, type, this.size)) this.size = can.find(n => anyPlace(g, type, n)) ?? this.size;
        this.setPlacing(this.placing === type ? null : type);
        if (window.innerWidth <= 900 && this.placing) this.buildOpen = false;
        if (this.placing && !anyPlace(g, type, this.size)) { this.setPlacing(null); this.say(BUILDINGS[type].indoor ? 'This stands inside an air dome, and there is no room in one. Build an air dome first.' : type === 'dome' ? 'No room for a dome in reach. It needs a round piece of land without cliffs or buildings.' : 'No free spot in reach. Build toward the right ground first.'); }
        this.draw(); break;
      }
      case 'size': {
        const n = Number(arg), why = this.noSize(n);
        if (why) { this.say(why + '.'); break; }
        this.size = this.sizes[this.placing!] = n; this.turn = null; this.sound.play('click'); this.setPlacing(this.placing); this.draw(); break;
      }
      case 'turn': this.rotate(); break;
      case 'speed': this.setSpeed(Number(arg)); break;
      case 'halt': this.prefs.halt = !this.prefs.halt; this.savePrefs(); this.draw(); break;
      case 'unselect': this.selected = null; this.scene.select(null); this.draw(); break;
      case 'onoff': if (b) { b.on = !b.on; this.sound.play('click'); this.changed(); this.draw(); } break;
      case 'crops': ev.preventDefault(); this.cropsOpen = !this.cropsOpen; this.draw(); break;
      case 'crop': if (b && setCrop(g, b, arg as CropId)) { this.sound.play('place'); this.changed(); this.draw(); } break;
      case 'upgrade': if (b && upgrade(g, b)) { this.sound.play('place'); this.changed(); this.draw(); } break;
      case 'first': if (b && moveInLine(g, b, 0)) { this.sound.play('click'); this.changed(); this.draw(); } break;
      case 'sites': this.allSites = !this.allSites; this.sound.play('click'); this.draw(); break;
      case 'repair': if (b && repair(g, b)) { this.sound.play('done'); this.changed(); this.draw(); } break;
      case 'keep': if (b && keep(g, b)) { this.sound.play('click'); this.changed(); this.draw(); } break;
      case 'demolish': if (b && demolish(g, b)) { this.sound.play('thud'); this.changed(); this.draw(); } break;
      case 'goto': { this.leaving(); this.sheet = null; const [q, r] = arg.split('_').map(Number), t = g.tiles[q + ',' + r]; if (t) { this.selected = t; this.scene.select(t); this.scene.flyTo(t); this.draw(); } break; }
      case 'tech': this.tech = arg as TechId; if (g.research !== arg && setResearch(g, this.tech)) this.changed(); this.sound.play('click'); this.draw(); break;
      case 'flight': { const [d, m] = arg.split('_').map(Number); this.choosePlan(d, m); break; }
      case 'when': this.choosePlan(this.plan.depart + Number(arg), this.plan.months); break;
      case 'long': this.choosePlan(this.plan.depart, this.plan.months + Number(arg)); break;
      case 'best': this.choosePlan(this.plan.depart, bestFlight(this.plan.depart).months); break;
      case 'more': this.lots(arg as CargoId, ev.shiftKey ? 5 : 1); break;
      case 'less': this.lots(arg as CargoId, ev.shiftKey ? -5 : -1); break;
      case 'spare': {
        const n = Math.max(0, this.spare + Number(arg) * (ev.shiftKey ? 5 : 1));
        if (n > this.spare && this.tooHeavy(this.cargo, n)) break;
        this.spare = n; this.sound.play('click'); this.draw(); break;
      }
      case 'hire': this.hire(arg as SkillId, 1); break;
      case 'drop': this.hire(arg as SkillId, -1); break;
      case 'launch': {
        const now = this.plan.depart === g.turn;
        if (launch(g, this.plan.depart, this.plan.months, this.cargo, this.team, this.spare)) { this.cargo = {}; this.team = {}; this.spare = 0; this.sound.play(now ? 'rocket' : 'done'); this.changed(); this.draw(); }
        break;
      }
      case 'calloff': if (cancelShip(g, Number(arg))) { this.sound.play('click'); this.changed(); this.draw(); } break;
      case 'tab': this.tab = arg as 'people' | 'robots'; this.sheet = 'people'; this.sound.play('click'); this.draw(); break;
      case 'bot': { const at = placeOf(g, g.bots[Number(arg)]?.to ?? g.bots[Number(arg)]?.at); if (at) { this.open(null); this.scene.flyTo(at); } break; }
      case 'person': this.tab = 'people'; this.person = this.person === Number(arg) && this.sheet === 'people' ? 0 : Number(arg); this.sheet = 'people'; this.sound.play('click'); this.draw(); this.root.querySelector('.folk .open')?.scrollIntoView({ block: 'nearest' }); break;
      case 'choose': if (choose(g, Number(arg))) { this.sound.play('click'); this.changed(); this.draw(); } break;
      case 'endless': g.phase = 'play'; g.endless = true; this.changed(); this.draw(); break;
      case 'auto': g.autoRepair = !g.autoRepair; this.save(); this.draw(); break;
      case 'night': this.prefs.night = !this.prefs.night; this.scene.daylight = this.prefs.night; this.savePrefs(); this.draw(); break;
    }
  }
  private tooHeavy(m: Manifest, spare: number): boolean {
    if (shipCost(this.g, m, spare).mass <= loadOf(this.g, flight(this.plan.depart, this.plan.months))) return false;
    this.say('That would be too heavy for this flight.'); return true;
  }
  private lots(c: CargoId, d: number) {
    const next = { ...this.cargo, [c]: Math.max(0, (this.cargo[c] || 0) + d) };
    if (d > 0 && this.tooHeavy(next, this.spare)) return;
    this.cargo = next; this.sound.play('click'); this.draw();
  }
  private hire(s: SkillId, d: number) {
    const team = { ...this.team, [s]: Math.max(0, (this.team[s] || 0) + d) }, next = { ...this.cargo, crew: teamSize(team) };
    if (d > 0 && this.tooHeavy(next, this.spare)) return;
    this.team = team; this.cargo = next; this.sound.play('click'); this.draw();
  }
  private choosePlan(depart: number, months: number) {
    const g = this.g;
    this.plan = { depart: Math.max(g.turn, Math.min(g.turn + AHEAD, depart)), months: Math.max(FLIGHT_MIN, Math.min(FLIGHT_MAX, months)) };
    this.sound.play('click'); this.draw();
  }
  /** Suggest the best flight now or in the next window, unless a later one is already chosen. */
  private replan() {
    if (this.plan.depart >= this.g.turn && flight(this.plan.depart, this.plan.months).cargo > 0) return;
    const from = this.g.turn + monthsToWindow(this.g.turn), f = goodFlight(windowOpen(this.g.turn) ? from : bestBetween(from, from + 3).depart);
    this.plan = { depart: f.depart, months: f.months };
  }
  private pickJob(ev: Event) {
    const el = ev.target as HTMLSelectElement;
    if (el.id !== 'job') return;
    if (sendTo(this.g, this.person, el.value ? Number(el.value) : null)) { this.sound.play('click'); this.changed(); this.draw(); }
  }
  private input(ev: Event) {
    const el = ev.target as HTMLInputElement;
    if (el.id !== 'music' && el.id !== 'sfx') return;
    this.prefs[el.id] = Number(el.value) / 100; this.sound.start(); this.sound.volumes(this.prefs.music, this.prefs.sfx); this.savePrefs();
  }

  // ---- drawing ----
  draw() {
    const g = this.g, keep = [...this.root.querySelectorAll<HTMLElement>('[data-scroll]')].map(x => [x.dataset.scroll!, x.scrollTop, x.scrollLeft] as const);
    const act = document.activeElement as HTMLElement | null, focus = act?.dataset?.do;
    let html = '';
    if (this.sheet === 'title') html = this.title();
    else if (g.phase === 'landing') html = this.landing();
    else html = this.top() + this.palette() + this.side() + this.guide() + this.dock() + (this.found && !this.sheet && !g.choice && g.phase === 'play' ? discovery(g, this.found.tech, this.root.querySelector('.found') ? this.found.from : (this.found.from = (performance.now() - this.found.at) / 1000), this.pictures()) : '') + this.overlay();
    patch(this.root, html + `<div id="toast" role="status" class="${this.toast ? 'on' : ''}">${esc(this.toast)}</div>`);
    const bar = this.root.querySelector<HTMLInputElement>('#speed'); if (bar && !this.sliding) bar.value = String(this.speed);
    document.body.classList.toggle('placing', !!this.placing);
    document.body.classList.toggle('guided', early(g));
    keep.forEach(([id, y, left]) => { const x = this.root.querySelector(`[data-scroll="${id}"]`); if (x) { x.scrollTop = y; x.scrollLeft = left; } });
    this.pointAt();
    if (focus && !act!.isConnected) this.root.querySelector<HTMLElement>(`[data-do="${focus}"]`)?.focus({ preventScroll: true });
  }
  // ---- the guide ----
  private guide(): string {
    const g = this.g, s = stepOf(g);
    if (!s || this.sheet || g.choice || this.placing && this.placing !== s.build) return '';
    const no = cannotYet(g, s), months = no.startsWith('Needs');
    const text = s.build && this.placing === s.build ? (s.build === 'ice' || s.build === 'mine' ? 'Now click a lit tile. Tiles differ: the line at the bottom shows the yield.' : 'Now click a lit tile, near the lander if you can.')
      : s.text(g) + (months ? ` It ${no.replace('Needs', 'needs')}, so let some time pass first.` : '');
    return `<section class="card guide" aria-live="polite"><h2>${s.title}</h2><p>${esc(text)}</p><div>${s.point ? '' : `<button class="go" data-do="guide:next">${s.id === 'end' ? 'Start growing' : 'Got it'}</button>`}<button class="plain" data-do="guide:end">End the guide</button><small>${g.guide! + 1} of ${STEPS.length}</small></div></section>`;
  }
  /** Mark the button the guide talks about, and bring it into view once. */
  private pointAt() {
    const g = this.g, s = stepOf(g);
    if (!s || !s.point || g.choice || this.sheet || this.placing) return;
    const go = cannotYet(g, s).startsWith('Needs') ? 'speed:2' : s.build && !this.buildOpen ? 'palette' : s.point;
    if (go.startsWith('speed') && this.speed) return;
    const el = this.root.querySelector(`.dock [data-do="${go}"], .palette [data-do^="pick"][data-do="${go}"]`);
    if (!el) return;
    el.classList.add('point');
    if (this.pointed !== g.guide) { this.pointed = g.guide!; el.scrollIntoView({ block: 'nearest' }); }
  }
  private title() {
    const list = this.colonies(), full = !freeSlot();
    const row = ({ n, g }: { n: number; g: Game }, i: number) => this.dropping === n
      ? `<li class="ask"><span>Delete the colony of ${dateText(g.turn)}? It cannot be brought back.</span><button class="danger" data-do="erased">Delete</button><button class="plain" data-do="erase:0">Keep</button></li>`
      : `<li><button class="${i ? 'plain' : 'go'}" data-do="continue:${n}">Continue <small>${dateText(g.turn)}, ${g.people} people, ${DIFFICULTY[g.difficulty].name}</small></button><button class="plain drop" data-do="erase:${n}" aria-label="Delete the colony of ${dateText(g.turn)}" title="Delete">${ICON.close}</button></li>`;
    return `<div class="title"><div class="name"><h1>Mars 1</h1><p>Four people. One lander. The next good launch window is ${monthsToWindow(0)} months away.</p></div>
      <div class="start">${list.length ? `<ul class="slots" data-scroll="slots">${list.map(row).join('')}</ul><h2>New colony</h2>` : ''}
      <div class="levels" role="group" aria-label="Difficulty">${(Object.keys(DIFFICULTY) as (keyof typeof DIFFICULTY)[]).map(d => `<button data-do="level:${d}" aria-pressed="${this.level === d}"><b>${DIFFICULTY[d].name}</b><span>${DIFFICULTY[d].desc}</span></button>`).join('')}</div>
      <button class="check" data-do="offer" role="checkbox" aria-checked="${this.guiding}"><i></i><span>Guide me through the first months</span></button>
      <button class="${list.length ? 'plain' : 'go'}" data-do="new" ${full ? `aria-disabled="true" title="All ${SLOTS} places for colonies are in use. Delete one first"` : ''}>Choose a landing site</button></div></div>`;
  }
  private landing() {
    const t = this.selected, near = (k: string, d: number) => Object.values(this.g.tiles).filter(o => o.terrain === k && dist(o, t!) <= d).length;
    const row = (label: string, n: number, good: number, note: string) => `<li class="${n >= good ? 'good' : n ? 'warn' : 'bad'}"><b>${n}</b><span>${label}</span><small>${note}</small></li>`;
    return `<section class="card brief"><h2>Choose a landing site</h2>
      ${t ? `<ul class="site">${row('tiles of ice within reach', near('ice', 4), 5, 'water, and air made from it')}${row('tiles of ore within reach', near('ore', 4), 5, 'metals for building')}${row('tiles of lava tube nearby', near('tube', 6), 2, 'safe homes later on')}</ul>${near('ice', 4) && near('ore', 4) ? '' : `<p class="warn">Without ${near('ice', 4) ? 'ore' : near('ore', 4) ? 'ice' : 'ice and ore'} this close, the first months are very hard. Try another tile.</p>`}
      <button class="go" data-do="land">Land here</button>` : '<p>You can build only close to what you already have, so land near <b class="ice">white ice</b> and <b class="ore">dark ore</b>. Select a highlighted tile to survey it.</p>'}
      <button class="plain" data-do="map">Try another region</button><button class="plain" data-do="title">Back to the title screen</button></section><p id="tip" class="tip">${this.tip()}</p>`;
  }
  private tip(): string {
    const t = this.hovered, g = this.g;
    if (this.placing === 'road') {
      const n = this.road(t).length;
      return `<b>Road</b> ${!this.roadFrom ? 'Click where it starts: a building or open ground' : n ? `Click where it ends: ${plural(n, 'tile')}` : '<span class="bad">No room for a new road to here</span>'}. <i>Shift goes on from there, Esc cancels.</i>`;
    }
    if (this.placing) {
      const f = t && this.fits(t), kind = BUILDINGS[this.placing].terrain, rough = f ? f.tiles.filter(h => g.tiles[h.q + ',' + h.r]?.terrain === 'rough').length : 0;
      const more = f && !f.why ? (kind === 'ice' || kind === 'ore' ? ` for ${n0(share(g, f.tiles, kind) * 100)}% yield: ${kind} under ${f.tiles.filter(h => g.tiles[h.q + ',' + h.r].terrain === kind).length} of ${f.tiles.length} tiles` : rough ? ' (slower, boulders)' : '') : '';
      return `<b>${sizedName(this.placing, this.size)}</b> ${f ? (f.why ? '<span class="bad">' + f.why + '</span>' : 'Click to build here' + more) : 'Choose a highlighted tile'}. <i>${this.turns() ? 'T turns it, ' : ''}Shift keeps building, Esc cancels.</i>`;
    }
    if (!t) return 'Drag to move, right-drag to turn, scroll to zoom.';
    const b = buildingAt(g, t.q, t.r);
    return `<b>${b ? nameOf(b) : TERRAIN_NAME[t.terrain]}</b> ${b ? esc(this.e.run[b.id]?.why || 'Running') : (t.terrain === 'ice' || t.terrain === 'ore' ? n0(t.rich * 100) + '% yield. ' : '') + TERRAIN_NOTE[t.terrain]}`;
  }

  private top() {
    const g = this.g, e = this.e;
    const cell = (icon: string, label: string, value: string, sub: string, tone = '', title = '') => `<div class="cell ${tone} g-${icon}" title="${esc(title || label)}" ${icon === 'people' ? 'data-do="open:people" role="button" tabindex="0"' : ''}>${ICON[icon]}<div><b>${value}</b><small>${sub}</small></div><span>${label}</span></div>`;
    const stock = (s: Stock) => {
      const life = s === 'water' || s === 'oxygen' || s === 'food', d = e.delta[s], left = d < 0 ? g.stock[s] / -d : 99;
      return cell(s, s === 'mech' ? 'Mechanical' : s === 'elec' ? 'Electrical' : CARGO[s].name, n0(g.stock[s]) + `<i>/${n0(e.cap[s])}</i>`, signed(d), life && (left < 3 || e.short[s as 'water'] > 0.01) ? 'bad' : life && left < 8 ? 'warn' : '', `${CARGO[s].name}: ${n0(g.stock[s])} of ${n0(e.cap[s])}, ${signed(d)} a month${s === 'food' && e.variety.length ? '. From ' + e.variety.map(c => CROPS[c].name.toLowerCase()).join(', ') : ''}`);
    };
    const spare = e.powerMade - e.powerUsed;
    return `<header class="bar"><div class="when"><b>${dayText(g)}</b><small>${g.storm ? 'Dust storm' : 'Month ' + g.turn}${this.speed ? this.speed < 2 ? `, ${g.hour}:00` : '' : ', paused'}</small></div>
      ${STOCKS.map(stock).join('')}
      ${cell('power', 'Power', n0(e.powerUsed) + `<i>/${n0(e.powerMade)}</i>`, e.chargeMax ? n0(g.charge) + ' stored' : signed(spare), spare < -0.01 ? (g.charge > 0 ? 'warn' : 'bad') : '', `Using ${n0(e.powerUsed)} of ${n0(e.powerMade)} made. Fuel cells hold ${n0(g.charge)} of ${n0(e.chargeMax)}.`)}
      ${cell('people', 'People', g.people + `<i>/${e.housing}</i>`, e.crewNeeded > g.people ? (e.crewNeeded - g.people) + ' short' : e.idle + ' free', g.people > e.housing || e.crewNeeded > g.people ? 'warn' : '', `${g.people} people, homes for ${e.housing}. Jobs need ${e.crewNeeded}. Free people help with construction. Click to meet them.`)}
      ${cell('health', 'Health', n0(g.health), '', g.health < 40 ? 'bad' : g.health < 65 ? 'warn' : '', 'Below 30, people start to die')}
      ${cell('morale', 'Morale', n0(g.morale), '', g.morale < 35 ? 'bad' : g.morale < 50 ? 'warn' : '', 'Happy people work faster and have children')}
      ${cell('funds', 'Funds', n0(g.funds) + '<i> M</i>', signed(income(g)), '', 'Money on Earth, used to buy ships and cargo')}</header>`;
  }
  private palette() {
    if (!this.buildOpen) return '';
    const g = this.g, groups = ['Life support', 'Power', 'People', 'Leisure', 'Industry'];
    return `<nav class="card palette" aria-label="Build"><header><h2>Build</h2><button class="x" data-do="palette" aria-label="Close">${ICON.close}</button></header><p class="bots" title="Robots build, people supervise. Anyone manages 2 robots, builders 4 to 8">${ICON.robot}<span><button class="link" data-do="tab:robots"><b>${plural(g.robots, 'robot')}</b></button>, ${!g.buildings.some(x => x.todo > 0) ? 'waiting for work' : this.e.led === g.robots ? 'all supervised' : this.e.led + ' supervised'}</span></p><div class="scroll" data-scroll="build">${groups.map(k => `<h3>${k}</h3><div class="tiles">${BUILD_ORDER.filter(b => BUILDINGS[b].group === k).map(b => {
      const d = BUILDINGS[b], kit = b === 'dome' && g.kits > 0, least = sizesOf(b)[0], c = buildCost(b, least), locked = !!lacks(g, b, least), why = canBuildType(g, b, least);
      return `<button data-do="pick:${b}" class="${why ? 'off' : ''} ${locked ? 'locked' : ''}" aria-pressed="${this.placing === b}" title="${esc(d.desc + ' ' + this.facts(b) + (why ? ' (' + why + ')' : ''))}"><img src="${this.thumbs[b]}" alt=""><b>${d.name}</b><small>${locked ? 'Needs research' : kit ? 'One free, ready' : b === 'road' ? 'No materials' : `<span class="${g.stock.metals < c.metals ? 'bad' : ''}">${ICON.metals}${c.metals}</span>${c.mech ? `<span class="${g.stock.mech < c.mech ? 'bad' : ''}">${ICON.mech}${c.mech}</span>` : ''}${c.elec ? `<span class="${g.stock.elec < c.elec ? 'bad' : ''}">${ICON.elec}${c.elec}</span>` : ''}`}</small></button>`;
    }).join('')}</div>`).join('')}</div></nav>`;
  }
  /** The numbers of a new building of this size. */
  private numbers(t: BuildingId, size: number): string[] {
    const d = BUILDINGS[t], out: string[] = [], f = SIZE_OUT[size], n1 = (v: number) => String(Math.round(v * 10) / 10);
    if (d.group === 'Leisure') out.push('+' + n1(d.morale! * f) + ' fun');
    if (t === 'dome') out.push(cover('dome', { q: 0, r: 0 }, size).length - 1 + ' free tiles');
    for (const s of Object.keys(d.makes || {}) as Stock[]) out.push('+' + n1(d.makes![s]! * f) + ' ' + CARGO[s].name.toLowerCase());
    for (const s of Object.keys(d.uses || {}) as Stock[]) out.push('\u2212' + n1(d.uses![s]! * f) + ' ' + CARGO[s].name.toLowerCase());
    if (d.housing) out.push('homes for ' + Math.round(d.housing * f));
    if (d.battery) out.push('holds ' + n1(d.battery * f)); if (d.storage) out.push('+' + n1(d.storage * f) + ' storage');
    if (d.science) out.push('+' + n1(d.science * f) + ' research'); if (d.health) out.push('+' + n1(d.health * f) + ' care');
    if (d.power) out.push((d.power > 0 ? '+' + n1(d.power * f) : '\u2212' + n1(-d.power * SIZE_POWER[size])) + ' power');
    if (d.robots) out.push('a robot in ' + months(Math.round(1 / (d.robots * f))));
    if (d.workers) out.push(Math.ceil(d.workers * SIZE_CREW[size]) + ' crew');
    return out;
  }
  private facts(t: BuildingId): string { const n = sizesOf(t); return `${n.length > 1 ? sizeWord(t, n[0]) + ': ' : ''}${this.numbers(t, n[0]).join(', ')}.${n.length > 1 ? ' Larger sizes too.' : ''}${BUILDINGS[t].indoor ? ' Stands inside an air dome.' : ''}`; }
  private side() {
    const g = this.g, t = this.selected;
    if (t) return this.tileCard(t);
    const list = advice(g, this.e).filter(a => !early(g) || a.tone !== 'info');
    return `<aside class="card side"><h2>Needs attention</h2>${list.length ? `<ul class="advice">${list.slice(0, 5).map(a => { const to = a.tile ? `goto:${a.tile.q}_${a.tile.r}` : a.open === 'build' ? (this.buildOpen ? '' : 'palette') : a.open ? 'open:' + a.open : ''; return `<li class="${a.tone}">${to ? `<button data-do="${to}">${esc(a.text)}</button>` : esc(a.text)}</li>`; }).join('')}</ul>` : '<p>All is well. Time to grow.</p>'}
      ${this.queueList()}
      <div class="goalbox">${this.goals()}</div></aside>`;
  }
  /** What is being built, in order. */
  private queueList() {
    const g = this.g, all = queue(g), show = this.allSites ? all : all.slice(0, 5);
    if (!all.length) return '';
    return `<div class="queue"><h2>Under construction</h2><ol>${show.map(b => {
      const n = this.e.sites[b.id] || 0, m = materials(g, b), done = Math.floor(100 * (m.ready ? 1 - b.todo / b.total : m.here / m.all) + 1e-6);
      return `<li class="${!m.ready ? 'haul' : ''} ${n ? 'on' : ''} ${b.id === this.dragging ? 'held' : ''}"><i style="width:${done}%"></i>${all.length > 1 ? `<button class="grip" data-grip="${b.id}" title="Drag to change the order" aria-label="Move ${nameOf(b)}, now number ${all.indexOf(b) + 1}, with the arrow keys">${ICON.grip}</button>` : ''}<button class="site" data-do="goto:${b.q}_${b.r}"><b>${nameOf(b)}</b><small>${n ? `<span title="${plural(n, 'robot')} at work">${ICON.robot}${n}</span> ${this.left(b)}` : waitsForDome(g, b) ? 'Waits for its dome' : 'Waiting'}</small></button></li>`;
    }).join('')}</ol>${all.length > 5 ? `<button class="link" data-do="sites">${this.allSites ? 'Show fewer' : `Show all ${all.length}`}</button>` : ''}</div>`;
  }
  private goals() {
    const g = this.g, ok = selfSufficient(g, this.e), goal = (done: boolean, text: string) => `<li class="${done ? 'done' : ''}">${text}</li>`;
    return `<h2>Goal: live without Earth</h2><ul class="goals">${goal(g.people >= GOAL_PEOPLE, `${g.people} of ${GOAL_PEOPLE} people`)}${goal(ok.food, 'Water, air and food hold steady')}${goal(ok.power, 'Power covers every need')}${goal(ok.parts, 'Both kinds of parts made here')}${goal(g.selfStreak >= GOAL_MONTHS, `All of it for ${GOAL_MONTHS} months${g.selfStreak ? ` (${Math.min(g.selfStreak, GOAL_MONTHS)} so far)` : ''}`)}</ul>`;
  }
  private tileCard(t: Tile) {
    const g = this.g, b = buildingAt(g, t.q, t.r), x = `<button class="x" data-do="unselect" aria-label="Close">${ICON.close}</button>`;
    const heap = !b && g.heaps.find(h => h.q === t.q && h.r === t.r && h.out);
    if (heap) return `<aside class="card side"><header><h2>Goods on the ground</h2>${x}</header><p>Robots bring these to the nearest store when they can. Until then you cannot use them.</p>${this.cubeList(heap.out)}</aside>`;
    if (!b) {
      const dome = domeOver(g, t.q, t.r);
      if (dome) return `<aside class="card side"><header><h2>Free ground</h2>${x}</header><p>Inside an air dome${dome.todo ? ', still going up' : ''}. A habitat, laboratory, clinic, garden, electronics shop or open field can stand here.</p></aside>`;
      const no = canPlace(g, 'solar', t.q, t.r, 1);
      return `<aside class="card side"><header><h2>${TERRAIN_NAME[t.terrain]}</h2>${x}</header><p>${TERRAIN_NOTE[t.terrain]}</p>${t.terrain === 'ice' || t.terrain === 'ore' ? `<p>This tile yields ${n0(t.rich * 100)}% of normal.</p>` : ''}${no && t.terrain !== 'mountain' && t.terrain !== 'crater' ? `<p class="warn">${no}.</p>` : ''}</aside>`;
    }
    const d = { ...BUILDINGS[b.type], ...recipe(b), name: nameOf(b) }, run = this.e.run[b.id], live = running(b), upWhy = canUpgrade(g, b), up = b.level < Math.max(...sizesOf(b.type)) ? upgradeCost(b) : null, kind = BUILDINGS[b.type].terrain;
    const f = outputFactor(g, b) * (run?.rate ?? 0), crew = crewOf(b), p = powerOf(g, b), rows: string[] = [];
    const row = (k: string, v: string) => rows.push(`<dt>${k}</dt><dd>${v}</dd>`);
    if (live) {
      for (const s of Object.keys(d.makes || {}) as Stock[]) row(CARGO[s].name, '+' + (d.makes![s]! * f * (run?.boost ?? 1) * techLift(g, s)).toFixed(1));
      for (const s of Object.keys(d.uses || {}) as Stock[]) row(CARGO[s].name + ' used', '\u2212' + (d.uses![s]! * f).toFixed(1));
      if (d.robots) { row('Robots', run?.rate ? '1 in ' + months(Math.max(1, Math.round(1 / (d.robots * f * (run.boost || 1))))) : 'none'); row('Next one', n0(g.making * 100) + '% done'); }
      if (b.type === 'hub') row('Robots', String(g.robots));
      if (d.storage) row('Charging here', String(g.bots.filter(r => r.at === b.id && r.to === undefined && !r.load && r.site === undefined && r.fix === undefined && r.clear === undefined).length));
      if (p) row('Power', signed(p)); if (crew) row('Crew', String(crew));
      const k = SIZE_OUT[b.level]; if (kind === 'ice' || kind === 'ore') { const mine = tilesOf(b); row(kind === 'ice' ? 'Ice below' : 'Ore below', `${mine.filter(h => g.tiles[h.q + ',' + h.r].terrain === kind).length} of ${mine.length} tiles`); }
      if (d.housing) row('Homes', n0(d.housing * k)); if (d.battery) row('Holds', n0(d.battery * k) + ' power'); if (d.storage) row('Storage', '+' + n0(d.storage * k)); if (d.science) row('Research', '+' + (d.science * k * (run?.boost ?? 1) * (run?.rate ? 1 : 0)).toFixed(1));
    }
    if (b.type === 'dome') row('Free tiles', `${plotsIn(g, b)} of ${tilesOf(b).length - 1}`);
    const leak = b.type === 'dome' && live && !run?.rate;
    const can = b.type !== 'dome' && b.type !== 'hub' && b.type !== 'pad' && b.type !== 'depot' && b.type !== 'road' && live;
    const team = this.e.jobs[b.id] || [], crewList = team.length ? `<div class="team">${team.map(q => `<button data-do="person:${q.id}">${q.skill ? ICON[q.skill] : ''}<span>${esc(q.name)}</span><small class="${fits(q, b) ? 'good' : 'warn'}">${fits(q, b) ? RANK[q.rank] : 'not their field'}</small></button>`).join('')}</div>` : '';
    return `<aside class="card side" data-scroll="tile${b.id}"><header><img src="${this.thumbs[b.type]}" alt=""><div><h2>${d.name}</h2><small>${live ? tilesOf(b).length + (tilesOf(b).length === 1 ? ' tile' : ' tiles') : b.down ? 'Being taken down' : 'Under construction'}</small></div>${x}</header>
      <p>${d.desc}</p>${b.todo > 0 ? `${this.stage(b)}${this.team3(b)}` : ''}
      ${live && run?.why ? `<p class="${run.why === 'Stores full' || run.why === 'New crop growing' || run.why === 'Enough robots' || run.why.startsWith('Its crew') ? 'info' : 'warn'}">${esc(run.why)}${b.grow ? `, first harvest in ${span(b.grow)}` : ''}.</p>` : ''}<dl>${rows.join('')}</dl>${live && d.storage ? this.cubeList() : ''}${b.out ? `<p class="info">Waiting outside for robots to bring it in:</p>${this.cubeList(b.out)}` : ''}${b.type === 'green' ? this.crops(b) : ''}${leak ? `<p class="warn">Air is escaping: ${LEAK * b.level} oxygen a month.</p>` : ''}${b.type === 'green' && indoors(g, b) ? '<p class="info">An open field in a dome yields 15% more.</p>' : ''}${b.todo > 0 && waitsForDome(g, b) ? '<p class="info">Work starts when the dome is up.</p>' : ''}${crewList}${up && live && !b.upgrading && upWhy ? `<p class="info">Cannot grow to ${sizeWord(b.type, b.level + 1).toLowerCase()} now: ${upWhy[0].toLowerCase() + upWhy.slice(1)}.</p>` : ''}<div class="acts">
      ${b.todo > 0 && queue(g)[0] !== b ? `<button data-do="first">Build this first</button>` : ''}
      ${b.broken && fixing(g, b) ? '<p class="info">A robot is bringing the part.</p>' : b.broken ? `<button class="go" data-do="repair" ${g.stock[faultOf(b)] < repairCost(b) ? `aria-disabled="true" title="Needs ${repairCost(b)} ${CARGO[faultOf(b)].name.toLowerCase()}"` : ''}>Repair <small>${ICON[faultOf(b)]}${repairCost(b)}</small></button>` : ''}
      ${up && live && !b.upgrading ? `<button data-do="upgrade" ${upWhy ? `aria-disabled="true" title="${upWhy}"` : ''}>Enlarge to ${sizeWord(b.type, b.level + 1).toLowerCase()} <small>${ICON.metals}${up.metals} ${up.mech ? ICON.mech + up.mech : ''} ${up.elec ? ICON.elec + up.elec : ''}</small></button>` : ''}
      ${can ? `<button data-do="onoff">${b.on ? 'Switch off' : 'Switch on'}</button>` : ''}
      ${b.down ? '<button data-do="keep">Stop, and keep it</button>' : b.type !== 'hub' ? `<button data-do="demolish" ${cannotRemove(g, b) ? `aria-disabled="true" title="${cannotRemove(g, b)}"` : ''}>${b.todo > 0 && !b.upgrading ? 'Cancel, full refund' : b.path ? 'Take up this road' : 'Take down, half the metals back'}</button>` : ''}</div></aside>`;
  }
  /** How far a building site is: materials first, then the work. */
  private stage(b: Building) {
    const m = materials(this.g, b), done = Math.floor(100 * (m.ready ? 1 - b.todo / b.total : m.here / m.all) + 1e-6);
    return `<div class="work ${m.ready ? '' : 'haul'}"><i style="width:${done}%"></i><span>${m.ready ? `${b.down ? 'Taking down' : b.upgrading ? 'Growing' : 'Construction'}: ${done}%` : `Materials: ${n0(m.here)} of ${n0(m.all)} brought here`}</span></div>`;
  }
  /** What lies in the stores, as cubes. */
  private cubeList(l: Load = this.g.stock) { return `<p class="info">One cube is ${CUBE} units.</p><ul class="goods">${STOCKS.filter(s => l === this.g.stock || (l[s] || 0) > 0.05).map(s => `<li class="g-${s}"><i></i>${CARGO[s].name}<b>${l === this.g.stock ? n0(l[s]!) : signed(l[s]!).slice(1)}</b></li>`).join('')}</ul>`; }
  /** How long this building will take. */
  private left(b: Building) { return span(hoursLeft(this.g, b, this.e.sites[b.id], pace(this.e.productivity), this.e.force[b.id]) / HOURS / DAYS); }
  /** Who is building this, and how long it will take. */
  private team3(b: Building) {
    const n = this.e.sites[b.id] || 0, boss = this.e.bosses[b.id] || [], more = bonus(this.g, b), alone = Math.round((n - (this.e.force[b.id] || 0)) / (1 - ALONE));
    if (!n) return `<p class="info">${this.g.robots ? this.e.led ? 'Waiting for robots: they are busy elsewhere.' : 'Nobody is free to supervise the robots.' : 'There are no robots to build it.'}</p>`;
    return `<p class="bots">${ICON.robot}<span><b>${plural(n, 'robot')}</b> ${materials(this.g, b).ready ? b.down ? 'taking it down' : 'building' : 'bringing materials'}, about ${this.left(b)} to go. ${boss.length ? 'Supervised by ' : 'Nobody has time to supervise here'}${boss.map(p => `<button class="link" data-do="person:${p.id}">${esc(p.name)}</button>`).join(' and ')}${more ? `, on site: ${n0(more * 100)}% faster` : ''}.${alone && boss.length ? ` ${alone} of the robots ${alone === 1 ? 'is' : 'are'} more than they can watch, and ${alone === 1 ? 'works' : 'work'} at half speed.` : alone ? ' The robots work at half speed.' : ''} <button class="link" data-do="tab:robots">What each robot does</button></span></p>`;
  }
  /** Pictures of what this greenhouse could grow. */
  private crops(b: Building) {
    const fresh = b.todo > 0 && !b.upgrading, now = cropOf(b), v = this.e.variety.length, back = b.before?.turn === this.g.turn ? b.before.crop : null;
    const list = CROP_ORDER.map(c => {
      const d = CROPS[c], many = this.g.buildings.filter(x => x.type === 'green' && cropOf(x) === c).length;
      return `<button data-do="crop:${c}" aria-pressed="${c === now}"><img src="${this.thumbs['green:' + c]}" alt=""><span><b>${d.name}</b><small>${ICON.food}${d.makes.food} ${ICON.water}\u2212${d.uses.water} ${d.makes.oxygen ? ICON.oxygen + '+' + d.makes.oxygen : ''} ${ICON.power}\u2212${-d.power}</small><small>${d.note}${many ? ` ${many} growing.` : ''}</small></span></button>`;
    }).join('');
    return `<details class="crops" ${fresh || this.cropsOpen ? 'open' : ''}><summary data-do="crops">Grows ${CROPS[now].name.toLowerCase()} <small>Change</small></summary><p class="info">${fresh ? 'Free to change until it is built.' : `A new crop takes ${SOW} months to its first harvest.${back && back !== now ? ' Changed your mind? Going back this month costs nothing.' : ''}`} ${v > 1 ? `Your people eat ${v} crops.` : ''} Three or more lift spirits; just one wears people down.</p>${list}</details>`;
  }
  /** Why this size cannot be built now, if so. */
  private noSize(n: number) { return canBuildType(this.g, this.placing!, n) || (anyPlace(this.g, this.placing!, n) ? '' : 'No room in reach'); }
  /** Which size to build, and a button to turn it. */
  private chooser() {
    const t = this.placing;
    if (!t || sizesOf(t).length < 2) return '';
    const price = (n: number) => { const c = buildCost(t, n); return t === 'dome' && !n && this.g.kits > 0 ? 'Free' : `${ICON.metals}${c.metals}${c.mech ? ` ${ICON.mech}${c.mech}` : ''}${c.elec ? ` ${ICON.elec}${c.elec}` : ''}`; };
    const gives = (n: number) => this.numbers(t, n).slice(0, 1).join('');
    return `<div class="sizes" role="group" aria-label="Size">${sizesOf(t).map(n => { const why = this.noSize(n), wide = TILES[t][n]; return `<button data-do="size:${n}" aria-pressed="${this.size === n}" class="${why ? 'off' : ''}" title="${esc(this.numbers(t, n).join(', '))}"><b>${sizeWord(t, n)}</b><span>${gives(n)}</span>${t === 'dome' ? '' : `<small>${wide} ${wide === 1 ? 'tile' : 'tiles'}</small>`}<small>${price(n)}</small>${why ? `<small class="warn">${why}</small>` : ''}</button>`; }).join('')}${this.turns() ? `<button class="spin" data-do="turn" title="Turn it (T)">${ICON.turn}<span>Turn</span></button>` : ''}</div>`;
  }
  private dock() {
    const g = this.g, wait = monthsToWindow(g.turn), b = (go: string, icon: string, label: string, sub: string, on = false) => `<button data-do="${go}" class="${on ? 'hot' : ''}">${ICON[icon]}<span><b>${label}</b><small>${sub}</small></span></button>`;
    const site = this.placing || this.hovered;
    return `<footer class="dock">${this.chooser()}<p id="tip" class="tip ${site ? '' : 'dim'}">${this.tip()}</p><div class="row">
      ${b('palette', 'build', 'Build', this.g.buildings.filter(x => x.todo > 0).length + ' under way')}
      ${b('open:research', 'research', 'Research', g.research ? n0(Math.min(99, 100 * g.science / TECHS[g.research].cost)) + '% done' : TECH_ORDER.every(t => has(g, t)) ? 'All done' : 'Choose', !g.research && !TECH_ORDER.every(t => has(g, t)))}
      ${b('open:people', 'people', 'People', g.people + ' on Mars')}
      ${b('open:earth', 'earth', 'Earth', wait ? 'Window in ' + wait + ' mo' : 'Good time now', !wait)}
      ${b('open:log', 'log', 'Log', g.ships.length ? 'Ship in ' + span(Math.min(...g.ships.map(s => s.due)) - clock(g)) : 'Goals too')}
      ${b('open:menu', 'menu', 'Menu', 'Sound, help')}
      <div class="turn" role="group" aria-label="Speed of time"><input type="range" id="speed" min="0" max="4" step="0.05" value="2" aria-label="Speed of time" aria-valuetext="${speedText(this.speed)}" title="${speedText(this.speed)}">${SPEEDS.map((s, i) => `<button data-do="speed:${i}" aria-pressed="${Math.round(this.speed) === i}" title="${speedText(i)} (${i || 'Space'})">${s.name}</button>`).join('')}</div></div></footer>`;
  }
  private frame(title: string, body: string, wide = false) {
    const step = stepOf(this.g);
    return `<div class="veil"><section class="sheet ${wide ? 'wide' : ''}" role="dialog" aria-label="${title}"><header><h2>${title}</h2><button class="x" data-do="close" aria-label="Close">${ICON.close}</button></header><div class="scroll" data-scroll="sheet">${step?.sheet === this.sheet && step.inside ? `<p class="hint">${esc(step.inside(this.g))}</p>` : ''}${body}</div></section></div>`;
  }
  private overlay(): string {
    const g = this.g;
    if (g.phase === 'won') return `<div class="veil"><section class="sheet end"><h2>Mars is home</h2><p>${dateText(g.turn)}. ${g.people} people live on Mars, ${g.births} of them born there, and the colony no longer needs Earth. It took ${Math.floor(g.turn / 12)} years and ${months(g.turn % 12)}.${g.deaths ? ` ${g.deaths} did not live to see it.` : ' Nobody was lost.'}</p><div class="acts"><button class="go" data-do="endless">Keep playing</button><button data-do="title">New colony</button></div></section></div>`;
    if (g.phase === 'lost') return `<div class="veil"><section class="sheet end"><h2>The colony has fallen silent</h2><p>It lasted ${months(g.turn)}. ${esc([...g.log].reverse().find(l => l.text.includes('died'))?.text.replace(/^.*died\. /, '') || '')} Next time, keep an eye on the numbers under water, oxygen and food: they show what next month will bring.</p><div class="acts"><button class="go" data-do="title">Try again</button></div></section></div>`;
    if (g.choice) {
      const ev = current(g)!, ship = g.ships.find(x => x.id === g.choice!.ship);
      const state = ship ? `<p class="aboard">${ship.name}: ${ship.spare || 0} t of spare fuel, ${ship.aboard.length === 1 ? '1 person' : ship.aboard.length + ' people'} aboard, due ${dateText(ship.due)}.</p>` : '';
      return `<div class="veil"><section class="sheet end" role="dialog" aria-label="${ev.title}"><div class="scroll">${ev.tech ? `<div class="about" style="--hue:${hueOf(ev.tech)}"><span class="hex big"><img src="${this.pictures()[ev.tech]}" alt=""></span><div><small>${TECHS[ev.tech].name}</small><h2>${ev.title}</h2></div></div>` : `<h2>${ev.title}</h2>`}<p>${esc(ev.text)}</p>${g.choice.slip ? orbitMap(g, null) + '<p class="key"><span><i class="k-off"></i> Where it is heading</span><span><i class="k-route"></i> Planned path</span></p>' : ''}${state}<div class="choices">${ev.options.map((o, i) => `<button data-do="choose:${i}" ${o.can ? '' : `aria-disabled="true" title="${o.lacks ? 'Needs research' : 'You cannot do this now'}"`}><b>${esc(o.label)}</b><small>${esc(o.note)}${o.lacks ? `. <span class="warn">Needs ${o.lacks}</span>` : ''}</small></button>`).join('')}</div></div></section></div>`;
    }
    switch (this.sheet) {
      case 'research': return this.frame('Research', `<p>${n0(g.science)} points saved, ${signed(this.e.science)} a month. Laboratories speed this up.</p>${tree(g, this.e.science, this.tech, this.pictures())}`, true);
      case 'earth': return this.frame('Ships from Earth', this.earth(), true);
      case 'people': return this.frame('People and robots', `<div class="tabs" role="group" aria-label="Show"><button data-do="tab:people" aria-pressed="${this.tab === 'people'}">${ICON.people}People <small>${g.people}</small></button><button data-do="tab:robots" aria-pressed="${this.tab === 'robots'}">${ICON.robot}Robots <small>${g.robots}</small></button></div>${this.tab === 'robots' ? this.machines() : this.folk()}`, true);
      case 'log': return this.frame('Log', `${this.goals()}<h3>What happened</h3><ol class="log">${[...g.log].reverse().map(l => `<li class="${l.tone}"><time>${dateText(l.turn)}</time>${esc(l.text)}</li>`).join('')}</ol><h3>Milestones</h3><ul class="goals two">${MILESTONE_LIST.map(m => `<li class="${g.milestones.includes(m.id) ? 'done' : ''}">${m.text} <small>${m.funds} M</small></li>`).join('')}</ul>`);
      case 'menu': return this.frame('Menu', `<div class="set"><label for="music">Music</label><input type="range" id="music" min="0" max="100" value="${n0(this.prefs.music * 100)}"><label for="sfx">Sounds</label><input type="range" id="sfx" min="0" max="100" value="${n0(this.prefs.sfx * 100)}">
        <span>Day and night</span><button data-do="night" aria-pressed="${this.prefs.night}">${this.prefs.night ? 'On' : 'Off, always day'}</button><span>Repair breakdowns</span><button data-do="auto" aria-pressed="${g.autoRepair}">${g.autoRepair ? 'Automatically' : 'I decide'}</button><span>Pause for important news</span><button data-do="halt" aria-pressed="${this.prefs.halt}">${this.prefs.halt ? 'On' : 'Off'}</button></div>
        ${this.kept ? `<p>This colony saves itself in this browser after everything you do. A copy lets you come back to this moment later. ${SLOTS - saved().length} of ${SLOTS} places are free.</p>` : '<p class="warn">This browser does not let the game save. The colony is lost when you close the page.</p>'}<div class="acts"><button class="go" data-do="title">Save and quit</button><button data-do="copy" ${freeSlot() ? '' : `aria-disabled="true" title="All ${SLOTS} places are in use. Delete a colony on the title screen first"`}>Save a copy</button><button data-do="open:help">How to play</button>${stepOf(g) ? '' : '<button data-do="guide:start">Guide me</button>'}</div>`);
      case 'help': return this.frame('How to play', this.help());
    }
    return '';
  }
  /** What each robot is doing. */
  private machines() {
    muster(this.g); const g = this.g, e = this.e, list = botStatus(g, e.led, pace(e.productivity)), free = list.filter(x => x.idle).length;
    if (!g.robots) return '<p>You have no robots. Order some from Earth.</p>';
    return `<p>${free ? `${list.length - free} at work, ${free} free.` : 'All of them are at work.'} ${e.led >= g.robots ? 'There are enough supervisors for all.' : `There are supervisors for ${e.led}. Any more on the building sites work at ${e.led ? 'half speed' : 'nothing until someone is free'}.`}${isNight(g) ? ' They are slower at night.' : ''}${g.storm ? ' The dust storm slows them down.' : ''} Select one to find it on the map.</p>
      <ul class="folk">${g.bots.map((r, i) => { const n = chargeOf(r); return `<li><button data-do="bot:${i}"><span class="disc ${list[i].idle ? 'free' : ''}">${ICON.robot}</span><span><b>Robot ${i + 1}</b><small>${list[i].text}</small></span><span class="vital"><span class="${n < 10 ? 'warn' : ''}" title="Battery ${n}%">${ICON.power}${n}%</span></span></button></li>`; }).join('')}</ul>`;
  }
  private folk() {
    const g = this.g, e = this.e, job = new Map<number, number>();
    for (const [id, list] of Object.entries(e.jobs)) for (const p of list) job.set(p.id, Number(id));
    const at = (p: Person) => {
      const b = g.buildings.find(x => x.id === job.get(p.id));
      if (p.born) return 'Growing up';
      if (p.trip?.arriving) return 'Walking home from the ship';
      if (!canWork(g, p)) return 'Away from work until ' + dateText(p.away!);
      return b ? BUILDINGS[b.type].name + (fits(p, b) ? '' : ', not their field') : boss(p) ? (p.trip?.to !== undefined ? 'Walking to ' : 'Supervising robots at ') + 'the ' + nameOf(boss(p)!).toLowerCase() : 'No job, can supervise ' + leads(g, p) + ' robots';
    };
    const boss = (p: Person) => g.buildings.find(b => e.bosses[b.id]?.includes(p)), feel = feelingsIn(g, e);
    const vital = (kind: 'health' | 'morale', n: number) => `<span class="${n < 30 ? 'bad' : n < 50 ? 'warn' : ''}" title="${kind === 'health' ? 'Health' : 'Morale'} ${n} of 100">${ICON[kind]}${n}</span>`;
    const row = (p: Person) => {
      const open = this.person === p.id, b = g.buildings.find(x => x.id === job.get(p.id)), places = g.buildings.filter(x => crewOf(x) > 0 && running(x));
      const next = p.skill && p.rank < 3 ? [0, 0, 18, 48][p.rank + 1] - p.months : 0, count: Record<string, number> = {};
      return `<li class="${open ? 'open' : ''}"><button data-do="person:${p.id}" aria-expanded="${open}">${face(p)}<span><b>${esc(p.name)}</b><small>${p.born ? 'Born on Mars, ' + dateText(p.since) : RANK[p.rank] + ', ' + at(p).replace(/^[A-Z]/, c => c.toLowerCase())}</small></span><span class="vital">${vital('health', healthOf(g, p))}${vital('morale', moraleOf(g, p))}</span></button>${open ? `<div class="more"><p>${esc(firstName(p))} ${feel(p).map(x => x[0]).join(', and ')}.</p><p>From ${p.home}. ${p.born ? 'A child of the colony.' : `On Mars since ${dateText(p.since)}.`} ${at(p)}. ${next > 0 ? `${months(next)} more in their field to become ${p.rank === 1 ? 'experienced' : 'a master'}.` : ''}</p>${p.born ? '' : `<label for="job">Works at</label><select id="job"><option value="">Wherever the colony needs them</option>${places.map(x => { const n = (count[x.type] = (count[x.type] || 0) + 1); return `<option value="${x.id}" ${p.pin === x.id ? 'selected' : ''}>${BUILDINGS[x.type].name} ${n}${fits(p, x) ? ' (their field)' : ''}</option>`; }).join('')}</select>${b ? `<button data-do="goto:${b.q}_${b.r}">Show the ${BUILDINGS[b.type].name.toLowerCase()}</button>` : ''}`}</div>` : ''}</li>`;
    };
    const kids = g.crew.filter(p => p.born);
    return `<p>People do best in their own field, and get better at it with time. The colony hands out the jobs, life support first. Open a person to see how they feel, or to send them somewhere yourself.</p>
      ${SKILL_ORDER.map(s => { const list = g.crew.filter(p => p.skill === s).sort((a, b) => b.rank - a.rank || a.id - b.id), jobs = jobsFor(g, s); return `<h3>${ICON[s]} ${SKILLS[s].many} <small>${list.length} here${SKILLS[s].at.length ? `, <span class="${jobs > list.length ? 'warn' : ''}">${jobs} ${jobs === 1 ? 'job' : 'jobs'}</span>` : ''}. ${SKILLS[s].desc}</small></h3>${list.length ? `<ul class="folk">${list.map(row).join('')}</ul>` : ''}`; }).join('')}
      ${kids.length ? `<h3>Children</h3><ul class="folk">${kids.map(row).join('')}</ul>` : ''}
      ${g.lost.length ? `<h3>Remembered</h3><p>${g.lost.map(p => esc(p.name) + ' (' + dateText(p.turn) + ')').join(', ')}</p>` : ''}`;
  }
  private earth() {
    const g = this.g, { depart, months: len } = this.plan, f = flight(depart, len), best = bestFlight(depart), most = loadOf(g, f), c = shipCost(g, this.cargo, this.spare), now = depart === g.turn, why = canLaunch(g, depart, len, this.cargo, this.spare);
    const step = (go: string, label: string, value: string, a: boolean, z: boolean) => `<div class="step"><span>${label}</span><button data-do="${go}:-1" aria-label="${label}: earlier or shorter" ${a ? '' : 'aria-disabled="true"'}>−</button><b>${value}</b><button data-do="${go}:1" aria-label="${label}: later or longer" ${z ? '' : 'aria-disabled="true"'}>+</button></div>`;
    const count = (less: string, more: string, name: string, sub: string, n: number) => `<tr><th>${name}<small>${sub}</small></th><td><button data-do="${less}" aria-label="Fewer ${name}">−</button><b>${n}</b><button data-do="${more}" aria-label="More ${name}">+</button></td></tr>`;
    const going = g.ships.map(s => `<li><b>${s.name}</b> ${(Object.keys(s.cargo) as CargoId[]).map(k => s.cargo[k] + ' ' + CARGO[k].name.toLowerCase()).concat(s.spare ? s.spare + ' t spare fuel' : []).join(', ')}<small>${s.left > g.turn ? `leaves ${dateText(s.left)}, lands ${dateText(s.due)} <button data-do="calloff:${s.id}">Call off, ${s.paid} M back</button>` : 'lands ' + dateText(s.due) + ', in ' + span(s.due - clock(g)) + (s.due === s.left + s.months ? '' : s.due > s.left + s.months ? ', later than planned' : ', earlier than planned') + (s.hard ? ', with little fuel to land' : '')}</small>${s.aboard.length ? `<small>${s.aboard.map(p => esc(p.name) + ', ' + SKILLS[p.skill!].name.toLowerCase()).join('; ')}</small>` : ''}</li>`).join('');
    const coming = g.ships.reduce((n, s) => n + (s.cargo.crew || 0), 0), onWay = (s: SkillId) => g.ships.reduce((n, x) => n + countSkill(x.aboard, s), 0);
    return `<div class="earth"><div><h3>1. Choose a flight</h3>${flightChart(g, depart, len)}
      <div class="steps">${step('when', 'Leave', now ? 'Now' : dateText(depart), depart > g.turn, depart < g.turn + AHEAD)}${step('long', 'Flight', months(len), len > FLIGHT_MIN, len < FLIGHT_MAX)}</div>
      ${f.cargo ? `<p class="flight"><b>${most} t</b> of cargo, landing ${dateText(depart + len)}. It leaves Earth ${f.out.toFixed(1)} km/s faster than it needs to escape, and meets Mars at ${f.arrive.toFixed(1)} km/s. Passengers land at ${landingHealth(len)}% health.</p>` : '<p class="flight warn">No ship has the fuel for this one. Pick a lit square.</p>'}
      ${best.cargo && best.months !== len ? `<button data-do="best">Most cargo this month: ${loadOf(g, best)} t in ${best.months} months</button>` : ''}
      ${orbitMap(g, f)}
      <h3>Good windows ahead</h3><table class="ahead"><tr><th>Leave</th><th>Most cargo</th><th>In ${QUICK} months or less</th></tr>${windowsAhead(g.turn, 5).map(w => ({ ...w, most: Math.floor(w.most * DIFFICULTY[g.difficulty].load), quick: Math.floor(w.quick * DIFFICULTY[g.difficulty].load) })).map(w => `<tr><td>${w.from === g.turn ? 'Now' : dateText(w.from)}${w.to > w.from ? ' to ' + dateText(w.to) : ''}</td><td>${w.most} t</td><td>${w.quick ? w.quick + ' t' : 'none'}</td></tr>`).join('')}</table>
      <p>Mars' orbit is a stretched circle. Quick flights carry far more in the years when Mars is on the near side of it.</p>${going ? `<h3>Ships</h3><ul class="going">${going}</ul>` : ''}</div>
      <div><h3>2. Load the ship</h3><div class="work ${c.mass > most ? 'bad' : ''}"><i style="width:${most ? Math.min(100, 100 * c.mass / most) : 0}%"></i><span>${c.mass} of ${most} t</span></div>
      <p>Colonists, ${priceOf(g, 'crew')} M and ${CARGO.crew.mass} t each. Homes: ${this.e.housing}, people here or coming: ${g.people + coming}.</p>
      <table>${SKILL_ORDER.map(k => { const have = countSkill(g.crew, k) + onWay(k), jobs = jobsFor(g, k); return count('drop:' + k, 'hire:' + k, SKILLS[k].many, SKILLS[k].at.length ? `${have} here or coming, ${jobs} ${jobs === 1 ? 'job' : 'jobs'}` : `${have} here or coming`, this.team[k] || 0); }).join('')}
      ${CARGO_ORDER.filter(k => k !== 'crew').map(k => count('less:' + k, 'more:' + k, CARGO[k].name, `${k === 'robot' ? g.robots + g.ships.reduce((n, s) => n + (s.cargo.robot || 0), 0) + ' here or coming, ' : ''}${CARGO[k].lot} for ${priceOf(g, k)} M, ${CARGO[k].mass} t`, (this.cargo[k] || 0) * CARGO[k].lot)).join('')}${count('spare:-1', 'spare:1', 'Spare fuel', `1 t for ${SPARE_PRICE} M, for trouble on the way`, this.spare)}</table>
      ${this.spare < 3 && c.mass > this.spare ? '<p class="info">Three or four tonnes of spare fuel fix most trouble. What is left on landing becomes oxygen.</p>' : ''}
      <button class="go" data-do="launch" ${why ? `aria-disabled="true" title="${why}"` : ''}>${now ? 'Launch' : 'Book'} for ${c.price} M <small>of ${n0(g.funds)} M</small></button>${why ? `<p class="info">${why}.</p>` : now ? '' : '<p class="info">You pay now, and can call it off until it leaves.</p>'}</div></div>`;
  }
  private help() {
    return `<p>Grow a landing party of four into a colony of ${GOAL_PEOPLE} that needs nothing from Earth. </p>
      <h3>Time</h3><p>Time runs while you play. Slide the bar at the bottom to set how fast, or click a word below it: a month on Mars takes 12 minutes at <b>slow</b>, 3 minutes at <b>normal</b>, 45 seconds at <b>fast</b> and 11 seconds at <b>extra fast</b>. Anything in between works too. While it is <b>paused</b> you can look around, place buildings and give orders, but nothing happens until time starts again. Time also waits while a panel or a question fills the screen, and it pauses by itself for important news. You can switch that off in the menu.</p>
      <h3>Staying alive</h3><p>Every person needs 1 water, 1 oxygen and 1 food a month. <b>Ice mines</b> give water, <b>oxygen plants</b> turn water into air, and <b>greenhouses</b> turn it into food. All of them need power. The small number under each store is how much it changes in a month at today's pace.</p>
      <h3>Your first months</h3><p>Start with a solar array, an ice mine, an oxygen plant and a greenhouse. Six more people land in month 6, so set up your air dome, and a habitat inside it, early on. An ore mine keeps you building.</p>
      <h3>Air domes</h3><p>A dome has a square in the middle and free ground around it: 6 tiles in a small one, 18 in a medium one, 54 in a large one, over 100 in an extra large one. Passages join domes that stand near each other. Habitats, laboratories, clinics, the electronics shop and everything for leisure stand inside. Power, mines, oxygen plants, machine shops, depots and landing pads stand outside. Greenhouses can do either: in a dome they are open fields that yield 15% more, but take room. Your first small dome is free. Large, extra large and huge ones each need research. Leave room for the next one, since outdoor buildings block it. A dome that is broken or without power leaks air.</p>
      <h3>Sizes</h3><p>Every building covers one or more tiles. Most come in <b>small</b>, <b>medium</b>, <b>large</b> and <b>huge</b>. A small one costs about half as much as a medium one and makes half as much, and breaks down half as often, but still needs a whole crew, so it suits the first months. Enlarge it later by selecting it: that costs only the difference, and it needs free ground beside it. Large ones need research in their field, and huge ones need Modular expansion as well. While you place something, <b>T</b> turns it.</p><h3>Mines</h3><p>An ice or ore mine needs ice or ore under at least one of its tiles. The more tiles have it, the more it makes, so watch the yield above the buttons while you place it.</p><h3>Research</h3><p>The tree has five fields. Each technology builds on simpler ones to its left, sometimes from other fields. What you know also decides what can happen: some events come only with a technology, and some have a better way out if you know the right one. Points are never lost when you change your mind.</p><h3>Crops</h3><p>Select a greenhouse to choose what it grows. Each crop has its own strengths. After the first year people tire of a single crop, while three or more lift morale. A fungus attacks one crop at a time, so a mix is safer too.</p>
      <h3>Parts</h3><p><b>Mechanical</b> parts go into pumps, drills and rotors, <b>electrical</b> parts into solar arrays, fuel cells and laboratories. A broken building needs one or the other. Both come from Earth until you research machining, then electronics, and build the two shops.</p>
      <h3>Robots</h3><p>Robots do all the building, and people without another job supervise them. Anyone can manage 2 robots, a trained builder 4, an experienced one 6 and a master 8. Robots beyond that still work, at half speed. The more robots at a site, the faster it goes, until there is no room for more. With nobody free to supervise, nothing is built. While something is being built, one person is kept free for this, even if a laboratory or mine has to wait. You start with 4 robots. More come from Earth, or much later from your own <b>robot factory</b>.</p><p>Robots need time to get about: two and a half hours for every tile. First they carry the materials from the lander or the nearest depot to the building site, up to 2 cubes at a time. Work starts when everything is there. So a depot close to where you build saves days.</p><p>They serve the first building under construction, and the next when there is no room for more of them. Drag the list on the right to change the order, or select a building and choose <b>Build this first</b>. The bar over a building shows how far it is: orange while materials come in, blue while robots build, grey while it waits.</p><h3>Stores</h3><p>The coloured cubes at the lander and in the depots are what you have. One cube is 5 units, and a flat one is less. The colours are those of the signs at the top of the screen. Materials for a new building lie there until a robot fetches them, although the number at the top no longer counts them.</p>
      <h3>Fetching and carrying</h3><p>Robots also bring in what lies outside: the cargo of a ship, what ore mines and workshops have made, and what is left of a building. You can use it once it is in a store. Up to a quarter of the robots do this, and any that have nothing to build. A mine stops when its yard is full. Water, air and food need no carrying. Loading and unloading take an hour each.</p><p>A broken building works again once a robot has brought the part and put it in. Taking a building down takes time as well, and half its metals are carried back.</p><p>A robot works for about ten days, then charges for half a day at the lander or a depot. It first finishes a building that is nearly done, and one that is at a store with less than half its charge fills up before it sets off. All of them are slower at night, and in dust storms.</p><p>Boulders take half as long again to cross. A <b>road</b> takes half the time and needs no materials: choose it in the Build list, click where it starts and then where it ends. You can build over it.</p><p>A supervisor walks out to the first of their sites. While they are there, work goes 10% faster, or 15 to 25% if they are a trained builder. New people walk home from their ship, and start work when they get there.</p>
      <h3>People and work</h3><p>Most buildings need crew. Life support is staffed and powered first, laboratories and leisure last.</p><h3>Leisure</h3><p>Happy people work faster and have children. A <b>garden</b> and a <b>restaurant</b> need no research. Closed-loop air brings the <b>swimming pool</b>, electronics the <b>3D cinema</b> and low-gravity medicine the <b>sports hall</b>; pool and sports hall keep people healthy, too. The more people live here, the more fun they need. Every different kind lifts morale a little more, so build one of each before a second garden. The restaurant is best with many crops to cook.</p>
      <p>Everyone has a field. People work best in it and improve with time, so bring the skills your buildings need. Open <b>People</b> to see what every person and robot is doing. Each person has a health and a morale of their own: work in their own field lifts it, and having no bed or no work lowers it. The numbers at the top of the screen are the averages. When people die of want, the weakest go first.</p><h3>Earth</h3><p>About every 26 months the planets line up, and for two or three months ships can carry a full load. Outside that they carry little or nothing. In the flight chart, lighter squares carry more. A quicker flight brings people sooner and healthier, but its fuel takes the place of cargo. You can book a ship ahead.</p><p>Things can go wrong on the way. <b>Spare fuel</b> puts most of them right, and an engineer or a doctor aboard helps too. Fuel left over is not wasted: the colony breathes its oxygen.</p>
      <h3>Dust storms</h3><p>They come mostly while Mars is near the Sun (about half of each Mars year), and last one to three months (up to four on Harsh). Solar arrays lose about half to four fifths of their power, robots are slower and morale drops a little. Wind turbines are weak on most days but strong then. Fuel cells and reactors carry you through as well.</p>
      <h3>Keys</h3><dl class="keys"><dt>Space</dt><dd>Pause, or go on</dd><dt>1, 2, 3, 4</dt><dd>Slow, normal, fast, extra fast</dd><dt>B, R, P, E, L</dt><dd>Build, research, people, Earth, log</dd><dt>T</dt><dd>Turn the building you are placing</dd><dt>Shift-click</dt><dd>Keep building the same thing</dd><dt>Esc</dt><dd>Cancel or close</dd></dl>`;
  }
}
