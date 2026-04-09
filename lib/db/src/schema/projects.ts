import { pgTable, serial, integer, text, numeric, timestamp } from "drizzle-orm/pg-core";
import { users } from "./users";

export const projects = pgTable("projects", {
  id:              serial("id").primaryKey(),
  userId:          integer("user_id").references(() => users.id, { onDelete: "cascade" }),
  clientName:      text("client_name").notNull(),
  clientPhone:     text("client_phone"),
  clientAddress:   text("client_address"),
  gardenImageData: text("garden_image_data"),
  designData:      text("design_data"),
  totalEstimate:   numeric("total_estimate").default("0"),
  createdAt:       timestamp("created_at").defaultNow(),
  updatedAt:       timestamp("updated_at").defaultNow(),
});

export type Project    = typeof projects.$inferSelect;
export type NewProject = typeof projects.$inferInsert;
