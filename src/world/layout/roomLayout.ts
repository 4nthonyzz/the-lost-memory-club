/**
 * Milestone 1 room layout. Single source of truth for bounds, Colliders,
 * Station anchors and props. Pure data: no three.js, React or DOM imports.
 * Nothing here depends on `memoryShifted`.
 *
 * Axes: y up, yaw 0 looks toward -z. The player starts at the south side
 * (z = +3) and looks north. The VHS Station is the media console on the central archive island
 * (polish pass, task 18.1) and faces +z. The arcade Station stands against the east wall of the
 * Arcade_Area and faces -x, toward both doorways.
 */
import { FIRST_TAPE_ID, SECOND_TAPE_ID, SECRET_BOX_ID, THIRD_TAPE_ID, type WorldTapeId } from '../../core/contracts';
import { PLAYER_RADIUS } from '../logic/constants';
import { overlapsAny } from '../logic/collision';
import { SHELF_LEVELS, shelfPlankLevels } from './shelfPlanks';
import type { Aabb, ArcadeGameKind, Facing, InteractableDef, ManualId, StationDef, TokenId, Vec2 } from '../worldTypes';

export interface PropDef {
  id: string;
  kind: 'desk' | 'shelf' | 'station' | 'furniture' | 'detail' | 'tape' | 'box';
  /** Footprint on the floor plane. Doubles as the Collider when `solid`. */
  box: Aabb;
  /** Height of the box in metres (render hint only). */
  height: number;
  /** Milestone that introduced the prop (1 = M1 room, 3 = full archive). */
  milestone: number;
  /** Whether the footprint is a Collider. Posters, cables and small items are not. */
  solid: boolean;
  /** Optional GLB asset path, used by the M5 asset integration. */
  glbPath?: string;
  /** Direction the front face points toward. Omitted means '+z'. */
  facing?: Facing;
  /** Height of the bottom of the prop above the floor, for wall-mounted items. Omitted means 0. */
  elevation?: number;
}

export interface DoorDef {
  id: string;
  /** Walkable passage. Never a Collider. */
  opening: Aabb;
  /** Frame-side Colliders on both sides of the opening. */
  frames: readonly Aabb[];
  milestone: number;
  glbPath?: string;
}

function box(minX: number, maxX: number, minZ: number, maxZ: number): Aabb {
  return Object.freeze({ minX, maxX, minZ, maxZ });
}

function prop(
  id: string,
  kind: PropDef['kind'],
  b: Aabb,
  height: number,
  milestone = 1,
  solid = true,
  glbPath?: string,
  extra: { facing?: Facing; elevation?: number } = {},
): PropDef {
  return Object.freeze({
    id,
    kind,
    box: b,
    height,
    milestone,
    solid,
    ...(glbPath ? { glbPath } : {}),
    ...(extra.facing ? { facing: extra.facing } : {}),
    ...(extra.elevation !== undefined ? { elevation: extra.elevation } : {}),
  });
}

/**
 * Mesh-fit Colliders (movement-feel-attract 1.1). A solid prop's footprint `box` is what its model is BUILT from, but the model also has
 * parts that stick out of it (top lips, drawer pulls, cabinet side moldings, crate slats and hand-holds, cables, the arcade coin door).
 * The Collider of those props is the union footprint of every visible part, so nothing visible can be walked into, and where the layout box
 * was larger than the mesh (the loudspeaker, 2 mm) it is shrunk to the mesh. Values come from `modelDetail.ts` parts (plus the shelf
 * instances), rounded outward to 0.1 mm, except the crates, which are the exact mesh values. Mesh parts buried in a wall are not part of
 * the footprint. `colliderFit.test.ts` re-derives every footprint from the parts and fails if a Collider no longer contains its mesh.
 * Anchors, heights and prop `box` values (which feed the model builders) are untouched. Every Collider stays solid.
 */
const COLLIDER_FIT: Readonly<Record<string, Aabb>> = Object.freeze({
  'crt-vhs': box(-0.93, 0.93, -2.1399, -1.4765),
  'filing-cabinet-a': box(-3.51, -2.99, -4, -3.356),
  'filing-cabinet-b': box(-1.51, -0.99, -4, -3.356),
  'arcade-snake': box(8.377, 9.2, -1.744, -0.656),
  'arcade-maze': box(8.377, 9.2, -0.544, 0.544),
  'arcade-frequency': box(8.377, 9.2, 0.656, 1.744),
  'reception-desk': box(-1.55, 1.55, 1.15, 2.05),
  'abandoned-chair': box(2.895, 3.505, 1.9, 2.5),
  loudspeaker: box(-2.49, -2.15, 3.682, 4),
  'crate-a': box(4.282, 4.918, 3.09, 3.722),
  'crate-b': box(4.282, 4.918, 2.39, 3.022),
  // The three arcade manuals stand 0.045 m proud of the bookcase front (x -4.6 to -4.555).
  'shelf-b': box(-5, -4.555, 0.4, 2.6),
});

/** The Collider of a prop: its mesh-fit box when it has one, else its footprint. */
export function colliderOf(p: PropDef): Aabb {
  return COLLIDER_FIT[p.id] ?? p.box;
}

/** Main room x -5..5, z -4..4. Arcade_Area x 5.3..9.3, z -2..2, entered from the east wall. */
const BOUNDS: Aabb = box(-5, 9.3, -4, 4);
const WALL_THICKNESS = 0.3;

/**
 * Frame jamb width on each side of a door opening. Narrowed from 0.15 m (task 36.1: the former 1.2 m-wide
 * opening with a 0.35 m player radius left only a 0.5 m clear band at the centre and pinched to 0 m exactly
 * at the jamb edges, so the player visibly caught on the frame when not walking dead-centre).
 */
const JAMB = 0.1;
/** Door opening width, in metres. Widened from 1.2 m to 1.6 m (task 36.1) so the player keeps clearance well past both jambs
 * across the whole opening, not only at its midpoint. At the 0.21 m radius (0.42 m wide) the opening is 3.8 players wide and the 0.5 m notch
 * between the two jambs and the pillar fits the player instead of wedging it. */
const DOOR_OPENING_WIDTH = 1.6;

function door(id: string, zMid: number): DoorDef {
  const z0 = zMid - DOOR_OPENING_WIDTH / 2;
  const z1 = zMid + DOOR_OPENING_WIDTH / 2;
  return Object.freeze({
    id,
    opening: box(5 - 0.15, 5.3 + 0.15, z0, z1),
    frames: Object.freeze([box(4.85, 5.45, z0 - JAMB, z0), box(4.85, 5.45, z1, z1 + JAMB)]),
    milestone: 3,
  });
}

/** Door midpoints unchanged (-1.15 and 1.15, was -1.2 and 1.2): the extra 0.4 m of opening width is split evenly
 * around the former centre, so the arcade cabinet anchors and lanes further east are untouched. */
const DOORS: readonly DoorDef[] = Object.freeze([door('door-east-north', -1.15), door('door-east-south', 1.15)]);

/** Wall Colliders: main room, east wall segments between the doors, Arcade_Area walls. */
const WALLS: readonly Aabb[] = Object.freeze([
  box(-5 - WALL_THICKNESS, 5 + WALL_THICKNESS, -4 - WALL_THICKNESS, -4), // north
  box(-5 - WALL_THICKNESS, 5 + WALL_THICKNESS, 4, 4 + WALL_THICKNESS), // south
  box(-5 - WALL_THICKNESS, -5, -4, 4), // west
  box(5, 5.3, -4, -2.05), // east, north of door 1
  box(5, 5.3, -0.25, 0.25), // east, pillar between the doors (narrowed from 0.9 m to 0.5 m, task 36.1)
  box(5, 5.3, 2.05, 4), // east, south of door 2
  box(5.3, 9.6, -2.3, -2), // Arcade_Area north
  box(5.3, 9.6, 2, 2.3), // Arcade_Area south
  box(9.3, 9.6, -2, 2), // Arcade_Area east
]);

/**
 * Reception desk. Moved 0.7 m south in the polish pass (task 18.1, was z 0.5..1.3) so the island media
 * console keeps a 2.7 m open walkway between its south face (z -1.5) and the desk back (z 1.2).
 */
const DESK = prop('reception-desk', 'desk', box(-1.5, 1.5, 1.2, 2.0), 1.0);
const SHELF_A = prop('shelf-a', 'shelf', box(-5, -4.6, -2.6, -0.4), 2.2);
const SHELF_B = prop('shelf-b', 'shelf', box(-5, -4.6, 0.4, 2.6), 2.2);
const SHELF_C = prop('shelf-c', 'shelf', box(2, 4, 3.4, 4), 2.2, 3);
/** The hidden FOR J. box sits on the visible front lip of the reception desk beside the TV. */
const FOR_J_BOX = prop(SECRET_BOX_ID, 'box', box(-0.38, 0.38, 1.02, 1.25), 0.28, 1, false, undefined, { elevation: 1.0, facing: '-z' });

/**
 * Central archive island (task 18.1): a wide 1990s wooden media console, 1.8 m x 0.6 m, front on the
 * south face (z = 0) looking toward the spawn. The CRT, VCR, tape stacks and a small reference monitor
 * are parts on top of / inside this footprint. The prop id stays 'crt-vhs' (asset manifest mapping).
 * The prop height is the top of the CRT casing: console top 0.7 m + 0.6 m television.
 */
const VHS_PROP = prop('crt-vhs', 'station', box(-0.9, 0.9, -2.1, -1.5), 1.3, 1, true, undefined, { facing: '+z' });

/** North wall focal zone: two tall metal filing cabinets flanking a wall-mounted bulletin board. */
const FILING_A = prop('filing-cabinet-a', 'furniture', box(-3.5, -3.0, -4, -3.4), 1.4, 1, true, undefined, { facing: '+z' });
const FILING_B = prop('filing-cabinet-b', 'furniture', box(-1.5, -1.0, -4, -3.4), 1.4, 1, true, undefined, { facing: '+z' });

/**
 * Stacked CRT monitors. Moved out of the Arcade_Area (task 20.1) to the main room's north-east corner: the three
 * cabinets and their 1.2 m lanes from both doorways leave no free floor inside the Arcade_Area.
 * Declared here (before PICKUP_SURFACES) because token-filing-b rests on its top.
 */
const CRT_STACK = prop('crt-stack', 'furniture', box(4.3, 4.9, -3.2, -2.6), 1.0, 3, true, undefined, { facing: '-x' });
// ---------------------------------------------------------------------------------------------
// Grounded pickups (premerge-polish task 7.1). Every tape and token rests flush on a solid prop's top surface
// (or a bookcase plank). This table is the single source of truth: the TAPE props below, the interactable
// anchors, colliders and heights, and (task 7.4) the renderer all derive from it.
// ---------------------------------------------------------------------------------------------

/** Rendered tape: a cassette lying flat, label up. Short side 0.11 m, long side 0.15 m, 0.035 m thick. */
export const TAPE_RENDER_HEIGHT = 0.035;
export const TAPE_SHORT_SIDE = 0.11;
export const TAPE_LONG_SIDE = 0.15;
/** Rendered token: a coin lying flat. Diameter 0.09 m, 0.012 m thick. */
export const TOKEN_RENDER_HEIGHT = 0.012;
export const TOKEN_DIAMETER = 0.09;

export type PickupId = WorldTapeId | TokenId;

export interface PickupPlacement {
  id: PickupId;
  /** Prop id of the support surface: a solid prop (its footprint is a Collider). */
  surfaceId: string;
  /** Bookcase plank index 0..3 (bottom to top) when the surface is a bookcase; omitted for flat tops. */
  level?: number;
  /** Footprint of the pickup on the surface (x/z). */
  box: Aabb;
  /** Underside of the pickup: equals `surfaceTopY(surfaceId, level)`. */
  bottomY: number;
  /** Top of the pickup: bottomY + its render height. */
  topY: number;
}

/** The solid props pickups may rest on. A closed list so the table can be built before PROPS. */
const PICKUP_SURFACES: readonly PropDef[] = [DESK, SHELF_A, SHELF_B, SHELF_C, FILING_A, FILING_B, CRT_STACK];

/**
 * Y of the walkable-height top of a support surface. A bookcase needs a `level` (the plank top the books stand on, from
 * `shelfPlankLevels`, never the cornice); every other surface is a flat top: elevation + height.
 */
export function surfaceTopY(surfaceId: string, level?: number): number {
  const p = PICKUP_SURFACES.find((s) => s.id === surfaceId);
  if (!p) throw new Error(`Missing pickup surface ${surfaceId}`);
  if (p.kind === 'shelf') {
    const plank = shelfPlankLevels(p.height)[level ?? -1];
    if (!plank) throw new Error(`Bookcase ${surfaceId} needs a plank level 0..${SHELF_LEVELS - 1}`);
    return plank.floor;
  }
  return (p.elevation ?? 0) + p.height;
}

export function pickupPlacement(id: PickupId, surfaceId: string, footprint: Aabb, height: number, level?: number): PickupPlacement {
  const bottomY = surfaceTopY(surfaceId, level);
  return Object.freeze({
    id,
    surfaceId,
    ...(level !== undefined ? { level } : {}),
    box: Object.freeze({ ...footprint }),
    bottomY,
    topY: bottomY + height,
  });
}

/** Footprint of `sx` by `sz` metres centred on (cx, cz). */
const around = (cx: number, cz: number, sx: number, sz: number): Aabb => box(cx - sx / 2, cx + sx / 2, cz - sz / 2, cz + sz / 2);
const tokenAt = (cx: number, cz: number): Aabb => around(cx, cz, TOKEN_DIAMETER, TOKEN_DIAMETER);

/**
 * Chosen surfaces:
 *  - tape-001: shelf-a plank 2 (y 1.1175), in the 0.129 m gap between two books at z -1.053..-0.924 (the books are seeded and fixed).
 *  - tape-002: shelf-b plank 2, in the 0.118 m gap at z 1.097..1.215, clear of the three manuals (z 1.36..2.24).
 *  - tape-003: top of filing-cabinet-b (y 1.4), front half, long side along z.
 *  - token-filing-a: top of filing-cabinet-a (y 1.4), front half.
 *  - token-filing-b: the top of crt-stack (y 1.0), centred at (4.6, -2.9). Any spot on the reception desk won targeting over a desk
 *    lamp from some eligible pose (rescue-status task 6.1), so it moved to the north-east corner.
 *  - token-couch: shelf-c plank 3 (y 1.601), at (2.35, 3.55) near the west end of the shelf, where it steals no interactable. A player walks
 *    straight south along x 2.07..2.63 from the open floor beside the desk (desk x <= 1.5, abandoned-chair x >= 2.9) with no collider in the
 *    way. The earlier spot at (3.9, 3.55) sat in the pocket between the abandoned-chair and the crates (arcade-loop-fixes 1.1), and the
 *    spot before that at (2.59, 3.55) took desk-lamp-right from some poses once token-filing-b left the desk.
 * The chair seat and the couch have no flat prop top (their models are soft seats under a backrest), so they are not used.
 */
export const PICKUP_PLACEMENT: Readonly<Record<PickupId, PickupPlacement>> = Object.freeze({
  [FIRST_TAPE_ID]: pickupPlacement(FIRST_TAPE_ID, 'shelf-a', around(-4.7, -0.989, TAPE_LONG_SIDE, TAPE_SHORT_SIDE), TAPE_RENDER_HEIGHT, 2),
  [SECOND_TAPE_ID]: pickupPlacement(SECOND_TAPE_ID, 'shelf-b', around(-4.7, 1.156, TAPE_LONG_SIDE, TAPE_SHORT_SIDE), TAPE_RENDER_HEIGHT, 2),
  [THIRD_TAPE_ID]: pickupPlacement(THIRD_TAPE_ID, 'filing-cabinet-b', around(-1.25, -3.55, TAPE_SHORT_SIDE, TAPE_LONG_SIDE), TAPE_RENDER_HEIGHT),
  'token-filing-a': pickupPlacement('token-filing-a', 'filing-cabinet-a', tokenAt(-3.25, -3.6), TOKEN_RENDER_HEIGHT),
  'token-filing-b': pickupPlacement('token-filing-b', 'crt-stack', tokenAt(4.6, -2.9), TOKEN_RENDER_HEIGHT),
  'token-couch': pickupPlacement('token-couch', 'shelf-c', tokenAt(2.35, 3.55), TOKEN_RENDER_HEIGHT, 3),
});

/** A non-solid tape prop whose footprint, elevation and height come from the placement table. */
function tapeProp(id: WorldTapeId, milestone: number, facing: Facing): PropDef {
  const pl = PICKUP_PLACEMENT[id];
  return prop(id, 'tape', pl.box, TAPE_RENDER_HEIGHT, milestone, false, undefined, { elevation: pl.bottomY, facing });
}
const TAPE_MAYA = tapeProp(FIRST_TAPE_ID, 1, '+x');
const TAPE_LEO = tapeProp(SECOND_TAPE_ID, 1, '+x');
const TAPE_SAM = tapeProp(THIRD_TAPE_ID, 3, '+z');

const BULLETIN = prop('bulletin-board', 'detail', box(-2.95, -1.55, -4, -3.95), 1.0, 1, false, undefined, { elevation: 1.1, facing: '+z' });
/** Floor decal framing the island, 3.2 m x 2.4 m centred on the console footprint. */
const RUG = prop('rug', 'detail', box(-1.6, 1.6, -2.5, -0.1), 0.01, 1, false, undefined, { elevation: 0.01 });
/**
 * Three interactive arcade cabinets against the east wall of the Arcade_Area (task 20.1), each 0.1 m clear
 * of the wall (x = 9.3), 0.2 m apart. Their front (west) faces are at x = 8.4 and look toward both doorways.
 * All three report the StationId 'arcade'; `arcadeGame` and `label` are layout data only.
 */
const ARCADE_SNAKE = prop('arcade-snake', 'station', box(8.4, 9.2, -1.7, -0.7), 1.8, 1, true, undefined, { facing: '-x' });
const ARCADE_MAZE = prop('arcade-maze', 'station', box(8.4, 9.2, -0.5, 0.5), 1.8, 1, true, undefined, { facing: '-x' });
const ARCADE_FREQUENCY = prop('arcade-frequency', 'station', box(8.4, 9.2, 0.7, 1.7), 1.8, 1, true, undefined, { facing: '-x' });


/**
 * Hi-Fi listening table with the turntable, a record crate and a NOW PLAYING jacket stand (task 34.1; the walnut console of 33.1 moved here
 * from the north wall at x 2.2..3.1). It is 1.25 m x 0.45 m, back against the south wall (z 4) at x -2.1..-0.85, front toward -z (into the room),
 * directly east of the couch (couch x -3.9..-2.1, z 2.6..3.4; the table starts at the couch's east edge, 0.15 m further back). The prop height 0.95 m is
 * the top of the LP sleeves; the table top is 0.62 m and the turntable 0.75 m. The table-top centre is about 4.1 m (3D) from the west light at
 * (x -2.6, y 2.3, z 0.2), well inside its 8.5 m range, and 4.7 m from the CRT light. The 1.0125 m distance from the spawn clears the 0.99 m spawn
 * disc, and the table touches no doorway lane, island walkway or bookcase walkway. Candidates beside the couch facing +x, in front of the couch and
 * in the south-west corner were rejected (see task 34.1 notes): they block couch access, a tested reachable cell, or lose the wall-flush back faces.
 */
const RECORD_PLAYER = prop('record-player', 'furniture', box(-2.1, -0.85, 3.55, 4), 0.95, 3, true, undefined, { facing: '-z' });

/**
 * Floor loudspeaker (task 35.1): a 0.34 x 0.32 m, 0.96 m tall 3-way tower against the south wall (back on z 4), facing -z like the console. It stands on the couch side of
 * the console, in the 0.6 m strip between the back of the couch (z 3.4) and the wall: x -2.49..-2.15, 0.05 m west of the console (x -2.1) and 0.28 m clear of the
 * couch (z 3.4 against 3.68). The console and the couch stay exactly where they were, so the spawn disc, every walkway and lane, the bookcase walkways and the
 * reachable cells in front of the console are untouched. Solid (floor-standing), not interactable.
 */
const LOUDSPEAKER = prop('loudspeaker', 'furniture', box(-2.49, -2.15, 3.68, 4), 0.96, 3, true, undefined, { facing: '-z' });

const CHAIR = prop('abandoned-chair', 'furniture', box(2.9, 3.5, 1.9, 2.5), 0.9, 3);
const COUCH = prop('couch', 'furniture', box(-3.9, -2.1, 2.6, 3.4), 0.9, 3);

/** Framed ARCHIVE / MEMBERS ONLY poster on the Arcade_Area north wall (visual; also the 'poster-archive' readable, task 25.2). */
const ARCADE_POSTER = prop('poster-arcade-area', 'detail', box(7, 8, -2, -1.95), 1.0, 3, false);

const DETAILS: readonly PropDef[] = Object.freeze([
  // Crates moved to the main room's south-east corner (task 20.1) so the Arcade_Area keeps 1.2 m lanes from both
  // doorways to all three cabinet anchors.
  prop('crate-a', 'detail', box(4.3, 4.9, 3.1, 3.7), 0.6, 3),
  prop('crate-b', 'detail', box(4.3, 4.9, 2.4, 3.0), 0.5, 3),
  prop('tape-stack', 'detail', box(-0.6, -0.2, 1.4, 1.8), 0.15, 3, false),
  // Two desk lamps on the reception desk top (task 23.1), visual only: a green-shaded banker's lamp on the
  // left (shade offset west of its base) and a cream-shaded table lamp on the right. `elevation` is the desk top.
  prop('desk-lamp-left', 'detail', box(-1.44, -1.1, 1.38, 1.52), 0.34, 3, false, undefined, { elevation: 1.0 }),
  prop('desk-lamp-right', 'detail', box(1.14, 1.4, 1.32, 1.58), 0.4, 3, false, undefined, { elevation: 1.0 }),
  prop('poster-north', 'detail', box(0.5, 1.5, -4, -3.95), 1.0, 3, false),
  ARCADE_POSTER,
  prop('cable-run', 'detail', box(-1, 1, -2.5, -2.45), 0.02, 3, false),
  // Archival tape boxes in three corners (visual only).
  prop('archive-boxes-nw', 'detail', box(-4.9, -4.3, -3.9, -3.4), 0.4, 3, false),
  prop('archive-boxes-ne', 'detail', box(4.1, 4.8, -3.9, -3.4), 0.4, 3, false),
  prop('archive-boxes-sw', 'detail', box(-4.9, -4.3, 3.3, 3.9), 0.4, 3, false),
  // Arcade_Area dressing, all visual only. The ARCADE sign hangs on the main-room face of the east wall
  // above both doorways (x 4.78 is 0.07 m in front of the lintel faces at x 4.85).
  prop('arcade-sign', 'detail', box(4.78, 5, -1.4, 1.4), 0.5, 3, false, undefined, { elevation: 2.3, facing: '-x' }),
  prop('arcade-runner', 'detail', box(5.5, 8.1, -0.45, 0.45), 0.01, 3, false),
  // Power cables run in the 0.2 m gaps between the cabinets (visual only, clear of the lanes).
  prop('arcade-cable-a', 'detail', box(8.5, 9.1, -0.62, -0.58), 0.02, 3, false),
  prop('arcade-cable-b', 'detail', box(8.5, 9.1, 0.58, 0.62), 0.02, 3, false),
]);

/** One arcade StationDef: anchor on the west face, centred on the cabinet; the id is always 'arcade'. */
function arcadeStation(p: PropDef, arcadeGame: ArcadeGameKind, label: string): StationDef {
  return Object.freeze({
    id: 'arcade' as const,
    arcadeGame,
    label,
    anchor: Object.freeze({ x: p.box.minX, z: (p.box.minZ + p.box.maxZ) / 2 }),
    collider: colliderOf(p),
    facing: '-x' as const,
  });
}

const STATIONS: readonly StationDef[] = Object.freeze([
  Object.freeze({
    id: 'vhs' as const,
    // Anchor on the south (player-facing) face, centred on the console.
    anchor: Object.freeze({ x: (VHS_PROP.box.minX + VHS_PROP.box.maxX) / 2, z: VHS_PROP.box.maxZ }),
    collider: colliderOf(VHS_PROP),
    facing: '+z' as const,
  }),
  arcadeStation(ARCADE_SNAKE, 'snake', 'SNAKE.EXE - The Hungry Tape'),
  arcadeStation(ARCADE_MAZE, 'maze', 'LAST EXIT - The Maze'),
  arcadeStation(ARCADE_FREQUENCY, 'frequency', 'DEAD FREQUENCY - The Lost Signal'),
]);

const PROPS: readonly PropDef[] = Object.freeze([
  DESK,
  SHELF_A,
  SHELF_B,
  SHELF_C,
  TAPE_MAYA,
  TAPE_LEO,
  TAPE_SAM,
  FOR_J_BOX,
  VHS_PROP,
  FILING_A,
  FILING_B,
  BULLETIN,
  RUG,
  ARCADE_SNAKE,
  ARCADE_MAZE,
  ARCADE_FREQUENCY,
  CRT_STACK,
  RECORD_PLAYER,
  LOUDSPEAKER,
  CHAIR,
  COUCH,
  ...DETAILS,
]); 

function propById(id: string): PropDef {
  const found = PROPS.find((entry) => entry.id === id);
  if (!found) throw new Error(`Missing prop ${id}`);
  return found;
}

export const ROOM = Object.freeze({
  bounds: BOUNDS,
  height: 3,
  walls: WALLS,
  doors: DOORS,
  props: PROPS,
  stations: STATIONS,
  start: Object.freeze({ x: 0, z: 3.0 }) as Vec2,
  startYaw: 0,
});
/** Every Collider: walls, door frames and all solid prop footprints (Stations included). */
export const COLLIDERS: readonly Aabb[] = Object.freeze([
  ...WALLS,
  ...DOORS.flatMap((d) => d.frames),
  ...PROPS.filter((p) => p.solid).map(colliderOf),
]);

/**
 * Occlusion-only plane across the arcade partition (x = 5.3, the wall line shared by the east wall segments, the
 * pillar and the Arcade_Area walls), spanning the whole room depth so no seam between wall segments, door frames
 * or a target's own excluded collider can let a line of sight through. Used only by targeting; never part of
 * COLLIDERS, so it cannot block movement through the doorways.
 */
export const ARCADE_PARTITION_OCCLUDER: Aabb = box(5.29, 5.31, -4, 4);

/** Line-of-sight blockers for targeting: every Collider plus the partition plane. Every wall is already in COLLIDERS. */
export const TARGETING_OCCLUDERS: readonly Aabb[] = Object.freeze([...COLLIDERS, ARCADE_PARTITION_OCCLUDER]);

export const STATION_DEFS: readonly StationDef[] = STATIONS;

/** Interaction range of a world-local prop (lamps and manuals), in metres. */
export const PROP_INTERACTION_RANGE = 2.2;

/**
 * The three arcade manuals stand in one row on level 2 of the west bookcase `shelf-b` (board top at about
 * y 1.12, books up to y 1.4), spines facing +x at the bookcase front. They replace ordinary books in that
 * row and are not solid: they live inside the bookcase volume. `z` is the book centre along the wall.
 */
export const MANUAL_PLACEMENT = Object.freeze({
  shelfId: 'shelf-b',
  level: 2,
  /**
   * Task 28.2: each manual is a 0.085 (along z) x 0.31 x 0.29 m (along x) volume whose spine face is at x -4.555, so the book is pulled
   * 0.08 m toward +x compared with the flush row (spines at -4.635) and sticks out 0.045 m past the bookcase front (x -4.6). The
   * volumes are non-solid. Back face at x -4.845.
   */
  spineX: -4.555,
  backX: -4.845,
  thickness: 0.085,
  books: Object.freeze([
    Object.freeze({ id: 'manual-snake' as const, z: 1.4 }),
    Object.freeze({ id: 'manual-maze' as const, z: 1.8 }),
    Object.freeze({ id: 'manual-frequency' as const, z: 2.2 }),
  ]),
});

function lampDef(id: 'desk-lamp-left' | 'desk-lamp-right'): InteractableDef {
  const b = DETAILS.find((p) => p.id === id)!.box;
  return Object.freeze({
    id,
    kind: 'lamp' as const,
    anchor: Object.freeze({ x: (b.minX + b.maxX) / 2, z: (b.minZ + b.maxZ) / 2 }),
    // The lamps stand on the solid desk, so its footprint must not occlude them.
    collider: colliderOf(DESK),
    range: PROP_INTERACTION_RANGE,
    height: 1.2,
  });
}

function manualDef(id: ManualId, z: number): InteractableDef {
  return Object.freeze({
    id,
    kind: 'manual' as const,
    // Task 28.2: 0.035 m in front of the protruding spine face (x -4.555), centred on the book.
    anchor: Object.freeze({ x: -4.52, z }),
    // The book's own footprint is excluded from its line-of-sight test (it is not in COLLIDERS; this box only identifies it).
    collider: box(MANUAL_PLACEMENT.backX, MANUAL_PLACEMENT.spineX, z - MANUAL_PLACEMENT.thickness / 2, z + MANUAL_PLACEMENT.thickness / 2),
    range: PROP_INTERACTION_RANGE,
    height: 1.25,
  });
}

/**
 * Readable notes (task 24.2). All three are non-solid and visual only; their anchors sit on the object itself.
 *  - desk-notebook: the notepad on the reception desk (deskParts: x = desk centre - 0.58, z = desk centre + 0.02; moved in 25.1 so the left lamp is no longer stolen by the notebook,
 *    on the desk top). The solid desk footprint is excluded from its line-of-sight test, like the lamps.
 *  - cork-board: the north-wall bulletin board between the two filing cabinets, anchored at the board centre on the wall face.
 *  - poster-shift: the Memory_Shift overlay poster (north wall, x -0.3, z -3.94; see ShiftDressing in Props.tsx). It is
 *    invisible at t = 0, so requiresShift makes targeting exclude it until memoryShifted is true.
 */
function noteDefs(): InteractableDef[] {
  const dx = (DESK.box.minX + DESK.box.maxX) / 2;
  const dz = (DESK.box.minZ + DESK.box.maxZ) / 2;
  return [
    Object.freeze({
      id: 'desk-notebook' as const,
      kind: 'note' as const,
      anchor: Object.freeze({ x: dx - 0.58, z: dz + 0.02 }),
      collider: colliderOf(DESK),
      range: PROP_INTERACTION_RANGE,
      height: 1.0,
    }),
    Object.freeze({
      id: 'cork-board' as const,
      kind: 'note' as const,
      anchor: Object.freeze({ x: (BULLETIN.box.minX + BULLETIN.box.maxX) / 2, z: BULLETIN.box.maxZ }),
      collider: BULLETIN.box,
      range: PROP_INTERACTION_RANGE,
      height: 1.6,
    }),
    Object.freeze({
      id: 'poster-shift' as const,
      kind: 'note' as const,
      anchor: Object.freeze({ x: -0.3, z: -3.94 }),
      range: PROP_INTERACTION_RANGE,
      height: 1.7,
      requiresShift: true,
    }),
    // Task 25.2: the framed ARCHIVE / MEMBERS ONLY poster on the Arcade_Area north wall (prop 'poster-arcade-area', centre
    // x 7.5, face at z -1.945). The anchor is its real position, 0.02 m into the room from the wall face (z -1.95). Always
    // targetable (it is not a Memory_Shift overlay). Its own small box is excluded from its line-of-sight test.
    Object.freeze({
      id: 'poster-archive' as const,
      kind: 'note' as const,
      anchor: Object.freeze({
        x: (ARCADE_POSTER.box.minX + ARCADE_POSTER.box.maxX) / 2,
        z: ARCADE_POSTER.box.maxZ + 0.02,
      }),
      collider: ARCADE_POSTER.box,
      range: PROP_INTERACTION_RANGE,
      height: 1.7,
    }),
  ];
}

/**
 * Tasks 33.1 and 34.1: the record player. The anchor sits on the middle of its front face (the south-wall table faces -z, so the front face is
 * z = box.minZ), so the player stands in the open floor in front of the table. The table is solid and its whole footprint (the crate end
 * included) is the line-of-sight box; its own footprint is excluded from its line-of-sight test, like every other prop that sits on a
 * Collider. Not a Station: it never reaches onInspect.
 */
function recordPlayerDef(): InteractableDef {
  const b = RECORD_PLAYER.box;
  return Object.freeze({
    id: 'record-player' as const,
    kind: 'turntable' as const,
    anchor: Object.freeze({ x: (b.minX + b.maxX) / 2, z: RECORD_PLAYER.facing === '+z' ? b.maxZ : b.minZ }),
    collider: colliderOf(RECORD_PLAYER),
    range: PROP_INTERACTION_RANGE,
    height: 0.85,
  });
}

/** Conservative lateral half-extent of a footprint: half its shorter side. */
const halfSide = (b: Aabb): number => Math.min(b.maxX - b.minX, b.maxZ - b.minZ) / 2;

function searchDef(id: 'filing-cabinet-a' | 'filing-cabinet-b' | 'couch'): InteractableDef {
  const p = propById(id);
  const z = id === 'couch' ? p.box.minZ - 0.08 : p.box.maxZ + 0.08;
  return Object.freeze({
    id,
    kind: 'search' as const,
    anchor: Object.freeze({ x: (p.box.minX + p.box.maxX) / 2, z }),
    collider: colliderOf(p),
    range: PROP_INTERACTION_RANGE,
    // The cabinets are targeted across their front width; the couch stays a point target (no peripheral prompts).
    ...(id === 'couch' ? {} : { halfWidth: halfSide(p.box) }),
    height: id === 'couch' ? 0.5 : 1.0,
  });
}

/** Anchor, collider (the support surface, excluded from its own line of sight) and height all come from PICKUP_PLACEMENT. */
function tokenDef(id: TokenId): InteractableDef {
  const pl = PICKUP_PLACEMENT[id];
  return Object.freeze({
    id,
    kind: 'token' as const,
    anchor: Object.freeze({ x: (pl.box.minX + pl.box.maxX) / 2, z: (pl.box.minZ + pl.box.maxZ) / 2 }),
    collider: colliderOf(propById(pl.surfaceId)),
    range: PROP_INTERACTION_RANGE,
    height: pl.topY,
  });
}

function tapeDef(id: WorldTapeId): InteractableDef {
  const pl = PICKUP_PLACEMENT[id];
  return Object.freeze({
    id,
    kind: 'tape' as const,
    anchor: Object.freeze({ x: (pl.box.minX + pl.box.maxX) / 2, z: (pl.box.minZ + pl.box.maxZ) / 2 }),
    collider: colliderOf(propById(pl.surfaceId)),
    // 2.0 m (the Station range): the anchor sits on the shelf plank up to 0.1 m behind its front face.
    range: 2.0,
    height: pl.topY,
    coneDeg: 70,
  });
}

function secretBoxDef(): InteractableDef {
  const p = propById(SECRET_BOX_ID);
  return Object.freeze({
    id: SECRET_BOX_ID,
    kind: 'box' as const,
    anchor: Object.freeze({ x: (p.box.minX + p.box.maxX) / 2, z: p.box.minZ - 0.04 }),
    collider: colliderOf(DESK),
    range: 1.8,
    height: p.height,
    coneDeg: 70,
  });
}

/**
 * World-local interactable props (ten): the two desk lamps, the three manuals, then the desk notebook, the cork
 * board, the Memory_Shift poster, the Arcade_Area Club Archive Notice and the record player (33.1).
 * Not Stations. Only the record player has a Collider (its own solid footprint).
 */
export const INTERACTABLE_DEFS: readonly InteractableDef[] = Object.freeze([
  lampDef('desk-lamp-left'),
  lampDef('desk-lamp-right'),
  ...MANUAL_PLACEMENT.books.map((m) => manualDef(m.id, m.z)),
  ...noteDefs(),
  searchDef('filing-cabinet-a'),
  searchDef('filing-cabinet-b'),
  searchDef('couch'),
  // Premerge-polish 7.1: every pickup is derived from PICKUP_PLACEMENT (flush on a solid surface, no floor scatter).
  tokenDef('token-filing-a'),
  tokenDef('token-filing-b'),
  tokenDef('token-couch'),
  tapeDef(FIRST_TAPE_ID),
  tapeDef(SECOND_TAPE_ID),
  tapeDef(THIRD_TAPE_ID),
  secretBoxDef(),
  recordPlayerDef(),
]);
/** Rough triangle estimate: 12 per box (walls, props, floor, ceiling). */
export function estimateTriangles(): number {
  const frames = DOORS.reduce((n, d) => n + d.frames.length, 0);
  return (WALLS.length + frames + PROPS.length + 2) * 12;
}

/**
 * Breadth-first search over a grid of `step` spacing aligned to the bounds
 * minimum. A cell is walkable when a circle of `radius` at its centre lies
 * inside `bounds` and overlaps no Collider. 4-connected. Returns the centres
 * of all cells reachable from `start` (snapped to the nearest grid cell), or
 * an empty array if the start cell is not walkable.
 */
export function reachableCells(
  start: Vec2,
  colliders: readonly Aabb[] = COLLIDERS,
  bounds: Aabb = BOUNDS,
  radius: number = PLAYER_RADIUS,
  step = 0.1,
): Vec2[] {
  const nx = Math.floor((bounds.maxX - bounds.minX) / step) + 1;
  const nz = Math.floor((bounds.maxZ - bounds.minZ) / step) + 1;
  const centre = (i: number, j: number): Vec2 => ({
    x: bounds.minX + i * step,
    z: bounds.minZ + j * step,
  });
  const walkable = (i: number, j: number): boolean => {
    if (i < 0 || j < 0 || i >= nx || j >= nz) return false;
    const c = centre(i, j);
    if (
      c.x - radius < bounds.minX - 1e-9 ||
      c.x + radius > bounds.maxX + 1e-9 ||
      c.z - radius < bounds.minZ - 1e-9 ||
      c.z + radius > bounds.maxZ + 1e-9
    ) {
      return false;
    }
    return !overlapsAny(c, radius, colliders);
  };

  const si = Math.round((start.x - bounds.minX) / step);
  const sj = Math.round((start.z - bounds.minZ) / step);
  if (!walkable(si, sj)) return [];

  const seen = new Set<number>([sj * nx + si]);
  const queue: Array<[number, number]> = [[si, sj]];
  const out: Vec2[] = [];
  for (let head = 0; head < queue.length; head++) {
    const [i, j] = queue[head];
    out.push(centre(i, j));
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const ni = i + di;
      const nj = j + dj;
      const key = nj * nx + ni;
      if (!seen.has(key) && walkable(ni, nj)) {
        seen.add(key);
        queue.push([ni, nj]);
      }
    }
  }
  return out;
}
