import { sql } from "drizzle-orm";
import {
  integer,
  jsonb,
  numeric,
  pgTable,
  serial,
  text,
  timestamp,
  uuid,
  uniqueIndex,
  unique,
} from "drizzle-orm/pg-core";

export const sellers = pgTable("sellers", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  whatsapp: text("whatsapp").notNull(),
  location: text("location").notNull(),
  product: text("product").notNull(),
  ownerCredentialHash: text("owner_credential_hash"),
  recoveryCodeHash: text("recovery_code_hash"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
  ownerCredentialUnique: uniqueIndex("sellers_owner_credential_hash_unique")
    .on(table.ownerCredentialHash)
    .where(sql`${table.ownerCredentialHash} IS NOT NULL`),
  recoveryCodeUnique: uniqueIndex("sellers_recovery_code_hash_unique")
    .on(table.recoveryCodeHash)
    .where(sql`${table.recoveryCodeHash} IS NOT NULL`),
}));

export const buyers = pgTable("buyers", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  whatsapp: text("whatsapp").notNull(),
  location: text("location").notNull(),
  ownerCredentialHash: text("owner_credential_hash"),
  recoveryCodeHash: text("recovery_code_hash"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
  ownerCredentialUnique: uniqueIndex("buyers_owner_credential_hash_unique")
    .on(table.ownerCredentialHash)
    .where(sql`${table.ownerCredentialHash} IS NOT NULL`),
  recoveryCodeUnique: uniqueIndex("buyers_recovery_code_hash_unique")
    .on(table.recoveryCodeHash)
    .where(sql`${table.recoveryCodeHash} IS NOT NULL`),
}));

export const products = pgTable("products", {
  id: serial("id").primaryKey(),
  sellerId: integer("seller_id")
    .notNull()
    .references(() => sellers.id),
  name: text("name").notNull(),
  details: text("details").notNull(),
  price: numeric("price", { precision: 10, scale: 2 }).notNull(),
  category: text("category").notNull(),
  description: text("description").notNull(),
  location: text("location").notNull(),
  image: text("image").notNull(),
  images: jsonb("images").$type<string[]>().notNull().default([]),
  bulkImportKey: uuid("bulk_import_key"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
  bulkImportKeyUnique: uniqueIndex("products_bulk_import_key_unique")
    .on(table.bulkImportKey)
    .where(sql`${table.bulkImportKey} IS NOT NULL`),
}));

export const carts = pgTable("carts", {
  id: serial("id").primaryKey(),
  buyerId: integer("buyer_id")
    .notNull()
    .references(() => buyers.id),
  status: text("status").notNull().default("open"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const cartItems = pgTable(
  "cart_items",
  {
    id: serial("id").primaryKey(),
    cartId: integer("cart_id")
      .notNull()
      .references(() => carts.id, { onDelete: "cascade" }),
    productId: integer("product_id")
      .notNull()
      .references(() => products.id),
    quantity: integer("quantity").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => ({
    cartProductUnique: unique("cart_items_cart_product_unique").on(
      table.cartId,
      table.productId,
    ),
  }),
);

export const orders = pgTable("orders", {
  id: serial("id").primaryKey(),
  buyerId: integer("buyer_id")
    .notNull()
    .references(() => buyers.id),
  checkoutAttemptId: text("checkout_attempt_id"),
  status: text("status").notNull().default("pending"),
  total: numeric("total", { precision: 10, scale: 2 }).notNull(),
  deliveryLocation: text("delivery_location").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => ({
  buyerCheckoutAttemptUnique: uniqueIndex("orders_buyer_checkout_attempt_unique")
    .on(table.buyerId, table.checkoutAttemptId)
    .where(sql`${table.checkoutAttemptId} IS NOT NULL`),
}));

export const orderItems = pgTable("order_items", {
  id: serial("id").primaryKey(),
  orderId: integer("order_id")
    .notNull()
    .references(() => orders.id, { onDelete: "cascade" }),
  productId: integer("product_id")
    .notNull()
    .references(() => products.id),
  sellerId: integer("seller_id")
    .notNull()
    .references(() => sellers.id),
  quantity: integer("quantity").notNull(),
  unitPrice: numeric("unit_price", { precision: 10, scale: 2 }).notNull(),
});

export type Seller = typeof sellers.$inferSelect;
export type Buyer = typeof buyers.$inferSelect;
export type Product = typeof products.$inferSelect;
export type Cart = typeof carts.$inferSelect;
export type CartItem = typeof cartItems.$inferSelect;
export type Order = typeof orders.$inferSelect;
export type OrderItem = typeof orderItems.$inferSelect;