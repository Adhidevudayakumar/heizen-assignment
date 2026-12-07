// Metabase provisioning, run once by the `metabase-setup` compose service.
//
// Metabase OSS has no file-based provisioning (unlike Grafana), so this script
// drives its REST API. It is idempotent: anything that already exists is kept.
//
//   1. First-run setup (admin user) or log in
//   2. Remove the bundled Sample Database and its "Examples" collection
//   3. Connect the app database via the read-only analytics_ro role (analytics schema only)
//   4. For every infra/metabase/modules/<module>.json:
//        collection "<module>"  →  native-SQL questions  →  dashboard with filters  →  embedding enabled
//
// Env: MB_URL, MB_ADMIN_EMAIL, MB_ADMIN_PASSWORD, SHOP_DB_* (see docker-compose.yml)

import { readdirSync, readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const MB = process.env.MB_URL ?? 'http://metabase:3000';
const ADMIN = { email: process.env.MB_ADMIN_EMAIL ?? 'admin@shoplens.local', password: process.env.MB_ADMIN_PASSWORD ?? 'Shoplens-admin-1' };
const DB_NAME = 'Shop DB (analytics)';
const MODULES_DIR = join(dirname(fileURLToPath(import.meta.url)), 'modules');
const FORCE = process.env.MB_SETUP_FORCE === 'true'; // recreate dashboards that already exist

const log = (...a) => console.log('[metabase-setup]', ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let session;

async function api(method, path, body) {
  const res = await fetch(MB + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(session ? { 'X-Metabase-Session': session } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(60_000),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${path} → ${res.status}: ${text.slice(0, 500)}`);
  return text ? JSON.parse(text) : null;
}

async function waitForMetabase() {
  for (let i = 0; i < 120; i++) {
    try {
      const r = await fetch(`${MB}/api/health`, { signal: AbortSignal.timeout(5000) });
      if (r.ok) return;
    } catch {}
    await sleep(2000);
  }
  throw new Error('Metabase did not become healthy');
}

async function loginOrSetup() {
  const props = await api('GET', '/api/session/properties');
  if (props['setup-token'] && !props['has-user-setup']) {
    log('first run: creating admin user');
    const r = await api('POST', '/api/setup', {
      token: props['setup-token'],
      user: { first_name: 'Admin', last_name: 'User', email: ADMIN.email, password: ADMIN.password, site_name: 'ShopLens' },
      prefs: { site_name: 'ShopLens', site_locale: 'en', allow_tracking: false },
    });
    session = r.id;
  } else {
    session = (await api('POST', '/api/session', { username: ADMIN.email, password: ADMIN.password })).id;
  }
}

async function ensureDatabase() {
  const { data: dbs } = await api('GET', '/api/database');
  for (const db of dbs.filter((d) => d.is_sample)) {
    log(`removing sample database #${db.id}`);
    await api('DELETE', `/api/database/${db.id}`);
  }
  // Metabase also seeds an "Examples" collection built on the sample DB; archive it.
  for (const c of await api('GET', '/api/collection')) {
    if (c.name === 'Examples' && !c.archived && typeof c.id === 'number') {
      log(`archiving bundled "Examples" collection #${c.id}`);
      await api('PUT', `/api/collection/${c.id}`, { archived: true });
    }
  }
  let db = dbs.find((d) => d.name === DB_NAME);
  if (!db) {
    log('connecting application database (analytics_ro, schema analytics)');
    db = await api('POST', '/api/database', {
      engine: 'postgres',
      name: DB_NAME,
      details: {
        host: process.env.SHOP_DB_HOST ?? 'postgres',
        port: Number(process.env.SHOP_DB_PORT ?? 5432),
        dbname: process.env.SHOP_DB_NAME ?? 'shop',
        user: process.env.SHOP_DB_USER ?? 'analytics_ro',
        password: process.env.SHOP_DB_PASSWORD ?? 'analytics_ro',
        ssl: false,
        'schema-filters-type': 'inclusion',
        'schema-filters-patterns': 'analytics',
      },
    });
  }
  for (let i = 0; i < 60; i++) {
    const d = await api('GET', `/api/database/${db.id}`);
    if (d.initial_sync_status === 'complete') return d.id;
    await sleep(2000);
  }
  throw new Error('database sync did not complete');
}

async function ensureCollection(module, description) {
  const collections = await api('GET', '/api/collection');
  const existing = collections.find((c) => c.description?.startsWith(`module:${module}`) && !c.archived);
  if (existing) return existing.id;
  log(`creating collection "${module}"`);
  // The description marker is how the API discovers module collections.
  return (await api('POST', '/api/collection', { name: module, description: `module:${module} — ${description}` })).id;
}

const sectionOf = (type) => type.split('/')[0]; // "string/=" → "string"

function vizSettings(card) {
  const s = {};
  if (card.x) s['graph.dimensions'] = card.x;
  if (card.y) s['graph.metrics'] = card.y;
  if (card.pie) [s['pie.dimension'], s['pie.metric']] = card.pie;
  if (card.currency) {
    s.column_settings = Object.fromEntries(
      card.currency.map((col) => [JSON.stringify(['name', col]), { number_style: 'currency', currency: 'USD', currency_style: 'symbol' }]),
    );
  }
  return s;
}

async function createCard(card, dbId, collectionId, params) {
  // Template tags for every dashboard parameter the SQL references.
  const used = params.filter((p) => card.sql.includes(`{{${p.slug}}}`));
  const tags = Object.fromEntries(
    used.map((p) => [p.slug, { id: randomUUID(), name: p.slug, 'display-name': p.name, type: sectionOf(p.type) === 'number' ? 'number' : 'text' }]),
  );
  const created = await api('POST', '/api/card', {
    name: card.name,
    display: card.display,
    collection_id: collectionId,
    visualization_settings: vizSettings(card),
    dataset_query: { type: 'native', database: dbId, native: { query: card.sql, 'template-tags': tags } },
  });
  return { id: created.id, used };
}

async function ensureDashboard(spec, dbId, collectionId) {
  const items = await api('GET', `/api/collection/${collectionId}/items?models=dashboard`);
  const existing = (items.data ?? items).find((d) => d.name === spec.name);
  if (existing && !FORCE) {
    log(`dashboard "${spec.name}" exists (#${existing.id}), skipping`);
    return;
  }
  if (existing) await api('PUT', `/api/dashboard/${existing.id}`, { archived: true });

  const parameters = spec.parameters.map((p) => ({
    id: `p_${p.slug}`,
    name: p.name,
    slug: p.slug,
    type: p.type,
    sectionId: sectionOf(p.type),
    ...(p.default ? { default: p.default } : {}),
    ...(p.values ? { values_source_type: 'static-list', values_source_config: { values: p.values.map(String) } } : {}),
  }));

  const dash = await api('POST', '/api/dashboard', { name: spec.name, description: spec.description, collection_id: collectionId, parameters });

  const dashcards = [];
  for (const [i, card] of spec.cards.entries()) {
    const { id: cardId, used } = await createCard(card, dbId, collectionId, spec.parameters);
    const [col, row, size_x, size_y] = card.layout;
    dashcards.push({
      id: -(i + 1),
      card_id: cardId,
      col, row, size_x, size_y,
      parameter_mappings: used.map((p) => ({ parameter_id: `p_${p.slug}`, card_id: cardId, target: ['variable', ['template-tag', p.slug]] })),
    });
  }
  await api('PUT', `/api/dashboard/${dash.id}`, { dashcards, parameters });
  await api('PUT', `/api/dashboard/${dash.id}`, {
    enable_embedding: true,
    embedding_params: Object.fromEntries(spec.parameters.map((p) => [p.slug, p.embed ?? 'enabled'])),
  });
  log(`created dashboard "${spec.name}" (#${dash.id}) with ${dashcards.length} cards`);
}

await waitForMetabase();
await loginOrSetup();
const dbId = await ensureDatabase();
for (const file of readdirSync(MODULES_DIR).filter((f) => f.endsWith('.json')).sort()) {
  const mod = JSON.parse(readFileSync(join(MODULES_DIR, file), 'utf8'));
  const collectionId = await ensureCollection(mod.module, mod.description);
  for (const dashboard of mod.dashboards) await ensureDashboard(dashboard, dbId, collectionId);
}
log('done');
