import { Router, type IRouter } from "express";
import { SendChatMessageBody } from "@workspace/api-zod";
import { openai } from "@workspace/integrations-openai-ai-server";

const router: IRouter = Router();

function toBase64Only(s: string): string {
  const idx = s.indexOf(",");
  return idx !== -1 ? s.slice(idx + 1) : s;
}

router.post("/chat", async (req, res) => {
  try {
    const parsed = SendChatMessageBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid request body" });
      return;
    }

    const { messages, imageBase64, inventoryContext, designContext } = parsed.data;

    type ContentPart =
      | { type: "text"; text: string }
      | { type: "image_url"; image_url: { url: string } };

    type OpenAIMessage = {
      role: "system" | "user" | "assistant";
      content: string | ContentPart[];
    };

    let systemPrompt = `Eres un asistente experto en diseño de jardines y paisajismo para ventas en campo. Ayudas a los diseñadores a crear propuestas visuales para sus clientes.

Cuando el usuario comparte una foto de su jardín o espacio exterior:
- Analiza la composición, plantas existentes, estructuras y distribución del espacio
- Sugiere mejoras específicas y concretas con explicaciones claras
- Proporciona ideas creativas de rediseño adaptadas al espacio
- Recomienda plantas adecuadas según el estilo y clima

IMPORTANTE — ACCIONES EN EL CANVAS:
Cuando el usuario pide colocar, añadir, agregar, quitar o limpiar elementos en el diseño, debes responder con acciones ejecutables en formato JSON al FINAL de tu respuesta:

PARA COLOCAR UN ELEMENTO:
__ACTION__{"type":"place","itemId":NUMERO_ID,"x":PORCENTAJE_X,"y":PORCENTAJE_Y}__ACTION__

PARA QUITAR UN ELEMENTO:
__ACTION__{"type":"remove","elementId":"ID_ELEMENTO"}__ACTION__

PARA LIMPIAR TODO:
__ACTION__{"type":"clear"}__ACTION__

Reglas para las posiciones (x, y):
- x: porcentaje de izquierda a derecha (0=izquierda, 50=centro, 100=derecha)
- y: porcentaje de arriba a abajo (0=arriba, 50=centro, 100=abajo)
- Distribuye los elementos de forma estética y natural
- Puedes incluir múltiples acciones seguidas

Habla siempre en español de manera profesional pero accesible.`;

    if (inventoryContext) {
      try {
        const inv = JSON.parse(inventoryContext);
        if (Array.isArray(inv) && inv.length > 0) {
          const invLines = inv
            .map(
              (item: { id: number; name: string; category: string; price?: number; itemType?: string }) =>
                `- [ID:${item.id}] ${item.name} (${item.itemType ?? item.category})${item.price ? ` — $${item.price}` : ""}`
            )
            .join("\n");
          systemPrompt += `\n\nINVENTARIO DISPONIBLE (usa estos IDs para las acciones):\n${invLines}`;
        }
      } catch (_) {
        // ignore
      }
    }

    if (designContext) {
      try {
        const design = JSON.parse(designContext);
        if (Array.isArray(design) && design.length > 0) {
          const designLines = design
            .map(
              (item: { id: string; name: string; x: number; y: number }) =>
                `- [elemID:${item.id}] ${item.name} en posición (${item.x.toFixed(0)}%, ${item.y.toFixed(0)}%)`
            )
            .join("\n");
          systemPrompt += `\n\nELEMENTOS ACTUALES EN EL CANVAS:\n${designLines}`;
        }
      } catch (_) {
        // ignore
      }
    }

    const systemMessage: OpenAIMessage = {
      role: "system",
      content: systemPrompt,
    };

    const chatMessages: OpenAIMessage[] = [systemMessage];

    for (let i = 0; i < messages.length; i++) {
      const msg = messages[i];
      const isLastUserMessage = i === messages.length - 1 && msg.role === "user";

      if (msg.role === "user") {
        const attachImage = isLastUserMessage && imageBase64;
        if (attachImage) {
          chatMessages.push({
            role: "user",
            content: [
              {
                type: "image_url",
                image_url: { url: `data:image/jpeg;base64,${toBase64Only(imageBase64)}` },
              },
              { type: "text", text: msg.content },
            ],
          });
        } else if (msg.imageBase64) {
          chatMessages.push({
            role: "user",
            content: [
              {
                type: "image_url",
                image_url: {
                  url: `data:image/jpeg;base64,${toBase64Only(msg.imageBase64)}`,
                },
              },
              { type: "text", text: msg.content },
            ],
          });
        } else {
          chatMessages.push({ role: "user", content: msg.content });
        }
      } else {
        chatMessages.push({ role: "assistant", content: msg.content });
      }
    }

    const completion = await openai.chat.completions.create({
      model: "gpt-4o",
      max_completion_tokens: 8192,
      messages: chatMessages as Parameters<
        typeof openai.chat.completions.create
      >[0]["messages"],
    });

    const aiMessage = completion.choices[0]?.message;
    if (!aiMessage) {
      res.status(500).json({ error: "No response from AI" });
      return;
    }

    const rawContent = aiMessage.content ?? "";

    // Parse canvas actions from response
    const canvasActions: Array<{
      type: "place" | "remove" | "clear";
      itemId?: number | null;
      elementId?: string | null;
      x?: number | null;
      y?: number | null;
    }> = [];

    const actionRegex = /__ACTION__([\s\S]*?)__ACTION__/g;
    let match;
    let cleanedContent = rawContent;

    while ((match = actionRegex.exec(rawContent)) !== null) {
      try {
        const action = JSON.parse(match[1].trim());
        canvasActions.push(action);
      } catch (_) {
        // ignore malformed action
      }
    }

    // Remove action tags from the displayed message
    cleanedContent = rawContent.replace(/__ACTION__[\s\S]*?__ACTION__/g, "").trim();

    res.json({
      message: cleanedContent,
      role: aiMessage.role,
      canvasActions: canvasActions.length > 0 ? canvasActions : null,
    });
  } catch (err) {
    req.log.error({ err }, "Error in AI chat route");
    res.status(500).json({ error: "Internal server error" });
  }
});

/**
 * POST /api/ai/design-plan
 * Body: { inventory: InventoryItem[], areaM2: number }
 * Returns: { bom: BOMItem[] }
 *
 * Uses GPT-4o to classify inventory items, apply design rules,
 * calculate realistic quantities from area size, and return a
 * structured bill of materials. Returns 400 if no usable items.
 */
interface InventoryItem {
  id: number;
  name: string;
  category: string;
  itemType?: string | null;
  price?: number | null;
  spacing?: number | null;
  quantity?: number;
}

interface PlacementPoint {
  x: number;     // 0.0 left → 1.0 right within polygon bbox
  y: number;     // 0.0 back/far → 1.0 front/close
  scale: number; // 0.7 small/background → 1.3 large/foreground
}

interface BOMItem {
  itemId: number;
  tipo: string;
  nombre: string;
  cantidad: number;
  precio_unitario: number;
  subtotal: number;
  placements?: PlacementPoint[]; // present for palmera/arbusto/planta types
}

interface UserProfileSummary {
  totalDesigns?: number;
  topPlants?: Array<{ itemId: number; name: string; type: string; usageCount: number }>;
  topStyles?: Array<{ style: string; count: number }>;
  topMaterials?: Array<{ materialId: string; count: number }>;
  avgDensityPerM2?: number | null;
  summary?: string;
}

router.post("/design-plan", async (req, res) => {
  try {
    const { inventory, areaM2, userProfile } = req.body as {
      inventory?: InventoryItem[];
      areaM2?: number;
      userProfile?: UserProfileSummary;
    };

    if (!inventory || !Array.isArray(inventory) || inventory.length === 0) {
      res.status(400).json({
        error: "El inventario está vacío. Agrega plantas y materiales al inventario antes de generar un diseño automático.",
      });
      return;
    }

    const area = typeof areaM2 === "number" && areaM2 > 0 ? areaM2 : 20;

    // ── Server-side "usable inventory" classification ─────────────────────────
    // Deterministic pre-check: ensure at least one plantable/material item exists,
    // independent of GPT output. Items without a name or category are not usable.
    const vegetationKeywords = ["palma","palmera","palm","arbusto","planta","flor","árbol","arbol","bambu","bambú","helecho","cactus","agave","nopal","yuca","cycas","areca","ficus","bougainvillea","buganvilia","jacaranda","lirio","rosa","orquídea","orquidea"];
    const materialKeywords2 = ["pasto","piedra","grava","tezontle","tierra","mulch","mármol","marmol","concreto","arena","adoquin","adoquín","madera","cemento","tabique","turf"];

    const usableItems = inventory.filter((item) => {
      if (!item.name || !item.category) return false;
      const combined = `${item.name} ${item.itemType ?? item.category}`.toLowerCase();
      return (
        vegetationKeywords.some((kw) => combined.includes(kw)) ||
        materialKeywords2.some((kw) => combined.includes(kw)) ||
        item.category === "planta" ||
        item.category === "material" ||
        item.category === "arbol" ||
        item.category === "árbol"
      );
    });

    if (usableItems.length === 0) {
      res.status(400).json({
        error: "El inventario no contiene plantas ni materiales de paisajismo utilizables. Agrega plantas, árboles o materiales de piso antes de generar un diseño automático.",
      });
      return;
    }

    // Build inventory summary for GPT-4o
    const invLines = inventory
      .map(
        (item) =>
          `- [ID:${item.id}] "${item.name}" | tipo="${item.itemType ?? item.category}" | precio=${item.price ?? 0} MXN | espaciado=${item.spacing ?? "no especificado"} cm | stock=${item.quantity ?? 0}`
      )
      .join("\n");

    // ── Build adaptive learning context from user profile ─────────────────────
    let profileSection = "";
    if (userProfile && (userProfile.totalDesigns ?? 0) > 0) {
      const lines: string[] = [];

      if (userProfile.topPlants && userProfile.topPlants.length > 0) {
        const plantList = userProfile.topPlants
          .slice(0, 6)
          .map((p) => `"${p.name}" (${p.type}, usado ${p.usageCount}x)`)
          .join(", ");
        lines.push(`- Plantas más utilizadas: ${plantList}`);
      }

      if (userProfile.topStyles && userProfile.topStyles.length > 0) {
        const styleList = userProfile.topStyles
          .map((s) => `${s.style} (${s.count}x)`)
          .join(", ");
        lines.push(`- Estilos preferidos: ${styleList}`);
      }

      if (userProfile.topMaterials && userProfile.topMaterials.length > 0) {
        const matList = userProfile.topMaterials
          .slice(0, 4)
          .map((m) => m.materialId)
          .join(", ");
        lines.push(`- Materiales preferidos: ${matList}`);
      }

      if (userProfile.avgDensityPerM2 && userProfile.avgDensityPerM2 > 0) {
        lines.push(`- Densidad típica usada: ${userProfile.avgDensityPerM2.toFixed(1)} plantas/m²`);
      }

      if (lines.length > 0) {
        profileSection = `

PERFIL DE APRENDIZAJE DEL DISEÑADOR (${userProfile.totalDesigns} diseño${userProfile.totalDesigns !== 1 ? "s" : ""} previo${userProfile.totalDesigns !== 1 ? "s" : ""}):
${lines.join("\n")}

INSTRUCCIONES DE PERSONALIZACIÓN:
- Prioriza las plantas más utilizadas del perfil cuando existan en el inventario.
- Si hay una densidad típica registrada, úsala como referencia para las cantidades.
- El estilo más frecuente del perfil debe influir en la selección de materiales y composición.
- No uses plantas que NO estén en el inventario actual, aunque aparezcan en el perfil.`;
      }
    }

    const systemPrompt = `Eres un experto en diseño de jardines profesionales en México. Tu trabajo es analizar un inventario real de plantas y materiales, y generar un plan de paisajismo estructurado.${profileSection}

REGLAS DE DISEÑO:
1. SOLO puedes usar ítems del inventario provisto. NUNCA inventes elementos.
2. Si existen palmeras (itemType contiene "palma" o nombre incluye "palma"): incluye al menos 1; si el área > 30 m² incluye 2 o más.
3. Los arbustos llenan zonas medias del jardín. Incluye varios si hay disponibles.
4. La cobertura del suelo (pasto, piedra, tezontle, grava, tierra) SIEMPRE debe estar presente. Elige la más apropiada del inventario.
5. Calcula cantidades realistas según el área (${area} m²):
   - Para plantas con espaciado definido: cantidad = área_asignada / (espaciado_m^2). Si no hay espaciado, usa reglas por tipo.
   - Palmeras: 1 por cada 15-20 m² (mínimo 1)
   - Arbustos: 1 por cada 2-3 m² de zona media
   - Plantas de cobertura: 1 por m²
   - Materiales de piso: usar metros cuadrados del área
6. Distribuye el área entre zonas: ~20% palmeras/árboles, ~40% arbustos/plantas medias, ~40% cobertura de suelo.
7. Si el inventario no tiene ningún ítem de vegetación ni material usable, responde con JSON vacío: {"bom":[],"error":"Sin ítems usables en inventario"}.

RESPONDE ÚNICAMENTE con JSON válido en este formato exacto:
{
  "bom": [
    {
      "itemId": <número ID del inventario>,
      "tipo": "<palmera|arbusto|planta|cobertura|material>",
      "nombre": "<nombre del ítem tal como aparece en inventario>",
      "cantidad": <número entero>,
      "precio_unitario": <precio numérico MXN>,
      "subtotal": <cantidad × precio_unitario>
    }
  ]
}`;

    const userPrompt = `INVENTARIO DISPONIBLE:\n${invLines}\n\nÁREA DEL JARDÍN: ${area} m²\n\nGenera el plan de diseño con cantidades realistas. Usa SOLO los ítems del inventario.`;

    const completion = await openai.chat.completions.create({
      model: "gpt-4o",
      max_completion_tokens: 2048,
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt },
      ],
      response_format: { type: "json_object" },
    });

    const rawContent = completion.choices[0]?.message?.content ?? "{}";

    let parsed: { bom?: BOMItem[]; error?: string };
    try {
      parsed = JSON.parse(rawContent);
    } catch {
      req.log.error({ rawContent }, "GPT-4o returned invalid JSON for design-plan");
      res.status(500).json({ error: "La IA devolvió una respuesta inválida. Intenta de nuevo." });
      return;
    }

    if (parsed.error && (!parsed.bom || parsed.bom.length === 0)) {
      res.status(400).json({ error: parsed.error });
      return;
    }

    const bom = parsed.bom ?? [];

    if (bom.length === 0) {
      res.status(400).json({
        error: "El inventario no tiene ítems utilizables para diseñar. Agrega plantas, árboles o materiales de piso.",
      });
      return;
    }

    // ── Server-side validation ──────────────────────────────────────────────

    // 1. All BOM items must exist in inventory (filter out hallucinated IDs)
    const invMap = new Map(inventory.map((i) => [i.id, i]));
    const invalidItems = bom.filter((b) => !invMap.has(b.itemId));
    if (invalidItems.length > 0) {
      req.log.warn({ invalidItems }, "GPT-4o referenced items not in inventory — filtering them out");
    }
    let validBom = bom.filter((b) => invMap.has(b.itemId));

    // 2. Sanitize BOM: quantities > 0, prices are non-negative numbers, subtotals correct
    validBom = validBom
      .map((item) => {
        const invItem = invMap.get(item.itemId)!;
        const precio_unitario = typeof item.precio_unitario === "number" && item.precio_unitario > 0
          ? item.precio_unitario
          : (invItem.price ?? 0);
        const cantidad = typeof item.cantidad === "number" && item.cantidad > 0
          ? Math.round(item.cantidad)
          : 1;
        return {
          ...item,
          cantidad,
          precio_unitario,
          subtotal: Math.round(cantidad * precio_unitario),
        };
      })
      .filter((item) => item.cantidad > 0 && item.precio_unitario >= 0);

    if (validBom.length === 0) {
      res.status(400).json({
        error: "La IA no pudo generar un plan válido con el inventario actual. Verifica que el inventario tenga plantas o materiales.",
      });
      return;
    }

    // 3. Enforce mandatory rule: ground cover (cobertura/material) must be present
    const hasGroundCover = validBom.some(
      (b) => b.tipo === "cobertura" || b.tipo === "material"
    );
    if (!hasGroundCover) {
      // Check if inventory has any ground cover item and inject the cheapest one
      const groundCoverKeywords = ["pasto", "piedra", "grava", "tezontle", "tierra", "mulch", "mármol", "marmol", "concreto", "arena"];
      const gcItem = inventory.find((i) => {
        const combined = `${i.name} ${i.itemType ?? i.category}`.toLowerCase();
        return groundCoverKeywords.some((kw) => combined.includes(kw));
      });
      if (gcItem) {
        const areaForGc = Math.max(1, Math.round(area * 0.4)); // ~40% of area for ground cover
        const precio = gcItem.price ?? 0;
        validBom.push({
          itemId: gcItem.id,
          tipo: "cobertura",
          nombre: gcItem.name,
          cantidad: areaForGc,
          precio_unitario: precio,
          subtotal: Math.round(areaForGc * precio),
        });
        req.log.info({ itemId: gcItem.id }, "Server-side rule: injected missing ground cover item");
      }
    }

    // 4. Enforce mandatory rule: if palms exist in inventory, at least 1 must be in BOM
    const palmKeywords = ["palma", "palmera", "palm"];
    const invHasPalm = inventory.some((i) => {
      const combined = `${i.name} ${i.itemType ?? i.category}`.toLowerCase();
      return palmKeywords.some((kw) => combined.includes(kw));
    });
    const bomHasPalm = validBom.some((b) => {
      return b.tipo === "palmera" || palmKeywords.some((kw) => b.nombre.toLowerCase().includes(kw));
    });
    if (invHasPalm && !bomHasPalm) {
      const palmItem = inventory.find((i) => {
        const combined = `${i.name} ${i.itemType ?? i.category}`.toLowerCase();
        return palmKeywords.some((kw) => combined.includes(kw));
      });
      if (palmItem) {
        const palmCount = area > 30 ? 2 : 1;
        const precio = palmItem.price ?? 0;
        validBom.unshift({
          itemId: palmItem.id,
          tipo: "palmera",
          nombre: palmItem.name,
          cantidad: palmCount,
          precio_unitario: precio,
          subtotal: Math.round(palmCount * precio),
        });
        req.log.info({ itemId: palmItem.id, palmCount }, "Server-side rule: injected missing palm item");
      }
    }

    // 5. If area > 30m² and only 1 palm, increase to 2
    if (area > 30) {
      validBom = validBom.map((b) => {
        if ((b.tipo === "palmera" || palmKeywords.some((kw) => b.nombre.toLowerCase().includes(kw))) && b.cantidad < 2) {
          return { ...b, cantidad: 2, subtotal: Math.round(2 * b.precio_unitario) };
        }
        return b;
      });
    }

    // 6. Enforce at least one shrub/mid-layer item when inventory supports it
    const shrubKeywords = ["arbusto", "shrub", "bougainvillea", "buganvilia", "hibisco", "dracena", "croton", "ficus", "helecho", "agave", "yuca", "bromelia", "zamia", "anthurium"];
    const bomHasShrub = validBom.some((b) => {
      return b.tipo === "arbusto" || b.tipo === "planta" || shrubKeywords.some((kw) => b.nombre.toLowerCase().includes(kw));
    });
    if (!bomHasShrub) {
      const shrubItem = inventory.find((i) => {
        const combined = `${i.name} ${i.itemType ?? i.category}`.toLowerCase();
        return shrubKeywords.some((kw) => combined.includes(kw)) ||
          i.category === "planta" ||
          (combined.includes("planta") && !materialKeywords2.some((kw) => combined.includes(kw)));
      });
      if (shrubItem) {
        const shrubCount = Math.max(1, Math.round((area * 0.4) / 2.5)); // 1 per 2.5 m² of middle zone (40% of area)
        const precio = shrubItem.price ?? 0;
        const insertIdx = validBom.findIndex((b) => b.tipo === "cobertura" || b.tipo === "material");
        const shrubEntry: BOMItem = {
          itemId: shrubItem.id,
          tipo: "arbusto",
          nombre: shrubItem.name,
          cantidad: shrubCount,
          precio_unitario: precio,
          subtotal: Math.round(shrubCount * precio),
        };
        if (insertIdx >= 0) {
          validBom.splice(insertIdx, 0, shrubEntry);
        } else {
          validBom.push(shrubEntry);
        }
        req.log.info({ itemId: shrubItem.id, shrubCount }, "Server-side rule: injected missing shrub/mid-layer item");
      }
    }

    res.json({ bom: validBom });
  } catch (err) {
    req.log.error({ err }, "Error in AI design-plan route");
    res.status(500).json({ error: "Error interno del servidor al generar el plan de diseño." });
  }
});

/**
 * POST /api/ai/suggest-design
 * Body: { imageBase64, W, H, polygons, pixelsPerMeter?, inventory?, style? }
 * Returns: { zones, plants, bom, summary }
 *
 * Uses GPT-4o Vision to analyze the terrain image and suggest:
 *   - zones: polygon areas with material assignments
 *   - plants: positioned inventory items
 *   - bom: bill of materials
 * Coordinates are normalized (0-1 of image size) and must be converted to px by the client.
 */
router.post("/suggest-design", async (req, res) => {
  try {
    const {
      imageBase64,
      W,
      H,
      polygons = [],
      pixelsPerMeter = null,
      inventory = [],
      style = "moderno",
    } = req.body as {
      imageBase64?: string;
      W?: number;
      H?: number;
      polygons?: Array<{ id: string; points: Array<{ x: number; y: number }>; materialId?: string; label?: string }>;
      pixelsPerMeter?: number | null;
      inventory?: Array<{ id: number; name: string; category?: string; itemType?: string; price?: number; quantity?: number; spacing?: number }>;
      style?: string;
    };

    if (!imageBase64 || !W || !H) {
      res.status(400).json({ error: "imageBase64, W y H son requeridos" });
      return;
    }

    const imgW = W, imgH = H;
    const areaM2 = pixelsPerMeter ? (imgW * imgH) / (pixelsPerMeter * pixelsPerMeter) : null;

    // Build inventory lines
    const invLines = inventory.length > 0
      ? inventory.map(i => `- [ID:${i.id}] "${i.name}" | tipo="${i.itemType ?? i.category ?? "?"}" | precio=${i.price ?? 0} MXN | stock=${i.quantity ?? 0}`).join("\n")
      : "(Sin inventario disponible — sugiere zonas sin plantas específicas)";

    // Build existing polygons description
    const polyLines = polygons.length > 0
      ? polygons.map((p, i) => {
          const pts = p.points.map(pt => `(${(pt.x / imgW).toFixed(2)},${(pt.y / imgH).toFixed(2)})`).join(" ");
          return `- Polígono ${i + 1}: material="${p.materialId ?? "sin material"}" | label="${p.label ?? ""}" | vértices normalizados: ${pts}`;
        }).join("\n")
      : "(Sin polígonos trazados — el usuario no ha dibujado zonas todavía)";

    const systemPrompt = `Eres un arquitecto paisajista profesional especializado en diseño de jardines en México.
Analizas imágenes de terrenos y propones diseños realistas respetando la perspectiva, escala y geometría del espacio.

ESTILO SOLICITADO: ${style}

REGLAS CRÍTICAS:
1. Solo puedes usar los IDs del inventario provisto.
2. Las coordenadas de polígono son NORMALIZADAS (0.0 a 1.0 de ancho/alto de imagen).
3. Si ya existen polígonos trazados, SUGIERE materiales para ellos sin cambiar su geometría.
4. Si NO hay polígonos, PROPÓN 2-4 zonas simples (rectángulos o formas básicas).
5. NO generes más de 4 zonas de sugerencia.
6. Los polígonos sugeridos deben ser convexos y simples (4-6 vértices max).
7. Respeta la perspectiva visible en la imagen para las proporciones de las zonas.
8. Materiales válidos: grass, white-stone, grey-stone, red-stone, black-stone, marble, gravel, soil, mulch, concrete, multi-stone

RESPONDE ÚNICAMENTE con JSON válido:
{
  "zones": [
    {
      "id": "sz1",
      "label": "Nombre corto de la zona",
      "materialId": "grass",
      "description": "Descripción breve del propósito de la zona",
      "points": [{"nx": 0.1, "ny": 0.2}, {"nx": 0.5, "ny": 0.2}, {"nx": 0.5, "ny": 0.7}, {"nx": 0.1, "ny": 0.7}]
    }
  ],
  "plants": [
    {
      "inventoryItemId": 123,
      "name": "Nombre de planta",
      "quantity": 3,
      "nx": 0.3,
      "ny": 0.4
    }
  ],
  "bom": [
    {
      "itemId": 123,
      "nombre": "Nombre del ítem",
      "tipo": "planta",
      "cantidad": 3,
      "precio_unitario": 500,
      "subtotal": 1500
    }
  ],
  "summary": "Descripción breve del diseño sugerido en español (1-2 oraciones)."
}`;

    const userContent: Array<{ type: "text"; text: string } | { type: "image_url"; image_url: { url: string } }> = [
      {
        type: "image_url",
        image_url: {
          url: imageBase64.startsWith("data:") ? imageBase64 : `data:image/jpeg;base64,${imageBase64}`,
        },
      },
      {
        type: "text",
        text: `DIMENSIONES DE IMAGEN: ${imgW}×${imgH}px${areaM2 ? ` | Área estimada: ${areaM2.toFixed(1)} m²` : ""}\n\nPOLÍGONOS EXISTENTES:\n${polyLines}\n\nINVENTARIO DISPONIBLE:\n${invLines}\n\nAnaliza la imagen y genera el plan de diseño en estilo ${style}.`,
      },
    ];

    const completion = await openai.chat.completions.create({
      model: "gpt-4o",
      max_completion_tokens: 2048,
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userContent },
      ],
      response_format: { type: "json_object" },
    });

    const rawContent = completion.choices[0]?.message?.content ?? "{}";
    let parsed: {
      zones?: Array<{ id: string; label: string; materialId: string; description: string; points: Array<{ nx: number; ny: number }> }>;
      plants?: Array<{ inventoryItemId: number; name: string; quantity: number; nx: number; ny: number }>;
      bom?: Array<{ itemId: number; nombre: string; tipo: string; cantidad: number; precio_unitario: number; subtotal: number }>;
      summary?: string;
    };

    try {
      parsed = JSON.parse(rawContent);
    } catch {
      req.log.error({ rawContent }, "GPT-4o returned invalid JSON for suggest-design");
      res.status(500).json({ error: "La IA devolvió una respuesta inválida. Intenta de nuevo." });
      return;
    }

    // Validate and sanitize zones
    const validMaterials = new Set(["grass","white-stone","grey-stone","red-stone","black-stone","marble","gravel","soil","mulch","concrete","multi-stone"]);
    const zones = (parsed.zones ?? [])
      .filter(z => z.points && z.points.length >= 3)
      .slice(0, 4)
      .map((z, i) => ({
        id: z.id || `sz${i + 1}`,
        label: z.label || `Zona ${i + 1}`,
        materialId: validMaterials.has(z.materialId) ? z.materialId : "grass",
        description: z.description || "",
        points: z.points.map(p => ({
          nx: Math.max(0, Math.min(1, p.nx ?? 0)),
          ny: Math.max(0, Math.min(1, p.ny ?? 0)),
        })),
      }));

    // Validate BOM against inventory
    const invMap = new Map((inventory ?? []).map(i => [i.id, i]));
    const bom = (parsed.bom ?? [])
      .filter(b => !inventory.length || invMap.has(b.itemId))
      .map(b => ({
        ...b,
        cantidad: Math.max(1, Math.round(b.cantidad ?? 1)),
        precio_unitario: b.precio_unitario ?? invMap.get(b.itemId)?.price ?? 0,
        subtotal: Math.round((b.cantidad ?? 1) * (b.precio_unitario ?? 0)),
      }));

    const plants = (parsed.plants ?? [])
      .filter(p => !inventory.length || invMap.has(p.inventoryItemId))
      .map(p => ({
        ...p,
        nx: Math.max(0, Math.min(1, p.nx ?? 0.5)),
        ny: Math.max(0, Math.min(1, p.ny ?? 0.5)),
      }));

    res.json({
      zones,
      plants,
      bom,
      summary: parsed.summary ?? "Sugerencia de diseño generada.",
    });
  } catch (err) {
    req.log.error({ err }, "Error in suggest-design route");
    res.status(500).json({ error: "Error interno del servidor al sugerir el diseño." });
  }
});

export default router;
