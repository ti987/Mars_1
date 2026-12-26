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

// Events that ask the player to choose.
import { BUILDINGS, CROPS, RANK_MONTHS, SIZE_OUT, SOW, TECHS, TechId } from './data';
import { Building, Game, running, say, has } from './state';
import { chance, pick } from './rng';
import { Person, canWork, firstName, hurt } from './people';
import { cropOf, economy } from './economy';
import { TROUBLES, Way } from './trouble';

/** With `tech`, only a colony that knows it can choose this. */
interface Option { label: string; note: string; tech?: TechId; can?: (g: Game) => boolean; go: (g: Game, b?: Building, p?: Person) => void }
/** With `tech`, it only happens to a colony that knows it. */
interface EventDef { title: string; tech?: TechId; text: (g: Game, b: Building | undefined, p: Person) => string; when: (g: Game) => boolean; site?: (b: Building) => boolean;
  /** Who it is about. Without it, anyone. */
  who?: (p: Person) => boolean; options: Option[] }
const bump = (g: Game, morale: number, health = 0) => {
  g.morale = Math.max(0, Math.min(100, g.morale + morale));
  g.health = Math.max(0, Math.min(100, g.health + health));
};
const crop = (b?: Building) => (b ? CROPS[cropOf(b)].name.toLowerCase() : 'crops');
/** Every working greenhouse with the same crop. */
const same = (g: Game, b?: Building) => (b ? g.buildings.filter(x => x.type === 'green' && running(x) && cropOf(x) === cropOf(b)) : []);
const nameOf = (b?: Building) => (b ? BUILDINGS[b.type].name.toLowerCase() : 'building');
const aName = (b?: Building) => { const n = nameOf(b); return (n === 'fuel cells' ? '' : /^[aeiou]/.test(n) ? 'an ' : 'a ') + n; };

export const EVENTS: Record<string, EventDef> = {
  flare: {
    title: 'Solar flare', when: g => g.people >= 4,
    text: () => 'The Sun has thrown a cloud of radiation at Mars. It arrives in hours. You can shelter everyone behind the water tanks, or keep working.',
    options: [
      { label: 'Shelter everyone', note: 'Lose 10 water and some morale', go: g => { g.stock.water = Math.max(0, g.stock.water - 10); bump(g, -4); say(g, 'Everyone sat out the flare behind the water tanks.'); } },
      { label: 'Keep working', note: 'Health falls, less so in lava tubes. Burns out up to 4 electrical parts', go: g => {
        const total = Math.max(1, economy(g).housing);
        const safe = g.buildings.filter(b => b.type === 'tube' && running(b)).reduce((n, b) => n + BUILDINGS.tube.housing! * SIZE_OUT[b.level], 0) / total;
        bump(g, 0, -Math.round(16 * (1 - Math.min(1, safe)))); g.stock.elec = Math.max(0, g.stock.elec - 4); say(g, 'The crew worked through a solar flare. Some electronics burned out.', 'bad');
      } },
      { label: 'Let the computer plan it', note: 'Work goes on in turns behind the shelter. Lose 3 water', tech: 'ai', go: g => { g.stock.water = Math.max(0, g.stock.water - 3); say(g, 'The colony computer kept everyone out of the flare, and the work went on.', 'good'); } },
    ],
  },
  leak: {
    title: 'Oxygen leak', when: g => g.stock.oxygen > 20, site: b => ['dome', 'electro'].includes(b.type),
    text: (_g, b) => 'A seal has cracked in ' + aName(b) + ' and air is streaming out.',
    options: [
      { label: 'Fit a new seal', note: 'Uses 3 mechanical parts', can: g => g.stock.mech >= 3, go: g => { g.stock.mech -= 3; say(g, 'The leak was sealed in time.', 'good'); } },
      { label: 'Close it off slowly', note: 'Lose a quarter of your oxygen', go: g => { g.stock.oxygen *= 0.75; say(g, 'A quarter of the oxygen leaked away.', 'bad'); } },
      { label: 'Send a robot', note: 'It welds the crack shut from outside. Costs nothing', tech: 'robots', go: g => { say(g, 'A robot welded the leak shut.', 'good'); } },
    ],
  },
  fossil: {
    title: 'Something in the rock', when: g => g.turn > 14,
    who: p => p.skill === 'geologist' || p.skill === 'scientist',
    text: (_g, _b, p) => p.name + ' has found a drill core with layered patterns that could be ancient microbes, and wants time to study it. Earth wants the pictures now.',
    options: [
      { label: 'Study it here', note: 'Gain 25 research', go: g => { g.science += 25; say(g, 'The core taught your scientists a lot.', 'good'); } },
      { label: 'Broadcast it to Earth', note: 'Gain 30 M funding and morale', go: g => { g.funds += 30; bump(g, 5); say(g, 'Earth is fascinated by the drill core. Funding is up.', 'good'); } },
      { label: 'Fly it home', note: 'A small rocket on Mars-made fuel. Uses 8 water, gain 60 M funding and morale', tech: 'fuel', can: g => g.stock.water >= 8, go: g => { g.stock.water -= 8; g.funds += 60; bump(g, 8); say(g, 'The drill core is on its way to Earth, and the whole world is waiting for it.', 'good'); } },
    ],
  },
  blight: {
    title: 'Wilting crops', when: g => g.stock.food > 20,
    site: b => b.type === 'green' && !b.grow,
    who: p => p.skill === 'botanist',
    text: (g, b, p) => { const c = crop(b), n = same(g, b).length; return `A fungus is spreading through the ${c}. ${p.name} says burning the infected trays would stop it. ${n > 1 ? `${n} greenhouses grow ${c}, so it could reach them all.` : 'Your other crops are safe.'}`; },
    options: [
      { label: 'Burn the trays', note: `This greenhouse starts over: no harvest for ${SOW} months`, go: (g, b) => { if (b) b.grow = SOW; say(g, `The infected ${crop(b)} were burned.`); } },
      { label: 'Treat it and hope', note: 'Even chance: no loss, or every greenhouse with this crop starts over', go: (g, b) => {
        if (chance(g, 0.5)) say(g, `The treatment worked. The ${crop(b)} will live.`, 'good');
        else { for (const x of same(g, b)) x.grow = SOW; say(g, `The fungus spread. All the ${crop(b)} are lost and must be sown again.`, 'bad'); }
      } },
      { label: 'Seal off its air', note: 'The fungus dries out. No harvest here for a month', tech: 'closedair', go: (g, b) => { if (b) b.grow = 1; say(g, `Sealed off from the rest, the fungus in the ${crop(b)} dried out.`, 'good'); } },
    ],
  },
  quarrel: {
    title: 'Cabin fever', when: g => g.people >= 8 && g.morale < 80,
    text: (_g, _b, p) => 'Months in small rooms are wearing on people. ' + p.name + ' speaks for a group that is asking for a holiday.',
    options: [
      { label: 'Give them a feast', note: 'Use 12 food, morale rises', can: g => g.stock.food >= 12, go: g => { g.stock.food -= 12; bump(g, 10); say(g, 'A long dinner did everyone good.', 'good'); } },
      { label: 'A night at the cinema', note: 'Morale rises, and it costs nothing. Needs a working 3D cinema', tech: 'electronics', can: g => g.buildings.some(b => b.type === 'cinema' && running(b) && b.on && !b.broken), go: g => { bump(g, 11); say(g, 'They showed an old film about Mars. Everyone laughed in the wrong places.', 'good'); } },
      { label: 'Back to work', note: 'Morale falls', go: g => { bump(g, -9); say(g, 'The holiday was refused. People are grumbling.', 'bad'); } },
      { label: 'A picnic in the great dome', note: 'Morale rises, and it costs nothing. Needs an extra large dome', tech: 'domes2', can: g => g.buildings.some(b => b.type === 'dome' && b.level > 2 && running(b)), go: g => { bump(g, 10); say(g, 'Grass, trees and a wide sky of glass. Nobody wanted to go home.', 'good'); } },
    ],
  },
  film: {
    title: 'A call from Earth', when: g => g.turn > 8 && g.people >= 8,
    text: (_g, _b, p) => 'A studio offers good money for a documentary about daily life in the colony, with ' + p.name + ' as its star. The crew would have cameras in their homes for a month.',
    options: [
      { label: 'Accept', note: 'Gain 25 M, morale falls a little', go: g => { g.funds += 25; bump(g, -5); say(g, 'The documentary paid well.', 'good'); } },
      { label: 'Decline', note: 'People appreciate it', go: g => { bump(g, 4); say(g, 'You turned the cameras away. People are glad.'); } },
    ],
  },
  meteor: {
    title: 'Meteorite strike', when: g => g.turn > 6 && g.buildings.length > 5, site: b => b.type !== 'hub' && b.type !== 'tube' && !BUILDINGS[b.type].indoor,
    text: (_g, b) => 'A small meteorite has hit ' + aName(b) + '. The building is out of action, but the rock is rich in nickel and iron.',
    options: [
      { label: 'Repair at once', note: 'Uses 4 mechanical parts, gain 10 metals', can: g => g.stock.mech >= 4, go: g => { g.stock.mech -= 4; g.stock.metals += 10; say(g, 'The strike was repaired within days.', 'good'); } },
      { label: 'Salvage the rock first', note: 'Gain 25 metals, the building stays broken', go: (g, b) => { g.stock.metals += 25; if (b) b.broken = true; say(g, 'The meteorite was cut up for metal. The building still needs repair.'); } },
      { label: 'Melt it all down', note: 'Uses 2 mechanical parts, gain 25 metals', tech: 'heavy', can: g => g.stock.mech >= 2, go: g => { g.stock.mech -= 2; g.stock.metals += 25; say(g, 'The furnaces took the whole meteorite, and it paid for the repair.', 'good'); } },
    ],
  },
  accident: {
    title: 'An accident at work', when: g => g.people >= 6 && g.turn > 6,
    text: (_g, _b, p) => p.name + ' has had a bad fall. Nothing that will not heal, but it needs care.',
    options: [
      { label: 'Let it heal', note: 'Three months without work', go: (g, _b, p) => { if (p) { hurt(p, 30); p.away = g.turn + 3; say(g, p.name + ' is off work for three months.'); } } },
      { label: 'Print a brace', note: 'Uses 3 mechanical parts, back next month', can: g => g.stock.mech >= 3, go: (g, _b, p) => { g.stock.mech -= 3; if (p) { hurt(p, 20); p.away = g.turn + 1; say(g, p.name + ' will be back at work next month.', 'good'); } } },
      { label: 'Grow new bone', note: 'Back next month, and costs nothing', tech: 'medicine', go: (g, _b, p) => { if (p) { hurt(p, 10); p.away = g.turn + 1; say(g, p.name + ' has a new piece of bone and will be back next month.', 'good'); } } },
    ],
  },
  idea: {
    title: 'A bright idea', when: g => g.turn > 9 && g.people >= 8, who: p => p.rank < 3,
    text: (_g, _b, p) => p.name + ' has a new way of doing things in mind and asks for two months to work it out.',
    options: [
      { label: 'Give them the time', note: 'Two months away from work, then a rank higher', go: (g, _b, p) => { if (p) { p.away = g.turn + 2; p.rank++; p.months = Math.max(p.months, RANK_MONTHS[p.rank]); bump(g, 2); say(g, firstName(p) + '\'s idea works, and everyone wants to hear about it.', 'good'); } } },
      { label: 'Not now', note: 'Morale falls a little', go: (g, _b, p) => { bump(g, -3); if (p) say(g, firstName(p) + ' took the no quietly.'); } },
      { label: 'Try it in the simulator', note: 'One month away from work, then a rank higher', tech: 'training', go: (g, _b, p) => { if (p) { p.away = g.turn + 1; p.rank++; p.months = Math.max(p.months, RANK_MONTHS[p.rank]); bump(g, 2); say(g, firstName(p) + ' proved the idea in the simulator.', 'good'); } } },
    ],
  },
  // What a colony knows brings its own surprises.
  taste: {
    title: 'A strange taste', tech: 'recycling', when: g => g.people >= 6,
    text: (_g, _b, p) => 'The recycled water tastes of old socks. ' + p.name + ' thinks a filter has gone off. It is probably harmless.',
    options: [
      { label: 'Flush the tanks', note: 'Lose 10 water', can: g => g.stock.water >= 10, go: g => { g.stock.water -= 10; say(g, 'The tanks were flushed. The water tastes of nothing again.', 'good'); } },
      { label: 'Drink up', note: 'Morale and health fall a little', go: g => { bump(g, -4, -4); say(g, 'People hold their noses and drink.'); } },
    ],
  },
  harvest: {
    title: 'A bumper harvest', tech: 'crops', when: () => true, site: b => b.type === 'green' && !b.grow, who: p => p.skill === 'botanist',
    text: (_g, b, p) => `The new strain of ${crop(b)} likes it here. ${p.name} is wading through a harvest nobody planned for.`,
    options: [
      { label: 'Store it', note: 'Gain 20 food', go: g => { g.stock.food += 20; say(g, 'The stores are full of food.', 'good'); } },
      { label: 'Hold a harvest feast', note: 'Gain 6 food, morale rises', go: g => { g.stock.food += 6; bump(g, 9); say(g, 'The first harvest feast on Mars went on until morning.', 'good'); } },
    ],
  },
  paper: {
    title: 'A paper from Mars', tech: 'methods', when: g => g.turn > 6, who: p => p.skill === 'scientist' || p.skill === 'geologist',
    text: (_g, _b, p) => p.name + ' has enough results for a paper that would be read all over Earth. Another month in the laboratory would teach you more, but someone else would publish first.',
    options: [
      { label: 'Publish now', note: 'Gain 20 M funding', go: (g, _b, p) => { g.funds += 20; say(g, (p ? p.name : 'Your scientist') + ' is famous on Earth. Funding is up.', 'good'); } },
      { label: 'Keep at it', note: 'Gain 18 research', go: g => { g.science += 18; say(g, 'Another month of careful work taught you a lot.', 'good'); } },
    ],
  },
  naming: {
    title: 'A name for the dome', tech: 'domes', when: g => g.people >= 6, site: b => b.type === 'dome',
    text: (_g, _b, p) => 'Everyone is tired of saying "the dome". ' + p.name + ' wants a vote on a name. A soft drink company would like to choose it, and pay.',
    options: [
      { label: 'Let the people vote', note: 'Morale rises', go: g => { bump(g, 7); say(g, 'The votes are counted. The dome has a name, and a painted sign.', 'good'); } },
      { label: 'Sell the name', note: 'Gain 25 M, morale falls', go: g => { g.funds += 25; bump(g, -5); say(g, 'The dome is named after a soft drink. Nobody says it aloud.'); } },
    ],
  },
  cave: {
    title: 'Deeper into the cave', tech: 'tubes', when: g => g.people >= 8,
    text: (_g, _b, p) => 'Behind the last lamp the lava tube goes on, and there is a cold draught from below. ' + p.name + ' has already packed a rope.',
    options: [
      { label: 'Let them go', note: 'A month away. Likely 30 research and 15 metals, or a fall and four months in bed', go: (g, _b, p) => {
        if (chance(g, 0.65)) { g.science += 30; g.stock.metals += 15; if (p) p.away = g.turn + 1; say(g, 'A hall of frozen waterfalls lies below the colony. The samples are priceless.', 'good'); }
        else { if (p) { hurt(p, 45); p.away = g.turn + 4; } say(g, (p ? p.name : 'The climber') + ' fell in the cave, and was carried home.', 'bad'); }
      } },
      { label: 'Wall it off', note: 'Morale falls a little', go: g => { bump(g, -3); say(g, 'The way down was walled off. People still talk about the draught.'); } },
      { label: 'Send a robot first', note: 'Gain 20 research, nobody at risk', tech: 'robots', go: g => { g.science += 20; say(g, 'The robot sent back pictures of a hall of frozen waterfalls.', 'good'); } },
    ],
  },
  lost: {
    title: 'A robot is missing', tech: 'robots', when: g => g.people >= 6,
    text: (_g, _b, p) => 'One of your robots walked off in the night and its signal has faded. ' + p.name + ' offers to follow the tracks.',
    options: [
      { label: 'Follow the tracks', note: 'They are away for two months', go: (g, _b, p) => { if (p) p.away = g.turn + 2; bump(g, 2); say(g, (p ? p.name : 'The search party') + ' found the robot building a neat wall in the desert.', 'good'); } },
      { label: 'Write it off', note: 'Lose one robot', go: g => { g.robots = Math.max(1, g.robots - 1); say(g, 'The robot was never seen again.', 'bad'); } },
      { label: 'Let the computer guess', note: 'It works out where the robot went. Costs nothing', tech: 'ai', go: g => { say(g, 'The computer knew where to look. The robot was home by dinner.', 'good'); } },
    ],
  },
  vein: {
    title: 'A rich vein', tech: 'heavy', when: () => true, site: b => b.type === 'mine',
    text: (_g, _b, p) => 'The big machines have opened a vein of nearly pure nickel. The roof above it is loose. ' + p.name + ' asks how fast to go.',
    options: [
      { label: 'Dig it out fast', note: 'Gain 35 metals, health falls', go: g => { g.stock.metals += 35; bump(g, 0, -6); say(g, 'The vein is dug out. There were bruises, but nothing worse.'); } },
      { label: 'Prop up the roof first', note: 'Gain 18 metals', go: g => { g.stock.metals += 18; say(g, 'The vein was dug out slowly and safely.', 'good'); } },
      { label: 'Leave it to machines', note: 'Gain 35 metals, nobody goes near', tech: 'upkeep', go: g => { g.stock.metals += 35; say(g, 'The machines dug out the vein, and warned before the roof came down.', 'good'); } },
    ],
  },
  surge: {
    title: 'Power surge', tech: 'grid', when: g => g.turn > 6, site: b => ['solar', 'wind', 'battery'].includes(b.type),
    text: (_g, b) => 'A static storm has sent a surge through the grid, and ' + aName(b) + ' is sparking.',
    options: [
      { label: 'Replace the fuses', note: 'Uses 4 electrical parts', can: g => g.stock.elec >= 4, go: g => { g.stock.elec -= 4; say(g, 'The grid is stable again.', 'good'); } },
      { label: 'Cut it off', note: 'It is broken and needs repair', go: (g, b) => { if (b) { b.broken = true; b.fault = 'elec'; } say(g, 'The rest of the grid was saved.'); } },
      { label: 'Let the cold cables take it', note: 'The surge goes into your fuel cells: +20 stored power', tech: 'super', go: g => { g.charge += 20; say(g, 'The superconductors swallowed the surge, and stored it.', 'good'); } },
    ],
  },
  coolant: {
    title: 'The reactor runs hot', tech: 'fission', when: () => true, site: b => b.type === 'reactor',
    text: (_g, _b, p) => 'A cooling pump in the reactor is failing. ' + p.name + ' would rather not stand next to it for long.',
    options: [
      { label: 'Change the pump', note: 'Uses 5 mechanical parts', can: g => g.stock.mech >= 5, go: g => { g.stock.mech -= 5; say(g, 'The reactor has a new pump.', 'good'); } },
      { label: 'Shut it down', note: 'The reactor is broken and needs repair', go: (g, b) => { if (b) { b.broken = true; b.fault = 'mech'; } say(g, 'The reactor was shut down before anything worse could happen.'); } },
      { label: 'Send in the robots', note: 'They mend the old pump with 1 mechanical part', tech: 'robots', can: g => g.stock.mech >= 1, go: g => { g.stock.mech -= 1; say(g, 'The robots mended the pump. Nobody had to go in.', 'good'); } },
    ],
  },
  steps: {
    title: 'First steps', tech: 'medicine', when: g => g.births > 0,
    text: () => 'A child born on Mars has just learned to walk, in long slow bounds. Every channel on Earth is asking for the film.',
    options: [
      { label: 'Share it', note: 'Gain 30 M funding', go: g => { g.funds += 30; say(g, 'All of Earth has seen the first steps on Mars of someone who is from here.', 'good'); } },
      { label: 'Keep it in the family', note: 'Morale rises', go: g => { bump(g, 8); say(g, 'The film was shown once, in the square, to everyone.', 'good'); } },
    ],
  },
  brine: {
    title: 'Water below', tech: 'drilling', when: () => true, site: b => b.type === 'ice',
    text: (_g, _b, p) => 'The deep drill has struck a pocket of salt water, still liquid after three billion years. ' + p.name + ' asks you not to touch it yet.',
    options: [
      { label: 'Pump it up', note: 'Gain 45 water', go: g => { g.stock.water += 45; say(g, 'The old water now fills your tanks.', 'good'); } },
      { label: 'Study it', note: 'Gain 40 research', go: g => { g.science += 40; say(g, 'There may have been life down there. The samples will take years to read.', 'good'); } },
    ],
  },
  fuelsale: {
    title: 'A thirsty probe', tech: 'fuel', when: () => true,
    text: () => 'A probe on its way to the asteroids is short of fuel, and yours is the only pump within a hundred million kilometres. Its owners ask your price.',
    options: [
      { label: 'Name a high one', note: 'Uses 10 water, gain 45 M', can: g => g.stock.water >= 10, go: g => { g.stock.water -= 10; g.funds += 45; say(g, 'The first filling station on Mars has made its first sale.', 'good'); } },
      { label: 'Fill it up for free', note: 'Uses 10 water, morale rises and Earth sends 12 research', can: g => g.stock.water >= 10, go: g => { g.stock.water -= 10; g.science += 12; bump(g, 8); say(g, 'The probe flies on with your fuel, and your names painted on its side.', 'good'); } },
      { label: 'Say no', note: 'Nothing happens', go: g => { say(g, 'The probe will have to drift.'); } },
    ],
  },
  advice: {
    title: 'The computer has an idea', tech: 'ai', when: g => g.people >= 12,
    text: (_g, _b, p) => 'The colony computer has planned a new day, with 25 hours, one break and no songs in the corridor. It is quite sure of itself. ' + p.name + ' is not.',
    options: [
      { label: 'Do as it says', note: 'Gain 40 research, morale falls', go: g => { g.science += 40; bump(g, -7); say(g, 'The new day works, on paper.'); } },
      { label: 'Teach it to sing', note: 'Morale rises', go: g => { bump(g, 8); say(g, 'The computer now hums along in the corridor.', 'good'); } },
    ],
  },
  bees: {
    title: 'The bees are out', tech: 'biosphere', when: () => true, site: b => b.type === 'park' || b.type === 'green',
    text: (_g, _b, p) => 'A swarm has left its hive and settled on the fountain in the square. ' + p.name + ' is reading how to catch it, and has reached page two.',
    options: [
      { label: 'Leave them be', note: 'Better harvest: gain 25 food', go: g => { g.stock.food += 25; say(g, 'The bees have moved in, and every plant in the dome is in bloom.', 'good'); } },
      { label: 'Hold a honey day', note: 'Morale rises', go: g => { bump(g, 10); say(g, 'Honey from Mars. There was enough for one spoon each.', 'good'); } },
    ],
  },
  night: {
    title: 'The night shift', tech: 'autofab', when: () => true, site: b => b.type === 'shop' || b.type === 'fab',
    text: (_g, _b, p) => 'The factory ran all night by itself and has made something nobody ordered. ' + p.name + ' cannot say what it is, but it is beautifully made.',
    options: [
      { label: 'Take it apart', note: 'Gain 8 mechanical and 8 electrical parts', go: g => { g.stock.mech += 8; g.stock.elec += 8; say(g, 'It came apart into perfectly good parts.', 'good'); } },
      { label: 'Put it in the square', note: 'Morale rises', go: g => { bump(g, 9); say(g, 'The first work of art made by a machine on Mars stands in the square.', 'good'); } },
    ],
  },
  lights: {
    title: 'Power to spare', tech: 'fusion', when: () => true, site: b => b.type === 'reactor',
    text: () => 'The fusion reactor had a perfect month. For one night there is more power than anyone knows what to do with.',
    options: [
      { label: 'Melt ice and split it', note: 'Gain 40 water and 40 oxygen', go: g => { g.stock.water += 40; g.stock.oxygen += 40; say(g, 'The tanks are full to the brim.', 'good'); } },
      { label: 'Light up the sky', note: 'Morale rises, and Earth sends 20 M', go: g => { bump(g, 8); g.funds += 20; say(g, 'For one night, people on Earth could see your colony with their own eyes.', 'good'); } },
    ],
  },
  games: {
    title: 'The Mars Games', tech: 'gravity', when: g => g.people >= 20,
    text: (_g, _b, p) => 'With full strength in their legs again, people want to know how high they can jump. ' + p.name + ' is planning games: long jump, high jump, and very high jump.',
    options: [
      { label: 'Join in', note: 'Use 15 food, morale and health rise', can: g => g.stock.food >= 15, go: g => { g.stock.food -= 15; bump(g, 10, 6); say(g, 'The high jump record stands at 4.7 metres. The ceiling was in the way.', 'good'); } },
      { label: 'Next year, perhaps', note: 'Morale falls a little', go: g => { bump(g, -3); say(g, 'The games were put off.'); } },
    ],
  },
};

const persons = (g: Game, id: string) => g.crew.filter(p => canWork(g, p) && (!EVENTS[id].who || EVENTS[id].who!(p)));
/** The person an open choice is about; if they are gone, someone else. */
export const personOf = (g: Game) => g.crew.find(p => p.id === g.choice?.person) || g.crew[0];
export function maybeEvent(g: Game, p: number) {
  if (g.choice || !chance(g, p)) return;
  const ready = Object.keys(EVENTS).filter(id => (!EVENTS[id].tech || has(g, EVENTS[id].tech!)) && EVENTS[id].when(g) && id !== g.lastEvent
    && (!EVENTS[id].site || g.buildings.some(b => running(b) && !b.broken && EVENTS[id].site!(b)))
    && persons(g, id).length > 0);
  if (!ready.length) return;
  // Those that have not happened yet come first, so that new knowledge soon brings something new.
  const seen = (g.seen ||= {}), least = Math.min(...ready.map(x => seen[x] || 0));
  const id = pick(g, ready.filter(x => (seen[x] || 0) === least)), site = EVENTS[id].site;
  g.lastEvent = id; seen[id] = least + 1;
  g.choice = { event: id, building: site ? pick(g, g.buildings.filter(b => running(b) && !b.broken && site(b))).id : undefined, person: pick(g, persons(g, id)).id };
}
/** The open choice, on Mars or on a ship, ready to show. */
export function current(g: Game): { title: string; text: string; options: Way[]; tech?: TechId } | null {
  const c = g.choice;
  if (!c) return null;
  if (c.ship !== undefined) {
    const t = TROUBLES[c.event], s = g.ships.find(x => x.id === c.ship);
    if (!t || !s) return { title: 'All is well', text: 'The trouble has passed.', options: [{ label: 'Carry on', note: '', can: true, go: () => undefined }] };
    const p = s.aboard.find(x => x.id === c.person), slip = c.slip || 0;
    return { title: t.title, text: t.text(g, s, p, slip), options: t.ways(g, s, p, slip) };
  }
  const e = EVENTS[c.event], b = g.buildings.find(x => x.id === c.building), p = personOf(g);
  return { title: e.title, tech: e.tech, text: e.text(g, b, p), options: e.options.map(o => ({ label: o.label, note: o.note, lacks: o.tech && !has(g, o.tech) ? TECHS[o.tech].name : undefined, can: (!o.tech || has(g, o.tech)) && (!o.can || o.can(g)), go: () => o.go(g, b, p) })) };
}
export function choose(g: Game, index: number): boolean {
  const o = current(g)?.options[index];
  if (!o || !o.can) return false;
  g.choice = null;
  o.go();
  return true;
}
