import { Router, type IRouter } from "express";
import { and, count, countDistinct, desc, eq, ilike, inArray, or, sql } from "drizzle-orm";
import {
  AddCartItemBody,
  AddCartItemParams,
  CreateBuyerBody,
  CreateBuyerResponse,
  CreateCartParams,
  CreateOrderBody,
  CreateOrderParams,
  CreateOrderResponse,
  CreateProductBody,
  CreateSellerBody,
  CreateSellerResponse,
  DeleteBuyerParams,
  DeleteProductParams,
  DeleteSellerParams,
  GetBuyerParams,
  GetCartParams,
  GetOrderParams,
  GetProductParams,
  GetSellerOrderCountParams,
  GetSellerParams,
  ListBuyerOrdersParams,
  ListSellersQueryParams,
  ListSellersResponse,
  ListProductsQueryParams,
  ListSellerOrdersParams,
  RemoveCartItemParams,
  UpdateCartItemBody,
  UpdateCartItemParams,
  UpdateOrderStatusBody,
  UpdateOrderStatusParams,
  UpdateProductBody,
  UpdateProductParams,
  UpdateBuyerBody,
  UpdateBuyerParams,
  UpdateSellerBody,
  UpdateSellerParams,
  RecoverBuyerBody,
  RecoverBuyerResponse,
  RecoverSellerBody,
  RecoverSellerResponse,
  IssueBuyerRecoveryCodeResponse,
  IssueSellerRecoveryCodeResponse,
} from "@workspace/api-zod";
import { db } from "@workspace/db";
import {
  buyers,
  cartItems,
  carts,
  orderItems,
  orders,
  products,
  sellers,
} from "@workspace/db/schema";
import {
  clearOwnerCookie,
  createOwnerSecrets,
  hashOwnerSecret,
  issueOwnerRecoveryCode,
  recoverOwner,
  requireBuyerOwner,
  requireBuyerRouteOwner,
  requireOrderBuyerOwner,
  requireProductSellerOwner,
  requireSameOriginApiMutation,
  requireSellerOwner,
  requireSellerRouteOwner,
  setOwnerCookie,
} from "../lib/ownershipAuth";
import { requireBulkPhotoAdmin } from "../lib/bulkPhotoAdminAuth";

const router: IRouter = Router();
router.use(requireSameOriginApiMutation);

const ORDER_STATUSES = [
  "pending",
  "confirmed",
  "preparing",
  "out_for_delivery",
  "delivered",
  "cancelled",
] as const;

class NotFoundError extends Error {}
class BadRequestError extends Error {}

const notFound = (message: string): never => {
  throw new NotFoundError(message);
};

const parseId = (value: string): number => {
  const id = Number(value);
  if (!Number.isInteger(id) || id < 1) {
    throw new Error("ID must be a positive integer");
  }
  return id;
};

const numberValue = (value: string | number): number => Number(value);

const sendError = (req: any, res: any, error: unknown, message: string) => {
  if (error instanceof Error && error.name === "ZodError") {
    const issues = (error as Error & { issues?: { message: string }[] }).issues;
    res.status(400).json({ error: issues?.map((issue) => issue.message).join("; ") || "Please check the request fields." });
    return;
  }
  if (error instanceof NotFoundError) {
    res.status(404).json({ error: error.message });
    return;
  }
  if (error instanceof BadRequestError) {
    res.status(400).json({ error: error.message });
    return;
  }

  req.log.error({ err: error }, message);
  res.status(500).json({ error: message });
};

const sellerCount = async (sellerId: number) => {
  const [result] = await db
    .select({ count: countDistinct(orderItems.orderId) })
    .from(orderItems)
    .where(eq(orderItems.sellerId, sellerId));
  return Number(result?.count ?? 0);
};

const serializeSeller = async (seller: typeof sellers.$inferSelect) => ({
  id: seller.id,
  name: seller.name,
  whatsapp: seller.whatsapp,
  location: seller.location,
  product: seller.product,
  createdAt: seller.createdAt,
  updatedAt: seller.updatedAt,
  orderCount: await sellerCount(seller.id),
});

const serializeBuyer = (buyer: typeof buyers.$inferSelect) => ({
  id: buyer.id,
  name: buyer.name,
  whatsapp: buyer.whatsapp,
  location: buyer.location,
  createdAt: buyer.createdAt,
});

router.get("/sellers", async (req, res) => {
  try {
    const { limit, offset } = ListSellersQueryParams.parse(req.query);
    const pageSize = limit ?? 20;
    const start = offset ?? 0;
    const [total] = await db.select({ count: count() }).from(sellers);
    const rows = await db
      .select({
        id: sellers.id,
        name: sellers.name,
        location: sellers.location,
        product: sellers.product,
      })
      .from(sellers)
      .orderBy(desc(sellers.createdAt), desc(sellers.id))
      .limit(pageSize)
      .offset(start);
    const sellerIds = rows.map(({ id }) => id);
    const productRows = sellerIds.length
      ? await db
        .select({ sellerId: products.sellerId })
        .from(products)
        .where(inArray(products.sellerId, sellerIds))
      : [];
    const productCounts = new Map<number, number>();
    for (const { sellerId } of productRows) {
      productCounts.set(sellerId, (productCounts.get(sellerId) ?? 0) + 1);
    }
    const shops = rows.map((seller) => ({
      id: seller.id,
      name: seller.name,
      location: seller.location,
      product: seller.product,
      productCount: productCounts.get(seller.id) ?? 0,
    }));
    res.set("X-Total-Count", String(total.count));
    res.set("Cache-Control", "no-store");
    res.json(ListSellersResponse.parse(shops));
  } catch (error) {
    sendError(req, res, error, "Unable to list storefronts");
  }
});

type PublicProductSeller = Pick<
  typeof sellers.$inferSelect,
  "id" | "name" | "whatsapp" | "location"
>;

const publicProductSellerSelection = {
  id: sellers.id,
  name: sellers.name,
  whatsapp: sellers.whatsapp,
  location: sellers.location,
};

const serializeProduct = ({
  product,
  seller,
}: {
  product: Omit<typeof products.$inferSelect, "bulkImportKey">;
  seller: PublicProductSeller;
}) => ({
  id: product.id,
  name: product.name,
  details: product.details,
  price: numberValue(product.price),
  category: product.category,
  description: product.description,
  location: product.location,
  image: product.image,
  images: product.images ?? [],
  sellerId: product.sellerId,
  seller: {
    id: seller.id,
    name: seller.name,
    whatsapp: seller.whatsapp,
    location: seller.location,
  },
  createdAt: product.createdAt,
  updatedAt: product.updatedAt,
});

const getProductDetails = async (productId: number) => {
  const [row] = await db
    .select({ product: products, seller: publicProductSellerSelection })
    .from(products)
    .innerJoin(sellers, eq(products.sellerId, sellers.id))
    .where(eq(products.id, productId))
    .limit(1);
  return row ? serializeProduct(row) : notFound("Product not found");
};

const getOpenCart = async (buyerId: number, create = false) => {
  const [buyer] = await db
    .select()
    .from(buyers)
    .where(eq(buyers.id, buyerId))
    .limit(1);
  if (!buyer) notFound("Buyer not found");

  let [cart] = await db
    .select()
    .from(carts)
    .where(and(eq(carts.buyerId, buyerId), eq(carts.status, "open")))
    .limit(1);

  if (!cart && create) {
    [cart] = await db
      .insert(carts)
      .values({ buyerId, status: "open" })
      .returning();
  }

  return cart ?? notFound("Cart not found");
};

const serializeCart = async (cart: typeof carts.$inferSelect) => {
  const rows = await db
    .select({ item: cartItems, product: products, seller: publicProductSellerSelection })
    .from(cartItems)
    .innerJoin(products, eq(cartItems.productId, products.id))
    .innerJoin(sellers, eq(products.sellerId, sellers.id))
    .where(eq(cartItems.cartId, cart.id));

  const items = rows.map(({ item, product, seller }) => {
    const price = numberValue(product.price);
    return {
      id: item.id,
      productId: item.productId,
      quantity: item.quantity,
      product: serializeProduct({ product, seller }),
      subtotal: price * item.quantity,
    };
  });

  return {
    id: cart.id,
    buyerId: cart.buyerId,
    status: cart.status as "open" | "checked_out",
    items,
    total: items.reduce((total, item) => total + item.subtotal, 0),
    createdAt: cart.createdAt,
    updatedAt: cart.updatedAt,
  };
};

const serializeOrder = async (
  order: typeof orders.$inferSelect,
  database: Pick<typeof db, "select"> = db,
) => {
  const rows = await database
    .select({ item: orderItems, product: products, seller: publicProductSellerSelection })
    .from(orderItems)
    .innerJoin(products, eq(orderItems.productId, products.id))
    .innerJoin(sellers, eq(orderItems.sellerId, sellers.id))
    .where(eq(orderItems.orderId, order.id));

  return {
    id: order.id,
    buyerId: order.buyerId,
    status: order.status as (typeof ORDER_STATUSES)[number],
    total: numberValue(order.total),
    deliveryLocation: order.deliveryLocation,
    items: rows.map(({ item, product, seller }) => {
      const unitPrice = numberValue(item.unitPrice);
      return {
        id: item.id,
        productId: item.productId,
        sellerId: item.sellerId,
        quantity: item.quantity,
        unitPrice,
        subtotal: unitPrice * item.quantity,
        productName: product.name,
        sellerName: seller.name,
        sellerWhatsapp: seller.whatsapp,
      };
    }),
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
  };
};

router.post("/sellers", async (req, res) => {
  try {
    const input = CreateSellerBody.parse(req.body);
    const secrets = createOwnerSecrets();
    const [seller] = await db.insert(sellers).values({
      ...input,
      product: input.product ?? "",
      ownerCredentialHash: hashOwnerSecret(secrets.credential),
      recoveryCodeHash: hashOwnerSecret(secrets.recoveryCode),
    }).returning();
    setOwnerCookie(req, res, "seller", secrets.credential);
    res.set("Cache-Control", "no-store");
    res.status(201).json(CreateSellerResponse.parse({
      seller: await serializeSeller(seller),
      recoveryCode: secrets.recoveryCode,
    }));
  } catch (error) {
    sendError(req, res, error, "Unable to create seller");
  }
});

router.post("/sellers/recover", async (req, res): Promise<void> => {
  try {
    const { recoveryCode } = RecoverSellerBody.parse(req.body);
    const result = await recoverOwner("seller", recoveryCode);
    if (!result) {
      res.status(401).json({ error: "The recovery code is invalid or has already been used." });
      return;
    }
    setOwnerCookie(req, res, "seller", result.credential);
    res.set("Cache-Control", "no-store");
    res.json(RecoverSellerResponse.parse({
      seller: await serializeSeller(result.owner as typeof sellers.$inferSelect),
      recoveryCode: result.recoveryCode,
    }));
  } catch (error) {
    sendError(req, res, error, "Unable to recover seller account");
  }
});

router.get("/sellers/me", requireSellerOwner, async (_req, res): Promise<void> => {
  try {
    const [seller] = await db.select().from(sellers)
      .where(eq(sellers.id, res.locals.sellerId)).limit(1);
    if (!seller) notFound("Seller not found");
    res.set("Cache-Control", "no-store");
    res.json(await serializeSeller(seller));
  } catch (error) {
    sendError(_req, res, error, "Unable to retrieve seller account");
  }
});

router.post("/sellers/me/recovery-code", requireSellerOwner, async (req, res): Promise<void> => {
  try {
    const recoveryCode = await issueOwnerRecoveryCode("seller", res.locals.sellerId);
    if (!recoveryCode) {
      res.status(401).json({ error: "Seller ownership could not be verified." });
      return;
    }
    res.set("Cache-Control", "no-store").json(IssueSellerRecoveryCodeResponse.parse({ recoveryCode }));
  } catch (error) {
    sendError(req, res, error, "Unable to create seller recovery code");
  }
});

router.get("/sellers/:sellerId/shop", async (req, res) => {
  try {
    const { sellerId } = GetSellerParams.parse(req.params);
    const [seller] = await db
      .select({
        id: sellers.id,
        name: sellers.name,
        location: sellers.location,
        product: sellers.product,
        whatsapp: sellers.whatsapp,
      })
      .from(sellers)
      .where(eq(sellers.id, sellerId))
      .limit(1);
    if (!seller) notFound("Seller not found");
    const [productCountRow] = await db
      .select({ count: count() })
      .from(products)
      .where(eq(products.sellerId, sellerId));
    res.json({
      ...seller,
      productCount: Number(productCountRow?.count ?? 0),
    });
  } catch (error) {
    sendError(req, res, error, "Unable to retrieve seller shop");
  }
});

router.get("/sellers/:sellerId", requireSellerRouteOwner, async (req, res) => {
  try {
    const { sellerId } = GetSellerParams.parse(req.params);
    const [seller] = await db
      .select()
      .from(sellers)
      .where(eq(sellers.id, sellerId))
      .limit(1);
    if (!seller) notFound("Seller not found");
    res.json(await serializeSeller(seller));
  } catch (error) {
    sendError(req, res, error, "Unable to retrieve seller");
  }
});

router.patch("/sellers/:sellerId", requireSellerRouteOwner, async (req, res) => {
  try {
    const { sellerId } = UpdateSellerParams.parse(req.params);
    const input = UpdateSellerBody.parse(req.body);
    const [seller] = await db
      .update(sellers)
      .set({ ...input, updatedAt: new Date() })
      .where(eq(sellers.id, sellerId))
      .returning();
    if (!seller) notFound("Seller not found");
    res.json(await serializeSeller(seller));
  } catch (error) {
    sendError(req, res, error, "Unable to update seller");
  }
});

router.delete("/sellers/:sellerId", requireSellerRouteOwner, async (req, res): Promise<void> => {
  try {
    const { sellerId } = DeleteSellerParams.parse(req.params);

    await db.transaction(async (tx) => {
      const [seller] = await tx
        .select({ id: sellers.id })
        .from(sellers)
        .where(eq(sellers.id, sellerId))
        .limit(1);
      if (!seller) notFound("Seller not found");

      const sellerProducts = await tx
        .select({ id: products.id })
        .from(products)
        .where(eq(products.sellerId, sellerId));
      const productIds = sellerProducts.map(({ id }) => id);
      if (productIds.length > 0) {
        await tx
          .delete(cartItems)
          .where(inArray(cartItems.productId, productIds));
      }

      const affectedOrders = await tx
        .select({ orderId: orderItems.orderId })
        .from(orderItems)
        .where(eq(orderItems.sellerId, sellerId));
      const orderIds = [...new Set(affectedOrders.map(({ orderId }) => orderId))];

      await tx.delete(orderItems).where(eq(orderItems.sellerId, sellerId));

      for (const orderId of orderIds) {
        const remainingItems = await tx
          .select({
            unitPrice: orderItems.unitPrice,
            quantity: orderItems.quantity,
          })
          .from(orderItems)
          .where(eq(orderItems.orderId, orderId));
        const total = remainingItems.reduce(
          (sum, item) => sum + numberValue(item.unitPrice) * item.quantity,
          0,
        );
        await tx
          .update(orders)
          .set({
            total: total.toFixed(2),
            ...(remainingItems.length === 0 ? { status: "cancelled" } : {}),
            updatedAt: new Date(),
          })
          .where(eq(orders.id, orderId));
      }

      await tx.delete(products).where(eq(products.sellerId, sellerId));
      await tx.delete(sellers).where(eq(sellers.id, sellerId));
    });

    clearOwnerCookie(req, res, "seller");
    res.status(204).send();
  } catch (error) {
    sendError(req, res, error, "Unable to delete seller");
  }
});

router.post("/buyers", async (req, res) => {
  try {
    const input = CreateBuyerBody.parse(req.body);
    const secrets = createOwnerSecrets();
    const [buyer] = await db.insert(buyers).values({
      ...input,
      ownerCredentialHash: hashOwnerSecret(secrets.credential),
      recoveryCodeHash: hashOwnerSecret(secrets.recoveryCode),
    }).returning();
    setOwnerCookie(req, res, "buyer", secrets.credential);
    res.set("Cache-Control", "no-store");
    res.status(201).json(CreateBuyerResponse.parse({
      buyer: serializeBuyer(buyer),
      recoveryCode: secrets.recoveryCode,
    }));
  } catch (error) {
    sendError(req, res, error, "Unable to create buyer");
  }
});

router.post("/buyers/recover", async (req, res): Promise<void> => {
  try {
    const { recoveryCode } = RecoverBuyerBody.parse(req.body);
    const result = await recoverOwner("buyer", recoveryCode);
    if (!result) {
      res.status(401).json({ error: "The recovery code is invalid or has already been used." });
      return;
    }
    setOwnerCookie(req, res, "buyer", result.credential);
    res.set("Cache-Control", "no-store");
    res.json(RecoverBuyerResponse.parse({
      buyer: serializeBuyer(result.owner as typeof buyers.$inferSelect),
      recoveryCode: result.recoveryCode,
    }));
  } catch (error) {
    sendError(req, res, error, "Unable to recover buyer account");
  }
});

router.get("/buyers/me", requireBuyerOwner, async (_req, res): Promise<void> => {
  try {
    const [buyer] = await db.select().from(buyers)
      .where(eq(buyers.id, res.locals.buyerId)).limit(1);
    if (!buyer) notFound("Buyer not found");
    res.set("Cache-Control", "no-store");
    res.json(serializeBuyer(buyer));
  } catch (error) {
    sendError(_req, res, error, "Unable to retrieve buyer account");
  }
});

router.post("/buyers/me/recovery-code", requireBuyerOwner, async (req, res): Promise<void> => {
  try {
    const recoveryCode = await issueOwnerRecoveryCode("buyer", res.locals.buyerId);
    if (!recoveryCode) {
      res.status(401).json({ error: "Buyer ownership could not be verified." });
      return;
    }
    res.set("Cache-Control", "no-store").json(IssueBuyerRecoveryCodeResponse.parse({ recoveryCode }));
  } catch (error) {
    sendError(req, res, error, "Unable to create buyer recovery code");
  }
});

router.get("/buyers/:buyerId", requireBuyerRouteOwner, async (req, res) => {
  try {
    const rawBuyerId = Number(req.params.buyerId);
    if (
      !Number.isSafeInteger(rawBuyerId) ||
      rawBuyerId < 1 ||
      rawBuyerId > 2_147_483_647
    ) {
      res.status(404).json({ error: "Buyer not found" });
      return;
    }
    const { buyerId } = GetBuyerParams.parse(req.params);
    const [buyer] = await db
      .select()
      .from(buyers)
      .where(eq(buyers.id, buyerId))
      .limit(1);
    if (!buyer) notFound("Buyer not found");
    res.set("Cache-Control", "no-store");
    res.json(serializeBuyer(buyer));
  } catch (error) {
    sendError(req, res, error, "Unable to retrieve buyer");
  }
});

router.patch("/buyers/:buyerId", requireBuyerRouteOwner, async (req, res): Promise<void> => {
  try {
    const { buyerId } = UpdateBuyerParams.parse(req.params);
    const input = UpdateBuyerBody.parse(req.body);
    const [buyer] = await db
      .update(buyers)
      .set(input)
      .where(eq(buyers.id, buyerId))
      .returning();
    if (!buyer) notFound("Buyer not found");
    res.set("Cache-Control", "no-store");
    res.json(serializeBuyer(buyer));
  } catch (error) {
    sendError(req, res, error, "Unable to update buyer");
  }
});

router.delete("/buyers/:buyerId", requireBuyerRouteOwner, async (req, res): Promise<void> => {
  try {
    const { buyerId } = DeleteBuyerParams.parse(req.params);
    await db.transaction(async (tx) => {
      const [buyer] = await tx
        .select({ id: buyers.id })
        .from(buyers)
        .where(eq(buyers.id, buyerId))
        .limit(1);
      if (!buyer) notFound("Buyer not found");

      await tx.delete(carts).where(eq(carts.buyerId, buyerId));
      await tx.delete(orders).where(eq(orders.buyerId, buyerId));
      await tx.delete(buyers).where(eq(buyers.id, buyerId));
    });
    clearOwnerCookie(req, res, "buyer");
    res.status(204).send();
  } catch (error) {
    sendError(req, res, error, "Unable to delete buyer");
  }
});

router.get("/products", async (req, res) => {
  try {
    const { search, category, sellerId, limit, offset, popular } = ListProductsQueryParams.parse(req.query);
    const conditions = [];
    if (search) {
      conditions.push(
        or(
          ilike(products.name, `%${search}%`),
          ilike(products.description, `%${search}%`),
          ilike(products.location, `%${search}%`),
          ilike(products.details, `%${search}%`),
          ilike(products.category, `%${search}%`),
          ilike(sellers.name, `%${search}%`),
        ),
      );
    }
    if (category && category !== "All") {
      conditions.push(eq(products.category, category));
    }
    if (sellerId) conditions.push(eq(products.sellerId, sellerId));
    const where = conditions.length ? and(...conditions) : undefined;
    const [total] = await db.select({ count: count() }).from(products)
      .innerJoin(sellers, eq(products.sellerId, sellers.id)).where(where);
    // Step 1: Select only matching product IDs in the requested order/page without touching TOAST image data.
    const idQuery = db
      .select({ id: products.id })
      .from(products)
      .innerJoin(sellers, eq(products.sellerId, sellers.id))
      .where(where)
      .orderBy(...(popular === "true" ? [sql`random()`] : [desc(products.createdAt), desc(products.id)]))
      .$dynamic();
    if (limit !== undefined || popular === "true") idQuery.limit(limit ?? 20);
    if (offset !== undefined) idQuery.offset(offset);
    const selectedIds = (await idQuery).map(({ id }) => id);

    // Step 2: Hydrate only the selected IDs; use a prefix check to avoid detoasting full base64 images.
    const rows = selectedIds.length
      ? await db
          .select({
            product: {
              id: products.id, name: products.name, details: products.details,
              price: products.price, category: products.category, description: products.description,
              location: products.location, sellerId: products.sellerId,
              image: sql<string>`case when left(${products.image}, 11) like 'data:image/%' then '' else ${products.image} end`,
              hasImage: sql<boolean>`left(${products.image}, 11) like 'data:image/%'`,
              createdAt: products.createdAt, updatedAt: products.updatedAt,
            },
            seller: publicProductSellerSelection,
          })
          .from(products)
          .innerJoin(sellers, eq(products.sellerId, sellers.id))
          .where(inArray(products.id, selectedIds))
      : [];

    const rowById = new Map(rows.map((row) => [row.product.id, row]));
    const orderedRows = selectedIds
      .map((id) => rowById.get(id))
      .filter((row): row is NonNullable<typeof row> => row !== undefined);

    res.set("X-Total-Count", String(total.count));
    res.set("Cache-Control", "no-store");
    res.json(orderedRows.map(({ product, seller }) => ({
      ...serializeProduct({ product: { ...product, images: [] }, seller }),
      ...(product.hasImage ? { imageUrl: `/products/${product.id}/image?v=${product.updatedAt.getTime()}` } : {}),
    })));
  } catch (error) {
    sendError(req, res, error, "Unable to list products");
  }
});

router.get("/products/:productId/image", async (req, res) => {
  try {
    const { productId } = GetProductParams.parse(req.params);
    const [row] = await db.select({ image: products.image }).from(products)
      .where(eq(products.id, productId)).limit(1);
    const match = row?.image.match(/^data:(image\/[\w.+-]+);base64,([\s\S]+)$/);
    if (!match) notFound("Product image not found");
    if (!["image/jpeg", "image/png", "image/webp", "image/gif", "image/avif", "image/bmp"].includes(match![1].toLowerCase())) {
      notFound("Unsupported product image format");
    }
    res.set("Cache-Control", "public, max-age=3600");
    res.set("X-Content-Type-Options", "nosniff");
    res.type(match![1]).send(Buffer.from(match![2], "base64"));
  } catch (error) {
    sendError(req, res, error, "Unable to load product image");
  }
});

router.post("/products", requireSellerOwner, async (req, res) => {
  try {
    const input = CreateProductBody.parse(req.body);
    if (input.sellerId !== res.locals.sellerId) {
      res.status(403).json({ error: "You can only create products for your own shop." });
      return;
    }
    const [seller] = await db
      .select()
      .from(sellers)
      .where(eq(sellers.id, input.sellerId))
      .limit(1);
    if (!seller) notFound("Seller not found");
    const [product] = await db
      .insert(products)
      .values({
        ...input,
        image: input.images?.[0] ?? input.image ?? "📦",
        images: input.images ?? [],
        price: input.price.toFixed(2),
      })
      .returning();
    res.status(201).json(await getProductDetails(product.id));
  } catch (error) {
    sendError(req, res, error, "Unable to create product");
  }
});

router.get("/products/:productId", async (req, res) => {
  try {
    const { productId } = GetProductParams.parse(req.params);
    res.json(await getProductDetails(productId));
  } catch (error) {
    sendError(req, res, error, "Unable to retrieve product");
  }
});

router.patch("/products/:productId", requireProductSellerOwner, async (req, res) => {
  try {
    const { productId } = UpdateProductParams.parse(req.params);
    const input = UpdateProductBody.parse(req.body);
    const [product] = await db
      .update(products)
      .set({
        ...input,
        image: input.images === undefined
          ? input.image
          : input.images[0] ?? input.image ?? "📦",
        price: input.price === undefined ? undefined : input.price.toFixed(2),
        updatedAt: new Date(),
      })
      .where(eq(products.id, productId))
      .returning();
    if (!product) notFound("Product not found");
    res.json(await getProductDetails(product.id));
  } catch (error) {
    sendError(req, res, error, "Unable to update product");
  }
});

router.delete("/products/:productId", requireProductSellerOwner, async (req, res) => {
  try {
    const { productId } = DeleteProductParams.parse(req.params);
    const [product] = await db
      .delete(products)
      .where(eq(products.id, productId))
      .returning();
    if (!product) notFound("Product not found");
    res.status(204).send();
  } catch (error) {
    sendError(req, res, error, "Unable to delete product");
  }
});

router.get("/buyers/:buyerId/cart", requireBuyerRouteOwner, async (req, res) => {
  try {
    const { buyerId } = GetCartParams.parse(req.params);
    res.json(await serializeCart(await getOpenCart(buyerId, true)));
  } catch (error) {
    sendError(req, res, error, "Unable to retrieve cart");
  }
});

router.post("/buyers/:buyerId/cart", requireBuyerRouteOwner, async (req, res) => {
  try {
    const { buyerId } = CreateCartParams.parse(req.params);
    const cart = await getOpenCart(buyerId, true);
    res.status(201).json(await serializeCart(cart));
  } catch (error) {
    sendError(req, res, error, "Unable to create cart");
  }
});

router.post("/buyers/:buyerId/cart/items", requireBuyerRouteOwner, async (req, res) => {
  try {
    const { buyerId } = AddCartItemParams.parse(req.params);
    const input = AddCartItemBody.parse(req.body);
    const cart = await getOpenCart(buyerId, true);
    const [product] = await db
      .select()
      .from(products)
      .where(eq(products.id, input.productId))
      .limit(1);
    if (!product) notFound("Product not found");

    const [existing] = await db
      .select()
      .from(cartItems)
      .where(
        and(
          eq(cartItems.cartId, cart.id),
          eq(cartItems.productId, input.productId),
        ),
      )
      .limit(1);
    if (existing) {
      await db
        .update(cartItems)
        .set({ quantity: existing.quantity + input.quantity })
        .where(eq(cartItems.id, existing.id));
    } else {
      await db.insert(cartItems).values({ cartId: cart.id, ...input });
    }
    await db.update(carts).set({ updatedAt: new Date() }).where(eq(carts.id, cart.id));
    res.json(await serializeCart(cart));
  } catch (error) {
    sendError(req, res, error, "Unable to add cart item");
  }
});

router.patch("/buyers/:buyerId/cart/items/:productId", requireBuyerRouteOwner, async (req, res) => {
  try {
    const { buyerId, productId } = UpdateCartItemParams.parse(req.params);
    const { quantity } = UpdateCartItemBody.parse(req.body);
    const cart = await getOpenCart(buyerId);
    const [item] = await db
      .update(cartItems)
      .set({ quantity })
      .where(
        and(eq(cartItems.cartId, cart.id), eq(cartItems.productId, productId)),
      )
      .returning();
    if (!item) notFound("Cart item not found");
    await db.update(carts).set({ updatedAt: new Date() }).where(eq(carts.id, cart.id));
    res.json(await serializeCart(cart));
  } catch (error) {
    sendError(req, res, error, "Unable to update cart item");
  }
});

router.delete("/buyers/:buyerId/cart/items/:productId", requireBuyerRouteOwner, async (req, res) => {
  try {
    const { buyerId, productId } = RemoveCartItemParams.parse(req.params);
    const cart = await getOpenCart(buyerId);
    const [item] = await db
      .delete(cartItems)
      .where(
        and(eq(cartItems.cartId, cart.id), eq(cartItems.productId, productId)),
      )
      .returning();
    if (!item) notFound("Cart item not found");
    await db.update(carts).set({ updatedAt: new Date() }).where(eq(carts.id, cart.id));
    res.json(await serializeCart(cart));
  } catch (error) {
    sendError(req, res, error, "Unable to remove cart item");
  }
});

router.get("/buyers/:buyerId/orders", requireBuyerRouteOwner, async (req, res) => {
  try {
    const { buyerId } = ListBuyerOrdersParams.parse(req.params);
    const rows = await db
      .select()
      .from(orders)
      .where(eq(orders.buyerId, buyerId))
      .orderBy(desc(orders.createdAt));
    res.json(await Promise.all(rows.map((order) => serializeOrder(order))));
  } catch (error) {
    sendError(req, res, error, "Unable to list buyer orders");
  }
});

router.post("/buyers/:buyerId/orders", requireBuyerRouteOwner, async (req, res) => {
  try {
    const { buyerId } = CreateOrderParams.parse(req.params);
    const input = CreateOrderBody.parse(req.body ?? {});
    const order = await db.transaction(async (tx) => {
      const [buyer] = await tx
        .select()
        .from(buyers)
        .where(eq(buyers.id, buyerId))
        .limit(1)
        .for("update");
      if (!buyer) notFound("Buyer not found");

      const [existingOrder] = await tx
        .select()
        .from(orders)
        .where(
          and(
            eq(orders.buyerId, buyerId),
            eq(orders.checkoutAttemptId, input.checkoutAttemptId),
          ),
        )
        .limit(1);
      if (existingOrder) {
        return CreateOrderResponse.parse({
          ...(await serializeOrder(existingOrder, tx)),
          replayed: true,
        });
      }

      const [cart] = await tx
        .select()
        .from(carts)
        .where(and(eq(carts.buyerId, buyerId), eq(carts.status, "open")))
        .limit(1)
        .for("update");
      if (!cart) notFound("Open cart not found");

      const rows = await tx
        .select({ item: cartItems, product: products })
        .from(cartItems)
        .innerJoin(products, eq(cartItems.productId, products.id))
        .innerJoin(sellers, eq(products.sellerId, sellers.id))
        .where(eq(cartItems.cartId, cart.id));
      if (rows.length === 0) {
        throw new BadRequestError("Cannot create an order from an empty cart");
      }

      const deliveryLocation = input.deliveryLocation || buyer.location;
      const total = rows.reduce(
        (sum, { item, product }) => sum + numberValue(product.price) * item.quantity,
        0,
      );
      const [created] = await tx
        .insert(orders)
        .values({
          buyerId,
          checkoutAttemptId: input.checkoutAttemptId,
          status: "pending",
          total: total.toFixed(2),
          deliveryLocation,
        })
        .returning();

      await tx.insert(orderItems).values(
        rows.map(({ item, product }) => ({
          orderId: created.id,
          productId: product.id,
          sellerId: product.sellerId,
          quantity: item.quantity,
          unitPrice: product.price,
        })),
      );
      await tx
        .update(carts)
        .set({ status: "checked_out", updatedAt: new Date() })
        .where(eq(carts.id, cart.id));
      return CreateOrderResponse.parse({
        ...(await serializeOrder(created, tx)),
        replayed: false,
      });
    });

    res.status(order.replayed ? 200 : 201).json(order);
  } catch (error) {
    sendError(req, res, error, "Unable to create order");
  }
});

router.get("/orders/:orderId", requireOrderBuyerOwner, async (req, res) => {
  try {
    const { orderId } = GetOrderParams.parse(req.params);
    const [order] = await db
      .select()
      .from(orders)
      .where(eq(orders.id, orderId))
      .limit(1);
    if (!order) notFound("Order not found");
    res.json(await serializeOrder(order));
  } catch (error) {
    sendError(req, res, error, "Unable to retrieve order");
  }
});

router.patch("/orders/:orderId/status", requireBulkPhotoAdmin, async (req, res) => {
  try {
    const { orderId } = UpdateOrderStatusParams.parse(req.params);
    const { status } = UpdateOrderStatusBody.parse(req.body);
    const [order] = await db
      .update(orders)
      .set({ status, updatedAt: new Date() })
      .where(eq(orders.id, orderId))
      .returning();
    if (!order) notFound("Order not found");
    res.json(await serializeOrder(order));
  } catch (error) {
    sendError(req, res, error, "Unable to update order status");
  }
});

const listOrdersForSeller = async (sellerId: number) => {
  const orderIds = await db
    .selectDistinct({ orderId: orderItems.orderId })
    .from(orderItems)
    .where(eq(orderItems.sellerId, sellerId));
  const rows = await Promise.all(
    orderIds.map(async ({ orderId }) => {
      const [order] = await db
        .select()
        .from(orders)
        .where(eq(orders.id, orderId))
        .limit(1);
      return order ? serializeOrder(order) : null;
    }),
  );
  return rows.filter((order): order is NonNullable<typeof order> => order !== null);
};

router.get("/sellers/:sellerId/orders", requireSellerRouteOwner, async (req, res) => {
  try {
    const { sellerId } = ListSellerOrdersParams.parse(req.params);
    res.json(await listOrdersForSeller(sellerId));
  } catch (error) {
    sendError(req, res, error, "Unable to list seller orders");
  }
});

router.get("/sellers/:sellerId/orders/count", requireSellerRouteOwner, async (req, res) => {
  try {
    const { sellerId } = GetSellerOrderCountParams.parse(req.params);
    res.json({ sellerId, count: await sellerCount(sellerId) });
  } catch (error) {
    sendError(req, res, error, "Unable to count seller orders");
  }
});

export default router;