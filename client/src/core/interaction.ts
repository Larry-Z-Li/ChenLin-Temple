/** Proximity-based interactables: the nearest one in range shows its prompt (E, or its own key). */

export interface Interactable {
  id: string;
  x: number;
  z: number;
  radius: number;
  /** Prompt text, or null when unavailable right now. `busy` = show greyed-out text; `label` = name only (no E). */
  prompt: () => { text: string; busy?: boolean; mash?: boolean; label?: boolean; gold?: boolean } | null; // (`gold`: shown yellow)
  onInteract: () => void;
  /** Its own key (shown on the prompt), when it isn't E. */
  key?: string;
}

export class InteractionSystem {
  private items: Interactable[] = [];
  current: Interactable | null = null;
  enabled = true;

  add(item: Interactable) {
    this.items.push(item);
  }

  /** Nearest item in range that currently has something to offer (null prompts are skipped). */
  update(x: number, z: number) {
    this.current = null;
    if (!this.enabled) return null;
    // The nearest that does something; a name only (a thangka's title) when nothing that does is in reach: standing at an
    // offering table or a cushion by a wall, its E isn't taken by the painting behind.
    let best = Infinity, label: Interactable | null = null, labelAt = Infinity;
    for (const it of this.items) {
      const d = (it.x - x) ** 2 + (it.z - z) ** 2; // (squared: no root for every item, every frame)
      if (d >= it.radius * it.radius || (d >= best && d >= labelAt)) continue;
      const p = it.prompt();
      if (!p) continue;
      if (p.label) {
        if (d < labelAt) (labelAt = d), (label = it);
      } else if (d < best) (best = d), (this.current = it);
    }
    this.current ??= label;
    return this.current;
  }

  /** Use the one at hand, if `key` is its key (no key: a tap on the prompt, whatever its key). */
  trigger(key?: string) {
    const p = this.current?.prompt();
    if (!this.current || !p || p.busy || p.label || (key && (this.current.key ?? 'E') !== key)) return false;
    this.current.onInteract();
    return true;
  }
}
