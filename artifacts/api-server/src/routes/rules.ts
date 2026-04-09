import { Router } from "express";
import { pool } from "@workspace/db";
import { createRequire } from "module";
import { fileURLToPath } from "url";
import path from "path";
import { readFileSync } from "fs";

const router = Router();

function loadBaseRules() {
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const rulesPath = path.resolve(__dirname, "../data/designRules.json");
  return JSON.parse(readFileSync(rulesPath, "utf-8"));
}

router.get("/", async (req, res) => {
  try {
    const base = loadBaseRules();
    const customRules = await pool.query(
      "SELECT id, rule_type as \"ruleType\", key, value, label, created_at as \"createdAt\" FROM user_rules ORDER BY created_at ASC"
    );
    const merged = { ...base };
    for (const rule of customRules.rows) {
      if (rule.ruleType === "style") {
        merged.styles = merged.styles || {};
        merged.styles[rule.key] = rule.value;
      } else if (rule.ruleType === "material_combo") {
        merged.validCombinations = [...(merged.validCombinations || []), rule.value];
      } else if (rule.ruleType === "landscaping") {
        merged.landscaping = { ...(merged.landscaping || {}), [rule.key]: rule.value };
      }
    }
    res.json(merged);
  } catch (err) {
    req.log.error(err);
    res.status(500).json({ error: "Error fetching rules" });
  }
});

router.get("/styles", async (req, res) => {
  try {
    const base = loadBaseRules();
    const customResult = await pool.query(
      "SELECT id, rule_type as \"ruleType\", key, value, label FROM user_rules WHERE rule_type='style'"
    );
    const styles = { ...base.styles };
    for (const row of customResult.rows) {
      styles[row.key] = { ...row.value, label: row.label };
    }
    res.json(styles);
  } catch (err) {
    req.log.error(err);
    res.status(500).json({ error: "Error fetching styles" });
  }
});

router.post("/styles", async (req, res) => {
  const { key, label, materials, allowedPlantTypes, forbiddenMaterials, densityMultiplier, spacingMultiplier, notes } = req.body;
  if (!key || !label) return res.status(400).json({ error: "key and label required" });
  try {
    const value = { label, materials: materials ?? [], allowedPlantTypes: allowedPlantTypes ?? [], forbiddenMaterials: forbiddenMaterials ?? [], densityMultiplier: densityMultiplier ?? 1, spacingMultiplier: spacingMultiplier ?? 1, notes };
    const result = await pool.query(
      `INSERT INTO user_rules (rule_type, key, value, label) VALUES ('style', $1, $2, $3)
       RETURNING id, rule_type as "ruleType", key, value, label, created_at as "createdAt"`,
      [key, JSON.stringify(value), label]
    );
    res.status(201).json(result.rows[0]);
  } catch (err) {
    req.log.error(err);
    res.status(500).json({ error: "Error creating style rule" });
  }
});

router.post("/materials", async (req, res) => {
  const { materialA, materialB } = req.body;
  if (!materialA || !materialB) return res.status(400).json({ error: "materialA and materialB required" });
  try {
    const result = await pool.query(
      `INSERT INTO user_rules (rule_type, key, value, label) VALUES ('material_combo', $1, $2, $3)
       RETURNING id, rule_type as "ruleType", key, value, label, created_at as "createdAt"`,
      [`${materialA}_${materialB}`, JSON.stringify([materialA, materialB]), `${materialA} + ${materialB}`]
    );
    res.status(201).json(result.rows[0]);
  } catch (err) {
    req.log.error(err);
    res.status(500).json({ error: "Error creating material rule" });
  }
});

router.put("/landscaping", async (req, res) => {
  const { key, value } = req.body;
  if (!key || value === undefined) return res.status(400).json({ error: "key and value required" });
  try {
    const existing = await pool.query("SELECT id FROM user_rules WHERE rule_type='landscaping' AND key=$1", [key]);
    let result;
    if (existing.rows[0]) {
      result = await pool.query(
        `UPDATE user_rules SET value=$1, updated_at=NOW() WHERE rule_type='landscaping' AND key=$2
         RETURNING id, rule_type as "ruleType", key, value, label, created_at as "createdAt"`,
        [JSON.stringify(value), key]
      );
    } else {
      result = await pool.query(
        `INSERT INTO user_rules (rule_type, key, value) VALUES ('landscaping', $1, $2)
         RETURNING id, rule_type as "ruleType", key, value, label, created_at as "createdAt"`,
        [key, JSON.stringify(value)]
      );
    }
    res.json(result.rows[0]);
  } catch (err) {
    req.log.error(err);
    res.status(500).json({ error: "Error updating landscaping rule" });
  }
});

router.delete("/:id", async (req, res) => {
  const { id } = req.params;
  try {
    await pool.query("DELETE FROM user_rules WHERE id=$1", [id]);
    res.json({ success: true, message: "Deleted" });
  } catch (err) {
    req.log.error(err);
    res.status(500).json({ error: "Error deleting rule" });
  }
});

export default router;
