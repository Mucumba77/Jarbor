// Node 24, playwright-core, Chrome. Nur auf isolierten lokalen QS-Instanzen ausführen.
// Je ein neues Archiv und eine separate Datenkopie pro Fenstergröße bleiben erhalten.
// Keine Änderung des Zeitplans und kein Start der neuen Instanz.
import { createRequire } from 'node:module';
import { posix, win32 } from 'node:path';
import assert from 'node:assert/strict';

assert.equal(process.env.DEPOT_QA_FIXTURE, '1', 'Ausschließlich mit DEPOT_QA_FIXTURE=1 ausführen.');
const { chromium } = createRequire(import.meta.url)('playwright-core');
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
  page.setDefaultTimeout(15000);
  const api = '/api/v1/backups';
  const button = (name, root = page) => root.getByRole('button', { name, exact:true });
  const dialog = page.getByRole('dialog');
  const field = name => dialog.getByLabel(name, { exact:true });
  const click = name => button(name, dialog).click();
  const menu = async () => { if (mobile) await button('Menü öffnen').click(); };
  const nav = async name => {
    await menu();
    await page.getByRole('link', { name, exact:true }).click();
    await page.getByRole('heading', { name, level:1, exact:true }).waitFor();
  };
  const fit = async () => {
    assert(!await page.evaluate(() => [document.documentElement, ...document.querySelectorAll('dialog[open],.backups .panel,.sidebar')]
      .some(el => el.scrollWidth > el.clientWidth + 1)));
  };
  const overview = async () => {
    const response = await context.request.get(server.origin + api, { maxRedirects:0 });
    assert.equal(response.status(), 200);
    return response.json();
  };
  const start = async (endpoint, action, callback) => {
    await fit();
    const [response] = await Promise.all([
      page.waitForResponse(r => r.url() === server.origin + endpoint && r.request().method() === 'POST'),
      callback()
    ]);
    assert.equal(response.status(), 202);
    const job = await response.json();
    assert.equal(job.action, action);
    assert(/^[a-zA-Z0-9_-]+$/.test(job.id));
    return job.id;
  };
  const finish = async id => {
    const row = page.locator('tr[data-job="' + id + '"]');
    await row.locator('.job-status:not(.running)').waitFor({ timeout:240000, state:'attached' });
    const job = (await overview()).jobs.find(j => j.id === id);
    assert.equal(job.status, 'success');
    assert(job.finished);
    return job;
  };
  let step = 'Anmeldung', errors = 0, status = 0;
  let backup, expected = 'create';
  try {
    await context.route('**/*', route => {
      const req = route.request(), url = new URL(req.url());
      let allowed = url.origin === server.origin && !req.headers().authorization;
      if (!['GET', 'HEAD'].includes(req.method())) {
        const path = url.pathname;
        const body = req.postDataJSON();
        const auth = ['/api/v1/auth/login','/api/v1/auth/logout'].includes(path);
        const permitted = auth ||
          (expected === 'create' && path === api) ||
          (backup && path === api + '/' + backup.id + '/' + expected &&
            (expected === 'verify' || (expected === 'restore' &&
             body?.sha256 === backup.sha256 && body.confirm === 'WIEDERHERSTELLEN')));
        allowed &&= req.headers()['x-depot-ui'] === '1' && req.method() === 'POST' && !!permitted;
        if (allowed && !auth) expected = '';
      }
      if (!allowed) { errors++; return route.abort(); }
      return route.continue();
    });
    page.on('pageerror', () => errors++);
    page.on('response', r => { if (r.status() >= 400) { errors++; status = r.status(); } });
    await page.goto(server.href);
    await page.locator('#username').fill(username);
    await page.locator('#password').fill(password);
    await button('Anmelden').click();
    await page.locator('.workspace').waitFor();
    const initial = await overview();
    assert(!initial.busy && !initial.enabled, 'Diese QS setzt den deaktivierten Zeitplan ohne laufenden Auftrag voraus.');
    step = 'Zeitplan ohne Aktivierung';
    await nav('Sicherungen');
    await button('Zeitplan bearbeiten').click();
    assert.equal(await button('Aus', dialog).getAttribute('aria-pressed'), 'true');
    await click('Täglich');
    await field('Uhrzeit').fill('03:37');
    assert(await button('Speichern', dialog).isEnabled());
    await dialog.getByText('Serverzeit · ' + initial.zone, { exact:true }).waitFor();
    await fit();
    await click('Abbrechen');
    assert.equal((await overview()).revision, initial.revision);

    step = 'Sicherung und Wiederaufnahme nach Navigation';
    const createId = await start(api, 'create', () => button('Jetzt sichern').click());
    await nav('Repositories');
    await nav('Sicherungen');
    const created = await finish(createId);
    assert(!initial.items.some(item => item.id === created.backupId));
    backup = (await overview()).items.find(item => item.id === created.backupId);
    assert(backup?.available && backup.valid === null && /^[a-zA-Z0-9_-]+$/.test(backup.id));
    const row = page.locator('tr[data-backup="' + backup.id + '"]');
    await row.getByText('Nicht geprüft', { exact:true }).waitFor();
    assert(await button('Wiederherstellen', row).isDisabled());
    await row.locator('summary').click();
    await row.getByText(backup.sha256, { exact:true }).waitFor();
    await fit();
    await row.locator('summary').click();

    step = 'Integritätsprüfung';
    expected = 'verify';
    const verify = await start(api + '/' + backup.id + '/verify', 'verify', () => button('Prüfen', row).click());
    assert.equal((await finish(verify)).backupId, backup.id);
    await row.getByText('Geprüft', { exact:true }).waitFor();
    await fit();

    step = 'Ziel und ausdrückliche Bestätigung';
    await button('Wiederherstellen', row).click();
    await dialog.getByText(backup.sha256, { exact:true }).waitFor();
    await fit();
    await click('Weiter');
    await dialog.getByText(initial.restoreRoot, { exact:true }).waitFor();
    await dialog.getByText(/gültigen Zugriffstokens/).waitFor();
    await field('Bestätigung').fill('wiederherstellen');
    assert(await button('Kopie erstellen', dialog).isDisabled());
    await field('Bestätigung').fill('WIEDERHERSTELLEN');
    await click('Zurück');
    await click('Weiter');
    assert.equal(await field('Bestätigung').inputValue(), '');
    assert(await button('Kopie erstellen', dialog).isDisabled());
    await field('Bestätigung').fill('WIEDERHERSTELLEN');

    step = 'Separate Datenkopie';
    expected = 'restore';
    const restoreId = await start(api + '/' + backup.id + '/restore', 'restore', () => click('Kopie erstellen'));
    await dialog.getByRole('heading', { name:'Kopie erstellt', exact:true }).waitFor({ timeout:240000 });
    const restored = await finish(restoreId);
    const paths = initial.windows ? win32 : posix;
    assert.equal(restored.backupId, backup.id);
    assert(paths.isAbsolute(restored.target));
    assert.equal(paths.normalize(restored.target), paths.join(initial.restoreRoot, restoreId));
    await dialog.getByText(restored.target, { exact:true }).waitFor();
    await dialog.getByText('DEPOT_DATA', { exact:true }).waitFor();
    await dialog.getByText('DEPOT_JDBC', { exact:true }).waitFor();
    await dialog.getByText(/übergeordnete Ordner muss erhalten bleiben/).waitFor();
    await dialog.getByText(initial.windows ? 'Jarbor.cmd' : './jarbor', { exact:true }).waitFor();
    await fit();
    await click('Fertig');
    await page.reload();
    await button('Startanleitung', page.locator('tr[data-job="' + restoreId + '"]')).click();
    await dialog.getByText(restored.target, { exact:true }).waitFor();
    await fit();
    await click('Fertig');
    const final = await overview();
    assert(!final.busy && !final.enabled && initial.revision === final.revision);
    await menu();
    await button('Abmelden').click();
    await button('Anmelden').waitFor();
    assert.equal(errors, 0);
    console.log('Sicherungen ' + width + '×' + height + ' OK');
  } catch (error) {
    // Keine Zugangsdaten, Dateipfade oder Browserprotokolle ausgeben.
    const line = error.stack?.match(/backups-browser\.mjs:(\d+):/)?.[1] || '?';
    throw new Error(width + '×' + height + ' – ' + step + ', Zeile ' + line
      + ', ' + error.name + (status ? ', HTTP ' + status : ''));
  } finally { await context.close(); }
}

try {
  await exercise(1440, 900);
  await exercise(390, 844);
  await exercise(320, 700);
} finally { await browser.close(); }
