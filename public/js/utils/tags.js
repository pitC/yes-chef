export function extractAllTags(recipes) {
  const tagSet = new Set();
  recipes.forEach((recipe) => {
    recipe.tags.forEach((tag) => tagSet.add(tag));
  });
  return Array.from(tagSet).sort();
}

export function filterByTags(recipes, selectedTags) {
  if (!selectedTags || selectedTags.length === 0) {
    return recipes;
  }
  return recipes.filter((recipe) =>
    selectedTags.every((tag) => recipe.tags.includes(tag))
  );
}

export function filterByKeyword(recipes, query) {
  if (!query || query.trim() === '') {
    return recipes;
  }
  const lowerQuery = query.toLowerCase().trim();
  return recipes.filter((recipe) => {
    if (recipe.title.toLowerCase().includes(lowerQuery)) return true;
    if (recipe.tags.some((tag) => tag.toLowerCase().includes(lowerQuery))) return true;
    if (recipe.ingredients.some((ing) => ing.name.toLowerCase().includes(lowerQuery))) return true;
    return false;
  });
}

// ── Cookbook tag definitions ──────────────────────────────────────────
// Tag definitions live in the cookbook metadata object (metadata.tags):
//   [{ name: string, color: string, emoji?: string }]
// `color` is mandatory; `emoji` is optional and used for grid display.

/**
 * Extract the array of tag definitions from cookbook metadata.
 * Returns [] when metadata is missing or has no tags.
 */
export function getTagDefs(meta) {
  if (!meta || typeof meta !== 'object') return [];
  const tags = meta.tags;
  if (!Array.isArray(tags)) return [];
  return tags.filter(
    (t) => t && typeof t === 'object' && typeof t.name === 'string' && t.name.trim() !== ''
  );
}

/**
 * Build a Map of tag name -> tag definition for fast lookups.
 */
export function getTagDefMap(tagDefs) {
  const map = new Map();
  tagDefs.forEach((def) => map.set(def.name, def));
  return map;
}

/**
 * Find a single tag definition by name. Returns undefined when not found.
 */
export function getTagDef(tagDefs, name) {
  if (!name) return undefined;
  const map = tagDefs instanceof Map ? tagDefs : getTagDefMap(tagDefs);
  return map.get(String(name));
}

/**
 * Return the emoji for a tag, or undefined when the tag has no emoji.
 */
export function tagEmoji(tagDefs, name) {
  const def = getTagDef(tagDefs, name);
  return def && def.emoji ? def.emoji : undefined;
}

/**
 * Return the colour for a tag, or undefined when the tag has no colour.
 */
export function tagColor(tagDefs, name) {
  const def = getTagDef(tagDefs, name);
  return def && def.color ? def.color : undefined;
}