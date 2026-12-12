import { memo } from 'react';

/** Icône vectorielle (URL fournie par render/icons). */
export const Ico = memo(function Ico({ src, size = 18 }: { src: string; size?: number }) {
  return <img className="ico-img" src={src} width={size} height={size} alt="" draggable={false} />;
});

export const kbd = (...keys: string[]) =>
  keys.map((k, i) => (
    <span key={i}>
      {i > 0 ? ' ' : ''}
      <kbd>{k}</kbd>
    </span>
  ));
