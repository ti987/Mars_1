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

import { Scene } from './gfx/scene';
import { build, canPlace } from './sim/actions';
import { Music, Sound } from './audio/music';
import { UI } from './ui/ui';

const canvas = document.getElementById('view') as HTMLCanvasElement, root = document.getElementById('ui')!;
try {
  const scene = new Scene(canvas), ui = new UI(root, canvas, scene, new Sound());
  let last = 0;
  const frame = (now: number) => { ui.tick(last ? (now - last) / 1000 : 0); last = now; scene.render(); requestAnimationFrame(frame); };
  frame(0);
  // For tests and for poking about in the console.
  (window as unknown as { mars: unknown }).mars = { ui, scene, canPlace, build, Music };
} catch (err) {
  console.error(err);
  root.innerHTML = '<div class="veil"><div class="sheet"><h2>The 3D view could not start</h2><p>Mars 1 needs WebGL 2. Try a current browser, and check that hardware acceleration is on.</p></div></div>';
}
