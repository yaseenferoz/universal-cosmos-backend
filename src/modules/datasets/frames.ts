import type { IcrsPosition } from './types.js';

/**
 * Display axes used by the Universal Cosmos frontend: J2000 ecliptic coordinates permuted to
 * (+X equinox, +Y ecliptic north, −Z ecliptic east). A pure rotation of ICRS/J2000 equatorial
 * axes (the ~20 mas ICRS–J2000 frame bias is below the catalogues' precision).
 */
const OBLIQUITY = (23.4392911 * Math.PI) / 180;
const COS = Math.cos(OBLIQUITY), SIN = Math.sin(OBLIQUITY);
const DEG = 180 / Math.PI;

export type Vector3 = [number, number, number];

/** Equatorial unit-or-scaled vector → display axes. */
export function equatorialToDisplay([x, y, z]: Vector3): Vector3 {
  const yEcl = y * COS + z * SIN;
  const zEcl = -y * SIN + z * COS;
  return [x, zEcl, -yEcl];
}

/** Display axes → equatorial (inverse rotation). */
export function displayToEquatorial([x, ye, ze]: Vector3): Vector3 {
  const yEcl = -ze, zEcl = ye;
  return [x, yEcl * COS - zEcl * SIN, yEcl * SIN + zEcl * COS];
}

/** Display-axes position (pc) → ICRS RA/Dec (deg) and distance (pc); null at the origin. */
export function displayToIcrs(position: Vector3): IcrsPosition | null {
  const [x, y, z] = displayToEquatorial(position);
  const distance = Math.hypot(x, y, z);
  if (!(distance > 0)) return null;
  const ra = Math.atan2(y, x) * DEG;
  return { rightAscension: ra < 0 ? ra + 360 : ra, declination: Math.asin(Math.max(-1, Math.min(1, z / distance))) * DEG, distance };
}

export function icrsToDisplay({ rightAscension, declination, distance }: IcrsPosition): Vector3 {
  const ra = rightAscension / DEG, dec = declination / DEG, d = distance ?? 0;
  return equatorialToDisplay([Math.cos(dec) * Math.cos(ra) * d, Math.cos(dec) * Math.sin(ra) * d, Math.sin(dec) * d]);
}

/** Unit direction vectors (disk normals, outline axes) between the two frames. */
export const directionToIcrs = (v: Vector3): Vector3 => displayToEquatorial(v);
export const directionToDisplay = (v: Vector3): Vector3 => equatorialToDisplay(v);
