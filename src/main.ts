import { Scene } from './gfx/scene';
import { canPlace } from './sim/actions';
import { Music, Sound } from './audio/music';
import { UI } from './ui/ui';

const canvas = document.getElementById('view') as HTMLCanvasElement, root = document.getElementById('ui')!;
try {
  const scene = new Scene(canvas), ui = new UI(root, canvas, scene, new Sound());
  const frame = () => { scene.render(); requestAnimationFrame(frame); };
  frame();
  // For tests and for poking about in the console.
  (window as unknown as { mars: unknown }).mars = { ui, scene, canPlace, Music };
} catch (err) {
  console.error(err);
  root.innerHTML = '<div class="veil"><div class="sheet"><h2>The 3D view could not start</h2><p>Mars 1 needs WebGL 2. Try a current browser, and check that hardware acceleration is on.</p></div></div>';
}
