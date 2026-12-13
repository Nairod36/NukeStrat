/** Générateur pseudo-aléatoire déterministe (mulberry32) — partagé par la simulation multijoueur en lockstep. */
export class RNG {
  private s: number;
  constructor(seed: number) {
    this.s = seed >>> 0 || 1;
  }
  /** Lire l’état pour le contrôle réseau sans avancer la séquence. */
  get state(): number {
    return this.s;
  }
  next(): number {
    this.s = (this.s + 0x6d2b79f5) | 0;
    let t = Math.imul(this.s ^ (this.s >>> 15), 1 | this.s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  int(n: number): number {
    return Math.floor(this.next() * n);
  }
  range(a: number, b: number): number {
    return a + this.next() * (b - a);
  }
  pick<T>(arr: readonly T[]): T {
    return arr[this.int(arr.length)];
  }
  shuffle<T>(arr: T[]): T[] {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = this.int(i + 1);
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }
}

/** Tas binaire min ordonné par priorité croissante. */
export class MinHeap<T> {
  private pri: number[] = [];
  private val: T[] = [];
  get size(): number {
    return this.val.length;
  }
  push(p: number, v: T): void {
    const pri = this.pri;
    const val = this.val;
    let i = val.length;
    pri.push(p);
    val.push(v);
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (pri[parent] <= p) break;
      pri[i] = pri[parent];
      val[i] = val[parent];
      i = parent;
    }
    pri[i] = p;
    val[i] = v;
  }
  peek(): T | undefined {
    return this.val[0];
  }
  pop(): T | undefined {
    const pri = this.pri;
    const val = this.val;
    const n = val.length;
    if (n === 0) return undefined;
    const top = val[0];
    const lp = pri.pop()!;
    const lv = val.pop()!;
    if (n > 1) {
      const m = n - 1;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        if (l >= m) break;
        const r = l + 1;
        const c = r < m && pri[r] < pri[l] ? r : l;
        if (pri[c] >= lp) break;
        pri[i] = pri[c];
        val[i] = val[c];
        i = c;
      }
      pri[i] = lp;
      val[i] = lv;
    }
    return top;
  }
}
