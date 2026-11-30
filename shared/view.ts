// Who is sent whom, and the binary frames that carry it (positions, the map's crowd, the packed world). Shared by the
// server (writing) and the client (reading). No outside dependencies.
//
// With a thousand people in the temple, sending everyone everyone's moves (as JSON, ten times a second) would be a
// million updates a second. Instead each person is sent only those near them: within VIEW_R metres, the VIEW_MAX
// nearest, the far ones of those a third as often. The rest of the temple comes as dots for the map, every CROWD_MS.
import type { Transform } from './protocol';

/** Someone comes into view within this many metres, and goes out of it past VIEW_R_OUT (so they don't flicker at the edge). */
export const VIEW_R = 80;
export const VIEW_R_OUT = 92;
/** The most people one person is shown (the nearest; a crowd beyond them shows on the map). */
export const VIEW_MAX = 40;
/** Closer than this, every move is sent (ten a second); farther, every third. */
export const VIEW_NEAR = 35;
/** How often the whole temple's crowd (map dots, and the headcount) is sent. */
export const CROWD_MS = 2000;

/** The first byte of a binary frame: what it holds. BIN_TICK: a tick's text messages and moves in one frame (one write
 * to the socket, not two): u32 the text's length in bytes, the text (UTF-8 JSON, as a text frame holds), then moves as in BIN_SNAP. */
export const BIN_SNAP = 1, BIN_CROWD = 2, BIN_WORLD = 3, BIN_TICK = 4;

// ---- BIN_SNAP: moves. After the type byte, one 13-byte entry per person (little-endian):
// u16 n (the number their 'join' gave them) · i16 x, z (2 cm steps: ±655 m) · i16 y (1 cm: ±327 m) · u16 yaw · u8 anim · u16 flags
export const SNAP_ENTRY = 13;
const XZ = 50, Y = 100, TAU = Math.PI * 2, YAW = 65536 / TAU;
const i16 = (v: number) => Math.max(-32768, Math.min(32767, Math.round(v)));

export function writeSnapEntry(dv: DataView, at: number, n: number, tr: Transform) {
  dv.setUint16(at, n, true);
  dv.setInt16(at + 2, i16(tr[0] * XZ), true);
  dv.setInt16(at + 4, i16(tr[1] * Y), true);
  dv.setInt16(at + 6, i16(tr[2] * XZ), true);
  dv.setUint16(at + 8, Math.round((((tr[3] % TAU) + TAU) % TAU) * YAW) & 0xffff, true);
  dv.setUint8(at + 10, tr[4] & 0xff);
  dv.setUint16(at + 11, tr[5] & 0xffff, true);
}

/** The moves in a BIN_SNAP frame (or a BIN_TICK's, `from` its first). */
export function readSnap(buf: ArrayBuffer, each: (n: number, tr: Transform) => void, from = 1) {
  const dv = new DataView(buf);
  for (let at = from; at + SNAP_ENTRY <= dv.byteLength; at += SNAP_ENTRY) {
    let yaw = dv.getUint16(at + 8, true) / YAW;
    if (yaw > Math.PI) yaw -= TAU;
    each(dv.getUint16(at, true), [dv.getInt16(at + 2, true) / XZ, dv.getInt16(at + 4, true) / Y, dv.getInt16(at + 6, true) / XZ, yaw, dv.getUint8(at + 10), dv.getUint16(at + 11, true)]);
  }
}

// ---- BIN_CROWD: the map. After the type byte: u16 how many are in the temple, then one u8 x, u8 z per occupied cell
// of a CROWD_CELLS² grid over the CROWD_SPAN-metre square round the origin (several people in a cell: one dot).
export const CROWD_SPAN = 1100, CROWD_CELLS = 256;
const CELL = CROWD_SPAN / CROWD_CELLS;
/** The cell a point is in (x·256 + z), or −1 off the grid. */
export function crowdCell(x: number, z: number) {
  const i = Math.floor((x + CROWD_SPAN / 2) / CELL), j = Math.floor((z + CROWD_SPAN / 2) / CELL);
  return i < 0 || j < 0 || i >= CROWD_CELLS || j >= CROWD_CELLS ? -1 : i * CROWD_CELLS + j;
}
export function writeCrowd(present: number, cells: Iterable<number>, count: number): ArrayBuffer {
  const buf = new ArrayBuffer(3 + count * 2), u8 = new Uint8Array(buf);
  u8[0] = BIN_CROWD;
  new DataView(buf).setUint16(1, Math.min(65535, present), true);
  let at = 3;
  for (const c of cells) (u8[at++] = c >> 8), (u8[at++] = c & 0xff);
  return buf;
}
/** The headcount, and each dot's middle as world [x, z, x, z, …]. */
export function readCrowd(buf: ArrayBuffer): { present: number; dots: Float32Array } {
  const u8 = new Uint8Array(buf), n = Math.max(0, (u8.length - 3) >> 1), dots = new Float32Array(n * 2);
  for (let k = 0; k < n; k++) {
    dots[k * 2] = (u8[3 + k * 2] + 0.5) * CELL - CROWD_SPAN / 2;
    dots[k * 2 + 1] = (u8[4 + k * 2] + 0.5) * CELL - CROWD_SPAN / 2;
  }
  return { present: new DataView(buf).getUint16(1, true), dots };
}

// ---- BIN_WORLD: the welcome's big, slow part (every wish lantern, every offering on the tables) as gzipped JSON,
// packed once and shared by everyone joining (for clients that said `gz` in their hello). After the type byte: the gzip.
