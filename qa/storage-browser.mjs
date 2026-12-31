// Node 24, playwright-core und Chrome. Ausschließlich gegen eine lokale, isolierte QS-Instanz.
// Nur eigene Repositories dieses Laufs werden verändert. Ihre Testdateien bleiben erhalten.
// Bei deaktivierter Automatik die globale Haltefrist kurz ändern und zurückstellen.
// Kein paralleler Lauf, keine Löschung bereits verwaister Objekte.
import { sessionRequest } from './session-request.mjs'
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
const { chromium } = createRequire(import.meta.url)('playwright-core');
assert.equal(process.env.DEPOT_QA_FIXTURE, '1', 'Nur für isolierte Testdaten mit DEPOT_QA_FIXTURE=1.');
const server = new URL(process.env.DEPOT_URL);
assert(['http:', 'https:'].includes(server.protocol)
  && ['127.0.0.1', '[::1]', 'localhost'].includes(server.hostname)
  && !server.username && !server.password && !server.search && !server.hash
  && server.pathname === '/', 'DEPOT_URL muss eine lokale Basis-URL sein.');
const { DEPOT_USERNAME: username, DEPOT_PASSWORD: password } = process.env;
assert(username && password, 'DEPOT_USERNAME und DEPOT_PASSWORD sind erforderlich.');
const browser = await chromium.launch({
  channel:process.env.DEPOT_BROWSER || 'chrome', headless:true,
  env:Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('DEPOT_')))
});

async function exercise(width, height) {
  const mobile = width < 600;
  const context = await browser.newContext({
    viewport:{ width, height }, isMobile:mobile, hasTouch:mobile, locale:'de-DE',
    reducedMotion:'reduce', serviceWorkers:'block'
  });
  const page = await context.newPage();
  page.setDefaultTimeout(12000);
  const api = '/api/v1/';
  const repo = 'qa-storage-ui-' + randomUUID().slice(0, 12);
  const path = version => 'com/firma/qa/' + repo + '/' + version + '/' + repo + '-' + version + '.jar';
  const file = Buffer.from('Depot-Test-' + randomUUID());
  const disposable = Buffer.from('Papierkorb-' + randomUUID());
  const headers = { 'X-Depot-UI':'1', Origin:server.origin };
  const direct = async (endpoint, method, data, status) => {
    const url = new URL(endpoint, server);
    assert.equal(url.origin, server.origin);
    const response = await sessionRequest(context, 'fetch', url.href, { method, data, headers, maxRedirects:0 });
    assert.equal(response.status(), status);
    return response;
  };
  const stats = async () => (await direct(api + 'storage', 'GET', undefined, 200)).json();
  const usage = async () => (await stats()).repositories.find(r => r.key === repo);
  const button = (name, root = page) => root.getByRole('button', { name, exact:true });
  const dialog = page.getByRole('dialog');
  const field = name => dialog.getByLabel(name, { exact:true });
  const click = name => button(name, dialog).click();
  const row = page.locator('table.quotas tbody tr').filter({ hasText:repo });
  const menu = async () => { if (mobile) await button('Menü öffnen').click(); };
  const fit = async () => {
    assert(!await page.evaluate(() => [document.documentElement, ...document.querySelectorAll('dialog[open],.storage .panel,.sidebar,.orphan-hold,.orphan-totals')]
      .some(el => el.scrollWidth > el.clientWidth + 1)));
  };
  const submit = async (name, method, endpoint, expected) => {
    await fit();
    const [response] = await Promise.all([
      page.waitForResponse(r => r.url() === server.origin + api + 'storage/' + endpoint && r.request().method() === method),
      endpoint === 'preview' ? button(name,dialog).press('Enter') : click(name)
    ]);
    assert.equal(response.status(), expected);
    if (endpoint !== 'preview' && expected < 400) await dialog.waitFor({ state:'hidden' });
    return expected === 204 || expected >= 400 ? undefined : response.json();
  };
  const saveQuota = async expected => {
    await submit('Speichern', 'PUT', 'quota', 204);
    assert.equal((await usage()).quotaBytes, expected);
    if (expected) await row.locator('progress').waitFor();
    else await row.getByText('Ohne Limit', { exact:true }).waitFor();
  };
  const checkPreviewFocus = async () => {
    const cancel = button('Abbrechen',dialog);
    await page.waitForFunction(() => document.activeElement?.matches('dialog .storage-form footer button:first-child'));
    assert(await cancel.evaluate(el => {
      const {top,bottom,left,right} = el.getBoundingClientRect();
      const hit = document.elementFromPoint((left + right) / 2,(top + bottom) / 2);
      return el === document.activeElement && top >= 0 && bottom <= window.innerHeight && el.contains(hit);
    }), 'Abbrechen muss fokussiert und sichtbar sein.');
  };
  let step = 'Anmeldung', errors = 0, status = 0, approvedRevision, holdApproval, restore, conflict = false;
  const discard = async (version, data) => {
    const selection = { action:'delete', scope:'file', repo, path:path(version) };
    await direct('/artifactory/' + repo + '/' + selection.path, 'PUT', data, 201);
    const plan = await (await direct(api + 'artifacts/preview', 'POST', selection, 200)).json();
    assert.deepEqual(plan.paths, [selection.path]);
    await direct(api + 'artifacts/apply', 'POST', { ...selection, revision:plan.revision }, 200);
  };
  const changeHold = async (current, days) => {
    await button('Haltefrist ändern').click();
    const input = field('Haltefrist in Tagen');
    assert.equal(await input.inputValue(), String(current.orphanDays));
    for (const invalid of ['0','3651','1.5']) {
      await input.fill(invalid);
      assert(await button('Speichern', dialog).isDisabled());
    }
    await input.fill(String(days));
    await dialog.getByText(/schaltet die Automatik nicht ein/).waitFor();
    assert(await button('Speichern', dialog).isDisabled());
    await field('Bestätigung').fill('AKTIVIEREN');
    assert(await button('Speichern', dialog).isEnabled());
    await input.fill(days > 2 ? '1' : '3650');
    await input.fill(String(days));
    assert.equal(await field('Bestätigung').inputValue(), '');
    await field('Bestätigung').fill('AKTIVIEREN');
    holdApproval = { orphanDays:days, revision:current.revision };
    await submit('Speichern','PUT','retention',204);
    holdApproval = undefined;
    const updated = await stats();
    assert.deepEqual([updated.days,updated.orphanDays],[0,days]);
    assert.notEqual(updated.revision,current.revision);
    const label = days.toLocaleString('de-DE') + (days === 1 ? ' Tag' : ' Tage');
    await page.locator('.orphan-hold header').getByText('Haltefrist · ' + label,{exact:true}).waitFor();
    return updated;
  };
  const inspectOrphans = async current => {
    await button('Verwaiste Objekte').click();
    const plan = await submit('Vorschau', 'POST', 'preview', 200);
    await dialog.getByRole('heading', { name:'Vorschau' }).waitFor();
    await checkPreviewFocus();
    assert.equal(plan.objects, current.eligibleCount);
    assert.equal(plan.freeBytes, current.eligibleBytes);
    for (const key of ['orphanDays','heldCount','heldBytes','untrackedCount','nextEligibleAt'])
      assert.equal(plan[key], current[key]);
    if (plan.heldCount) await dialog.getByText(/Geschützte Objekte bleiben erhalten/).waitFor();
    if (!plan.objects) {
      assert.equal(await field('Bestätigung').count(),0);
      assert.equal(await button('Endgültig löschen', dialog).count(),0);
    }
    await fit();
    await click('Abbrechen');
  };
  try {
    await context.route('**/*', route => {
      const req = route.request(), url = new URL(req.url());
      let allowed = url.origin === server.origin && !req.headers().authorization;
      if (!['GET', 'HEAD'].includes(req.method())) {
        const is = (method, endpoint) => req.method() === method && url.pathname === api + endpoint;
        const body = req.postDataJSON();
        const ownSelection = body?.mode === 'trash' && body.repo === repo;
        allowed &&= req.headers()['x-depot-ui'] === '1' && (
          is('POST', 'auth/login') || is('POST', 'auth/logout') ||
          (is('PUT', 'storage/quota') && body.repo === repo) ||
          (is('PUT', 'storage/retention') && !!holdApproval && body.confirm === 'AKTIVIEREN' && body.days === 0
            && body.revision === holdApproval.revision && body.orphanDays === holdApproval.orphanDays) ||
          (is('POST', 'storage/preview') && (ownSelection || (body.mode === 'orphans' && body.repo === '' && body.days === 0))) ||
          (is('POST', 'storage/apply') && ownSelection && body.days === 0 && body.confirm === 'LÖSCHEN'
            && !!approvedRevision && body.revision === approvedRevision)
        );
      }
      if (!allowed) { errors++; return route.abort(); }
      return route.continue();
    });
    page.on('pageerror', () => errors++);
    page.on('response', r => {
      if (conflict && r.status() === 409 && r.request().method() === 'POST'
        && r.url() === server.origin + api + 'storage/apply') return;
      if (r.status() >= 400) { errors++; status = r.status(); }
    });
    await page.goto(server.href);
    await page.locator('#username').fill(username);
    await page.locator('#password').fill(password);
    await button('Anmelden').click();
    await page.locator('.workspace').waitFor();
    const initial = await stats();
    assert.equal(initial.days, 0, 'Diese QS setzt deaktivierte automatische Löschung voraus.');
    step = 'Lokale Testdaten';
    await direct(api + 'repositories', 'POST', { key:repo, type:'local', policy:'mixed' }, 201);
    // Ein Inhalt bleibt aktiv und darf durch die Bereinigung nicht freigegeben werden.
    await direct('/artifactory/' + repo + '/' + path('1.0'), 'PUT', file, 201);
    await discard('2.0', file);
    await discard('3.0', disposable);
    const before = await usage();
    assert.equal(before.trashCount, 2);
    assert.equal(before.trashBytes, file.length + disposable.length);
    step = 'Speicherübersicht';
    await menu();
    await page.getByRole('link', { name:'Speicher', exact:true }).click();
    await page.getByRole('heading', { name:'Speicher', level:1 }).waitFor();
    await page.getByText('Automatik aus', { exact:true }).waitFor();
    await page.waitForFunction(() => document.activeElement?.matches('.page h1'));
    await page.getByRole('searchbox').fill(repo);
    await row.waitFor();
    assert.equal(await page.locator('.quotas tbody tr').count(), 1);
    await fit();
    step = 'Bytegenaue Speicherquote';
    const quota = 'Quote für ' + repo + ' bearbeiten';
    await button(quota).click();
    await click('Limit setzen');
    await field('Einheit').selectOption({ label:'Byte' });
    await field('Limit').fill('1');
    assert(await button('Speichern', dialog).isDisabled());
    await field('Limit').fill('1048577');
    await saveQuota(1048577);
    await button(quota).click();
    assert.equal(await field('Limit').inputValue(), '1048577');
    assert.equal(await field('Einheit').locator('option:checked').innerText(), 'Byte');
    await click('Ohne Limit');
    await saveQuota(0);

    step = 'Automatik nur prüfen';
    await button('Automatik einstellen').click();
    await click('Ein');
    await field('Aufbewahrung in Tagen').fill('30');
    assert(await button('Speichern', dialog).isDisabled());
    await field('Bestätigung').fill('AKTIVIEREN');
    assert(await button('Speichern', dialog).isEnabled());
    await field('Aufbewahrung in Tagen').fill('31');
    assert.equal(await field('Bestätigung').inputValue(), '');
    await fit();
    await click('Abbrechen');
    assert.equal((await stats()).revision, initial.revision);
    step = 'Haltefrist bei ausgeschalteter Automatik';
    const original = initial.orphanDays;
    assert(Number.isInteger(original) && original >= 1 && original <= 3650);
    const temporary = original < 3650 ? original + 1 : 3649;
    restore = { original,temporary };
    const changed = await changeHold(initial, temporary);
    restore.revision = changed.revision;
    const restored = await changeHold(changed, original);
    restore = undefined;
    step = 'Verwaiste Objekte nur prüfen';
    await inspectOrphans(restored);

    step = 'Papierkorb mit Altersfilter';
    await button('Papierkorb leeren').click();
    assert(await button('Vorschau', dialog).isDisabled());
    await field('Repository').selectOption(repo);
    await field('Mindestalter in Tagen').fill('1');
    assert.equal((await submit('Vorschau', 'POST', 'preview', 200)).count, 0);
    await checkPreviewFocus();
    assert.equal(await button('Endgültig löschen', dialog).count(), 0);
    await click('Zurück');
    await field('Mindestalter in Tagen').fill('0');
    step = 'Papierkorb und Deduplizierung';
    const preview = async (versions = ['2.0','3.0']) => {
      const plan = await submit('Vorschau', 'POST', 'preview', 200);
      assert.equal(plan.count, versions.length);
      assert.equal(plan.files, versions.length);
      assert.equal(plan.bytes, file.length * (versions.length - 1) + disposable.length);
      assert.equal(plan.objects, 0);
      assert.equal(plan.freeBytes, 0);
      assert.equal(plan.orphanDays, original);
      assert.equal(plan.heldCount, 1);
      assert.equal(plan.heldBytes, disposable.length);
      assert(plan.items.every(item => item.repo === repo));
      assert.deepEqual(plan.items.map(item => item.path).sort(), versions.map(path));
      await dialog.getByRole('list', { name:'Betroffene Vorgänge' }).waitFor();
      await dialog.getByText('Neu geschützt', {exact:true}).waitFor();
      assert.equal(await dialog.locator('dd[title="0 Byte"]').count(), 1);
      await checkPreviewFocus();
      assert(await button('Endgültig löschen', dialog).isDisabled());
      await fit();
      return plan.revision;
    };
    await preview();
    await field('Bestätigung').fill('LÖSCHEN');
    await click('Zurück');
    assert.equal((await usage()).trashCount, 2);
    approvedRevision = await preview();
    assert.equal(await field('Bestätigung').inputValue(), '');
    await field('Bestätigung').fill('löschen');
    assert(await button('Endgültig löschen', dialog).isDisabled());
    step = 'Veraltete Vorschau anhand eines weiteren eigenen Vorgangs';
    await discard('4.0', file);
    await field('Bestätigung').fill('LÖSCHEN');
    conflict = true;
    await submit('Endgültig löschen', 'POST', 'apply', 409);
    conflict = false;
    approvedRevision = undefined;
    await dialog.getByText(/neuen Vorschau/).waitFor();
    assert.equal(await field('Bestätigung').count(),0);
    assert.equal((await usage()).trashCount, 3);
    step = 'Papierkorb leeren unter Schutz der Haltefrist';
    approvedRevision = await preview(['2.0','3.0','4.0']);
    const prior = await stats();
    await field('Bestätigung').fill('LÖSCHEN');
    const result = await submit('Endgültig löschen', 'POST', 'apply', 200);
    approvedRevision = undefined;
    assert.deepEqual([result.count, result.objects, result.freeBytes, result.failed], [3, 0, 0, 0]);
    assert.deepEqual([result.heldCount, result.heldBytes], [1,disposable.length]);
    await page.getByText('Letzte manuelle Bereinigung', { exact:true }).waitFor();
    assert.equal((await usage()).trashCount, 0);
    const after = await stats();
    assert.equal(after.heldCount, prior.heldCount + 1);
    assert.equal(after.heldBytes, prior.heldBytes + disposable.length);
    assert.equal(after.objectBytes, prior.objectBytes);
    assert(after.nextEligibleAt);
    await inspectOrphans(after);
    const active = await direct('/artifactory/' + repo + '/' + path('1.0'), 'GET', undefined, 200);
    assert((await active.body()).equals(file));
    await fit();
    await menu();
    await button('Abmelden').click();
    await button('Anmelden').waitFor();
    assert.equal(errors, 0);
    console.log('Speicherverwaltung ' + width + '×' + height + ' OK');
  } catch (error) {
    // Browserfehler können Eingabedaten enthalten.
    const line = error.stack?.match(/storage-browser\.mjs:(\d+):/)?.[1] || '?';
    throw new Error(width + '×' + height + ' – ' + step + ', Zeile ' + line
      + ', ' + error.name + (status ? ', HTTP ' + status : ''));
  } finally {
    try {
      if (restore) {
        const current = await stats();
        if (current.orphanDays !== restore.original) {
          assert.equal(current.days,0);
          assert.equal(current.orphanDays,restore.temporary);
          if (restore.revision) assert.equal(current.revision,restore.revision);
          await direct(api + 'storage/retention','PUT',{ days:0, orphanDays:restore.original,
            revision:current.revision, confirm:'AKTIVIEREN' },204);
          assert.equal((await stats()).orphanDays,restore.original);
        }
      }
    } finally { await context.close(); }
  }
}

try {
  await exercise(1440, 900);
  await exercise(390, 844);
  await exercise(320, 700);
} finally { await browser.close(); }
