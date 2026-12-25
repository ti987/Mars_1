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

// Play the built game in headless Chromium with real clicks: node tools/play.cjs [screenshot folder]
const { chromium } = require('playwright'), path = require('path');
const shots = process.argv[2], fail = [];
const ok = (name, pass, got) => { if (!pass) fail.push(name); console.log(pass ? 'ok  ' : 'FAIL', name, got === undefined ? '' : JSON.stringify(got)); };
(async () => {
  const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'] });
  const p = await b.newPage({ viewport: { width: 1000, height: 640 } }), errors = [];
  p.on('pageerror', e => errors.push(e.message)); p.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  p.setDefaultTimeout(12000);
  await p.goto('file://' + path.resolve(__dirname, '../dist/index.html'));
  // Software drawing is slow, so draw only one frame in eight.
  const ready = async page => { await page.waitForFunction('window.mars', null, { timeout: 60000 }); await page.evaluate(() => { const s = mars.scene, draw = s.render.bind(s); let n = 0; s.render = () => { if (n++ % 8 === 0) draw(); }; }); };
  await ready(p);
  // Music, in a second page meanwhile: render 40 s of each mood without speakers and look at the signal.
  const q = await b.newPage({ viewport: { width: 200, height: 150 } });
  await q.goto(p.url()); await ready(q); await q.evaluate(() => { mars.scene.render = () => {}; });
  const music = q.evaluate(async () => {
    const out = {};
    for (const mood of ['calm', 'tense', 'hope']) {
      const c = new OfflineAudioContext(2, 40 * 22050, 22050), m = new mars.Music(c, c.destination); m.mood = mood; m.out.gain.value = 0.9; m.schedule(40);
      const d = (await c.startRendering()).getChannelData(0); let peak = 0, sum = 0, gap = 0, run = 0;
      for (let i = 0; i < d.length; i += 2205) { let s = 0; for (let j = i; j < i + 2205; j++) { const v = Math.abs(d[j]); if (v > peak) peak = v; s += v * v; } sum += s; run = Math.sqrt(s / 2205) < 0.002 ? run + 0.1 : 0; if (i > 2 * 22050) gap = Math.max(gap, run); }
      out[mood] = { peak: +peak.toFixed(2), rms: +Math.sqrt(sum / d.length).toFixed(3), silentSec: +gap.toFixed(1) };
    }
    return out;
  });
  const on = s => p.click(`[data-do="${s}"]`), state = f => p.evaluate(f);
  // Where a tile is on screen, so the mouse can click it.
  const spot = (pick) => p.evaluate(src => {
    const { ui, scene } = window.mars, ok = eval(src), w = innerWidth, h = innerHeight;
    scene.controls.update(); scene.camera.updateMatrixWorld();
    for (let y = 90; y < h - 150; y += 14) for (let x = 400; x < w - 325; x += 14) { if (document.elementFromPoint(x, y)?.id !== 'view') continue; const t = scene.pick(x, y); if (t && ok(t, ui)) return [x, y]; }
    return null;
  }, pick);
  // Let time run without waiting for it, answering whatever comes up.
  const days = n => p.evaluate(n => { const u = mars.ui; for (let i = 0; i < n && u.g.phase === 'play'; i++) { u.g.choice = null; u.day(); } u.g.choice = null; u.speed = 0; u.changed(); u.draw(); }, n);
  await on('level:easy'); await on('new');
  await state(() => mars.scene.setDay(0.13));
  let at = null;
  for (let i = 0; i < 6 && !at; i++) { at = await spot('(t, ui) => { const n = (k, d) => Object.values(ui.g.tiles).filter(o => o.terrain === k && Math.max(Math.abs(o.q-t.q),Math.abs(o.r-t.r),Math.abs(o.q+o.r-t.q-t.r)) <= d).length; return ui.sites().includes(t) && n("ice", 4) > 3 && n("ore", 4) > 3; }'); if (!at) await on('map'); }
  await p.mouse.click(...at); await on('land');
  ok('version shown', (await p.textContent('#version')) === 'v' + require('../package.json').version);
  ok('landed', await state(() => mars.ui.g.phase === 'play' && mars.ui.g.buildings.length === 1));
  await p.waitForTimeout(2500);
  const step = () => state(() => mars.ui.g.guide), shown = () => p.textContent('.guide h2');
  ok('guide starts with power', await step() === 0 && (await shown()) === 'Power comes first' && !!await p.$('.palette .point[data-do="pick:solar"]'));
  if (shots) await p.screenshot({ path: shots + '/guide1.png' });
  for (const type of ['solar', 'ice', 'mine', 'electro', 'dome', 'habitat', 'green']) {
    if (!await p.$(`[data-do="pick:${type}"]`)) await on('palette');
    await on('pick:' + type);
    // Bring a good tile into view first, as a player would.
    // The map differs each time, so one may be hidden behind a mountain: try a few.
    let xy = null, good = true;
    for (let i = 0; i < 5 && good && !xy; i++) {
      good = await p.evaluate(i => { const { ui, scene } = mars, all = Object.values(ui.g.tiles).filter(t => !mars.canPlace(ui.g, ui.placing, t.q, t.r, ui.size)), t = all[Math.floor(all.length * i / 5)]; if (t) scene.flyTo(t, true); return !!t; }, i);
      if (good) xy = await spot('(t, ui) => !mars.canPlace(ui.g, ui.placing, t.q, t.r, ui.size)');
    }
    if (!good) { ok('a place for ' + type, false); continue; }
    if (xy) await p.mouse.click(...xy);
    ok('built ' + type, await state(`mars.ui.g.buildings.some(b => b.type === '${type}')`), xy);
  }
  if (shots) await p.screenshot({ path: shots + '/play1.png' });
  const tile = await state(() => { const b = mars.ui.g.buildings.find(x => x.type === 'green'); mars.ui.selected = mars.ui.g.tiles[b.q + ',' + b.r] || Object.values(mars.ui.g.tiles).find(t => t.q === b.q && t.r === b.r); mars.ui.draw(); return !!mars.ui.selected; });
  await on('crop:salad'); ok('crop chosen from the pictures', tile && await state(() => mars.ui.g.buildings.find(x => x.type === 'green').crop === 'salad') && (await p.textContent('.crops summary')).includes('salad'));
  if (shots) await p.screenshot({ path: shots + '/crops.png' });
  await on('unselect');
  ok('the home stands in the dome', await state(() => { const b = mars.ui.g.buildings, d = b.find(x => x.type === 'dome'), h = b.find(x => x.type === 'habitat'); const a = d.q - h.q, c = d.r - h.r; return a * a + a * c + c * c <= 4; }));
  ok('guide moves on to research', await step() === 7 && !!await p.$('.point[data-do="open:research"]'));
  await on('open:research'); ok('guide speaks inside the panel', !!await p.$('.hint') && !await p.$('.guide')); if (shots) await p.screenshot({ path: shots + '/research.png' });
  await on('tech:recycling'); await on('close');
  // Sizes of domes: on a copy of the game, which is put back
  await state(() => { const u = mars.ui; window.kept = JSON.stringify(u.g); Object.assign(u.g.stock, { metals: 300, mech: 50, elec: 50 }); u.changed(); u.draw(); });
  if (!await p.$('.palette')) await on('palette');
  await on('pick:dome'); ok('two dome sizes without research', (await p.$$('.sizes button:not(.off)')).length === 2); await state(() => { mars.ui.g.techs.push('domes'); mars.ui.draw(); });
  ok('five dome sizes to choose from', (await p.$$('.sizes button')).length === 5);
  const medium = await state(() => mars.ui.noSize(2));
  if (!medium) {
    await on('size:2'); await state(() => { const { ui, scene } = mars, t = Object.values(ui.g.tiles).find(t => !mars.canPlace(ui.g, 'dome', t.q, t.r, 2)); scene.flyTo(t, true); });
    const xy = await spot("(t, ui) => !mars.canPlace(ui.g, 'dome', t.q, t.r, 2)"); if (xy) await p.mouse.click(...xy);
  }
  ok('placed a medium dome', !!medium || await state(() => mars.ui.g.buildings.some(b => b.type === 'dome' && b.level === 2)), medium);
  if (!await p.$('.palette')) await on('palette');
  await on('pick:solar'); await on('size:1'); const seen = await state(() => mars.ui.turn); await p.keyboard.press('t');
  ok('T turns a building', seen === null && await state(() => mars.ui.turn >= 0)); await p.keyboard.press('Escape');
  if (shots) await p.screenshot({ path: shots + '/sizes.png' });
  await state(() => { const u = mars.ui; u.g = JSON.parse(window.kept); u.placing = null; u.scene.setGame(u.g); u.changed(); u.draw(); });
  ok('researching', await state(() => mars.ui.g.research === 'recycling'));
  ok('guide asks to start the clock', await step() === 8 && !!await p.$('.point[data-do="speed:2"]'));
  const day = () => state(() => (mars.ui.g.turn * 30 + mars.ui.g.day) * 24 + mars.ui.g.hour), todo = () => state(() => mars.ui.g.buildings.reduce((n, b) => n + b.todo, 0));
  const left = await todo(), poses = () => state(() => JSON.stringify(mars.scene.walkers.all.map(w => [w.x, w.z]))), pose = await poses();
  await p.waitForTimeout(1500); ok('nothing happens while paused', await day() === 8 && await todo() === left && await poses() === pose && left > 0);
  await p.evaluate(() => { document.querySelector('[data-do="speed:0"]').kept = true; });
  await p.keyboard.press(' '); ok('Space starts time at normal speed', await state(() => mars.ui.speed) === 2);
  await on('speed:1'); await p.waitForTimeout(3500); const d1 = await day() - 8; ok('hours go by and the robots set off', d1 >= 2 && d1 <= 6 && await todo() === left && await poses() !== pose && await state(() => mars.ui.g.bots.some(r => r.to || r.load)), d1);
  { const r = await (await p.$('#speed')).boundingBox(), at = n => r.x + 11 + (r.width - 22) * n / 4, y = r.y + r.height / 2, bar = () => state(() => [mars.ui.speed, Number(document.querySelector('#speed').value)]);
    await p.mouse.move(at(1), y); await p.mouse.down(); await p.mouse.move(at(2.5), y, { steps: 5 }); await p.waitForTimeout(700); const held = await bar(); await p.mouse.move(at(3.05), y, { steps: 3 }); await p.mouse.up(); const drop = await bar();
    await p.keyboard.press(' '); const stop = await bar(); await p.keyboard.press(' '); const again = await bar(); await p.keyboard.press('ArrowLeft'); const down = await bar(); await p.mouse.click(at(0.3), y); const off = await bar();
    ok('the bar sets the speed', Math.abs(held[0] - 2.5) < 0.11 && drop.join() === '3,3' && stop.join() === '0,0' && again.join() === '3,3' && down.join() === '2,2' && off.join() === '0,0', JSON.stringify([held, drop, stop, again, down, off])); }
  ok('buttons stay the same buttons', await state(() => document.querySelector('[data-do="speed:0"]').kept === true));
  await on('speed:4'); await p.waitForTimeout(2000); const d2 = await day() - 8; ok('extra fast is faster', d2 - d1 >= 15, d2 - d1); if (shots) await p.screenshot({ path: shots + '/running.png' });
  await on('open:log'); const d3 = await day(); await p.waitForTimeout(600); ok('time waits behind a panel', await day() === d3); await on('close');
  await on('speed:0'); const d4 = await day(); await p.waitForTimeout(600); ok('pause stops it', await day() === d4);
  { const line = () => p.$$eval('.queue [data-grip]', l => l.map(x => x.dataset.grip)), before = await line();
    const box = async i => (await (await p.$$('.queue li'))[i].boundingBox()), from = await box(2), to = await box(0);
    await p.mouse.move(from.x + 14, from.y + 14); await p.mouse.down(); await p.mouse.move(to.x + 14, to.y + 20, { steps: 4 }); await p.mouse.move(to.x + 14, to.y + 3, { steps: 3 }); if (shots) await p.screenshot({ path: shots + '/queue.png' }); await p.mouse.up();
    ok('dragging changes the order', (await line()).join() === [before[2], before[0], before[1], ...before.slice(3)].join(), before + ' > ' + await line());
    await p.focus(`[data-grip="${before[2]}"]`); await p.keyboard.press('ArrowDown'); await p.keyboard.press('ArrowDown'); ok('so do the arrow keys', (await line()).join() === before.join());
    ok('every site has a bar', await state(() => { const s = mars.scene, g = mars.ui.g; return g.buildings.every(b => !!s.shown.get(b.id).bar === b.todo > 0) && g.buildings.some(b => b.todo > 0); })); }
  await days(1); ok('cubes at the lander, and on the robots', await state(() => { const u = mars.ui, w = mars.scene.walkers; let seen = 0; for (let i = 0; i < 900 && !seen; i++) { u.g.choice = null; u.hour(); u.changed(false); w.step(0.05, i); seen = Math.max(seen, w.count().cubes); } u.speed = 0; return mars.scene.pile.count > 20 && seen > 0 && seen <= 8; }));
  await days(210 - Math.floor(await day() / 24));
  ok('months pass, Ares 2 lands', await state(() => mars.ui.g.turn >= 6 && mars.ui.g.people === 10), await state(() => [mars.ui.g.turn, mars.ui.g.people]));
  await state(() => { mars.ui.g.choice = null; mars.ui.g.turn = 18; mars.ui.g.funds = 200; mars.ui.changed(); mars.ui.draw(); });
  await on('open:earth'); for (const s of ['botanist', 'botanist', 'geologist', 'doctor']) await on('hire:' + s); await on('more:mech');
  if (shots) await p.screenshot({ path: shots + '/order.png' });
  await on('launch'); ok('ship launched', await state(() => mars.ui.g.ships.length === 1 && mars.ui.g.ships[0].cargo.crew === 4));
  if (shots) await p.screenshot({ path: shots + '/earth.png' });
  await on('when:1'); await on('long:-1'); await on('more:mech'); await on('launch');
  ok('second ship booked for next month', await state(() => mars.ui.g.ships.length === 2 && mars.ui.g.ships[1].left === mars.ui.g.turn + 1));
  await on('spare:1'); ok('spare fuel can be loaded', (await p.textContent('[data-do=launch]')).includes('51 M'));
  await state(() => { const g = mars.ui.g, s = g.ships[0]; window.keep = [g.turn, g.choice]; s.spare = 9; g.turn = s.left + 2; g.choice = { event: 'course', ship: s.id, slip: -0.08 }; mars.ui.changed(); mars.ui.draw(); });
  if (shots) await p.screenshot({ path: shots + '/course.png' });
  await on('choose:0'); ok('course corrected with spare fuel', await state(() => !mars.ui.g.choice && mars.ui.g.ships[0].spare < 9 && mars.ui.g.ships[0].legs.length === 2));
  await state(() => { mars.ui.g.turn = window.keep[0]; mars.ui.changed(); mars.ui.draw(); });
  await on('close'); await state(() => { mars.ui.g.guide = 12; mars.ui.speed = 0; mars.ui.draw(); }); await on('open:people');
  const who = await state(() => mars.ui.g.crew.find(c => c.skill === 'geologist').id); await on('person:' + who);
  const place = await state(() => mars.ui.g.buildings.find(b => b.type === 'ice').id); await p.selectOption('#job', String(place));
  ok('sent someone to the ice mine', await state(`mars.ui.e.jobs[${place}].some(x => x.id === ${who})`));
  if (shots) await p.screenshot({ path: shots + '/people.png' });
  await on('close'); ok('closing the panel finishes the step', await step() === 13);
  if (shots) await p.screenshot({ path: shots + '/guide2.png' });
  await on('open:earth'); await on('close'); await on('guide:next');
  ok('guide ends and is not offered again', await state(() => mars.ui.g.guide === undefined && JSON.parse(localStorage['mars1.prefs']).guided) && !await p.$('.guide'));
  await on('open:menu'); await on('guide:start'); ok('guide can be started again', await step() >= 7 && !!await p.$('.guide')); await on('guide:end');
  await on('open:menu'); await on('open:help'); await p.keyboard.press('Escape');
  const before = await state(() => mars.ui.g.turn);
  await days(60); ok('two months later', await state(() => mars.ui.g.turn) === before + 2 && await state(() => mars.ui.g.phase === 'play'));
  await state(() => { const u = mars.ui; u.told.clear(); u.speed = 4; u.g.autoRepair = false; const b = u.g.buildings.find(x => x.type === 'solar'); b.broken = true; b.fault = 'mech'; u.g.stock.oxygen = 0.5; u.g.buildings.filter(x => x.type === 'electro' || x.type === 'green').forEach(x => { x.on = false; }); });
  await p.waitForTimeout(3500); ok('important news pauses the game', await state(() => mars.ui.speed === 0 || !!mars.ui.g.choice), await p.textContent('#toast'));
  await state(() => { const u = mars.ui; u.g.choice = null; u.g.stock.oxygen = 60; u.g.health = 90; u.g.autoRepair = true; u.g.buildings.forEach(x => { x.on = true; x.broken = false; }); u.changed(); u.draw(); });
  await on('open:research'); ok('the tree has its technologies and lines between them', (await p.$$('.tech')).length === 31 && await state(() => { const l = document.querySelector('.links'); return l.getBoundingClientRect().width > 900 && l.querySelectorAll('path').length > 30; }));
  ok('every technology has a picture', await state(() => [...document.querySelectorAll('.tech img')].every(i => i.src.length > 1500)));
  const study = await state(() => mars.ui.g.research); await on('tech:biosphere'); ok('a locked one only explains itself', await state(() => mars.ui.g.research) === study && (await p.textContent('.about')).includes('Needs')); if (shots) await p.screenshot({ path: shots + '/tree.png' });
  await on('close'); await state(() => { const g = mars.ui.g; g.choice = null; g.techs = g.techs.filter(t => t !== 'tubes'); g.research = 'tubes'; g.science = 99; mars.ui.draw(); }); await state(() => { mars.ui.day(); });
  ok('a discovery is announced', await state(() => mars.ui.g.techs.includes('tubes') && (mars.ui.g.choice || !!document.querySelector('.found')))); await state(() => { mars.ui.g.choice = null; mars.ui.draw(); });
  await state(() => { const u = mars.ui, g = u.g; g.choice = null; Object.assign(g.stock, { metals: 90, mech: 20, elec: 20 }); if (!Object.keys(u.e.sites).length) { const t = Object.values(g.tiles).find(t => !mars.canPlace(g, 'solar', t.q, t.r, 2)); mars.build(g, 'solar', t.q, t.r, 2); } u.changed(); u.draw(); });
  const crowd = await state(() => { const w = mars.scene.walkers; for (let i = 0; i < 900 && !(w.count().building && w.count().moving); i++) { if (i % 3 === 0) { mars.ui.g.choice = null; mars.ui.hour(); } w.step(0.05, i * 0.05); } mars.ui.g.choice = null; mars.ui.speed = 0; mars.ui.draw(); return w.count(); });   // up to 30 seconds
  ok('robots build and people walk about', crowd.building > 0 && crowd.people > 0 && crowd.robots === await state(() => mars.ui.g.robots), JSON.stringify(crowd));
  await state(() => { const g = mars.ui.g; g.techs = ['tubes']; g.choice = { event: 'cave', person: g.crew[0].id }; mars.ui.draw(); });
  ok('an event shows what research would allow', (await p.textContent('.choices button[aria-disabled]')).includes('Needs Smart robots')); await on('choose:1'); ok('and can be answered', await state(() => !mars.ui.g.choice));
  await on('open:people'); ok('everyone in the list has a portrait of their own', await state(() => { const f = [...document.querySelectorAll('.folk .face')].map(x => x.innerHTML); return f.length === mars.ui.g.crew.length && new Set(f).size === f.length && document.querySelector('.folk .face').getBoundingClientRect().width === 44; })); if (shots) await p.screenshot({ path: shots + '/people.png' });
  ok('and a health and morale of their own', await state(() => { const v = [...document.querySelectorAll('.folk .vital')].map(x => x.textContent); return v.length === mars.ui.g.crew.length && v.every(t => /^\d+$/.test(t)) && new Set(v).size > 1; }));
  await p.click('.tabs [data-do="tab:robots"]'); ok('every robot says what it does', await state(() => { const l = [...document.querySelectorAll('.folk li')].map(x => x.textContent); return l.length === mars.ui.g.robots && l.every((t, i) => t.startsWith('Robot ' + (i + 1)) && /[a-z]{4}.*\d+%$/.test(t) && !/undefined|NaN/.test(t)); })); if (shots) await p.screenshot({ path: shots + '/robots.png' });
  await on('bot:0'); ok('and can be found on the map', await state(() => mars.ui.sheet === null)); await on('open:people'); await p.click('.tabs [data-do="tab:people"]'); await on('close');
  await on('open:menu'); await on('copy'); const then = await state(() => mars.ui.g.turn);
  await on('close'); await days(30);
  await on('open:menu'); await on('title');
  ok('save and quit shows both colonies', (await p.$$('[data-do^="continue:"]')).length === 2); if (shots) await p.screenshot({ path: shots + '/slots.png' });
  await on('continue:2'); ok('the copy kept its moment', await state(() => mars.ui.g.turn) === then);
  await on('open:menu'); await on('title'); await on('erase:2'); await on('erase:0'); ok('deleting asks first', (await p.$$('[data-do^="continue:"]')).length === 2);
  await on('erase:2'); await on('erased'); ok('only that one is deleted', (await p.$$('[data-do^="continue:"]')).length === 1 && await state(() => !localStorage['mars1.save2'] && !!localStorage['mars1.save']));
  await on('new'); await on('title'); ok('looking for a site leaves the old colony alone', !!await p.$('[data-do="continue:1"]'));
  await state(() => { for (let n = 2; n < 7; n++) localStorage['mars1.save' + n] = localStorage['mars1.save']; mars.ui.draw(); });
  ok('six colonies fill it up', (await p.$$('[data-do^="continue:"]')).length === 6 && await p.getAttribute('[data-do="new"]', 'aria-disabled') === 'true'); if (shots) await p.screenshot({ path: shots + '/slots6.png' });
  await p.setViewportSize({ width: 390, height: 800 }); if (shots) await p.screenshot({ path: shots + '/slots390.png' });
  await p.reload(); await ready(p); await on('continue:1');
  ok('save survives a reload', await state(() => mars.ui.g.turn) > before);
  // Robots walk on steadily, also when a storm slows them down, and each has a place of its own to work.
  const gait = await state(() => {
    const u = mars.ui, W = mars.scene.walkers, keep = JSON.stringify(u.g), r = { moves: 0, back: 0, pairs: 0, over: 0, fast: 0, top: 0 }; u.speed = 0;
    for (const n of [4, 9]) {
      const g = Object.assign(u.g, JSON.parse(keep)); g.choice = null; g.robots = n; g.bots = []; Object.assign(g.stock, { metals: 98, mech: 43, elec: 37, food: 90, water: 90, oxygen: 90 });
      for (const b of g.buildings) b.todo = 0; const h = g.buildings[0], put = (size, want) => { const t = Object.values(g.tiles).filter(t => !mars.canPlace(g, 'electro', t.q, t.r, size)).sort((a, b) => Math.abs(Math.hypot(a.q - h.q, a.r - h.r) - want) - Math.abs(Math.hypot(b.q - h.q, b.r - h.r) - want))[0]; return t && mars.build(g, 'electro', t.q, t.r, size); };
      const site = put(2, 7); if (!site) continue; g.crew.forEach(p => { p.skill = 'builder'; p.rank = 3; }); u.changed(); const was = {}; let ways = [];
      for (let i = 0; i < 24 * 5; i++) {
        g.choice = null; g.storm = { left: 3, strength: 0.8 }; site.todo = Math.max(site.todo, 1); u.hour(); const same = g.bots.map((b, j) => b.way && b.way === ways[j]); ways = g.bots.map(b => b.way);
        for (let p = 0; p < 6; p++) {
          W.part = p / 6; W.step(1 / 6, 1); const all = W.all.filter(w => w.robot);
          all.forEach((w, j) => { const b = g.bots[j], id = same[j] ? b.way : null, q = was[w.id], dx = q ? w.x - q.x : 0, dz = q ? w.z - q.z : 0, d = Math.hypot(dx, dz); let dir = q?.dir; r.top = Math.max(r.top, d * 6); if (d * 6 > 0.4 * Math.sqrt(3) * 1.03) r.fast++;
            if (id && q?.id === id && d > 1e-3) { r.moves++; if (dir && dx * dir[0] + dz * dir[1] < -0.5 * d) r.back++; dir = [dx / d, dz / d]; } was[w.id] = { id, x: w.x, z: w.z, dir: q?.id === id ? dir : undefined }; });
          const busy = all.filter(w => w.busy); busy.forEach((a, i) => busy.slice(i + 1).forEach(c => { r.pairs++; if (Math.hypot(a.x - c.x, a.z - c.z) < 0.3) r.over++; }));
        } } }
    Object.assign(u.g, JSON.parse(keep)); u.changed(); return r; });
  ok('robots never rush', gait.top > 0.3 && !gait.fast, JSON.stringify(gait));
  ok('robots never walk backwards in a storm', gait.moves > 100 && !gait.back, JSON.stringify(gait)); ok('no two robots work in the same place', gait.pairs > 100 && !gait.over, JSON.stringify(gait));
  // Drawing a road, taking a building down and keeping it, cargo on the ground
  const road = await state(() => { const u = mars.ui, g = u.g; g.choice = null; u.speed = 0; const hub = g.tiles['0,0'] || Object.values(g.tiles)[0], h = g.buildings[0], at = g.tiles[h.q + ',' + h.r];
    const end = Object.values(g.tiles).filter(t => !mars.canPlace(g, 'road', t.q, t.r)).sort((a, b) => Math.abs(Math.hypot(a.q - h.q + (a.r - h.r) / 2, a.r - h.r) - 8) - Math.abs(Math.hypot(b.q - h.q + (b.r - h.r) / 2, b.r - h.r) - 8))[0];
    u.buildOpen = true; u.draw(); document.querySelector('[data-do="pick:road"]').click(); u.tile(at, false); u.hovered = end; u.draw(); const tip = document.querySelector('.tip')?.textContent; u.tile(end, false); const r = g.buildings.find(b => b.path); return { tip, n: r?.path.length, placing: u.placing }; });
  ok('two clicks draw a road', road.n > 3 && !road.placing && /ends: \d+ tiles/.test(road.tip), JSON.stringify(road));
  await state(() => { const u = mars.ui, g = u.g, b = g.buildings.find(b => b.type === 'solar' && !b.todo); u.selected = g.tiles[b.q + ',' + b.r]; u.draw(); });
  await on('demolish'); ok('taking down can be stopped', await state(() => mars.ui.g.buildings.some(b => b.down)) && !!await p.$('[data-do="keep"]')); await on('keep'); ok('and it stays', await state(() => !mars.ui.g.buildings.some(b => b.down)));
  await state(() => { const u = mars.ui, g = u.g, t = Object.values(g.tiles).find(t => !mars.canPlace(g, 'solar', t.q, t.r, 1)); g.heaps.push({ id: 9999, q: t.q, r: t.r, out: { metals: 12, food: 7 } }); u.selected = t; u.changed(); u.draw(); });
  ok('goods on the ground have a card', (await p.textContent('.card.side')).includes('Goods on the ground')); if (shots) await p.screenshot({ path: shots + '/heap390.png' });
  await state(() => { mars.ui.selected = null; mars.ui.draw(); }); await on('open:earth');
  ok('the flight chart says what ships carry on this level', await state(() => { const load = Number(document.querySelector('.flight b').textContent.split(' ')[0]), at = document.querySelector(`[data-do="flight:${mars.ui.plan.depart}_${mars.ui.plan.months}"] title`); return load > 0 && at.textContent.endsWith(`: ${load} t`); })); await on('close');
  const levels = await music;
  ok('music is heard and does not clip', Object.values(levels).every(l => l.peak < 1 && l.rms > 0.02 && l.silentSec < 1), levels);
  ok('no errors', !errors.length, errors);
  await b.close(); process.exit(fail.length ? 1 : 0);
})().catch(e => { console.log('FAIL', e.message); process.exit(1); });
