/** Real identity records, verified against the official Horizons manual. Measurements are
 * seeded separately below from attributed NASA fact sheets (solarSystemMeasurements).
 */
export const solarSystemIdentities = [
  { name: 'Sun', slug: 'sun', objectType: 'STAR', horizonsId: '10', parentSlug: null },
  { name: 'Mercury', slug: 'mercury', objectType: 'PLANET', horizonsId: '199', parentSlug: 'sun' },
  { name: 'Venus', slug: 'venus', objectType: 'PLANET', horizonsId: '299', parentSlug: 'sun' },
  { name: 'Earth', slug: 'earth', objectType: 'PLANET', horizonsId: '399', parentSlug: 'sun' },
  { name: 'Mars', slug: 'mars', objectType: 'PLANET', horizonsId: '499', parentSlug: 'sun' },
  { name: 'Jupiter', slug: 'jupiter', objectType: 'PLANET', horizonsId: '599', parentSlug: 'sun' },
  { name: 'Saturn', slug: 'saturn', objectType: 'PLANET', horizonsId: '699', parentSlug: 'sun' },
  { name: 'Uranus', slug: 'uranus', objectType: 'PLANET', horizonsId: '799', parentSlug: 'sun' },
  { name: 'Neptune', slug: 'neptune', objectType: 'PLANET', horizonsId: '899', parentSlug: 'sun' },
  { name: 'Moon', slug: 'moon', objectType: 'MOON', horizonsId: '301', parentSlug: 'earth' },
] as const;

export const horizonsIdentitySource = {
  name: 'JPL Horizons',
  provider: 'NASA/JPL Solar System Dynamics',
  sourceUrl: 'https://ssd.jpl.nasa.gov/horizons/manual.html#select',
  license: null,
  attribution: 'NASA/JPL Solar System Dynamics, Horizons System. Planet-center identifiers; identity-only seed.',
  dataVersion: 'Horizons body identifiers, verified 2026-11-02',
} as const;

const PLANETARY_FACT_SHEET = { label: 'NASA/NSSDCA Planetary Fact Sheet', url: 'https://nssdc.gsfc.nasa.gov/planetary/factsheet/' } as const;

/**
 * Published reference measurements (NASA/NSSDCA fact sheets; the Sun's radius is the IAU 2015
 * nominal value). Radius: equatorial (Sun: mean), km. Mass: kg. Gravity: m/s² (giants at the
 * 1-bar level). Rotation: sidereal, hours, negative = retrograde. Semi-major axis: mean
 * distance to the parent, km. Period: sidereal orbital period, days. Values as rounded on the
 * fact sheets; they are reference values, not epoch-specific osculating elements.
 */
export const solarSystemMeasurements = [
  { slug: 'sun', radiusKm: 695_700, massKg: 1.9884e30, gravityMs2: 274, rotationHours: 609.12, axialTiltDeg: 7.25, semiMajorAxisKm: null, periodDays: null, source: { label: 'NASA/NSSDCA Sun Fact Sheet; IAU 2015 nominal solar radius', url: 'https://nssdc.gsfc.nasa.gov/planetary/factsheet/sunfact.html' } },
  { slug: 'mercury', radiusKm: 2_439.5, massKg: 3.3e23, gravityMs2: 3.7, rotationHours: 1407.6, axialTiltDeg: 0.034, semiMajorAxisKm: 57.9e6, periodDays: 88, source: PLANETARY_FACT_SHEET },
  { slug: 'venus', radiusKm: 6_052, massKg: 4.87e24, gravityMs2: 8.9, rotationHours: -5832.5, axialTiltDeg: 177.4, semiMajorAxisKm: 108.2e6, periodDays: 224.7, source: PLANETARY_FACT_SHEET },
  { slug: 'earth', radiusKm: 6_378, massKg: 5.97e24, gravityMs2: 9.8, rotationHours: 23.9, axialTiltDeg: 23.4, semiMajorAxisKm: 149.6e6, periodDays: 365.2, source: PLANETARY_FACT_SHEET },
  { slug: 'moon', radiusKm: 1_737.5, massKg: 7.3e22, gravityMs2: 1.6, rotationHours: 655.7, axialTiltDeg: 6.7, semiMajorAxisKm: 384_000, periodDays: 27.3, source: { label: 'NASA/NSSDCA Moon Fact Sheet', url: 'https://nssdc.gsfc.nasa.gov/planetary/factsheet/moonfact.html' } },
  { slug: 'mars', radiusKm: 3_396, massKg: 6.42e23, gravityMs2: 3.7, rotationHours: 24.6, axialTiltDeg: 25.2, semiMajorAxisKm: 228e6, periodDays: 687, source: PLANETARY_FACT_SHEET },
  { slug: 'jupiter', radiusKm: 71_492, massKg: 1.898e27, gravityMs2: 23.1, rotationHours: 9.9, axialTiltDeg: 3.1, semiMajorAxisKm: 778.5e6, periodDays: 4331, source: PLANETARY_FACT_SHEET },
  { slug: 'saturn', radiusKm: 60_268, massKg: 5.68e26, gravityMs2: 9, rotationHours: 10.7, axialTiltDeg: 26.7, semiMajorAxisKm: 1432e6, periodDays: 10747, source: PLANETARY_FACT_SHEET },
  { slug: 'uranus', radiusKm: 25_559, massKg: 8.68e25, gravityMs2: 8.7, rotationHours: -17.2, axialTiltDeg: 97.8, semiMajorAxisKm: 2867e6, periodDays: 30589, source: PLANETARY_FACT_SHEET },
  { slug: 'neptune', radiusKm: 24_764, massKg: 1.02e26, gravityMs2: 11, rotationHours: 16.1, axialTiltDeg: 28.3, semiMajorAxisKm: 4515e6, periodDays: 59800, source: PLANETARY_FACT_SHEET },
] as const;
