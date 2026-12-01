import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { collection, getDb, generateId, nowIso, slugify, doc, getDoc, getDocs, setDoc } from "./firestore.js";
import { assertValidRecipe } from "./validation.js";

// Zod schemas for ingredients/steps mirror schema.json closed enums
const unitEnum = z.enum(["g", "kg", "ml", "l", "tsp", "tbsp", "piece", "pinch"]);
const servingsUnitEnum = z.enum(["people", "servings"]);

const METADATA_ID = "metadata";

// Hex colour: #RGB or #RRGGBB
const hexColorRe = /^#([0-9A-Fa-f]{3}|[0-9A-Fa-f]{6})$/;
// Single emoji: exactly one codepoint with the Emoji property
const singleEmojiRe = /^\p{Emoji}$/u;

const tagDefSchema = z.object({
  name: z.string().min(1).describe("Tag name — non-empty, unique within the cookbook"),
  color: z.string().regex(hexColorRe).describe("Tag colour as hex, e.g. #406D68"),
  emoji: z.string().regex(singleEmojiRe).optional().describe("Single emoji for grid display"),
});

type TagDef = z.infer<typeof tagDefSchema>;

const ingredientSchema = z.object({
  id: z.string().optional().describe("Ingredient ID, auto-generated as ing_N if omitted"),
  name: z.string().min(1).describe("Ingredient name"),
  amount: z.number().describe("Amount relative to servings.base"),
  unit: unitEnum.describe("Unit from closed enum"),
  notes: z.string().nullable().optional().describe("Preparation notes or null"),
});

const stepTimerSchema = z
  .object({
    durationSeconds: z.number().int().positive(),
    label: z.string().min(1),
  })
  .nullable()
  .optional();

const stepSchema = z.object({
  id: z.string().optional().describe("Step ID, auto-generated as step_N if omitted"),
  order: z.number().int().positive().describe("Step order number (1,2,3...)"),
  title: z.string().optional().describe("Short title for quick reference"),
  text: z.string().min(1).describe("Step description; ingredient names in brackets e.g. [onions]"),
  timer: stepTimerSchema.describe("Optional timer"),
  ingredientRefs: z.array(z.string()).optional().describe("Ingredient IDs relevant to this step"),
});

const baseRecipeInput = {
  title: z.string().min(1).describe("Recipe title"),
  sourceUrl: z.string().url().optional().describe("Original source URL (requires sourceName)"),
  url: z.string().url().optional().describe("Alias for sourceUrl — requires sourceName"),
  sourceName: z.string().optional().describe("Source publication, e.g. 'The Guardian'"),
  tags: z.array(z.string()).optional().describe("Flat array of labels"),
  servings: z
    .object({
      base: z.number().positive().describe("Base serving count"),
      unit: servingsUnitEnum,
    })
    .optional(),
  timing: z
    .object({
      prepMinutes: z.number().int().min(0).optional(),
      cookMinutes: z.number().int().min(0).optional(),
      totalMinutes: z.number().int().min(0).optional(),
    })
    .optional(),
  ingredients: z.array(ingredientSchema).min(1).describe("List of ingredients — unit must be in closed enum"),
  steps: z.array(stepSchema).min(1).describe("List of cooking steps"),
};

function hasSourceUrlWithoutName(data: Record<string, unknown>): boolean {
  const urlVal = (data.sourceUrl as string) || (data.url as string);
  const hasUrl = typeof urlVal === 'string' && urlVal.trim() !== '';
  if (!hasUrl) return false;
  const nameVal = data.sourceName as unknown;
  const hasName = typeof nameVal === 'string' && String(nameVal).trim() !== '';
  return !hasName;
}

function validateSourceFields(data: Record<string, unknown>): string | null {
  if (hasSourceUrlWithoutName(data)) {
    return 'sourceUrl/url requires sourceName — url without source name is not allowed';
  }
  return null;
}

function normalizeRecipeForValidation(input: Record<string, unknown>): Record<string, unknown> {
  // Ensure ingredients/steps have ids and defaults; coerce notes null etc.
  const ingredients = (input.ingredients as unknown[]) as Record<string, unknown>[];
  const steps = (input.steps as unknown[]) as Record<string, unknown>[];

  const normIngredients = ingredients.map((ing, idx) => ({
    id: (ing.id as string) || `ing_${idx + 1}`,
    name: ing.name,
    amount: ing.amount,
    unit: ing.unit,
    notes: ing.notes ?? null,
  }));

  const normSteps = steps.map((s, idx) => ({
    id: (s.id as string) || `step_${idx + 1}`,
    order: s.order ?? idx + 1,
    title: (s.title as string) || undefined,
    text: s.text,
    timer: (s.timer as unknown) ?? null,
    ingredientRefs: (s.ingredientRefs as string[]) ?? [],
  }));

  return {
    ...input,
    ingredients: normIngredients,
    steps: normSteps,
  };
}

/** Read the cookbook's tag definitions from its metadata document.
 * Returns null when the metadata document does not exist. */
async function getStoredTagDefs(collectionName: string): Promise<TagDef[] | null> {
  const col = collection(getDb(), collectionName);
  const snap = await getDoc(doc(col, METADATA_ID));
  if (!snap.exists()) return null;
  const data = snap.data() as Record<string, unknown>;
  const tags = data.tags;
  if (!Array.isArray(tags)) return [];
  return tags.filter(
    (t): t is TagDef =>
      t && typeof t === "object" && typeof (t as Record<string, unknown>).name === "string",
  ) as TagDef[];
}

/** Validate a full set of tag definitions (names non-empty after trim,
 * unique case-insensitively, colour hex, emoji single if present). */
function validateTagDefList(tagDefs: unknown[]): string | null {
  if (!Array.isArray(tagDefs)) return "tags must be an array of { name, color, emoji? }";
  const seen = new Set<string>();
  for (const [idx, raw] of tagDefs.entries()) {
    const parsed = tagDefSchema.safeParse(raw);
    if (!parsed.success) {
      return `tags[${idx}] is invalid: ${parsed.error.errors.map((e) => e.message).join(", ")}`;
    }
    const { name, color } = parsed.data;
    const key = name.trim().toLowerCase();
    if (!key) return `tags[${idx}]: name must not be empty`;
    if (seen.has(key)) return `tags[${idx}]: duplicate tag name "${name}"`;
    seen.add(key);
    // color already validated by the hex regex in the schema
    void color;
  }
  return null;
}

/** Validate recipe tag names against the cookbook's defined tag names.
 * Returns null when all tags are allowed, or an error message listing allowed tags. */
function validateRecipeTags(recipeTags: unknown[], tagDefs: TagDef[]): string | null {
  const allowed = new Set(tagDefs.map((t) => t.name.trim().toLowerCase()));
  if (allowed.size === 0) {
    // No tags defined for this cookbook — any tag is out of range.
    for (const tag of recipeTags ?? []) {
      if (tag != null && String(tag).trim() !== "") {
        return `Tag "${String(tag)}" is not defined for this cookbook (no tags are defined).`;
      }
    }
    return null;
  }
  for (const tag of recipeTags ?? []) {
    if (tag == null) continue;
    const name = String(tag).trim();
    if (name === "") continue;
    if (!allowed.has(name.toLowerCase())) {
      return `Tag "${name}" is not defined for this cookbook. Allowed tags: ${[...allowed].join(", ")}.`;
    }
  }
  return null;
}

export function createMcpServer(collectionName: string): McpServer {
  const server = new McpServer({
    name: "yes-chef-recipes",
    version: "0.1.0",
  });

  if (!collectionName || !collectionName.trim() || collectionName.includes("/")) {
    throw new Error("collectionName is required — provide cookbook code as Bearer token");
  }

  const getColForRequest = async () => collection(getDb(), collectionName);

  // ── create_recipe ──────────────────────────────────────────────
  server.tool(
    "create_recipe",
    "Create a new recipe from scratch in Firestore. Validates against schema.json (closed unit enums, required title/ingredients/steps). Generates id and timestamps. Returns the created document.",
    {
      id: z.string().optional().describe("Optional document ID (slug). If omitted, generated from title."),
      ...baseRecipeInput,
    },
    async (args) => {
      try {
        const { id: requestedId, ...rest } = args as Record<string, unknown> & { id?: string };

        const title = rest.title as string;
        if (!title) {
          return { content: [{ type: "text", text: "title is required" }], isError: true };
        }

        let docId = requestedId?.trim() || slugify(title);
        if (!docId) docId = generateId(title);
        docId = docId.toLowerCase().replace(/[^a-z0-9-_]/g, "-").replace(/--+/g, "-").replace(/^-|-$/g, "");
        if (!docId) docId = generateId(title);

        const now = nowIso();
        let candidate: Record<string, unknown> = {
          id: docId,
          ...normalizeRecipeForValidation(rest as Record<string, unknown>),
          createdAt: now,
          updatedAt: now,
        };

        // Enforce sourceUrl/url requires sourceName (issue #1)
        const sourceErr = validateSourceFields(candidate);
        if (sourceErr) {
          return { content: [{ type: "text", text: `Validation failed: ${sourceErr}` }], isError: true };
        }

        // Validate before any Firestore I/O so callers get schema errors without needing emulator
        try {
          assertValidRecipe(candidate);
        } catch (e) {
          const msg = (e as Error).message;
          return { content: [{ type: "text", text: `Validation failed: ${msg}` }], isError: true };
        }

        // Reject recipe tags outside the cookbook's defined tag range (issue #6)
        const tagDefs = await getStoredTagDefs(collectionName);
        if (tagDefs) {
          const tagErr = validateRecipeTags(Array.isArray(candidate.tags) ? candidate.tags : [], tagDefs);
          if (tagErr) {
            return { content: [{ type: "text", text: `Validation failed: ${tagErr}` }], isError: true };
          }
        }

        const col = await getColForRequest();
        const existing = await getDoc(doc(col, docId));
        if (existing.exists()) {
          docId = `${docId}-${Math.random().toString(36).slice(2, 6)}`;
          candidate = { ...candidate, id: docId };
        }

        await setDoc(doc(col, docId), candidate as Record<string, unknown>);
        return {
          content: [{ type: "text", text: JSON.stringify({ id: docId, ...candidate }, null, 2) }],
        };
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        return { content: [{ type: "text", text: `Firestore error: ${msg}` }], isError: true };
      }
    }
  );

  // ── update_recipe ──────────────────────────────────────────────
  server.tool(
    "update_recipe",
    "Update an existing recipe by ID in Firestore. Provide `id` and `updates` (partial recipe fields) or a full recipe payload via `recipe`. Merges with existing document, re-validates against schema.json, bumps updatedAt, and returns the updated document.",
    {
      id: z.string().min(1).describe("Existing document ID"),
      updates: z
        .object({
          title: z.string().min(1).optional(),
          sourceUrl: z.string().url().optional(),
          url: z.string().url().optional(),
          sourceName: z.string().optional(),
          tags: z.array(z.string()).optional(),
          servings: z
            .object({
              base: z.number().positive(),
              unit: servingsUnitEnum,
            })
            .optional(),
          timing: z
            .object({
              prepMinutes: z.number().int().min(0).optional(),
              cookMinutes: z.number().int().min(0).optional(),
              totalMinutes: z.number().int().min(0).optional(),
            })
            .optional(),
          ingredients: z.array(ingredientSchema).optional(),
          steps: z.array(stepSchema).optional(),
        })
        .optional()
        .describe("Partial fields to merge into existing recipe"),
      recipe: z
        .record(z.unknown())
        .optional()
        .describe(
          "Alternative: full recipe object to replace/merge (same shape as create_recipe input). If provided, `updates` is ignored."
        ),
    },
    async ({ id, updates, recipe }) => {
      try {
        const col = await getColForRequest();
        const ref = doc(col, id);
        const snap = await getDoc(ref);
        if (!snap.exists()) {
          return { content: [{ type: "text", text: `Not found: no recipe with id "${id}"` }], isError: true };
        }
        const existing = snap.data() as Record<string, unknown>;
        const patch: Record<string, unknown> =
          (recipe as Record<string, unknown>) ?? (updates as Record<string, unknown>) ?? {};

        if (!patch || Object.keys(patch).length === 0) {
          return { content: [{ type: "text", text: "No updates provided. Supply `updates` or `recipe`." }], isError: true };
        }

        let merged: Record<string, unknown> = {
          ...existing,
          ...patch,
          id,
          updatedAt: nowIso(),
          createdAt: existing.createdAt,
        };

        if (patch.ingredients || patch.steps) {
          merged = normalizeRecipeForValidation(merged);
          merged.id = id;
          merged.createdAt = existing.createdAt;
          merged.updatedAt = nowIso();
        }

        // Enforce sourceUrl/url requires sourceName for updates as well (issue #1)
        const updateSourceErr = validateSourceFields(merged);
        if (updateSourceErr) {
          return { content: [{ type: "text", text: `Validation failed: ${updateSourceErr}` }], isError: true };
        }

        try {
          assertValidRecipe(merged);
        } catch (e) {
          const msg = (e as Error).message;
          return { content: [{ type: "text", text: `Validation failed: ${msg}` }], isError: true };
        }

        // Reject recipe tags outside the cookbook's defined tag range when tags are set (issue #6)
        if (patch.tags !== undefined) {
          const tagDefs = await getStoredTagDefs(collectionName);
          if (tagDefs) {
            const tagErr = validateRecipeTags(Array.isArray(merged.tags) ? merged.tags : [], tagDefs);
            if (tagErr) {
              return { content: [{ type: "text", text: `Validation failed: ${tagErr}` }], isError: true };
            }
          }
        }

        await setDoc(ref, merged as Record<string, unknown>);
        return { content: [{ type: "text", text: JSON.stringify(merged, null, 2) }] };
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        return { content: [{ type: "text", text: `Firestore error: ${msg}` }], isError: true };
      }
    }
  );

  // ── search_recipes ─────────────────────────────────────────────
  server.tool(
    "search_recipes",
    "Search existing recipes by keyword, matching against title, tags, and step descriptions (step text + step title). Case-insensitive substring search. Requires Firestore read. Returns matching recipes (optionally limited). Firestore has no native full-text index, so search is performed in-memory after fetching the collection — suitable for cookbook-sized collections.",
    {
      keyword: z.string().min(1).describe("Keyword to search for (e.g. 'tomato', 'egg', 'cocktail')"),
      limit: z
        .number()
        .int()
        .min(1)
        .max(100)
        .optional()
        .describe("Max results to return (default 20, max 100)"),
      field: z
        .enum(["title", "tags", "steps", "all"])
        .optional()
        .describe("Restrict search to `title`, `tags`, or `steps` only, or `all` (default)"),
    },
    async ({ keyword, limit, field }) => {
      try {
        const col = await getColForRequest();
        const snap = await getDocs(col);
      const q = keyword.toLowerCase();
      const scope = field ?? "all";
      const max = limit ?? 20;

      type Hit = { id: string; title: string; matchedIn: string[]; recipe: unknown };

      const hits: Hit[] = [];
      for (const doc of snap.docs) {
        const data = doc.data() as Record<string, unknown>;
        const title = String(data.title ?? "");
        const steps = (data.steps ?? []) as Array<Record<string, unknown>>;
        const tags = (data.tags ?? []) as string[];
        const matchedIn: string[] = [];

        if (scope === "title" || scope === "all") {
          if (title.toLowerCase().includes(q)) matchedIn.push("title");
        }
        if (scope === "tags" || scope === "all") {
          for (const tag of tags) {
            if (String(tag).toLowerCase().includes(q)) {
              matchedIn.push(`tags:${String(tag)}`);
              break;
            }
          }
        }
        if (scope === "steps" || scope === "all") {
          for (const s of steps) {
            const text = String(s.text ?? "");
            const stitle = String(s.title ?? "");
            if (text.toLowerCase().includes(q) || stitle.toLowerCase().includes(q)) {
              matchedIn.push(`steps[${s.order ?? "?"}]`);
              break; // one hit per recipe enough to count; include detail below
            }
          }
        }
        if (matchedIn.length > 0) {
          // Collect which steps/tags actually matched for richer output (respect scope)
          const stepHits =
            scope === "steps" || scope === "all"
              ? steps
                  .filter((s) => {
                    const t = `${String(s.text ?? "")} ${String(s.title ?? "")}`.toLowerCase();
                    return t.includes(q);
                  })
                  .map((s) => `step ${s.order}: ${String(s.title ?? "").trim() || String(s.text).slice(0, 80)}`)
              : [];
          const tagHits =
            scope === "tags" || scope === "all"
              ? tags.filter((t) => String(t).toLowerCase().includes(q)).map((t) => `tags: ${String(t)}`)
              : [];
          const titleHits = matchedIn.filter((m) => m === "title");

          hits.push({
            id: doc.id,
            title,
            matchedIn: stepHits.length || tagHits.length ? [...titleHits, ...tagHits, ...stepHits] : matchedIn,
            recipe: data,
          });
        }
        if (hits.length >= max) break;
      }

      if (hits.length === 0) {
        return {
          content: [{ type: "text", text: `No recipes found for keyword "${keyword}" (searched ${snap.size} recipes, scope=${scope}).` }],
        };
      }

      // Return compact list plus full docs; clients can choose what to render
      const compact = hits.map((h) => ({
        id: h.id,
        title: h.title,
        matchedIn: h.matchedIn,
      }));

        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(
                {
                  keyword,
                  scope,
                  totalInCollection: snap.size,
                  returned: hits.length,
                  results: compact,
                  recipes: hits.map((h) => h.recipe),
                },
                null,
                2
              ),
            },
          ],
        };
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        return { content: [{ type: "text", text: `Firestore error: ${msg}` }], isError: true };
      }
    }
  );

  // ── get_tags ──────────────────────────────────────────────
  server.tool(
    "get_tags",
    "Return the cookbook's tag definitions from its metadata document. Each tag has a mandatory name and hex colour, plus an optional single emoji used for grid display.",
    {},
    async () => {
      try {
        const tagDefs = await getStoredTagDefs(collectionName);
        if (tagDefs === null) {
          return { content: [{ type: "text", text: "No cookbook metadata document exists yet. Tags are not defined." }] };
        }
        return {
          content: [{ type: "text", text: JSON.stringify({ tags: tagDefs ?? [], count: (tagDefs ?? []).length }, null, 2) }],
        };
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        return { content: [{ type: "text", text: `Firestore error: ${msg}` }], isError: true };
      }
    }
  );

  // ── set_tags ──────────────────────────────────────────────
  server.tool(
    "set_tags",
    "Replace the cookbook's full set of tag definitions in its metadata document. The metadata document must already exist (tags are created/updated/deleted here; related recipes are not touched). Each tag needs a unique name (case-insensitive) and a hex colour; a single emoji is optional.",
    {
      tags: z.array(tagDefSchema).describe("Full set of tag definitions — replaces any existing tags"),
    },
    async ({ tags }) => {
      try {
        const tagDefs = await getStoredTagDefs(collectionName);
        if (tagDefs === null) {
          return { content: [{ type: "text", text: "Cannot set tags: cookbook metadata document does not exist yet. Create the cookbook/metadata first." }], isError: true };
        }
        const listErr = validateTagDefList(tags ?? []);
        if (listErr) {
          return { content: [{ type: "text", text: `Validation failed: ${listErr}` }], isError: true };
        }
        const col = await getColForRequest();
        const ref = doc(col, METADATA_ID);
        await setDoc(ref, { tags: tags ?? [], updatedAt: nowIso() }, { merge: true });
        return {
          content: [{ type: "text", text: JSON.stringify({ tags: tags ?? [], count: (tags ?? []).length }, null, 2) }],
        };
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        return { content: [{ type: "text", text: `Firestore error: ${msg}` }], isError: true };
      }
    }
  );

  return server;
}
