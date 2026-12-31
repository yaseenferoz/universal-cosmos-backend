import 'dotenv/config';
import { createPrismaClient } from '../src/database/client.js';
import { horizonsIdentitySource, solarSystemIdentities, solarSystemMeasurements } from '../src/database/seed-data.js';

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error('DATABASE_URL is required to seed the database');
const prisma = createPrismaClient(databaseUrl);

try {
  await prisma.$transaction(async (tx) => {
    const source = await tx.scientificSource.upsert({
      where: { name: horizonsIdentitySource.name },
      create: horizonsIdentitySource,
      update: horizonsIdentitySource,
    });
    const identifiers = new Map<string, string>();
    for (const item of solarSystemIdentities) {
      const parentObjectId = item.parentSlug ? identifiers.get(item.parentSlug) : null;
      if (item.parentSlug && !parentObjectId) throw new Error('Seed parent must precede its child');
      const record = {
        name: item.name,
        slug: item.slug,
        objectType: item.objectType,
        parentObjectId: parentObjectId ?? null,
        sourceCatalog: 'JPL_HORIZONS',
        sourceCatalogId: item.horizonsId,
        description: `${item.name}: Solar System identity record. Scientific measurements are populated separately from attributed provider data.`,
      };
      const object = await tx.celestialObject.upsert({
        where: { slug: item.slug }, create: record, update: record,
      });
      identifiers.set(item.slug, object.id);
      await tx.objectSourceReference.upsert({
        where: {
          objectId_scientificSourceId_externalIdentifier: {
            objectId: object.id, scientificSourceId: source.id, externalIdentifier: item.horizonsId,
          },
        },
        create: { objectId: object.id, scientificSourceId: source.id, externalIdentifier: item.horizonsId },
        update: { importedAt: new Date() },
      });
    }
    // Attributed reference measurements (fact sheets); replaced on every seed run.
    for (const m of solarSystemMeasurements) {
      const objectId = identifiers.get(m.slug);
      if (!objectId) throw new Error('Measurement for an unseeded object');
      const source = `${m.source.label} (${m.source.url})`;
      const physical = {
        radius: m.radiusKm, radiusUnit: 'km', mass: m.massKg, massUnit: 'kg', source,
        propertiesJson: {
          surfaceGravity: { value: m.gravityMs2, unit: 'm/s2' },
          siderealRotationPeriod: { value: m.rotationHours, unit: 'h', note: 'negative = retrograde' },
          axialTilt: { value: m.axialTiltDeg, unit: 'deg' },
        },
      };
      await tx.physicalProperties.upsert({ where: { objectId }, create: { objectId, ...physical }, update: physical });
      await tx.orbitalElements.deleteMany({ where: { objectId, source } });
      if (m.semiMajorAxisKm !== null && m.periodDays !== null)
        await tx.orbitalElements.create({ data: {
          objectId, semiMajorAxis: m.semiMajorAxisKm, semiMajorAxisUnit: 'km', orbitalPeriod: m.periodDays, orbitalPeriodUnit: 'day',
          referenceFrame: 'Mean orbit about the parent body (reference value)', source,
        } });
    }
  });
  process.stdout.write('Seeded 10 attributed Solar System records with NASA fact-sheet reference measurements.\n');
} catch {
  process.stderr.write('Database seed failed. Check the connection and applied migrations.\n');
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
