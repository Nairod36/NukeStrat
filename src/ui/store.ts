import { useRef, useSyncExternalStore } from 'react';

/** Petit store externe : l'état est immuable, `set` le remplace et prévient les abonnés. */
export class Store<S extends object> {
  private state: S;
  private subs = new Set<() => void>();

  constructor(initial: S) {
    this.state = initial;
  }

  get = (): S => this.state;

  subscribe = (fn: () => void): (() => void) => {
    this.subs.add(fn);
    return () => {
      this.subs.delete(fn);
    };
  };

  set(patch: Partial<S>): void {
    this.state = { ...this.state, ...patch };
    for (const fn of [...this.subs]) fn();
  }
}

/**
 * Lit une tranche du store. `useSyncExternalStore` exige un instantané stable : le résultat du sélecteur
 * est mis en cache et réutilisé tant que l'état (ou, à défaut, sa valeur selon `eq`) ne change pas.
 * Le composant ne se re-rend donc que si la tranche choisie change vraiment.
 */
export function useSelector<S extends object, T>(store: Store<S>, select: (s: S) => T, eq: (a: T, b: T) => boolean = Object.is): T {
  const cache = useRef<{ s: S; sel: (s: S) => T; v: T } | null>(null);
  const getSnap = (): T => {
    const s = store.get();
    const c = cache.current;
    if (c && c.s === s && c.sel === select) return c.v;
    const v = select(s);
    if (c && eq(c.v, v)) {
      cache.current = { s, sel: select, v: c.v };
      return c.v;
    }
    cache.current = { s, sel: select, v };
    return v;
  };
  return useSyncExternalStore(store.subscribe, getSnap, getSnap);
}

/** Égalité profonde de données JSON (objets simples, tableaux, primitives). */
export function deepEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a)) {
    if (!Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (!deepEqual(a[i], b[i])) return false;
    return true;
  }
  if (Array.isArray(b)) return false;
  const ka = Object.keys(a);
  if (ka.length !== Object.keys(b).length) return false;
  for (const k of ka) {
    if (!deepEqual((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k])) return false;
  }
  return true;
}

/** Renvoie `prev` si `next` lui est égal : l'identité ne change que si les données changent. */
export function stable<T>(prev: T, next: T): T {
  return deepEqual(prev, next) ? prev : next;
}
