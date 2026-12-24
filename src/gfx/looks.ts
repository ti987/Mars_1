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

// What people look like, for the figures on Mars and the portraits in the list.
export const SHIRT = { engineer: 0xe08a3c, botanist: 0x5fae4a, geologist: 0xb0703f, scientist: 0x4c8fd0, doctor: 0xf2f2ee, builder: 0xe6c02e, child: 0xd873a6 };
const SKIN = [0xf0c8a4, 0xd9a273, 0xb07a4e, 0x8a5a38, 0x5f3d28];
export const skinOf = (id: number) => SKIN[id * 7 % SKIN.length];
