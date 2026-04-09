import { pgTable, serial, integer, text, numeric, timestamp } from "drizzle-orm/pg-core";
import { users } from "./users";

export const inventoryItems = pgTable("inventory_items", {
  id:        serial("id").primaryKey(),
  userId:    integer("user_id").references(() => users.id, { onDelete: "cascade" }),
  name:      text("name").notNull(),
  category:  text("category").default("plant"),
  quantity:  numeric("quantity").default("0"),
  unit:      text("unit").default("unidad"),
  status:    text("status").default("available"),
  notes:     text("notes"),
  price:     numeric("price"),
  imageData: text("image_data"),
  itemType:  text("item_type"),
  size:      text("size"),
  spacing:   numeric("spacing"),
  createdAt: timestamp("created_at").defaultNow(),
});

export type InventoryItem    = typeof inventoryItems.$inferSelect;
export type NewInventoryItem = typeof inventoryItems.$inferInsert;
