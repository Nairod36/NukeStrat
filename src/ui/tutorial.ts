import type { ResSlice } from './state';

export function lesson(placing: boolean, gained: number, sites: ResSlice['strategy']['sites'], visited: boolean) {
  if (placing) return 1;
  if (gained < 10) return 2;
  const cities = sites.filter(s => s.type === 'city');
  if (!cities.length) return 3;
  if (!cities.some(c => c.level > 1)) return 4;
  return visited ? 6 : 5;
}
