import { pgTable, serial, text, timestamp } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";

// Additive and independent: no relationships or changes to marketplace records.
export const riders = pgTable("riders", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  whatsapp: text("whatsapp").notNull().unique(),
  location: text("location").notNull(),
  vehicle: text("vehicle").notNull(),
  managementTokenHash: text("management_token_hash").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});
export const insertRiderSchema = createInsertSchema(riders).omit({
  id: true, createdAt: true, updatedAt: true,
});
export type Rider = typeof riders.$inferSelect;
