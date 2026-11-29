import * as THREE from 'three';
import { THEME } from '../config/theme';
import { surface } from './surfaces';

/** The walls' and gables' plaster (`side`: DoubleSide for the gables' thin panels): see surfaces.ts. */
export const plaster = (side: THREE.Side = THREE.FrontSide) => surface('plaster', THEME.wall, { side });
