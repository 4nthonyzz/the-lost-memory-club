import { SECRET_BOX_ID, type StationId, type WorldTapeId } from '../core/contracts';

/** Point or vector on the floor plane (x, z). Right-handed, y is up, 1 unit = 1 metre. */
export interface Vec2 {
  x: number;
  z: number;
}

/** Axis-aligned box on the floor plane, used for Colliders and room bounds. */
export interface Aabb {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface MovementInput {
  forward: boolean;
  backward: boolean;
  left: boolean;
  right: boolean;
}

/** Direction a prop or Station front face points toward. Omitted means '+z'. */
export type Facing = '+z' | '-z' | '+x' | '-x';

/**
 * Which arcade game a cabinet is themed for. Layout and world data only: every cabinet still reports
 * the single `'arcade'` StationId, so the world never learns which game the App opens.
 */
export type ArcadeGameKind = 'snake' | 'maze' | 'frequency';

export interface StationDef {
  id: StationId;
  /** Optional game theme of an arcade cabinet. Several StationDefs may share the id 'arcade'. */
  arcadeGame?: ArcadeGameKind;
  /** Optional human-readable cabinet name, for example 'SNAKE.EXE - The Hungry Tape'. */
  label?: string;
  /** Point on the Station front face used for distance and cone tests. */
  anchor: Vec2;
  /** The Station's own Collider. */
  collider: Aabb;
  /** Direction the front face (and the anchor) points toward. Omitted means '+z'. */
  facing?: Facing;
}

/** Ids of the world-only interactable props. They never use StationId and never reach onInspect. */
export type LampId = 'desk-lamp-left' | 'desk-lamp-right';
export type ManualId = 'manual-snake' | 'manual-maze' | 'manual-frequency';
/** Readable world props that are not manuals: the desk notebook, the cork board and the Memory_Shift poster. */
export type NoteId = 'desk-notebook' | 'cork-board' | 'poster-shift' | 'poster-archive';
/** Props that open the Archive Document Card (seven in total; `poster-archive` is the Arcade_Area Club Archive Notice, task 25.2). */
export type ReadableId = ManualId | NoteId;
/** The walnut console with the Hi-Fi turntable (task 33.1). It is not a readable and not a lamp. */
export type TurntableId = 'record-player';
export type SearchId = 'desk-notebook' | 'filing-cabinet-a' | 'filing-cabinet-b' | 'couch' | 'record-player';
export type TokenId = 'token-filing-a' | 'token-filing-b' | 'token-couch';
export type PropInteractableId = LampId | ReadableId | TurntableId | SearchId | TokenId | WorldTapeId | typeof SECRET_BOX_ID;

/** A world-local interactable prop (a lamp, an arcade manual book or another readable note). Layout data only. */
export interface InteractableDef {
  id: PropInteractableId;
  kind: 'lamp' | 'manual' | 'note' | 'turntable' | 'search' | 'token' | 'tape' | 'box';
  /** Point used for distance and cone tests. */
  anchor: Vec2;
  /**
   * The footprint of the object this prop sits on or in (desk or bookcase). It is excluded from the
   * line-of-sight test for this prop only, so a prop on a solid object stays targetable. Optional.
   */
  collider?: Aabb;
  /** Maximum player-to-anchor distance, in metres. */
  range: number;
  /** Optional wider targeting cone for a salient physical object. */
  coneDeg?: number;
  /**
   * Lateral half-extent of the object around its anchor, in metres. Targeting widens the view cone by
   * atan(halfWidth / distance) (capped) and measures range to the object's nearest edge, so a wide object
   * stays targetable when the player stands close to it. Optional: omitted means a point target.
   */
  halfWidth?: number;
  /** Height of the interaction point above the floor, in metres. Informational. */
  height?: number;
  /**
   * True when the prop exists only while the Memory_Shift look is on (the overlay poster is invisible at t = 0).
   * Targeting excludes it unless the caller reports memoryShifted.
   */
  requiresShift?: boolean;
}

/** Combined result of world targeting: a Station or a world-local prop. */
export type InteractionTarget =
  | { type: 'station'; station: StationDef }
  | { type: 'prop'; prop: InteractableDef };
