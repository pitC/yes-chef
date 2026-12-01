import { getRecipe } from '../data/recipes.js';
import { scaleIngredients, formatAmount } from '../utils/scaling.js';
import { escapeHtml, safeHttpUrl, highlightSafe } from '../utils/escape.js';
import { navigate } from '../router.js';
import { signal, computed, effect } from '../signals.js';
import { renderServingsStepper } from '../components/servings-stepper.js';
import { fetchMetadataForKey } from '../repository.js';
import { loadStoredCollectionKey, getCookbookMeta } from '../storage.js';
import { getTagDefs, tagColor } from '../utils/tags.js';
import { contrastColor } from '../components/recipe-card.js';

function getTagClass(tag) {
  const normalized = String(tag).toLowerCase().trim();
  if (normalized === 'mains') return 'tag--mains';
  if (normalized === 'fish') return 'tag--fish';
  if (normalized === 'veg' || normalized === 'vegetarian' || normalized === 'vegetables') return 'tag--veg';
  if (normalized === 'meat') return 'tag--meat';
  if (normalized === 'salad') return 'tag--salad';
  if (normalized === 'breakfast' || normalized === 'supper' || normalized === 'breakfast/supper') return 'tag--breakfast';
  if (normalized === 'cocktails' || normalized === 'cocktail') return 'tag--cocktails';
  return 'tag--default';
}

function detailLoadingSkeleton() {
  return `
    <header class="app-header">
      <button class="btn btn--ghost back-btn" aria-label="Back to browse">← Back</button>
      <h1 class="app-header__title" style="flex:1; text-align:center; margin-right:60px;">Loading recipe</h1>
    </header>
    <main class="app-main" style="max-width:900px; margin:0 auto; width:100%;">
      <div class="recipe-detail__header">
        <h1 class="recipe-detail__title">Loading recipe</h1>
        <div class="recipe-detail__meta"><span>⏱ — min</span></div>
      </div>
      <div class="detail-card" style="height:120px; border-radius:var(--radius-lg); background:rgba(0,0,0,0.04); margin:16px 0;"></div>
      <div class="detail-card" style="height:200px; border-radius:var(--radius-lg); background:rgba(0,0,0,0.04); margin:16px 0;"></div>
    </main>
  `;
}

export async function renderDetailView(params, container) {
  if (!container) container = document.getElementById('app') || document.body;

  // Paint a skeleton synchronously so the UI never goes blank while the
  // recipe loads (viewManager destroys the old view before render() runs).
  container.innerHTML = detailLoadingSkeleton();

  let recipe;
  try {
    recipe = await getRecipe(params.id);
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
  if (!recipe) {
    container.innerHTML = '<div class="empty-state"><p class="empty-state__text">Recipe not found</p></div>';
    return;
  }

  const storedServings = sessionStorage.getItem(`servings_${recipe.id}`);
  const initialServings = storedServings ? Number(storedServings) : recipe.servings.base;
  const servings = signal(initialServings);

  const scaledIngredients = computed(() =>
    scaleIngredients(recipe.ingredients, recipe.servings.base, servings.value),
  );

  // persist servings for cooking mode
  effect(() => {
    void servings.value;
    sessionStorage.setItem(`servings_${recipe.id}`, String(servings.value));
  });

  const totalTime =
    recipe.timing?.totalMinutes ||
    (recipe.timing?.prepMinutes || 0) + (recipe.timing?.cookMinutes || 0);

  const sourceUrl = safeHttpUrl(typeof recipe.sourceUrl === 'string' ? recipe.sourceUrl.trim() : '');
  const sourceName = typeof recipe.sourceName === 'string' ? recipe.sourceName.trim() : '';
  let sourceMarkup = '';
  if (sourceUrl) {
    const label = escapeHtml(sourceName || recipe.sourceUrl.trim());
    sourceMarkup = `<span>•</span><a href="${escapeHtml(sourceUrl)}" target="_blank" rel="noopener" style="font-size:0.9rem; color:var(--color-primary);">${label} ↗</a>`;
  } else if (sourceName) {
    sourceMarkup = `<span>•</span><span style="font-size:0.9rem; color:var(--color-primary);">${escapeHtml(sourceName)}</span>`;
  }

  const collectionKey = loadStoredCollectionKey();
  // Fetch fresh cookbook metadata so tag edits via MCP are reflected without
  // requiring a reload. Falls back to the localStorage cache if the fetch fails.
  let meta = collectionKey ? getCookbookMeta(collectionKey) : null;
  if (collectionKey) {
    const fresh = await fetchMetadataForKey(collectionKey);
    if (fresh) meta = fresh;
  }
  const tagDefs = getTagDefs(meta);

  container.innerHTML = `
    <header class="app-header">
      <button class="btn btn--ghost back-btn" aria-label="Back to browse">← Back</button>
      <h1 class="app-header__title" style="flex:1; text-align:center; margin-right:60px;" title="${escapeHtml(recipe.title)}">${escapeHtml(recipe.title)}</h1>
    </header>
    <main class="app-main" style="max-width:900px; margin:0 auto; width:100%;">
      <div class="recipe-detail__header">
        <h1 class="recipe-detail__title">${escapeHtml(recipe.title)}</h1>
        <div class="recipe-detail__meta">
          <span>⏱ ${escapeHtml(totalTime)} min</span>
          <span>•</span>
          <span>${escapeHtml(recipe.servings.base)} ${escapeHtml(recipe.servings.unit)}</span>
          ${sourceMarkup}
        </div>
        <div class="recipe-detail__tags">
          ${recipe.tags.map((tag) => {
            const color = tagColor(tagDefs, tag);
            return `<span class="tag ${getTagClass(tag)}" data-tag="${escapeHtml(tag)}" style="${color ? `background-color: ${color}; color: ${contrastColor(color)};` : ''}">${escapeHtml(tag)}</span>`;
          }).join('')}
        </div>
      </div>

      <div class="detail-card detail-card--servings" style="display:flex; flex-direction:column; align-items:center; gap:8px; margin:16px 0;">
        <div style="display:flex; align-items:center; gap:16px; flex-wrap:wrap; justify-content:center;">
          <label style="font-weight:600; display:flex; align-items:center; align-self:center; line-height:1;">Servings</label>
          <div class="servings-stepper-container" style="display:flex; align-items:center;"></div>
        </div>
        <span style="color:var(--color-text-secondary); font-size:0.72rem; opacity:0.8; text-align:center; display:block; width:100%;">Scales ingredients automatically</span>
      </div>

      <section class="detail-card">
        <h2 style="margin:0 0 12px; font-size:1.2rem;">Ingredients</h2>
        <ul class="ingredients-list"></ul>
      </section>

      <section class="detail-card">
        <h2 style="margin:0 0 12px; font-size:1.2rem;">Steps</h2>
        <ol class="steps-list"></ol>
      </section>

      <button class="btn btn--primary start-cooking-btn" style="width:100%; padding:14px; font-size:1.1rem;">▶ Start Cooking</button>
    </main>
  `;

  const stepperContainer = container.querySelector('.servings-stepper-container');
  renderServingsStepper(initialServings, (newValue) => {
    servings.value = newValue;
  }, stepperContainer);

  const ingredientsList = container.querySelector('.ingredients-list');
  const unsubIngredients = effect(() => {
    ingredientsList.innerHTML = scaledIngredients.value
      .map(
        (ing) => `
        <li class="ingredient-item">
          <span class="ingredient-item__main">
            <strong class="ingredient-item__amount">${escapeHtml(formatAmount(ing.amount))} ${escapeHtml(ing.unit)}</strong>
            <span class="ingredient-item__name">${escapeHtml(ing.name)}</span>
          </span>
          ${ing.notes ? `<span class="ingredient-item__notes">${escapeHtml(ing.notes)}</span>` : ''}
        </li>
      `,
      )
      .join('');
  });

  function highlightText(text) {
    return highlightSafe(text);
  }

  const stepsList = container.querySelector('.steps-list');
  stepsList.innerHTML = recipe.steps
    .map(
      (step) => `
      <li class="step-item" data-step-id="${escapeHtml(step.id)}" style="align-items:flex-start;">
        <span class="step-item__number">${escapeHtml(step.order)}</span>
        <div class="step-item__content">
          <p class="step-item__text">${highlightText(step.text)}</p>
          ${step.timer ? `<span class="step-item__timer">⏱ ${escapeHtml(step.timer.label)} · ${escapeHtml(formatDuration(step.timer.durationSeconds))}</span>` : ''}
        </div>
      </li>
    `,
    )
    .join('');

  const backBtn = container.querySelector('.back-btn');
  backBtn.addEventListener('click', () => {
    sessionStorage.removeItem(`servings_${recipe.id}`);
    navigate('/');
  });

  const startBtn = container.querySelector('.start-cooking-btn');
  startBtn.addEventListener('click', () => navigate(`/cook/${recipe.id}`));

  function formatDuration(seconds) {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return secs > 0 ? `${mins}:${String(secs).padStart(2, '0')}` : `${mins} min`;
  }

  return () => {
    if (typeof unsubIngredients === 'function') unsubIngredients();
  };
}
