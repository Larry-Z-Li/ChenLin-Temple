/** Keyboard state + key-press subscriptions. Ignores keys while typing in inputs. */

type Handler = (e: KeyboardEvent) => boolean | void;

export class Input {
  private down = new Set<string>();
  private handlers: Handler[] = [];
  /** Analog movement from the touch joystick: x = right, y = back (−1..1). */
  readonly stick = { x: 0, y: 0 };

  constructor() {
    window.addEventListener('keydown', (e) => {
      if (isTyping(e)) return;
      this.down.add(e.code);
      // Left and right Shift (and odd browsers that omit a proper code): either runs the avatar.
      if (e.key === 'Shift') {
        this.down.add(e.code === 'ShiftRight' || e.location === 2 ? 'ShiftRight' : 'ShiftLeft');
        this.down.add('Shift');
      }
      // Later subscribers (e.g. open panels) get first pick.
      for (let i = this.handlers.length - 1; i >= 0; i--) {
        if (this.handlers[i](e) === true) {
          e.preventDefault();
          break;
        }
      }
      if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault();
    });
    window.addEventListener('keyup', (e) => {
      this.down.delete(e.code);
      if (e.key === 'Shift') {
        this.down.delete(e.code === 'ShiftRight' || e.location === 2 ? 'ShiftRight' : 'ShiftLeft');
        if (!this.down.has('ShiftLeft') && !this.down.has('ShiftRight')) this.down.delete('Shift');
      }
    });
    window.addEventListener('blur', () => this.down.clear());
  }

  /** Any of up to eight key codes held (fixed parameters: no rest-array per call). */
  isDown(a: string, b?: string, c?: string, d?: string, e?: string, f?: string, g?: string, h?: string) {
    const k = this.down;
    return k.has(a) || (b !== undefined && k.has(b)) || (c !== undefined && k.has(c)) || (d !== undefined && k.has(d)) || (e !== undefined && k.has(e)) || (f !== undefined && k.has(f)) || (g !== undefined && k.has(g)) || (h !== undefined && k.has(h));
  }

  /** Return true from the handler to consume the event. */
  onKey(h: Handler) {
    this.handlers.push(h);
    return () => {
      this.handlers = this.handlers.filter((x) => x !== h);
    };
  }
}

function isTyping(e: KeyboardEvent) {
  const el = e.target as HTMLElement | null;
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable);
}
