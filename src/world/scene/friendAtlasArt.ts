/**
 * Pixel art of the Character_Atlas (friend-art-upgrade task 2.1): the faces, hair and headwear, 90s zip jackets with pockets, jeans and
 * sneakers of Maya, Leo and Sam. Pure drawing code on the minimal `Ctx2D` interface: only opaque `fillRect` calls with fixed colours and a
 * fixed integer hash, no randomness and no text, so the same call sequence (and the same pixels) is produced on every run and machine.
 * All art is original; the cassette mark on the jacket backs is a plain pixel icon.
 *
 * The cell layout comes from layout/friendAtlas.ts. Side cells show the figure's front on the right.
 */
import { FRIEND_CELLS, type CellRect } from '../layout/friendAtlas';
import { FRIEND_IDS } from '../layout/friends';
import type { FriendId } from '../worldTypes';
import type { Ctx2D } from './proceduralTextures';

interface Palette {
  skin: string;
  skinShade: string;
  hair: string;
  hairLight: string;
  hairDark: string;
  jacket: string;
  jacketLight: string;
  jacketDark: string;
  /** Colour block across the chest and the sleeve stripes. */
  trim: string;
  /** Sleeves: the jacket colour, or a second colour for a varsity jacket. */
  sleeve: string;
  shirt: string;
  jeans: string;
  jeansLight: string;
  jeansDark: string;
  stitch: string;
  shoe: string;
  shoeAccent: string;
  sole: string;
  signature: string;
}

const PALETTES: Readonly<Record<FriendId, Palette>> = {
  maya: {
    skin: '#f4c9a8', skinShade: '#d9a283', hair: '#2b2233', hairLight: '#4a3a5c', hairDark: '#17121e',
    jacket: '#e0457f', jacketLight: '#ff7fb0', jacketDark: '#a8285c', trim: '#38e8ff', sleeve: '#e0457f', shirt: '#f5f0e6',
    jeans: '#3f64a8', jeansLight: '#6b8fd0', jeansDark: '#2a4580', stitch: '#e9b45a',
    shoe: '#f4f4f4', shoeAccent: '#ff6b9d', sole: '#d8d8e0', signature: '#ff6b9d',
  },
  leo: {
    skin: '#e2a97c', skinShade: '#c08558', hair: '#6a3d1c', hairLight: '#94602f', hairDark: '#442410',
    jacket: '#f2a33a', jacketLight: '#ffc66e', jacketDark: '#b8741c', trim: '#fff2d0', sleeve: '#f3e3b5', shirt: '#2c3a6e',
    jeans: '#2e4a84', jeansLight: '#5576b4', jeansDark: '#1f3361', stitch: '#e9b45a',
    shoe: '#d83a3a', shoeAccent: '#ffffff', sole: '#f2f2f2', signature: '#ffb347',
  },
  sam: {
    skin: '#b87a50', skinShade: '#96603c', hair: '#2a1c14', hairLight: '#4a3426', hairDark: '#1a110c',
    jacket: '#2ab6d0', jacketLight: '#7ff0ff', jacketDark: '#1a7f95', trim: '#1e2438', sleeve: '#2ab6d0', shirt: '#ffd24a',
    jeans: '#262c4a', jeansLight: '#3c4670', jeansDark: '#161a2e', stitch: '#c9a24a',
    shoe: '#22232b', shoeAccent: '#38e8ff', sole: '#f0f0f4', signature: '#38e8ff',
  },
};

/** Beanie colours of Sam (the knit is the headwear's own palette). */
const BEANIE = { base: '#1f8ea8', light: '#38e8ff', dark: '#14606f' };

const INK = '#1a1420';
const WHITE = '#ffffff';

/** Deterministic integer hash in 0..n-1 (no Math.random). */
function hash(x: number, y: number, k: number, n: number): number {
  let h = Math.imul(x + 1, 73856093) ^ Math.imul(y + 1, 19349663) ^ Math.imul(k + 1, 83492791);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) % n;
}

/** Draws inside one cell: coordinates are relative to the cell's top-left corner. */
class Painter {
  constructor(private readonly c: Ctx2D, private readonly cell: CellRect) {}
  rect(x: number, y: number, w: number, h: number, colour: string): void {
    this.c.globalAlpha = 1;
    this.c.fillStyle = colour;
    this.c.fillRect(this.cell.x + x, this.cell.y + y, w, h);
  }
  fill(colour: string): void {
    this.rect(0, 0, this.cell.w, this.cell.h, colour);
  }
  get w(): number {
    return this.cell.w;
  }
  get h(): number {
    return this.cell.h;
  }
}

// ---------------------------------------------------------------------------------------------
// Head
// ---------------------------------------------------------------------------------------------

function paintHeadFront(p: Painter, id: FriendId, pal: Palette): void {
  p.fill(pal.skin);
  // Hair or headwear above the face (mostly hidden by the hair parts).
  if (id === 'sam') p.rect(0, 0, 20, 11, BEANIE.base);
  else p.rect(0, 0, 20, 8, pal.hair);
  // Eyebrows, eyes with a highlight, nose, mouth.
  p.rect(3, 12, 5, 1, pal.hairDark);
  p.rect(12, 12, 5, 1, pal.hairDark);
  for (const ex of [4, 13]) {
    p.rect(ex, 14, 3, 3, INK);
    p.rect(ex, 14, 1, 1, WHITE);
  }
  p.rect(9, 17, 2, 2, pal.skinShade);
  if (id === 'maya') {
    p.rect(3, 13, 1, 1, INK);
    p.rect(16, 13, 1, 1, INK); // lashes
    p.rect(2, 18, 3, 2, '#f09a9a');
    p.rect(15, 18, 3, 2, '#f09a9a'); // blush
    p.rect(7, 21, 6, 1, '#8a2f4a');
    p.rect(6, 20, 1, 1, '#8a2f4a');
    p.rect(13, 20, 1, 1, '#8a2f4a'); // smile
  } else if (id === 'leo') {
    for (const [fx, fy] of [[3, 18], [5, 19], [15, 18], [13, 19], [8, 16], [11, 16]] as const) p.rect(fx, fy, 1, 1, pal.skinShade); // freckles
    p.rect(6, 20, 8, 2, '#7a2f3a');
    p.rect(7, 20, 6, 1, WHITE); // wide grin
  } else {
    p.rect(3, 15, 6, 1, INK);
    p.rect(11, 15, 6, 1, INK); // round glasses frames
    p.rect(3, 17, 6, 1, INK);
    p.rect(11, 17, 6, 1, INK);
    p.rect(9, 15, 2, 1, INK);
    p.rect(8, 21, 4, 1, '#5a2a24');
    p.rect(12, 20, 1, 1, '#5a2a24'); // half smile
  }
  p.rect(0, 23, 20, 1, pal.skinShade); // chin shade
}

function paintHeadSide(p: Painter, id: FriendId, pal: Palette): void {
  p.fill(pal.skin);
  if (id === 'sam') p.rect(0, 0, 20, 11, BEANIE.base);
  else p.rect(0, 0, 20, 8, pal.hair);
  // Ear in the middle, so the cell is symmetric and works mirrored.
  p.rect(8, 14, 4, 5, pal.skinShade);
  p.rect(9, 15, 2, 3, pal.skin);
  if (id === 'leo') p.rect(0, 8, 3, 6, pal.hair); // sideburn
  if (id === 'sam') p.rect(0, 11, 20, 1, pal.skinShade);
}

function paintHeadBack(p: Painter, id: FriendId, pal: Palette): void {
  if (id === 'leo') {
    // The nape: tousled hair down to the collar.
    p.fill(pal.hair);
    for (let x = 0; x < 20; x++) {
      if (hash(x, 0, 3, 3) === 0) p.rect(x, 0, 1, 24, pal.hairLight);
    }
    p.rect(0, 20, 20, 4, pal.hairDark);
    return;
  }
  p.fill(id === 'sam' ? pal.skin : pal.hair);
  if (id === 'sam') {
    p.rect(0, 0, 20, 11, BEANIE.base);
    p.rect(2, 18, 16, 6, pal.skinShade);
  }
}

// ---------------------------------------------------------------------------------------------
// Hair and headwear
// ---------------------------------------------------------------------------------------------

/** Streaky hair texture: vertical strands in three tones. */
function strands(p: Painter, x0: number, y0: number, w: number, h: number, pal: Palette, salt: number): void {
  p.rect(x0, y0, w, h, pal.hair);
  for (let x = 0; x < w; x++) {
    const t = hash(x, 0, salt, 5);
    if (t === 0) p.rect(x0 + x, y0, 1, h, pal.hairLight);
    else if (t === 1) p.rect(x0 + x, y0, 1, h, pal.hairDark);
  }
}

function paintCap(p: Painter, key: string, id: FriendId, pal: Palette): void {
  if (key === 'cap.top') {
    p.fill(pal.hair);
    for (let y = 0; y < 24; y++) {
      for (let x = 0; x < 24; x++) {
        const t = hash(x, y, id === 'leo' ? 7 : 4, id === 'leo' ? 4 : 9);
        if (t === 0) p.rect(x, y, 1, 1, pal.hairLight);
        else if (id === 'leo' && t === 1) p.rect(x, y, 1, 1, pal.hairDark);
      }
    }
    if (id === 'maya') {
      p.rect(11, 2, 2, 20, pal.hairDark); // centre parting
      p.rect(7, 4, 1, 10, pal.hairLight);
      p.rect(16, 4, 1, 10, pal.hairLight);
    }
    return;
  }
  strands(p, 0, 0, 24, 10, pal, key === 'cap.front' ? 1 : key === 'cap.side' ? 2 : 3);
  if (key === 'cap.front') {
    if (id === 'leo') {
      // Tousled fringe: uneven tips hang down in front.
      for (let x = 0; x < 24; x += 2) p.rect(x, 7, 1, 1 + hash(x, 1, 5, 3), pal.hair);
      for (let x = 1; x < 24; x += 3) p.rect(x, 9, 1, 1, pal.hairDark);
    } else {
      p.rect(0, 9, 24, 1, pal.hairDark);
      p.rect(10, 0, 3, 8, pal.hairDark); // parting
    }
  }
}

function paintMayaExtras(p: Painter, key: string, pal: Palette): void {
  if (key === 'backHair.back') {
    strands(p, 0, 0, 24, 20, pal, 8);
    p.rect(0, 17, 24, 3, pal.hairDark); // ends
    p.rect(5, 3, 1, 10, pal.hairLight);
    p.rect(17, 3, 1, 10, pal.hairLight);
  } else if (key === 'backHair.side') {
    p.fill(pal.hairDark);
    p.rect(1, 0, 1, 20, pal.hair);
  } else {
    // Pink headband with white stitches and a small heart-shaped bead at the front.
    p.fill(pal.signature);
    p.rect(0, 0, 24, 1, '#ff9cc0');
    for (let x = 1; x < 24; x += 3) p.rect(x, 1, 1, 1, WHITE);
    if (key === 'band.front') {
      p.rect(11, 0, 2, 3, WHITE);
      p.rect(10, 0, 1, 1, WHITE);
      p.rect(13, 0, 1, 1, WHITE);
    }
  }
}

function paintLeoTuft(p: Painter, key: string, pal: Palette): void {
  p.fill(pal.hairLight);
  for (let y = 0; y < p.h; y++) {
    for (let x = 0; x < p.w; x++) {
      if (hash(x, y, 11, 3) === 0) p.rect(x, y, 1, 1, pal.hair);
    }
  }
  if (key === 'tuft.front') p.rect(1, 3, p.w - 2, 2, pal.hair);
}

function paintSamBeanie(p: Painter, key: string): void {
  if (key.startsWith('crown')) {
    p.fill(BEANIE.base);
    // Knit: vertical ribs, plus a row of lighter stitches every fourth row on the sides.
    for (let x = 0; x < p.w; x += 2) p.rect(x, 0, 1, p.h, BEANIE.dark);
    if (key !== 'crown.top') {
      for (let y = 1; y < p.h; y += 4) for (let x = 1; x < p.w; x += 2) p.rect(x, y, 1, 1, BEANIE.light);
    } else {
      for (let y = 1; y < p.h; y += 4) for (let x = 1; x < p.w; x += 2) p.rect(x, y, 1, 1, BEANIE.light);
      p.rect(10, 10, 4, 4, BEANIE.dark); // crown seam
    }
    return;
  }
  // Rolled cuff: tight light and dark ribs. A cyan tag sits at the front.
  p.fill(BEANIE.light);
  for (let x = 0; x < p.w; x += 2) p.rect(x, 0, 1, p.h, '#2fb7cf');
  if (key === 'cuff.front') {
    p.rect(9, 1, 6, 3, '#1e2438');
    p.rect(11, 2, 2, 1, BEANIE.light);
  }
  if (key === 'cuff.top') p.fill('#2fb7cf');
}

// ---------------------------------------------------------------------------------------------
// Jacket, sleeves, hands
// ---------------------------------------------------------------------------------------------

function paintTorsoFront(p: Painter, id: FriendId, pal: Palette): void {
  p.fill(pal.jacket);
  // Colour block across the chest (a 90s windbreaker band).
  p.rect(0, 9, 28, 3, pal.trim);
  // Open collar showing the shirt.
  p.rect(0, 0, 28, 2, pal.jacketDark);
  const vee: ReadonlyArray<readonly [number, number]> = [[9, 10], [10, 8], [11, 6], [12, 4], [13, 2]];
  vee.forEach(([x, w], i) => p.rect(x, i, w, 1, pal.shirt));
  // Zipper: two columns of teeth and a pull tab.
  p.rect(13, 5, 2, 25, '#c8ccd4');
  for (let y = 6; y < 28; y += 2) p.rect(13, y, 1, 1, '#7d828c');
  p.rect(13, 5, 2, 3, '#f5d36a');
  // Chest logo patch and two zipped pockets with a stitched welt.
  p.rect(19, 14, 5, 4, pal.signature);
  p.rect(20, 15, 3, 2, pal.jacketDark);
  for (const px of [3, 17]) {
    p.rect(px, 19, 8, 1, pal.jacketDark);
    p.rect(px, 20, 1, 6, pal.jacketDark);
    p.rect(px + 7, 20, 1, 6, pal.jacketDark);
    p.rect(px, 26, 8, 1, pal.jacketDark);
    p.rect(px + 1, 20, 6, 1, '#c8ccd4');
    p.rect(px + 1, 21, 6, 5, pal.jacketLight);
  }
  if (id === 'sam') {
    p.rect(0, 12, 28, 1, pal.jacketLight);
  }
  // Ribbed hem.
  p.rect(0, 27, 28, 3, pal.jacketDark);
  for (let x = 0; x < 28; x += 2) p.rect(x, 28, 1, 1, pal.jacket);
}

function paintTorsoBack(p: Painter, pal: Palette): void {
  p.fill(pal.jacket);
  p.rect(0, 0, 28, 2, pal.jacketDark);
  p.rect(0, 8, 28, 1, pal.jacketDark); // yoke seam
  p.rect(0, 9, 28, 3, pal.trim);
  // Cassette icon: body, two reels and a label.
  p.rect(9, 15, 10, 7, pal.jacketDark);
  p.rect(10, 16, 8, 5, pal.signature);
  p.rect(11, 17, 2, 2, pal.jacketDark);
  p.rect(15, 17, 2, 2, pal.jacketDark);
  p.rect(12, 20, 4, 1, pal.jacketDark);
  p.rect(0, 27, 28, 3, pal.jacketDark);
  for (let x = 0; x < 28; x += 2) p.rect(x, 28, 1, 1, pal.jacket);
}

function paintTorsoTop(p: Painter, pal: Palette): void {
  p.fill(pal.jacket);
  p.rect(0, 0, 28, 1, pal.jacketLight);
  p.rect(8, 3, 12, 8, pal.jacketDark); // collar and neck opening
  p.rect(10, 5, 8, 4, pal.shirt);
}

function paintSleeve(p: Painter, key: string, pal: Palette): void {
  p.fill(pal.sleeve);
  if (key === 'sleeve.top') {
    p.rect(0, 0, 8, 1, pal.jacketDark); // shoulder seam
    return;
  }
  // Two 90s side stripes down the outer arm; ribbed cuff at the bottom.
  if (key === 'sleeve.side') {
    p.rect(5, 0, 1, 21, pal.trim);
    p.rect(8, 0, 1, 21, pal.trim);
  } else if (key === 'sleeve.front') {
    p.rect(3, 0, 2, 21, pal.trim);
  }
  p.rect(0, 21, p.w, 5, pal.jacketDark);
  for (let x = 0; x < p.w; x += 2) p.rect(x, 22, 1, 3, pal.jacket);
}

function paintHand(p: Painter, pal: Palette): void {
  p.fill(pal.skin);
  p.rect(0, 0, p.w, 1, pal.jacketDark); // cuff edge
  for (let x = 2; x < p.w; x += 3) p.rect(x, 4, 1, 2, pal.skinShade); // finger gaps
}

// ---------------------------------------------------------------------------------------------
// Jeans and sneakers
// ---------------------------------------------------------------------------------------------

function paintLeg(p: Painter, key: string, pal: Palette): void {
  p.fill(pal.jeans);
  p.rect(0, 0, p.w, 2, pal.jeansDark); // waist shadow under the jacket hem
  // Faded knees and thighs.
  for (let y = 6; y < 20; y++) {
    for (let x = 1; x < p.w - 1; x++) {
      if (hash(x, y, 21, 4) === 0) p.rect(x, y, 1, 1, pal.jeansLight);
    }
  }
  if (key === 'leg.front') {
    p.rect(p.w - 1, 0, 1, 26, pal.jeansDark); // inseam
    p.rect(1, 3, 3, 1, pal.stitch); // coin pocket stitch
    p.rect(1, 3, 1, 3, pal.stitch);
  } else if (key === 'leg.side') {
    p.rect(5, 2, 1, 24, pal.stitch); // side seam
    p.rect(6, 2, 1, 24, pal.jeansDark);
  } else {
    // Back pocket with stitched pentagon.
    p.rect(1, 4, 8, 1, pal.stitch);
    p.rect(1, 4, 1, 6, pal.stitch);
    p.rect(8, 4, 1, 6, pal.stitch);
    p.rect(2, 10, 6, 1, pal.stitch);
    p.rect(4, 11, 2, 1, pal.stitch);
  }
  // Rolled cuff.
  p.rect(0, 25, p.w, 1, pal.stitch);
  p.rect(0, 26, p.w, 4, pal.jeansLight);
  p.rect(0, 29, p.w, 1, pal.jeans);
}

function paintShoe(p: Painter, key: string, pal: Palette): void {
  if (key === 'shoe.top') {
    p.fill(pal.shoe);
    p.rect(0, 0, 10, 3, pal.shoeAccent); // heel
    p.rect(3, 6, 4, 6, pal.sole); // laces
    for (let y = 7; y < 12; y += 2) p.rect(3, y, 4, 1, pal.shoeAccent);
    p.rect(1, 12, 8, 4, pal.shoeAccent); // toe cap
    p.rect(2, 13, 6, 1, pal.shoe);
    return;
  }
  p.fill(pal.shoe);
  // White rubber sole with a grey midline.
  p.rect(0, 6, p.w, 2, pal.sole);
  p.rect(0, 6, p.w, 1, '#b8b8c4');
  if (key === 'shoe.side') {
    p.rect(5, 1, 6, 1, pal.sole);
    p.rect(5, 3, 6, 1, pal.sole); // laces seen from the side
    p.rect(3, 4, 9, 2, pal.shoeAccent); // stripe
    p.rect(11, 2, 5, 4, pal.shoeAccent); // toe cap
    p.rect(0, 0, 2, 3, pal.shoeAccent); // heel tab
  } else if (key === 'shoe.front') {
    p.rect(1, 2, 8, 4, pal.shoeAccent);
    p.rect(3, 1, 4, 1, pal.sole);
  } else {
    p.rect(3, 0, 4, 3, pal.shoeAccent); // heel tab
  }
}

// ---------------------------------------------------------------------------------------------
// Dispatcher
// ---------------------------------------------------------------------------------------------

function paintCell(c: Ctx2D, id: FriendId, key: string, cell: CellRect): void {
  const p = new Painter(c, cell);
  const pal = PALETTES[id];
  if (key === 'head.front') paintHeadFront(p, id, pal);
  else if (key === 'head.side') paintHeadSide(p, id, pal);
  else if (key === 'head.back') paintHeadBack(p, id, pal);
  else if (key === 'torso.front') paintTorsoFront(p, id, pal);
  else if (key === 'torso.back') paintTorsoBack(p, pal);
  else if (key === 'torso.top') paintTorsoTop(p, pal);
  else if (key.startsWith('sleeve.')) paintSleeve(p, key, pal);
  else if (key.startsWith('hand.')) paintHand(p, pal);
  else if (key.startsWith('leg.')) paintLeg(p, key, pal);
  else if (key.startsWith('shoe.')) paintShoe(p, key, pal);
  else if (key === 'ring') p.fill(pal.signature);
  else if (key.startsWith('cap.')) paintCap(p, key, id, pal);
  else if (key.startsWith('backHair.') || key.startsWith('band.')) paintMayaExtras(p, key, pal);
  else if (key.startsWith('tuft.')) paintLeoTuft(p, key, pal);
  else if (key.startsWith('crown.') || key.startsWith('cuff.')) paintSamBeanie(p, key);
  else throw new Error(`No art for atlas cell ${key}`);
}

/**
 * Draws the whole Character_Atlas (256 x 128): a dark backdrop, then every cell of every friend. The size is fixed by the layout. The `seed`
 * parameter is part of the shared texture signature and is not used: the art has no random element.
 */
export function drawFriendAtlas(c: Ctx2D, w: number, h: number, _seed: number): void {
  c.globalAlpha = 1;
  c.fillStyle = '#14101c';
  c.fillRect(0, 0, w, h);
  for (const id of FRIEND_IDS) {
    const cells = FRIEND_CELLS[id];
    for (const key of Object.keys(cells).sort()) paintCell(c, id, key, cells[key]);
  }
}
