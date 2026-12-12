import { BUILDING_TYPES } from '../game/constants';
import type { BuildingType } from '../game/constants';

/** Une planche rendue dans Blender pour les neuf bâtiments de la galerie et du HUD. */
export function BuildingArt({ type }: { type: BuildingType }) {
  const x = BUILDING_TYPES.indexOf(type) / (BUILDING_TYPES.length - 1);
  return <span aria-hidden="true" className="building-art"
    style={{ backgroundSize: BUILDING_TYPES.length * 100 + '% 100%', backgroundPosition: x * 100 + '% 0' }} />;
}
