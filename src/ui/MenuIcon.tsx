const paths = {
  expand: 'M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6',
  shrink: 'M9 3v6H3m12-6v6h6m0 6h-6v6m-6 0v-6H3',
  forward: 'M5 5l7 7-7 7M13 5l7 7-7 7',
  back: 'M20 12H4m7-7-7 7 7 7',
  pencil: 'M4 16 16 4l4 4L8 20l-5 1ZM13 7l4 4',
  city: 'M2 21h20M3 21V10h6m0 11V5l7-3v19m0-10h5v10M12 9h1m-1 4h1m-1 4h1M6 14v1m0 2v1',
  play: 'M4 6c1-2 4-2 6-1h4c2-1 5-1 6 1 1 2 4 12 1 13-2 1-4-3-6-4H9c-2 1-4 5-6 4-3-1 0-11 1-13ZM6 10h5M8.5 7.5v5M15 11h.1M18 8.5h.1',
  book: 'M12 6Q7 3 2 5v15q5-2 10 1 5-3 10-1V5q-5-2-10 1v15',
  box: 'M12 2 2 7.5v10L12 23l10-5.5v-10ZM2 7.5 12 13l10-5.5M12 13v10M7 5l10 5.5',
  plus: 'M4 12h16M12 4v16',
  user: 'M16 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM4 21v-2a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v2',
  users: 'M13 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM2 21v-2a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v2M17 5a4 4 0 0 1 0 7m2 3q3 1 3 6',
  pin: 'M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 0 1 16 0ZM15 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  bell: 'M4 18h16l-2-4V9a6 6 0 0 0-12 0v5zM10 21h4M12 2v1',
  silent: 'M3 3l18 18M9 4a6 6 0 0 1 9 5v5M6 8v6l-2 4h14M10 21h4',
  radio: 'M5 5a10 10 0 0 0 0 14M19 5a10 10 0 0 1 0 14M8 8a6 6 0 0 0 0 8M16 8a6 6 0 0 1 0 8M14 12a2 2 0 1 1-4 0 2 2 0 0 1 4 0',
  refresh: 'M20 5v6h-6M20 11a8.3 8.3 0 1 0-1.4 6',
  arrow: 'M4 12h16m-7-7 7 7-7 7',
  flag: 'M5 22V4c6-5 9 4 16-1v11c-7 5-10-4-16 1',
  key: 'M13 15a7 7 0 1 0-4-4l-7 7v4h5v-3h3v-2ZM17 7h.1',
  close: 'M5 5l14 14M5 19 19 5',
  copy: 'M9 9h12v12H9zM5 15H3V3h12v2',
  check: 'm4 12 5 5L20 6',
  link: 'M10 13a5 5 0 0 0 7 0l4-4a5 5 0 0 0-7-7l-2 2m2 7a5 5 0 0 0-7 0l-4 4a5 5 0 0 0 7 7l2-2',
  lock: 'M5 10h14v11H5zM8 10V7a4 4 0 1 1 8 0v3M12 15v2',
  globe: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0ZM2 12h20M12 2q-9 10 0 20 9-10 0-20Z',
  down: 'm6 9 6 6 6-6',
  exit: 'M10 4H4v16h6M10 12h12m-5-5 5 5-5 5',
  block: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0ZM5 5l14 14',
  bag: 'M5 8h14l-1 13H6ZM9 8V6a3 3 0 0 1 6 0v2',
};

export function Icon({ name, size = 19 }: { name: keyof typeof paths; size?: number }) {
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none"
    stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round">
    <path d={paths[name]} />
  </svg>;
}
