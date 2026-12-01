import { escapeHtml } from '../utils/escape.js';

// Category priority determines which tag "wins" for the card banner colour.
// Order: cocktails > fish > meat > veg > mains > breakfast/supper > starter/salad/side.
const TAG_PRIORITY = ['cocktails', 'fish', 'meat', 'veg', 'mains', 'breakfast/supper', 'starter', 'salad', 'side'];

// Banner fill, tag text colour, and banner icon per category (hardcoded fallback).
const TAG_STYLES = {
  cocktails: { fill: '#F6DDE3', text: '#8A3A55', icon: '🍸' },
  fish: { fill: '#DCE8EE', text: '#2F5D78', icon: '🐟' },
  meat: { fill: '#F7DDD8', text: '#9A3B32', icon: '🍗' },
  veg: { fill: '#DDEEE2', text: '#2F6B49', icon: '🌿' },
  mains: { fill: '#E8E3F1', text: '#5A4B87', icon: '🍴' },
  'breakfast/supper': { fill: '#F8EBCB', text: '#7A5A12', icon: '🥚' },
  starter: { fill: '#EFE9D8', text: '#6B6B6B', icon: '🥣' },
  salad: { fill: '#EFE9D8', text: '#6B6B6B', icon: '🥣' },
  side: { fill: '#EFE9D8', text: '#6B6B6B', icon: '🥣' },
};

const DEFAULT_TAG_STYLE = { fill: '#EFE9D8', text: '#6B6B6B', icon: '🏷️' };

function normalizeTag(tag) {
  return String(tag).toLowerCase().trim();
}

// Maps tag variants to a single category key.
function normalizeCategoryKey(tag) {
  const normalized = normalizeTag(tag);
  if (normalized === 'breakfast' || normalized === 'supper' || normalized === 'breakfast/supper') {
    return 'breakfast/supper';
  }
  return normalized;
}

function getTagStyle(tag) {
  return TAG_STYLES[normalizeCategoryKey(tag)] || DEFAULT_TAG_STYLE;
}

function getTagClass(tag) {
  const normalized = normalizeCategoryKey(tag);
  if (normalized === 'mains') return 'tag--mains';
  if (normalized === 'fish') return 'tag--fish';
  if (normalized === 'veg') return 'tag--veg';
  if (normalized === 'meat') return 'tag--meat';
  if (normalized === 'salad') return 'tag--salad';
  if (normalized === 'breakfast/supper') return 'tag--breakfast';
  if (normalized === 'cocktails') return 'tag--cocktails';
  if (normalized === 'starter') return 'tag--starter';
  if (normalized === 'side') return 'tag--side';
  return 'tag--default';
}

// Returns a contrasting text colour (black or white) for a hex background.
export function contrastColor(hex) {
  const h = hex.replace('#', '');
  const rgb = h.length === 3
    ? h.split("").map((c) => parseInt(c + c, 16))
    : h.match(/../g).map((x) => parseInt(x, 16));
  if (!rgb) return '#000';
  const [r, g, b] = rgb;
  // Relative luminance per WCAG.
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return lum > 0.5 ? '#000' : '#fff';
}

// Returns the recipe tag with the highest priority (the "primary" tag).
function getPrimaryTag(tags) {
  let primary = null;
  let primaryPriority = Infinity;
  for (const tag of tags) {
    const key = normalizeCategoryKey(tag);
    const index = TAG_PRIORITY.indexOf(key);
    if (index !== -1 && index < primaryPriority) {
      primaryPriority = index;
      primary = tag;
    }
  }
  return primary;
}

// Returns tags with the primary tag listed first, rest in original order.
function sortTagsWithPrimaryFirst(tags) {
  const primary = getPrimaryTag(tags);
  if (!primary) return [...tags];
  const primaryIndex = tags.indexOf(primary);
  const rest = [...tags];
  rest.splice(primaryIndex, 1);
  return [primary, ...rest];
}

/** Resolve the display style for a single tag.
 * Uses the cookbook tag definition (color/emoji) when available, falling back
 * to the hardcoded category styles. `tagDefs` is an array of { name, color, emoji? }. */
export function resolveTagStyle(tag, tagDefs) {
  const def = tagDefs && Array.isArray(tagDefs) ? tagDefs.find((t) => t && String(t.name).toLowerCase() === String(tag).toLowerCase()) : undefined;
  const fallback = getTagStyle(tag);
  const fill = (def && def.color) || fallback.fill;
  const text = (def && def.color) ? contrastColor(fill) : fallback.text;
  const icon = (def && def.emoji) || fallback.icon;
  return { fill, text, icon };
}

export function renderRecipeCard(recipe, container, tagDefs = []) {
  const hasTiming = recipe.timing && (
    recipe.timing.totalMinutes ||
    recipe.timing.prepMinutes ||
    recipe.timing.cookMinutes
  );
  const totalTime = hasTiming
    ? recipe.timing.totalMinutes || (recipe.timing.prepMinutes || 0) + (recipe.timing.cookMinutes || 0)
    : 0;
  const timeDisplay = totalTime === 0 ? 'No cook' : `${totalTime} min`;

  const primaryTag = getPrimaryTag(recipe.tags);
  const primaryStyle = resolveTagStyle(primaryTag, tagDefs);
  const bannerFill = primaryStyle.fill;
  const bannerIcon = primaryStyle.icon;

  const sortedTags = sortTagsWithPrimaryFirst(recipe.tags);

  container.innerHTML = `
    <div class="recipe-card__inner">
      <div class="recipe-card__banner" style="background-color: ${bannerFill};">
        <span class="recipe-card__banner-icon">${bannerIcon}</span>
      </div>
      <div class="recipe-card__content">
        <h3 class="recipe-card__title">${escapeHtml(recipe.title)}</h3>
        <div class="recipe-card__meta">
          <span class="recipe-card__time"><span class="recipe-card__clock">⏱</span> ${escapeHtml(timeDisplay)}</span>
        </div>
        <div class="recipe-card__tags">
          ${sortedTags.map((tag) => {
            const style = resolveTagStyle(tag, tagDefs);
            return `<span class="tag ${getTagClass(tag)}" data-tag="${escapeHtml(tag)}" style="background-color: ${style.fill}; color: ${style.text};">${escapeHtml(tag)}</span>`;
          }).join('')}
        </div>
      </div>
    </div>
  `;
}
