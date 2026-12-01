import { getRecipes } from '../data/recipes.js';
import { filterByTags, filterByKeyword, extractAllTags, getTagDefs, tagColor } from '../utils/tags.js';
import { escapeHtml } from '../utils/escape.js';
import { navigate } from '../router.js';
import { signal, computed, effect } from '../signals.js';
import { renderRecipeCard, contrastColor } from '../components/recipe-card.js';
import { attachCookbookSwitcher } from '../components/cookbook-switcher.js';
import { renderEmptyCookbook } from '../components/empty-cookbook.js';
import { fetchMetadataForKey } from '../repository.js';
import { loadStoredCollectionKey, getCookbookMeta } from '../storage.js';

function browseLoadingSkeleton() {
  return `
    <header class="app-header">
      <img src="icons/icon-192.png" alt="Yes Chef logo" class="app-header__logo" />
      <h1 class="app-header__title cookbook-switcher__trigger">Loading recipes</h1>
    </header>
    <main class="app-main">
      <div class="recipe-list recipe-grid">
        <div style="height:280px; border-radius:var(--radius-lg); background:rgba(0,0,0,0.04);"></div>
        <div style="height:280px; border-radius:var(--radius-lg); background:rgba(0,0,0,0.04);"></div>
        <div style="height:280px; border-radius:var(--radius-lg); background:rgba(0,0,0,0.04);"></div>
      </div>
    </main>
  `;
}

export async function renderBrowseView(params, container) {
  if (!container) container = document.getElementById('app') || document.body;

  // Paint a skeleton synchronously so the UI never goes blank while the
  // recipes load (viewManager destroys the old view before render() runs).
  container.innerHTML = browseLoadingSkeleton();

  let recipes;
  try {
    recipes = await getRecipes();
  } catch (e) {
    const isAuthError = String(e.message).includes('Invalid') || String(e.message).includes('401') || String(e.message).includes('cookbook code');
    if (isAuthError) {
      container.innerHTML = `
        <div class="error-state" style="padding: 24px; text-align: center;">
          <p style="color: #b91c1c; font-weight: 600; margin-bottom: 12px;">Invalid cookbook code — please check and try again.</p>
          <p style="color: #666; margin-bottom: 16px;">The code you entered is not valid. Please re-enter the correct code.</p>
          <button class="primary" id="retry-code">Re-enter code</button>
          <button id="use-local">Use local recipes</button>
        </div>
      `;
      container.querySelector('#retry-code').addEventListener('click', () => {
        localStorage.removeItem('yesChefFirestoreCollection');
        localStorage.removeItem('yesChefFirestoreSkipped');
        window.location.reload();
      });
      container.querySelector('#use-local').addEventListener('click', async () => {
        localStorage.setItem('yesChefFirestoreSkipped', '1');
        localStorage.removeItem('yesChefFirestoreCollection');
        window.location.reload();
      });
      return () => {};
    }
    throw e;
  }
  const allTags = extractAllTags(recipes);
  const collectionKey = loadStoredCollectionKey();
  // Fetch fresh cookbook metadata so tag edits via MCP (create/update/delete)
  // are reflected in the grid without requiring a reload. Falls back to the
  // localStorage cache if the fetch fails.
  let meta = collectionKey ? getCookbookMeta(collectionKey) : null;
  if (collectionKey) {
    const fresh = await fetchMetadataForKey(collectionKey);
    if (fresh) meta = fresh;
  }
  const tagDefs = getTagDefs(meta);
  const isEmptyCookbook = recipes.length === 0;

  const searchQuery = signal('');
  const selectedTags = signal(new Set());
  const debouncedQuery = signal('');

  let debounceTimer = null;
  const unsubs = [];

  unsubs.push(
    effect(() => {
      const query = searchQuery.value;
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        debouncedQuery.value = query;
      }, 150);
    }),
  );

  const filteredRecipes = computed(() => {
    let result = filterByTags(recipes, Array.from(selectedTags.value));
    result = filterByKeyword(result, debouncedQuery.value);
    return [...result].sort((a, b) =>
      String(a.title).localeCompare(String(b.title), undefined, { sensitivity: 'base' }),
    );
  });

  container.innerHTML = `
    <header class="app-header">
      <img src="icons/icon-192.png" alt="Yes Chef logo" class="app-header__logo" />
      <h1 class="app-header__title cookbook-switcher__trigger">Yes Chef</h1>
    </header>
    <main class="app-main">
      <input type="search" class="search-bar search-input" placeholder="Search recipes..." aria-label="Search recipes"${isEmptyCookbook ? ' hidden' : ''} />
      <div class="filter-chips tag-filters"${isEmptyCookbook ? ' hidden' : ''}>
        ${allTags.map((tag) => {
          const color = tagColor(tagDefs, tag);
          return `<button class="filter-chip tag-chip" data-tag="${escapeHtml(tag)}" style="${color ? `background-color: ${color}; color: ${contrastColor(color)};` : ''}">${escapeHtml(tag)}</button>`;
        }).join('')}
      </div>
      <div class="recipe-list recipe-grid"></div>
      <div class="empty-state hidden" style="display: none;">No recipes found</div>
      ${isEmptyCookbook ? '<div class="empty-cookbook-slot"></div>' : ''}
    </main>
  `;

  const searchInput = container.querySelector('.search-bar');
  const detachSwitcher = attachCookbookSwitcher(container.querySelector('.app-header__title'));
  unsubs.push(detachSwitcher);
  if (searchInput && !isEmptyCookbook) {
    searchInput.addEventListener('input', (e) => {
      searchQuery.value = e.target.value;
    });
  }

  const tagChips = container.querySelectorAll('.filter-chip');
  tagChips.forEach((chip) => {
    chip.addEventListener('click', () => {
      const tag = chip.dataset.tag;
      const newSelected = new Set(selectedTags.value);
      if (newSelected.has(tag)) {
        newSelected.delete(tag);
      } else {
        newSelected.add(tag);
      }
      selectedTags.value = newSelected;
      chip.classList.toggle('active', newSelected.has(tag));
      chip.classList.toggle('selected', newSelected.has(tag));
    });
  });

  const grid = container.querySelector('.recipe-list');
  const emptyState = container.querySelector('.empty-state');

  if (isEmptyCookbook) {
    const slot = container.querySelector('.empty-cookbook-slot');
    if (slot) renderEmptyCookbook(slot);
    grid.innerHTML = '';
    emptyState.classList.add('hidden');
    emptyState.style.display = 'none';
    return () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      unsubs.forEach((fn) => {
        if (typeof fn === 'function') fn();
      });
    };
  }

  unsubs.push(
    effect(() => {
      const result = filteredRecipes.value;
      if (result.length === 0) {
        grid.innerHTML = '';
        emptyState.classList.remove('hidden');
        emptyState.style.display = 'block';
      } else {
        emptyState.classList.add('hidden');
        emptyState.style.display = 'none';
        grid.innerHTML = '';
        result.forEach((recipe) => {
          const card = document.createElement('div');
          card.className = 'recipe-card';
          card.dataset.id = recipe.id;
          renderRecipeCard(recipe, card, tagDefs);
          card.addEventListener('click', () => {
            navigate(`/recipe/${recipe.id}`);
          });
          grid.appendChild(card);
        });
      }
    }),
  );

  return () => {
    if (debounceTimer) clearTimeout(debounceTimer);
    unsubs.forEach((fn) => {
      if (typeof fn === 'function') fn();
    });
  };
}