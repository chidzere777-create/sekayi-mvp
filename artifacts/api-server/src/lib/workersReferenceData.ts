import { eq } from "drizzle-orm";
import { db, workersCategories, workersLocations } from "@workspace/db";

export const APPROVED_WORKERS_CATEGORIES = [
  { slug: "building-construction", name: "Building & Construction", displayOrder: 1 },
  { slug: "electrical-solar", name: "Electrical & Solar", displayOrder: 2 },
  { slug: "plumbing-water-systems", name: "Plumbing & Water Systems", displayOrder: 3 },
  { slug: "carpentry-furniture", name: "Carpentry & Furniture", displayOrder: 4 },
  { slug: "painting-tiling-finishing", name: "Painting, Tiling & Finishing", displayOrder: 5 },
  { slug: "automotive-mechanical-services", name: "Automotive & Mechanical Services", displayOrder: 6 },
  { slug: "cleaning-domestic-services", name: "Cleaning & Domestic Services", displayOrder: 7 },
  { slug: "gardening-landscaping-outdoor-services", name: "Gardening, Landscaping & Outdoor Services", displayOrder: 8 },
  { slug: "beauty-personal-care", name: "Beauty & Personal Care", displayOrder: 9 },
  { slug: "events-catering-services", name: "Events & Catering Services", displayOrder: 10 },
  { slug: "technology-digital-services", name: "Technology & Digital Services", displayOrder: 11 },
  { slug: "transport-moving-services", name: "Transport & Moving Services", displayOrder: 12 },
] as const;

const HARARE_SUBURBS = [
  { slug: "harare-cbd", name: "Harare CBD" },
  { slug: "avondale", name: "Avondale" },
  { slug: "borrowdale", name: "Borrowdale" },
  { slug: "mount-pleasant", name: "Mount Pleasant" },
  { slug: "eastlea", name: "Eastlea" },
  { slug: "chitungwiza", name: "Chitungwiza" },
  { slug: "norton", name: "Norton" },
  { slug: "ruwa", name: "Ruwa" },
] as const;

let referenceSeedPromise: Promise<void> | null = null;

export function resetWorkersReferenceSeedCache() {
  referenceSeedPromise = null;
}

export async function ensureWorkersReferenceData(): Promise<void> {
  if (referenceSeedPromise) {
    return referenceSeedPromise;
  }

  referenceSeedPromise = (async () => {
    await db
      .insert(workersCategories)
      .values(
        APPROVED_WORKERS_CATEGORIES.map((category) => ({
          slug: category.slug,
          name: category.name,
          displayOrder: category.displayOrder,
          active: true,
        })),
      )
      .onConflictDoNothing({ target: workersCategories.slug });

    await db
      .insert(workersLocations)
      .values({
        slug: "zimbabwe",
        name: "Zimbabwe",
        locationType: "country",
        countryCode: "ZW",
        active: true,
      })
      .onConflictDoNothing({ target: workersLocations.slug });

    const [zimbabwe] = await db
      .select({ id: workersLocations.id })
      .from(workersLocations)
      .where(eq(workersLocations.slug, "zimbabwe"))
      .limit(1);

    if (!zimbabwe) return;

    await db
      .insert(workersLocations)
      .values([
        {
          parentId: zimbabwe.id,
          slug: "harare-province",
          name: "Harare Province",
          locationType: "province",
          countryCode: "ZW",
          active: true,
        },
        {
          parentId: zimbabwe.id,
          slug: "bulawayo-province",
          name: "Bulawayo Province",
          locationType: "province",
          countryCode: "ZW",
          active: true,
        },
      ])
      .onConflictDoNothing({ target: workersLocations.slug });

    const provinces = await db
      .select({ id: workersLocations.id, slug: workersLocations.slug })
      .from(workersLocations)
      .where(eq(workersLocations.parentId, zimbabwe.id));

    const harareProvince = provinces.find((item) => item.slug === "harare-province");
    const bulawayoProvince = provinces.find((item) => item.slug === "bulawayo-province");

    if (harareProvince) {
      await db
        .insert(workersLocations)
        .values({
          parentId: harareProvince.id,
          slug: "harare",
          name: "Harare",
          locationType: "city",
          countryCode: "ZW",
          active: true,
        })
        .onConflictDoNothing({ target: workersLocations.slug });

      const [harareCity] = await db
        .select({ id: workersLocations.id })
        .from(workersLocations)
        .where(eq(workersLocations.slug, "harare"))
        .limit(1);

      if (harareCity) {
        await db
          .insert(workersLocations)
          .values(
            HARARE_SUBURBS.map((suburb) => ({
              parentId: harareCity.id,
              slug: suburb.slug,
              name: suburb.name,
              locationType: "suburb",
              countryCode: "ZW",
              active: true,
            })),
          )
          .onConflictDoNothing({ target: workersLocations.slug });
      }
    }

    if (bulawayoProvince) {
      await db
        .insert(workersLocations)
        .values({
          parentId: bulawayoProvince.id,
          slug: "bulawayo",
          name: "Bulawayo",
          locationType: "city",
          countryCode: "ZW",
          active: true,
        })
        .onConflictDoNothing({ target: workersLocations.slug });
    }
  })().catch((error) => {
    referenceSeedPromise = null;
    throw error;
  });

  return referenceSeedPromise;
}
