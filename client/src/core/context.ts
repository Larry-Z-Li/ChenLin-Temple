import type * as THREE from 'three';
import type { CollisionWorld } from './collisions';
import type { Ground } from './ground';
import type { InteractionSystem } from './interaction';

/** Anywhere a person can sit: hall cushions (kneel) and garden benches. Occupancy is server-authoritative. */
export interface Seat {
  id: string;
  kind: 'cushion' | 'bench';
  hallId?: string;
  x: number;
  y: number;
  z: number;
  /** Player yaw when seated (cushions face the altar = north). */
  yaw: number;
  /** Offset to step to when getting up. */
  exit: [number, number];
  occupiedBy: string | null;
}

/** Hooks a future offering system can use (incense, fruit). */
export interface OfferingTable {
  hallId: string;
  x: number;
  y: number;
  z: number;
  length: number;
  /** Where fruit goes: a plate's middle at its surface, and (stands' tiers) the plate's own pattern, else a heap (offerings.ts PILE). */
  slots: { x: number; y: number; z: number; pile?: number[][] }[];
  /** The 8 vase mouths, left to right (flowers go in them). */
  vases?: { x: number; y: number; z: number }[];
  /** The seven water chalices behind the incense bowl (供水), left to right: where each one's foot stands. */
  chalices?: { x: number; y: number; z: number }[];
  /** The places for bottles of perfume (香水) on the table's two trays, in the order they're filled. */
  perfume?: { x: number; y: number; z: number }[];
  /** Where visitors stand to offer incense (default: in front of the table). */
  stand?: { x: number; z: number };
  /** Where offered sticks are planted (default: the bowl on the table). */
  bowl?: { x: number; y: number; z: number; r: number };
  /** Smoke rises from the bowl even without offerings (the big courtyard burner). */
  ambientSmoke?: boolean;
  /** Yaw of the hall it stands in (visitors stand on its front side); 0 = facing south. */
  facing?: number;
}

/** Things anyone can strike (or pet): the hall instruments and the cat. The sound is shared. */
export interface Instrument {
  id: string;
  kind: 'bowl' | 'woodfish' | 'drum' | 'bell' | 'greatBell' | 'cat';
  x: number;
  z: number;
  /** Visual reaction when struck or petted (sway, ripple, a sleepy cat stirring…); false: not now (no sound either). */
  onStrike: () => void | boolean;
}

/** Shared registries filled while building the world. */
export interface WorldContext {
  scene: THREE.Scene;
  collisions: CollisionWorld;
  ground: Ground;
  interactions: InteractionSystem;
  /** Meshes the third-person camera must not pass through. */
  cameraBlockers: THREE.Object3D[];
  seats: Map<string, Seat>;
  offeringTables: OfferingTable[];
  instruments: Instrument[];
  updaters: ((dt: number, time: number) => void)[];
  /** Small decorative meshes (grass, flowers) hidden on the low graphics setting. */
  detailMeshes: THREE.Object3D[];
}
