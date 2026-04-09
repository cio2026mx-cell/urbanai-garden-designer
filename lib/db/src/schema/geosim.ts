import { pgTable, serial, text, integer, boolean, jsonb, timestamp } from "drizzle-orm/pg-core";

export const geosimTerrains = pgTable("geosim_terrains", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  coordinates: jsonb("coordinates"),
  notes: text("notes"),
  areaM2: text("area_m2"),
  centerLat: text("center_lat"),
  centerLng: text("center_lng"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const geosimPlantCatalog = pgTable("geosim_plant_catalog", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  nameScientific: text("name_scientific"),
  category: text("category").notNull(),
  initialSizeM: text("initial_size_m").notNull(),
  maxSizeM: text("max_size_m").notNull(),
  growthRatePerYear: text("growth_rate_per_year").notNull(),
  pricePerUnit: text("price_per_unit").notNull(),
  maintenanceCostPerYear: text("maintenance_cost_per_year").notNull(),
  waterNeedLPerDay: text("water_need_l_per_day").notNull(),
  survivalProbability: text("survival_probability").notNull(),
  iconEmoji: text("icon_emoji").notNull(),
  color: text("color").notNull(),
  isActive: boolean("is_active").default(true),
  createdAt: timestamp("created_at").defaultNow(),
});

export const geosimDesigns = pgTable("geosim_designs", {
  id: serial("id").primaryKey(),
  terrainId: integer("terrain_id"),
  name: text("name").notNull(),
  plants: jsonb("plants").default([]),
  createdAt: timestamp("created_at").defaultNow(),
});

export const geosimSimulations = pgTable("geosim_simulations", {
  id: serial("id").primaryKey(),
  designId: integer("design_id"),
  years: integer("years").default(5),
  climateMultiplier: text("climate_multiplier"),
  results: jsonb("results").default({}),
  createdAt: timestamp("created_at").defaultNow(),
});

export type GeosimTerrain = typeof geosimTerrains.$inferSelect;
export type GeosimPlantCatalog = typeof geosimPlantCatalog.$inferSelect;
export type GeosimDesign = typeof geosimDesigns.$inferSelect;
export type GeosimSimulation = typeof geosimSimulations.$inferSelect;
