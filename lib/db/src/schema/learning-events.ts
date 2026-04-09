import { pgTable, serial, text, integer, timestamp } from "drizzle-orm/pg-core";

export const learningEvents = pgTable("learning_events", {
  id: serial("id").primaryKey(),
  eventType: text("event_type").notNull(),
  inventoryItemId: integer("inventory_item_id"),
  itemName: text("item_name"),
  itemType: text("item_type"),
  materialId: text("material_id"),
  style: text("style"),
  areaM2: text("area_m2"),
  quantity: integer("quantity"),
  createdAt: timestamp("created_at").defaultNow(),
});

export type LearningEvent = typeof learningEvents.$inferSelect;
export type NewLearningEvent = typeof learningEvents.$inferInsert;
