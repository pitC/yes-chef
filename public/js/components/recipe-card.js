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

// Returns a high-contrast text colour for a tag label drawn on a hex background.
// Converts to HSL, keeps hue/saturation close to the background, and sets
// lightness so the text is clearly darker on light backgrounds (like "mains"
// in the screenshot) and lighter on dark backgrounds.
export function tagTextColor(hex) {
  const h = hex.replace("#", "");
  const full = h.length === 3 ? h.split("").map((c) => c + c).join("") : h;
  const [r, g, b] = full.match(/../g).map((x) => parseInt(x, 16) / 255);

  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  let hslH = 0;
  let hslS = 0;
  const hslL = (max + min) / 2;

  if (max !== min) {
    const d = max - min;
    hslS = hslL > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === r) hslH = ((g - b) / d) % 6;
    if (max === g) hslH = (b - r) / d + 2;
    if (max === b) hslH = (r - g) / d + 4;
    hslH *= 60;
    if (hslH < 0) hslH += 360;
  }

  // Target lightness: dark text on light backgrounds, light text on dark ones.
  const targetL = hslL > 0.6 ? 0.22 : hslL < 0.4 ? 0.85 : 0.35;

  const rgb = hslToRgb(hslH / 360, hslS, targetL);
  const toHex = (c) => Math.round(c * 255).toString(16).padStart(2, "0");
  return `#${toHex(rgb[0])}${toHex(rgb[1])}${toHex(rgb[2])}`;
}

function hue2rgb(p, q, t) {
  if (t < 0) t += 1;
  if (t > 1) t -= 1;
  if (t < 1 / 6) return p + (q - p) * 6 * t;
  if (t < 1 / 2) return q;
  if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
  return p;
}

function hslToRgb(h, s, l) {
  let r, g, b;
  if (s === 0) {
    r = g = b = l; // achromatic
  } else {
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    r = hue2rgb(p, q, h + 1 / 3);
    g = hue2rgb(p, q, h);
    b = hue2rgb(p, q, h - 1 / 3);
  }
  return [r, g, b];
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
  const text = (def && def.color) ? tagTextColor(fill) : fallback.text;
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
