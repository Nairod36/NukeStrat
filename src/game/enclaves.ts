import type { Game } from './game';

/** Une poche doit être fermée de tous côtés. Une côte, même lacustre, peut
 * recevoir des renforts. Un couloir d'une seule case ou un allié suffit aussi. */
export class Enclaves {
  readonly owner: Uint8Array;
  private seen: Uint8Array;
  private queue: Int32Array;
  private bordersChanged = true;
  private diplomacy = -1;

  constructor(n: number) {
    this.owner = new Uint8Array(n);
    this.seen = new Uint8Array(n);
    this.queue = new Int32Array(n);
  }

  changed(tile: number) {
    this.bordersChanged = true;
    this.owner[tile] = 0;
  }

  refresh(g: Game) {
    if (!this.bordersChanged && this.diplomacy === g.diploVersion) return;
    this.bordersChanged = false;
    this.diplomacy = g.diploVersion;
    const { owner, w, N } = g;
    const { seen, queue } = this;
    seen.fill(0);
    const offsets = [-1, 1, -w, w];
    for (let start = 0; start < N; start++) {
      const pid = owner[start];
      if (!pid || seen[start]) continue;
      let end = 1, closed = true;
      queue[0] = start;
      seen[start] = 1;
      for (let head = 0; head < end; head++) {
        const i = queue[head];
        const x = i % w;
        if (!x || x === w - 1 || i < w || i >= N - w) closed = false;
        for (let k = 0; k < 4; k++) {
          if ((k === 0 && !x) || (k === 1 && x === w - 1)) continue;
          const j = i + offsets[k];
          if (owner[j] !== pid) {
            if (closed && (!owner[j] || g.areAllied(pid, owner[j]))) closed = false;
          } else if (!seen[j]) {
            seen[j] = 1;
            queue[end++] = j;
          }
        }
      }
      const mark = closed ? pid : 0;
      for (let k = 0; k < end; k++) {
        const i = queue[k];
        if (this.owner[i] === mark) continue;
        this.owner[i] = mark;
        g.markDirty(i);
      }
    }
  }
}
