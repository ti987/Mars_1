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

// Change what is on the page into new HTML, touching only what differs. Time
// runs while the player clicks, so a button must stay the same button.
const nameOf = (n: Node) => {
  if (!(n instanceof Element)) return n.nodeName;
  const d = (n as HTMLElement).dataset;
  return n.nodeName + '|' + (n.id || d?.do || d?.scroll || (n.getAttribute('class') || '').split(' ')[0]);
};
function attributes(a: Element, b: Element) {
  for (const x of [...a.attributes]) if (!b.hasAttribute(x.name)) a.removeAttribute(x.name);
  for (const x of b.attributes) if (a.getAttribute(x.name) !== x.value) a.setAttribute(x.name, x.value);
  if (a instanceof HTMLOptionElement) a.selected = b.hasAttribute('selected');
}
function children(a: Node, b: Node) {
  let at = a.firstChild;
  const rest = [...b.childNodes];
  rest.forEach((want, i) => {
    const name = nameOf(want);
    if (at && nameOf(at) !== name) {
      // Something new came in before what is here, or something here is gone.
      const later = rest.slice(i + 1).some(n => nameOf(n) === nameOf(at!));
      let same: ChildNode | null = at; while (same && nameOf(same) !== name) same = same.nextSibling;
      if (!later && same) while (at !== same) { const gone: ChildNode = at!; at = gone.nextSibling; gone.remove(); }
      else if (!later) { const gone: ChildNode = at; at = gone.nextSibling; gone.remove(); a.insertBefore(want, at); return; }
      else { a.insertBefore(want, at); return; }
    }
    if (!at) { a.appendChild(want); return; }
    const have: ChildNode = at; at = have.nextSibling;
    if (have instanceof Element) { if (!have.isEqualNode(want)) { attributes(have, want as Element); children(have, want); } }
    else if (have.nodeValue !== want.nodeValue) have.nodeValue = want.nodeValue;
  });
  while (at) { const gone: ChildNode = at; at = gone.nextSibling; gone.remove(); }
}
export function patch(root: HTMLElement, html: string) {
  const next = document.createElement('template'); next.innerHTML = html;
  children(root, document.importNode(next.content, true));
}
