import { Router, type IRouter } from "express";

const router: IRouter = Router();

const BASE = "https://api.wavespeed.ai/api/v3";
const KEY = () => process.env.WAVESPEED_API_KEY;

function sleep(ms: number) {
  return new Promise<void>((resolve) => setTimeout(resolve, ms));
}

async function startJob(
  modelPath: string,
  body: Record<string, unknown>
): Promise<{ id?: string; status?: string; outputs?: string[] }> {
  console.log(`[wavespeed] startJob POST ${BASE}/${modelPath}`);
  const res = await fetch(`${BASE}/${modelPath}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${KEY()}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
  const data = (await res.json()) as {
    code: number;
    message: string;
    data: { id?: string; status?: string; outputs?: string[] };
  };
  if (data.code !== 200) {
    console.error(`[wavespeed] startJob error: code=${data.code} message=${data.message}`);
    throw new Error(data.message || `WaveSpeed error: ${data.code}`);
  }
  console.log(`[wavespeed] startJob success: id=${data.data?.id} status=${data.data?.status}`);
  return data.data;
}

async function pollResult(taskId: string, maxMs = 180_000): Promise<string> {
  const start = Date.now();
  while (Date.now() - start < maxMs) {
    await sleep(3000);
    const res = await fetch(`${BASE}/predictions/${taskId}/result`, {
      headers: { Authorization: `Bearer ${KEY()}` },
    });
    const data = (await res.json()) as {
      code: number;
      data: { status: string; outputs?: string[]; error?: string };
    };
    const status = data.data?.status;
    if (status === "completed") {
      const output = data.data?.outputs?.[0];
      if (!output) throw new Error("No output from WaveSpeed");
      return output;
    }
    if (status === "failed") {
      throw new Error(data.data?.error || "WaveSpeed task failed");
    }
  }
  throw new Error("WaveSpeed timeout after 180s");
}

async function urlToBase64(url: string): Promise<string> {
  if (url.startsWith("data:")) return url;
  const res = await fetch(url);
  const buf = await res.arrayBuffer();
  const ct = res.headers.get("content-type") || "image/png";
  return `data:${ct};base64,${Buffer.from(buf).toString("base64")}`;
}

async function resolveOutput(job: {
  id?: string;
  status?: string;
  outputs?: string[];
}): Promise<string> {
  if (job.status === "completed" && job.outputs?.[0]) {
    return job.outputs[0];
  }
  if (job.id) {
    return pollResult(job.id);
  }
  throw new Error("No job ID or immediate output from WaveSpeed");
}

/**
 * POST /api/ai/wavespeed/inpaint
 * Body: { imageBase64, maskBase64, prompt? }
 * Returns: { imageBase64 }
 */
router.post("/inpaint", async (req, res) => {
  try {
    const {
      imageBase64,
      maskBase64,
      prompt = "clean natural ground surface, bare soil or dirt, empty area, seamless background fill matching surrounding terrain, no objects, no furniture, no people, no shadows",
      negativePrompt,
    } = req.body as {
      imageBase64?: string;
      maskBase64?: string;
      prompt?: string;
      negativePrompt?: string;
    };

    if (!imageBase64 || !maskBase64) {
      res.status(400).json({ error: "imageBase64 and maskBase64 are required" });
      return;
    }

    const resolvedNegative = negativePrompt ??
      "chairs, tables, furniture, trash, objects, plants, trees, flowers, people, animals, shadows of objects, text, watermark";

    const job = await startJob("wavespeed-ai/z-image/turbo-inpaint", {
      image: imageBase64,
      mask_image: maskBase64,
      prompt,
      negative_prompt: resolvedNegative,
    });

    const outputUrl = await resolveOutput(job);
    const result = await urlToBase64(outputUrl);
    res.json({ imageBase64: result });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[wavespeed/inpaint]", msg);
    res.status(500).json({ error: msg });
  }
});

/**
 * POST /api/ai/wavespeed/apply-material
 * Body: { imageBase64, maskBase64, material, prompt? }
 * Returns: { imageBase64 }
 */
router.post("/apply-material", async (req, res) => {
  try {
    const { imageBase64, maskBase64, material = "grass", prompt, negativePrompt: clientNegative } = req.body as {
      imageBase64?: string;
      maskBase64?: string;
      material?: string;
      prompt?: string;
      negativePrompt?: string;
    };

    console.log(`[wavespeed/apply-material] Request received. material=${material} hasMask=${!!maskBase64} imageLen=${imageBase64?.length ?? 0}`);

    if (!imageBase64) {
      res.status(400).json({ error: "imageBase64 is required" });
      return;
    }

    // ── Mexican landscaping material prompts ─────────────────────────────────
    // Stones are sized/described as they actually appear in Mexican nurseries.
    const materialPrompts: Record<string, { positive: string; negative: string }> = {

      // ── VEGETACIÓN ────────────────────────────────────────────────────────
      grass: {
        positive:
          "Close-up photograph of a well-maintained lush Mexican garden lawn, dense short-cut grass blades uniform height 3-5cm, rich vibrant vivid intense emerald green color, highly saturated healthy green hue, lush thick coverage, slight natural variation in blade direction, photographed from above in warm afternoon sunlight, realistic depth and texture, photographic quality, DSLR photo, no illustration, no render.",
        negative:
          "artificial turf, fake grass, cartoon, illustration, painting, digital art, 3D render, concrete, stone, gravel, dirt, mud, furniture, objects, people, neon green, yellow, dry dead grass, brown grass, burnt grass, dry lawn, pale green, muted green, blur, watermark, text",
      },

      // ── PIEDRAS DE RÍO (CANTOS RODADOS) ──────────────────────────────────
      // White river rocks — most common decorative stone in Mexico, 6-15cm
      "white-stone": {
        positive:
          "Photorealistic ground cover of smooth round white river stones (piedra bola blanca / canto rodado blanco), each stone naturally polished by water, 6–14 cm diameter per individual stone, densely packed with tiny gaps between them, subtle drop shadows on contact points, warm Mexican garden daylight, shot from above at 45°. Individual stones are clearly visible and distinct. Ultra-sharp macro photo, no digital art, no filters.",
        negative:
          "grass, plants, concrete, tile, flat texture, uniform white, illustration, blur, cartoon, painting, digital art, single big stone, pebbles smaller than 5cm, gravel dust, oversaturated, watermark, text",
      },
      // Gray river rocks — 6-15cm
      "grey-stone": {
        positive:
          "Photorealistic ground cover of smooth round gray river stones (piedra bola gris / canto rodado gris), naturally water-polished, 6–14 cm diameter per stone, medium gray with slight natural color variation (charcoal, silver, slate), densely packed, realistic shadows between stones, Mexican garden outdoor sunlight. Each stone individually visible. Ultra-sharp photo quality, no filters.",
        negative:
          "grass, plants, concrete, tile, flat texture, illustration, blur, cartoon, painting, digital art, white stones, black stones, pebbles smaller than 5cm, gravel, oversaturated, watermark",
      },

      // ── TEZONTLE (PIEDRA VOLCÁNICA MEXICANA) ─────────────────────────────
      // Red tezontle — iconic volcanic rock of Mexico, very affordable, 3-10cm
      "red-stone": {
        positive:
          "Photorealistic ground cover of red tezontle volcanic stone (tezontle rojo), iconic Mexican volcanic rock, irregular rough chunks 3–10 cm each, deep terracotta-red to dark rust-red porous surface, naturally matte finish, densely packed, warm outdoor Mexican garden sunlight. Ultra-realistic photo, individual pieces clearly distinguishable. No flat illustration, no digital art.",
        negative:
          "grass, plants, concrete, smooth stones, river rocks, polished stones, neon red, pink, flat overlay, illustration, blur, cartoon, painting, digital art, oversaturated, gravel dust, watermark",
      },
      // Black tezontle — dark volcanic stone
      "black-stone": {
        positive:
          "Photorealistic ground cover of black tezontle volcanic stone (tezontle negro / basalto volcánico), Mexican dark volcanic rock, rough porous irregular chunks 3–8 cm each, very dark gray to matte black color, lightly textured surface, densely packed, outdoor garden lighting with natural highlights. Ultra-realistic photo, individual pieces visible. No flat illustration.",
        negative:
          "grass, plants, concrete, smooth polished stones, colored stones, flat overlay, illustration, blur, cartoon, painting, digital art, oversaturated, river rocks, shiny, metallic, watermark",
      },

      // ── MÁRMOL TRITURADO ──────────────────────────────────────────────────
      // Crushed white marble — premium Mexican garden material, 1-3cm angular chips
      marble: {
        positive:
          "Photorealistic ground cover of crushed white marble chips (mármol blanco triturado), angular and sharp-edged pieces 1–3 cm each, bright white with subtle gray veins and translucent quality, densely and uniformly packed, luxury upscale Mexican garden, bright outdoor sunlight creating sparkle and micro-shadows. Ultra-sharp macro photo, premium clean look. No flat illustration.",
        negative:
          "grass, plants, concrete, round smooth stones, river rocks, gravel, soil, yellow, beige, flat overlay, illustration, blur, cartoon, painting, digital art, oversaturated, dirty, watermark",
      },

      // ── GRAVA FINA ────────────────────────────────────────────────────────
      // Fine river gravel — 1-3cm, garden paths and beds
      gravel: {
        positive:
          "Photorealistic ground cover of fine river gravel (grava de río fina), small rounded pebbles 1–3 cm diameter, natural sandy-beige and gray tones with warm color variation, uniformly and tightly packed, smooth natural garden path texture, warm outdoor Mexican sunlight. Ultra-sharp photo quality, seamless texture.",
        negative:
          "grass, plants, concrete, large rocks, tile, flat overlay, illustration, blur, cartoon, painting, digital art, oversaturated, dust, mud, watermark",
      },

      // ── TIERRA / SUELO ────────────────────────────────────────────────────
      soil: {
        positive:
          "Photorealistic natural garden soil filling the masked area, clean slightly moist dark brown earth, flat garden ground ready for planting, realistic soil texture with small natural crumbles, warm Mexican outdoor light. Seamless with surroundings. No objects on surface.",
        negative:
          "grass, concrete, gravel, stone, mud puddles, indoor, furniture, illustration, blur, painting, oversaturated, watermark",
      },

      // ── MULCH DE MADERA ───────────────────────────────────────────────────
      mulch: {
        positive:
          "Photorealistic natural wood chip mulch ground cover filling the masked area, organic brown bark chips and wood shavings 3–8 cm, warm earthy brown tones with natural variation, garden bed surface, realistic outdoor Mexican garden lighting. Ultra-sharp photo quality.",
        negative:
          "concrete, grass, stone, indoor, furniture, illustration, blur, painting, oversaturated, colored mulch, watermark",
      },

      // ── CONCRETO / ADOQUÍN ────────────────────────────────────────────────
      concrete: {
        positive:
          "Photorealistic smooth clean light gray concrete floor filling the masked area, flat and uniform hardscape surface, modern Mexican garden patio or walkway, slightly textured concrete finish, outdoor ambient lighting matching surroundings. Ultra-sharp photo quality, no cracks.",
        negative:
          "grass, dirt, gravel, stone, indoor, furniture, objects, illustration, blur, painting, oversaturated, cracks, watermark",
      },

      // ── LEGACY ALIAS ──────────────────────────────────────────────────────
      "multi-stone": {
        positive:
          "Photorealistic ground cover of mixed colored river stones (canto rodado multicolor), smooth naturally-rounded stones in white, beige, tan, gray and warm brown tones, 6–14 cm diameter each, densely packed, natural outdoor sunlight with soft shadows. Ultra-sharp photo quality.",
        negative:
          "grass, plants, concrete, tile, flat overlay, single color, illustration, blur, cartoon, painting, digital art, oversaturated, watermark",
      },
    };

    const materialDef = materialPrompts[material] ?? materialPrompts.grass;
    const resolvedPrompt = prompt ?? materialDef.positive;
    const resolvedNegative = clientNegative ?? materialDef.negative;

    // Fixed seeds per material → same input always produces same output style
    const materialSeeds: Record<string, number> = {
      grass:       7823461,
      "white-stone": 3341872,
      "grey-stone":  5509234,
      "red-stone":   9182734,
      "black-stone": 2847391,
      marble:        6612847,
      gravel:        4423891,
      soil:          1182934,
      mulch:         8834512,
      concrete:      3312789,
      "multi-stone": 7123490,
    };
    const fixedSeed = materialSeeds[material] ?? 1234567;

    const body: Record<string, unknown> = {
      image: imageBase64,
      prompt: resolvedPrompt,
      negative_prompt: resolvedNegative,
      num_images: 1,
      num_inference_steps: material === "grass" ? 35 : 30,
      guidance_scale: material === "grass" ? 32 : 28,
      seed: fixedSeed,
    };

    if (maskBase64) {
      body.mask_image = maskBase64;
    }

    const modelPath = maskBase64
      ? "wavespeed-ai/flux-fill-dev"
      : "wavespeed-ai/flux-kontext-dev";

    console.log(`[wavespeed/apply-material] Calling WaveSpeed model=${modelPath} guidance=${body.guidance_scale}`);
    const job = await startJob(modelPath, body);
    console.log(`[wavespeed/apply-material] Job started. id=${job.id} status=${job.status}`);
    const outputUrl = await resolveOutput(job);
    console.log(`[wavespeed/apply-material] Output URL received, converting to base64...`);
    const result = await urlToBase64(outputUrl);
    console.log(`[wavespeed/apply-material] Success. Response base64 length=${result.length}`);
    res.json({ imageBase64: result });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[wavespeed/apply-material] ERROR:", msg);
    res.status(500).json({ error: msg });
  }
});

/**
 * POST /api/ai/wavespeed/design-auto
 * Body: { imageBase64, maskBase64, style? }
 * Returns: { imageBase64 }
 *
 * Uses WaveSpeed flux-fill-dev to generate a complete professional
 * landscape design inside the masked polygon area. Style can be
 * "moderno", "tropical" or "minimalista".
 */
router.post("/design-auto", async (req, res) => {
  try {
    const {
      imageBase64,
      maskBase64,
      style = "moderno",
      inventoryPlants = [],
    } = req.body as {
      imageBase64?: string;
      maskBase64?: string;
      style?: string;
      inventoryPlants?: { name: string; category: string; itemType?: string | null; quantity?: number }[];
    };

    if (!imageBase64 || !maskBase64) {
      res.status(400).json({ error: "imageBase64 and maskBase64 are required" });
      return;
    }

    // ── Build plant list from inventory ────────────────────────────────────────
    // Filter to vegetation only (exclude hardscape materials)
    const materialKeywords = ["piedra","grava","mármol","marmol","concreto","adoquin","adoquín","madera","tezontle","arena","mulch","tierra","suelo","cemento","tabique"];
    const vegetationItems = inventoryPlants.filter(item => {
      const combined = `${item.name} ${item.category} ${item.itemType ?? ""}`.toLowerCase();
      return !materialKeywords.some(kw => combined.includes(kw));
    });

    // Build a concise plant mention string (max 12 plants to keep prompt tight)
    const plantMention = vegetationItems.slice(0, 12).map(p => {
      const qty = p.quantity && p.quantity > 0 ? ` (${p.quantity})` : "";
      return `${p.name}${qty}`;
    }).join(", ");

    // ── Style base prompts ─────────────────────────────────────────────────────
    const stylePrompts: Record<string, { positive: string; negative: string }> = {
      moderno: {
        positive:
          "Photorealistic professional modern luxury Mexican garden design filling only the masked area. Contemporary landscaping with clean architectural lines, white marble gravel ground cover (mármol triturado), polished stepping stones, precision-trimmed hedges, ornamental grasses. Warm golden-hour afternoon Mexican sunlight, ultra-sharp professional landscape photography, seamlessly blends with surrounding terrain.",
        negative:
          "cartoon, illustration, painting, digital art, blur, oversaturated, unrealistic, people, animals, cars, indoor furniture, text, watermark, artificial turf, ugly weeds",
      },
      tropical: {
        positive:
          "Photorealistic lush vibrant tropical Mexican garden design filling only the masked area. Dense layered tropical vegetation, river stone pathways, rich dark organic mulch, layered canopy, warm humid daylight. Ultra-sharp professional landscape photography, seamlessly blends with surrounding terrain.",
        negative:
          "cartoon, illustration, painting, digital art, blur, oversaturated, unrealistic, people, animals, concrete slabs, text, watermark, dead plants, trash",
      },
      minimalista: {
        positive:
          "Photorealistic minimalist zen garden design filling only the masked area. Japanese-Mexican fusion: raked white marble gravel, intentionally placed smooth river stones (piedra bola), perfect symmetry and balance, lots of negative space, serene premium aesthetic. Soft diffused outdoor light, ultra-sharp professional photography, seamlessly blends with surrounding terrain.",
        negative:
          "cartoon, illustration, painting, digital art, blur, oversaturated, unrealistic, people, animals, dense vegetation, busy layout, text, watermark, bright colors, cluttered, grass lawn",
      },
      rustico: {
        positive:
          "Photorealistic rustic natural Mexican garden design filling only the masked area. Red tezontle volcanic stone paths, terracotta pots, bougainvillea vines, wildflower ground cover, rough stone edging, warm terracotta and earth tones. Bright Mexican midday sun, ultra-sharp professional landscape photography, seamlessly blends with surrounding terrain.",
        negative:
          "cartoon, illustration, painting, digital art, blur, oversaturated, unrealistic, people, animals, modern concrete, text, watermark, artificial materials",
      },
    };

    const def = stylePrompts[style] ?? stylePrompts.moderno;

    // ── Inject client's inventory plants into the positive prompt ──────────────
    let finalPrompt = def.positive;
    if (plantMention.length > 0) {
      finalPrompt =
        `${def.positive} ` +
        `MANDATORY: The design MUST visually include these specific plants from the client's inventory: ${plantMention}. ` +
        `These exact plant species must be clearly recognizable and prominently featured in the composition.`;
    }

    console.log(`[wavespeed/design-auto] style=${style} plants="${plantMention}" imageLen=${imageBase64?.length ?? 0}`);

    const job = await startJob("wavespeed-ai/flux-fill-dev", {
      image: imageBase64,
      mask_image: maskBase64,
      prompt: finalPrompt,
      negative_prompt: def.negative,
      num_images: 1,
      num_inference_steps: 30,
      guidance_scale: 30,
    });

    console.log(`[wavespeed/design-auto] Job started. id=${job.id} status=${job.status}`);
    const outputUrl = await resolveOutput(job);
    console.log(`[wavespeed/design-auto] Output received, converting to base64...`);
    const result = await urlToBase64(outputUrl);
    console.log(`[wavespeed/design-auto] Success. base64 length=${result.length}`);
    res.json({ imageBase64: result });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[wavespeed/design-auto] ERROR:", msg);
    res.status(500).json({ error: msg });
  }
});

/**
 * POST /api/ai/wavespeed/clean-terrain
 * Body: { imageBase64: string }
 * Returns: { imageBase64: string }
 *
 * Uses WaveSpeed flux-kontext-dev to remove all clutter from the terrain
 * and generate a clean uniform lawn surface preserving perspective and geometry.
 */
router.post("/clean-terrain", async (req, res) => {
  try {
    const { imageBase64 } = req.body as { imageBase64?: string };
    if (!imageBase64) {
      res.status(400).json({ error: "imageBase64 is required" });
      return;
    }

    console.log(`[wavespeed/clean-terrain] Request received. imageLen=${imageBase64.length}`);

    const job = await startJob("wavespeed-ai/flux-kontext-dev", {
      image: imageBase64,
      prompt:
        "TASK: Professional terrain clearance for landscape design. " +
        "ERASE AND REMOVE COMPLETELY every single object visible on the ground, no exceptions: " +
        "cardboard boxes, discarded boxes, abandoned boxes, trash bags, garbage, litter, waste, debris, " +
        "chairs, tables, sofas, benches, outdoor furniture, broken furniture, " +
        "flower pots, plant pots, ceramic pots, plastic containers, buckets, barrels, " +
        "toys, balls, bicycles, motorcycles, cars, vehicles, " +
        "construction materials, bricks, pipes, cables, hoses, wires, tarps, " +
        "tools, machinery, equipment, ladders, " +
        "bags, sacks, pallets, wooden planks, metal sheets, " +
        "umbrellas, parasols, awnings lying on ground, " +
        "ANY and ALL objects that do NOT belong to the permanent terrain structure. " +
        "After removing every object, fill ALL exposed soft ground (grass, weeds, vegetation, dirt patches, bare earth) " +
        "with clean flat neutral bare earth soil — natural dark brown earth texture, smooth flat soil, " +
        "seamlessly blended with surrounding ground, same perspective and lighting. " +
        "PRESERVE UNCHANGED: swimming pools, water features, built-in concrete floors, tile floors, marble floors, " +
        "stone paving, decorative gravel beds, built walls, brick walls, fences, gates, " +
        "steps, stairs, retaining walls, pergolas, built-in planters, fixed structural elements. " +
        "Keep EXACT same camera angle, perspective, vanishing point, lighting direction, and shadow patterns. " +
        "Result: completely empty clean terrain with bare soil — zero objects, zero clutter, zero vegetation. " +
        "Photorealistic professional DSLR photograph, natural Mexican outdoor daylight.",
      negative_prompt:
        "boxes, cardboard boxes, trash, garbage, litter, clutter, debris, junk, waste, " +
        "furniture, chairs, tables, pots, toys, cars, vehicles, hoses, cables, wires, pipes, " +
        "construction materials, bags, sacks, tools, equipment, machinery, " +
        "grass, green grass, lawn, weeds, bushes, shrubs, plants, vegetation, " +
        "missing pool, removed pool, removed concrete, removed paving, removed walls, " +
        "cartoon, illustration, CGI, painting, digital art, blur, oversaturated, " +
        "text, watermark, changed perspective, distorted proportions, wrong angle",
      num_images: 1,
      num_inference_steps: 35,
      guidance_scale: 6.0,
      seed: 5544332,
    });

    console.log(`[wavespeed/clean-terrain] Job started. id=${job.id} status=${job.status}`);
    const outputUrl = await resolveOutput(job);
    console.log(`[wavespeed/clean-terrain] Output received, converting to base64...`);
    const result = await urlToBase64(outputUrl);
    console.log(`[wavespeed/clean-terrain] Success. base64 length=${result.length}`);
    res.json({ imageBase64: result });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[wavespeed/clean-terrain] ERROR:", msg);
    res.status(500).json({ error: msg });
  }
});

export default router;
