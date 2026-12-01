import { bell, drum, purr, templeBell, woodFish } from '../audio/sfx';
import type { Instrument, WorldContext } from '../core/context';
import { t, type I18nKey } from '../i18n';
import { BELL_HIT_S } from './bodhiBell';
import type { NetClient } from '../net/netClient';
import type { LocalPlayer } from '../player/localPlayer';

const PROMPT: Record<Instrument['kind'], I18nKey> = {
  bowl: 'prompt.strikeBowl',
  woodfish: 'prompt.strikeWoodfish',
  drum: 'prompt.beatDrum',
  bell: 'prompt.strikeBell',
  greatBell: 'prompt.strikeBell',
  cat: 'prompt.petCat',
};
/** Only you hear these: your own practice, and the great bell (rung by anyone, as often as they liked, it rang out
 * across the whole meadow for everyone). The drum, the small bell and a purring cat carry to everyone nearby. */
const PRIVATE = new Set<Instrument['kind']>(['bowl', 'woodfish', 'greatBell']);

const RADIUS: Record<Instrument['kind'], number> = { bowl: 1.15, woodfish: 1.15, drum: 1.5, bell: 1.5, greatBell: 3.6, cat: 1.6 };
/** How far each instrument carries (metres until silent). */
const REACH: Record<Instrument['kind'], number> = { bowl: 45, woodfish: 30, drum: 80, bell: 90, greatBell: 160, cat: 15 }; // (the great bell carries across the meadow)

/** Bowl bells, wooden fish, the drum, the bell and the cat: anyone nearby hears them. */
export class Instruments {
  private byId = new Map<string, Instrument>();
  private last = 0;

  constructor(private ctx: WorldContext, private net: NetClient, private player: LocalPlayer) {
    for (const ins of ctx.instruments) this.register(ins);
    net.on('strike', (id, by) => {
      const ins = this.byId.get(id);
      if (ins && by !== net.id && !PRIVATE.has(ins.kind)) this.sound(ins);
    });
  }

  /** One more, built after the others (the great bell): walk up to it and E. */
  register(ins: Instrument) {
    this.byId.set(ins.id, ins);
    this.ctx.interactions.add({
      id: ins.id, x: ins.x, z: ins.z, radius: RADIUS[ins.kind],
      prompt: () => ({ text: t(PROMPT[ins.kind]) }),
      onInteract: () => this.strike(ins),
    });
  }

  private strike(ins: Instrument) {
    const now = performance.now();
    if (now - this.last < 320) return; // matches the server's rate limit
    this.last = now;
    const p = this.player;
    p.yaw = Math.atan2(-(ins.x - p.pos.x), -(ins.z - p.pos.z)); // face it
    p.gesture('reach', 0.45);
    this.sound(ins);
    if (!PRIVATE.has(ins.kind)) this.net.strike(ins.id);
  }

  private sound(ins: Instrument) {
    if (ins.onStrike() === false) return; // (busy: the great bell mid-swing)
    const d = Math.hypot(ins.x - this.player.pos.x, ins.z - this.player.pos.z);
    const vol = Math.max(0, 1 - d / REACH[ins.kind]) ** 1.6;
    if (vol < 0.02) return;
    switch (ins.kind) {
      case 'bowl': return bell(330, 7, vol);
      case 'bell': return bell(118, 10, vol * 1.3);
      case 'greatBell': return void setTimeout(() => templeBell(vol), BELL_HIT_S * 1000); // (it sounds as the log, drawn back first, strikes)
      case 'drum': return drum(vol);
      case 'woodfish': return woodFish(vol);
      case 'cat': return purr(vol);
    }
  }
}
