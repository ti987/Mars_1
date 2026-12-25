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

const svg = (body: string) => `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
export const ICON: Record<string, string> = {
  water: svg('<path d="M12 3c4 5 6 8 6 11a6 6 0 0 1-12 0c0-3 2-6 6-11z"/><path d="M9 14a3 3 0 0 0 3 3"/>'),
  oxygen: svg('<circle cx="9" cy="11" r="6"/><circle cx="18" cy="17" r="3"/><path d="M6 9a3 3 0 0 1 3-2"/>'),
  food: svg('<path d="M12 21V10"/><path d="M12 12C5 12 4 7 4 4c5 0 8 3 8 8z"/><path d="M12 15c5 0 8-2 8-7-4 0-8 2-8 7z"/>'),
  metals: svg('<path d="M4 19l3-7h10l3 7z"/><path d="M8 12l2-6h4l2 6"/>'),
  mech: svg('<circle cx="12" cy="12" r="3.5"/><path d="M12 3v4M12 17v4M3 12h4M17 12h4M5.6 5.6l2.9 2.9M15.500 15.500l2.900 2.900M5.600 18.400l2.900-2.900M15.500 8.500l2.900-2.900"/>'),
  elec: svg('<path d="M7 7h10v10H7z"/><path d="M10 3.500v3.500M14 3.500v3.500M10 17v3.500M14 17v3.500M3.500 10H7M3.500 14H7M17 10h3.500M17 14h3.500"/>'),
  power: svg('<path d="M13 3L5 13.500h6L10 21l8-10.500h-6z"/>'),
  people: svg('<circle cx="9" cy="8" r="3.500"/><path d="M3 20c0-4 2.500-6 6-6s6 2 6 6"/><path d="M16 5a3.300 3.300 0 0 1 0 6.500M18 14.500c2 .8 3 2.700 3 5.500"/>'),
  health: svg('<path d="M12 20S4 15 4 9.200A4.200 4.200 0 0 1 12 7.500a4.200 4.200 0 0 1 8 1.700C20 15 12 20 12 20z"/>'),
  morale: svg('<circle cx="12" cy="12" r="9"/><path d="M8 14c1 2 2.500 3 4 3s3-1 4-3M9 9.500v.01M15 9.500v.01"/>'),
  funds: svg('<circle cx="12" cy="12" r="9"/><path d="M8 16V8l4 5 4-5v8"/>'),
  build: svg('<path d="M4 20V11l8-6 8 6v9z"/><path d="M10 20v-5h4v5"/>'),
  research: svg('<path d="M10 3v6L4.500 18.500A1.700 1.700 0 0 0 6 21h12a1.700 1.700 0 0 0 1.500-2.500L14 9V3M8.500 3h7M7.500 15h9"/>'),
  earth: svg('<circle cx="12" cy="12" r="9"/><path d="M3.500 9h17M3.500 15h17M12 3c-3 3-4 6-4 9s1 6 4 9c3-3 4-6 4-9s-1-6-4-9z"/>'),
  log: svg('<path d="M6 3h12v18H6zM9 8h6M9 12h6M9 16h4"/>'),
  menu: svg('<path d="M4 7h16M4 12h16M4 17h16"/>'),
  turn: svg('<path d="M20 12a8 8 0 1 1-2.6-5.9M20 3v5h-5"/>'),
  grip: svg('<path d="M5 8h14M5 12h14M5 16h14"/>'),
  pause: svg('<path d="M8 5v14M16 5v14" stroke-width="3"/>'),
  speed1: svg('<path d="M8 6l8 6-8 6z"/>'),
  speed2: svg('<path d="M8 5l9 7-9 7z" fill="currentColor"/>'),
  speed3: svg('<path d="M4 5l8 7-8 7zM12 5l8 7-8 7z" fill="currentColor"/>'),
  speed4: svg('<path d="M2 6l6 6-6 6zM9 6l6 6-6 6zM16 6l6 6-6 6z" fill="currentColor"/>'),
  close: svg('<path d="M6 6l12 12M18 6L6 18"/>'),
  work: svg('<path d="M14 6a4 4 0 0 0 5 5l-9 9-4-4 9-9z"/>'),
  engineer: svg('<path d="M14 6a4 4 0 0 0 5 5l-9 9-4-4 9-9z"/>'),
  botanist: svg('<path d="M12 21v-9"/><path d="M12 12C5 12 4 7 4 4c5 0 8 3 8 8z"/><path d="M12 15c5 0 8-2 8-7-4 0-8 2-8 7z"/>'),
  geologist: svg('<path d="M5 20L15 10"/><path d="M8 5c5-2 10 1 12 7-4-3-8-5-12-7z"/>'),
  scientist: svg('<path d="M10 3v6L4.500 18.500A1.700 1.700 0 0 0 6 21h12a1.700 1.700 0 0 0 1.500-2.500L14 9V3M8.500 3h7"/>'),
  doctor: svg('<path d="M9 4h6v5h5v6h-5v5H9v-5H4V9h5z"/>'),
  builder: svg('<path d="M3 17h18M5 17a7 7 0 0 1 14 0M10 10V7h4v3"/>'),
  robot: svg('<path d="M6 10h12v8H6zM12 10V6M9 18v2.500M15 18v2.500M3 13v3M21 13v3M9.500 13.500v.01M14.500 13.500v.01"/><circle cx="12" cy="4.500" r="1.500"/>'),
  crew: svg('<circle cx="12" cy="8" r="4"/><path d="M5 21c0-5 3-7 7-7s7 2 7 7"/>'),
};
