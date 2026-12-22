import { Router, type IRouter } from "express";
import { and, count, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import {
  CreateLegacyOwnershipClaimBody,
  CreateLegacyOwnershipClaimResponse,
  ListSellersQueryParams,
  ListSellersResponse,
  PublishBulkPhotoProductBody,
  PublishBulkPhotoProductResponse,
} from "@workspace/api-zod";
import { db } from "@workspace/db";
import { products, sellers } from "@workspace/db/schema";
import { BulkPhotoValidationError, validateBulkPhotoDataUrl } from "../lib/bulkPhotoListing";
import { requireBulkPhotoAdmin, requireSameOriginBulkPublish } from "../lib/bulkPhotoAdminAuth";
import { getAuth } from "@clerk/express";
import { buyers } from "@workspace/db/schema";
import { createRecoveryCode, hashOwnerSecret } from "../lib/ownershipAuth";

const router: IRouter = Router();

class BulkListingNotFoundError extends Error {}
class BulkListingBadRequestError extends Error {}

router.use(requireBulkPhotoAdmin);

router.post("/bulk-listings/ownership-claims", requireSameOriginBulkPublish, async (req, res): Promise<void> => {
  try {
    const input = CreateLegacyOwnershipClaimBody.parse(req.body);
    if (!input.identityVerified) {
      res.status(400).json({ error: "Verify the person's identity before issuing a recovery code." });
      return;
    }
    const recoveryCode = createRecoveryCode();
    const table = input.recordType === "buyer" ? buyers : sellers;
    const [claimed] = await db.update(table)
      .set({ recoveryCodeHash: hashOwnerSecret(recoveryCode) })
      .where(and(eq(table.id, input.recordId), isNull(table.ownerCredentialHash)))
      .returning({ id: table.id });
    if (!claimed) {
      res.status(409).json({ error: "This record is not available for a legacy ownership claim." });
      return;
    }
    req.log.info({
      adminId: getAuth(req).userId,
      recordType: input.recordType,
      recordId: input.recordId,
    }, "Issued verified legacy ownership recovery code");
    res.set("Cache-Control", "no-store");
    res.json(CreateLegacyOwnershipClaimResponse.parse({
      recordType: input.recordType,
      recordId: input.recordId,
      recoveryCode,
    }));
  } catch (error) {
    if (error instanceof Error && error.name === "ZodError") {
      const issues = (error as Error & { issues?: { message: string }[] }).issues;
      res.status(400).json({ error: issues?.map((issue) => issue.message).join("; ") || "Invalid ownership claim request." });
      return;
    }
    req.log.error({ err: error }, "Unable to issue verified legacy ownership claim");
    res.status(500).json({ error: "Unable to issue a legacy ownership recovery code." });
  }
});

router.get("/bulk-listings/sellers", async (req, res): Promise<void> => {
  try {
    const { limit, offset } = ListSellersQueryParams.parse(req.query);
    const pageSize = limit ?? 20;
    const start = offset ?? 0;
    const [total] = await db.select({ count: count() }).from(sellers);
    const rows = await db.select().from(sellers)
      .orderBy(desc(sellers.createdAt), desc(sellers.id))
      .limit(pageSize)
      .offset(start);
    const sellerIds = rows.map(({ id }) => id);
    const productRows = sellerIds.length
      ? await db.select({ sellerId: products.sellerId }).from(products)
        .where(inArray(products.sellerId, sellerIds))
      : [];
    const productCounts = new Map<number, number>();
    for (const { sellerId } of productRows) {
      productCounts.set(sellerId, (productCounts.get(sellerId) ?? 0) + 1);
    }
    const response = ListSellersResponse.parse(rows.map((seller) => ({
      id: seller.id,
      name: seller.name,
      location: seller.location,
      product: seller.product,
      productCount: productCounts.get(seller.id) ?? 0,
    })));
    res.set("X-Total-Count", String(total.count));
    res.set("Cache-Control", "no-store");
    res.json(response);
  } catch (error) {
    if (error instanceof Error && error.name === "ZodError") {
      const issues = (error as Error & { issues?: { message: string }[] }).issues;
      res.status(400).json({ error: issues?.map((issue) => issue.message).join("; ") || "Invalid seller-list request." });
      return;
    }
    req.log.error({ err: error }, "Unable to list sellers for bulk photo management");
    res.status(500).json({ error: "Unable to list sellers for bulk photo management." });
  }
});

router.post("/bulk-listings/publish", requireSameOriginBulkPublish, async (req, res): Promise<void> => {
  try {
    const input = PublishBulkPhotoProductBody.parse(req.body);
    const product = input.product;
    if (
      !product.name.trim() ||
      !product.description.trim() ||
      !product.category.trim() ||
      !product.location.trim() ||
      !Number.isFinite(product.price) ||
      product.price <= 0
    ) {
      throw new BulkListingBadRequestError("Complete the product name, description, price, category, and location before publishing.");
    }
    for (const image of input.product.images) validateBulkPhotoDataUrl(image);

    const [seller] = await db.select({ id: sellers.id })
      .from(sellers)
      .where(eq(sellers.id, input.product.sellerId))
      .limit(1);
    if (!seller) throw new BulkListingNotFoundError("Choose an existing seller.");

    const [created] = await db.insert(products).values({
      bulkImportKey: input.bulkImportKey,
      sellerId: product.sellerId,
      name: product.name.trim(),
      details: product.details,
      price: product.price.toFixed(2),
      category: product.category,
      description: product.description,
      location: product.location,
      image: product.images[0] ?? "📦",
      images: product.images,
    }).onConflictDoNothing({
      target: products.bulkImportKey,
      where: sql`${products.bulkImportKey} IS NOT NULL`,
    }).returning({
      id: products.id,
      sellerId: products.sellerId,
      name: products.name,
    });

    if (created) {
      res.set("Cache-Control", "no-store");
      res.status(201).json(PublishBulkPhotoProductResponse.parse({
        productId: created.id,
        sellerId: created.sellerId,
        name: created.name,
        replayed: false,
      }));
      return;
    }

    const [existing] = await db.select({
      id: products.id,
      sellerId: products.sellerId,
      name: products.name,
    }).from(products).where(and(
      eq(products.bulkImportKey, input.bulkImportKey),
      sql`${products.bulkImportKey} IS NOT NULL`,
    )).limit(1);

    if (!existing) throw new Error("The listing retry key conflicted but no saved listing was found.");
    res.set("Cache-Control", "no-store");
    res.status(200).json(PublishBulkPhotoProductResponse.parse({
      productId: existing.id,
      sellerId: existing.sellerId,
      name: existing.name,
      replayed: true,
    }));
  } catch (error) {
    if (error instanceof BulkPhotoValidationError) {
      res.status(400).json({ error: error.message });
      return;
    }
    if (error instanceof BulkListingBadRequestError) {
      res.status(400).json({ error: error.message });
      return;
    }
    if (error instanceof BulkListingNotFoundError) {
      res.status(404).json({ error: error.message });
      return;
    }
    if (error instanceof Error && error.name === "ZodError") {
      const issues = (error as Error & { issues?: { message: string }[] }).issues;
      res.status(400).json({ error: issues?.map((issue) => issue.message).join("; ") || "Please check the listing fields." });
      return;
    }
    req.log.error({ err: error }, "Unable to publish bulk photo listing");
    res.status(500).json({ error: "Unable to publish this product. Retry with the same listing key." });
  }
});

export default router;
