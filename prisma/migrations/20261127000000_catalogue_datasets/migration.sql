-- Star clusters join the object types.
ALTER TYPE "ObjectType" ADD VALUE IF NOT EXISTS 'CLUSTER';

-- Versioned catalogue datasets (records live in CelestialObject with sourceCatalog = 'dataset:<key>').
CREATE TABLE "CatalogueDataset" (
    "key" VARCHAR(50) NOT NULL,
    "title" VARCHAR(255) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "recordCount" INTEGER NOT NULL,
    "meta" JSONB NOT NULL,
    "importedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CatalogueDataset_pkey" PRIMARY KEY ("key")
);
