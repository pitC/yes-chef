# Yes Chef — Glossary

## Cookbook
A single-user recipe collection backed by one Firestore collection, identified by a secret cookbook code (bearer token). Each cookbook has its own metadata document and recipes.

## Metadata document
The `metadata` document inside a cookbook's Firestore collection. Stores per-cookbook data, including the cookbook's tag definitions. Must exist before tags can be managed through MCP.

## Tag definition
An object describing one tag within a cookbook: `{ name, color, emoji? }`.

- `name` — mandatory, non-empty after trimming, unique case-insensitively within the cookbook.
- `color` — mandatory hex colour (`#RGB` or `#RRGGBB`).
- `emoji` — optional single emoji; when present, used for grid-mode display.

## Grid mode
The browse view's recipe grid (recipe cards). Tag colour drives the card banner fill; tag emoji drives the banner icon when present.

## MCP tag CRUD
Tags are created, read, updated and deleted exclusively through dedicated MCP tools (`get_tags`, `set_tags`). The client app never writes tags. When a tag is deleted from metadata, related recipes are left untouched — the agent operating MCP handles cleanup.
