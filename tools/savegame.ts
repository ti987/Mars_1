// Print a saved game played by the bot, for screenshots: node tools/run.mjs tools/savegame.ts TURN
import { newGame } from '../src/sim/state';
import { botLand, botTurn } from '../src/sim/bot';
import { endTurn } from '../src/sim/turn';
declare const process: { argv: string[] };
const g = newGame(4242);
botLand(g);
while (g.turn < Number(process.argv[2]) && g.phase === 'play') { botTurn(g); endTurn(g); }
console.log(JSON.stringify(g));
