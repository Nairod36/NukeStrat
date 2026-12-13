import { generateMap } from '../game/map';
import type { MapType } from '../game/constants';
import { surfaceColors } from '../render/palette';

self.onmessage = ({data}: MessageEvent<{width:number; height:number; seed:number; mapType:MapType}>) => {
  const rgba = surfaceColors(generateMap(data.width, data.height, data.seed, data.mapType));
  self.postMessage(rgba, { transfer: [rgba.buffer] });
};
