/**
 * The live rooms: an online meeting (Zoom) that those sitting in a hall can join from their cushion, and the hall each
 * belongs to. Whether one is open, and its link, the server keeps (server/src/index.ts: liveRooms).
 */
export const LIVE_ROOMS = {
  /** 寶光明殿 (摩利支天 its patron, on the left of the altar). */
  marici: { hall: 'baosheng' },
} as const;
export type LiveRoomId = keyof typeof LIVE_ROOMS;
export const isLiveRoom = (id: string): id is LiveRoomId => Object.prototype.hasOwnProperty.call(LIVE_ROOMS, id);
/** The room joined from a hall's cushions, if it has one. */
export const roomOfHall = (hall: string | undefined): LiveRoomId | null => (Object.keys(LIVE_ROOMS) as LiveRoomId[]).find((id) => LIVE_ROOMS[id].hall === hall) ?? null;
