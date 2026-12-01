import { describe, it, expect } from 'vitest';
import {
  getTagDefs,
  getTagDefMap,
  getTagDef,
  tagEmoji,
  tagColor,
} from '../public/js/utils/tags.js';
import { darkenColor, resolveTagStyle, renderRecipeCard } from '../public/js/components/recipe-card.js';

describe('darkenColor', () => {
  it('darkens a colour by the default 35%', () => {
    // #F8EBCB = (248, 235, 203) -> ~ (161, 153, 132)
    expect(darkenColor('#F8EBCB')).toBe('#a19984');
  });
  it('darkens black stays black', () => {
    expect(darkenColor('#000000')).toBe('#000000');
  });
  it('darkens white to dark gray', () => {
    expect(darkenColor('#ffffff')).toBe('#a6a6a6');
  });
  it('handles 3-digit hex', () => {
    expect(darkenColor('#fff')).toBe('#a6a6a6');
    expect(darkenColor('#000')).toBe('#000000');
  });
  it('respects custom amount', () => {
    // #ff0000 at 50% -> #800000
    expect(darkenColor('#ff0000', 0.5)).toBe('#800000');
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
    expect(resolveTagStyle('breakfast', defs)).toEqual({ fill: '#F8EBCB', text: '#a19984', icon: '🥚' });
  });

  it('uses def colour with darker text when no emoji', () => {
    expect(resolveTagStyle('vegetarian', defs)).toEqual({ fill: '#2F6B49', text: '#1f462f', icon: '🏷️' });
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
