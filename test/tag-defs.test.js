import { describe, it, expect } from 'vitest';
import {
  getTagDefs,
  getTagDefMap,
  getTagDef,
  tagEmoji,
  tagColor,
} from '../public/js/utils/tags.js';
import { tagTextColor, resolveTagStyle, renderRecipeCard } from '../public/js/components/recipe-card.js';

describe('tagTextColor', () => {
  it('returns dark text on light backgrounds', () => {
    // #F8EBCB light peach -> dark brownish text
    expect(tagTextColor('#F8EBCB')).toMatch(/^#[0-9a-f]{6}$/i);
    const m = tagTextColor('#F8EBCB').slice(1).match(/../g);
    const rgb = m ? m.map((x) => parseInt(x, 16)) : [0, 0, 0];
    const lum = (0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2]) / 255;
    expect(lum).toBeLessThan(0.4);
  });

  it('returns light text on dark backgrounds', () => {
    const m = tagTextColor('#406D68').slice(1).match(/../g);
    const rgb = m ? m.map((x) => parseInt(x, 16)) : [0, 0, 0];
    const lum = (0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2]) / 255;
    expect(lum).toBeGreaterThan(0.6);
  });

  it('black background gets light text', () => {
    expect(tagTextColor('#000000')).toBe('#d9d9d9');
  });

  it('white background gets dark text', () => {
    expect(tagTextColor('#ffffff')).toBe('#383838');
  });

  it('handles 3-digit hex', () => {
    expect(tagTextColor('#fff')).toBe('#383838');
    expect(tagTextColor('#000')).toBe('#d9d9d9');
  });
});

describe('getTagDefs / tagColor / tagEmoji', () => {
  const meta = {
    name: 'My Cookbook',
    tags: [
      { name: 'breakfast', color: '#F8EBCB', emoji: '🥚' },
      { name: 'vegetarian', color: '#2F6B49' },
      { name: 'DINNER', color: '#DCE8EE' },
    ],
  };

  it('getTagDefs returns valid tag definitions', () => {
    expect(getTagDefs(meta)).toEqual([
      { name: 'breakfast', color: '#F8EBCB', emoji: '🥚' },
      { name: 'vegetarian', color: '#2F6B49' },
      { name: 'DINNER', color: '#DCE8EE' },
    ]);
  });

  it('getTagDefs returns [] for missing metadata', () => {
    expect(getTagDefs(null)).toEqual([]);
    expect(getTagDefs(undefined)).toEqual([]);
    expect(getTagDefs({})).toEqual([]);
    expect(getTagDefs({ tags: 'not an array' })).toEqual([]);
  });

  it('getTagDefMap builds name -> def lookup', () => {
    const map = getTagDefMap(getTagDefs(meta));
    expect(map.get('breakfast').color).toBe('#F8EBCB');
    expect(map.get('DINNER').color).toBe('#DCE8EE');
  });

  it('getTagDef looks up by exact name', () => {
    const defs = getTagDefs(meta);
    expect(getTagDef(defs, 'breakfast').emoji).toBe('🥚');
    expect(getTagDef(defs, 'DINNER').color).toBe('#DCE8EE');
    expect(getTagDef(defs, 'missing')).toBeUndefined();
  });

  it('tagColor returns the hex colour', () => {
    const defs = getTagDefs(meta);
    expect(tagColor(defs, 'vegetarian')).toBe('#2F6B49');
    expect(tagColor(defs, 'missing')).toBeUndefined();
  });

  it('tagEmoji returns the emoji or undefined', () => {
    const defs = getTagDefs(meta);
    expect(tagEmoji(defs, 'breakfast')).toBe('🥚');
    expect(tagEmoji(defs, 'vegetarian')).toBeUndefined();
  });
});

describe('resolveTagStyle', () => {
  const defs = [
    { name: 'breakfast', color: '#F8EBCB', emoji: '🥚' },
    { name: 'vegetarian', color: '#2F6B49' },
  ];

  it('uses tag def color and emoji when present', () => {
    const style = resolveTagStyle('breakfast', defs);
    expect(style.fill).toBe('#F8EBCB');
    expect(style.icon).toBe('🥚');
    // light background -> dark text
    const m = style.text.slice(1).match(/../g);
    const rgb = m ? m.map((x) => parseInt(x, 16)) : [0, 0, 0];
    const lum = (0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2]) / 255;
    expect(lum).toBeLessThan(0.4);
  });

  it('uses def colour with darker text when no emoji', () => {
    const style = resolveTagStyle('vegetarian', defs);
    expect(style.fill).toBe('#2F6B49');
    expect(style.icon).toBe('🏷️');
    // medium-dark background -> light text
    const m = style.text.slice(1).match(/../g);
    const rgb = m ? m.map((x) => parseInt(x, 16)) : [0, 0, 0];
    const lum = (0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2]) / 255;
    expect(lum).toBeGreaterThan(0.6);
  });

  it('falls back to hardcoded styles for unknown tags', () => {
    expect(resolveTagStyle('fish', defs)).toEqual({ fill: '#DCE8EE', text: '#2F5D78', icon: '🐟' });
    expect(resolveTagStyle('mains', defs)).toEqual({ fill: '#E8E3F1', text: '#5A4B87', icon: '🍴' });
  });

  it('falls back when tagDefs is empty', () => {
    expect(resolveTagStyle('fish', [])).toEqual({ fill: '#DCE8EE', text: '#2F5D78', icon: '🐟' });
  });
});

describe('renderRecipeCard with tag defs', () => {
  it('renders banner fill and icon from tag def for primary tag', () => {
    const container = document.createElement('div');
    const recipe = { id: 'r1', title: 'Eggs', tags: ['breakfast'], timing: { totalMinutes: 10 }, ingredients: [], steps: [] };
    renderRecipeCard(recipe, container, [{ name: 'breakfast', color: '#F8EBCB', emoji: '🥚' }]);
    const banner = container.querySelector('.recipe-card__banner');
    expect(banner.style.backgroundColor).toBe('rgb(248, 235, 203)');
    expect(container.querySelector('.recipe-card__banner-icon').textContent).toBe('🥚');
    const tag = container.querySelector('.recipe-card__tags .tag');
    expect(tag.style.backgroundColor).toBe('rgb(248, 235, 203)');
    expect(tag.textContent).toBe('breakfast');
  });

  it('falls back to hardcoded styles when no tag defs', () => {
    const container = document.createElement('div');
    const recipe = { id: 'r1', title: 'Fish pie', tags: ['fish'], timing: {}, ingredients: [], steps: [] };
    renderRecipeCard(recipe, container, []);
    const banner = container.querySelector('.recipe-card__banner');
    expect(banner.style.backgroundColor).toBe('rgb(220, 232, 238)');
    expect(container.querySelector('.recipe-card__banner-icon').textContent).toBe('🐟');
  });
});
