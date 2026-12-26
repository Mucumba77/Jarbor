// Node 24, playwright-core und Chrome. Nur für eine eingerichtete lokale QS-Instanz.
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
const { chromium } = createRequire(import.meta.url)('playwright-core');
const server = new URL(process.env.DEPOT_URL);
assert(['http:', 'https:'].includes(server.protocol)
  && ['127.0.0.1', '[::1]', 'localhost'].includes(server.hostname)
  && !server.username && !server.password && !server.search && !server.hash
  && server.pathname === '/', 'DEPOT_URL muss eine lokale Basis-URL sein.');
const { DEPOT_USERNAME, DEPOT_PASSWORD } = process.env;
assert(DEPOT_USERNAME && DEPOT_PASSWORD, 'DEPOT_USERNAME und DEPOT_PASSWORD erforderlich.');
const central = 'https://repo.maven.apache.org/maven2/';
const sample = 'org/apache/maven/maven-model/3.9.9/maven-model-3.9.9.pom';
const browser = await chromium.launch({
  channel: process.env.DEPOT_BROWSER || 'chrome', headless: true,
  env: Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('DEPOT_')))
});

async function exercise(width, height) {
  const mobile = width < 600;
  const context = await browser.newContext({
    viewport: { width, height }, isMobile: mobile, hasTouch: mobile, locale: 'de-DE',
    reducedMotion: 'reduce', serviceWorkers: 'block'
  });
  const page = await context.newPage();
  page.setDefaultTimeout(9000);
  const run = 'qa-repo-' + randomUUID().slice(0, 8);
  const local = run + '-local', remote = run + '-remote', group = run + '-group';
  const own = [local, remote, group];
  const button = (name, root = page) => root.getByRole('button', { name, exact: true });
  const dialog = page.getByRole('dialog');
  const field = name => name.endsWith(' Gruppen')
    ? dialog.getByRole('textbox', { name, exact: true })
    : dialog.getByLabel(name, { exact: true });
  const click = name => button(name, dialog).click();
  const expand = name => dialog.getByText(name, { exact: true }).click();
  const edit = key => button(key + ' bearbeiten').click();
  const menu = async () => { if (mobile) await button('Menü öffnen').click(); };
  const fit = async () => {
    assert(!await page.evaluate(() => [document.documentElement, ...document.querySelectorAll('dialog[open]')]
      .some(el => el.scrollWidth > el.clientWidth + 1)));
  };
  const create = async (type, key) => {
    await button('Repository anlegen').click();
    await click(type);
    await field('Repository-Schlüssel').fill(key);
  };
  const save = async (label, key, remove = false) => {
    const [overview] = await Promise.all([
      page.waitForResponse(r => r.url() === server.origin + '/api/v1/overview' && r.request().method() === 'GET'),
      click(label)
    ]);
    assert.equal(overview.status(), 200);
    await dialog.waitFor({ state: 'hidden' });
    await button(key).waitFor({ state: remove ? 'detached' : 'visible' });
    await fit();
  };
  const toggle = async (key, action, result) => {
    await button(key).click();
    await fit();
    await save(action, key);
    await page.locator('tbody tr').filter({ has: button(key) }).getByText(result, { exact: true }).waitFor();
  };
  const order = () => dialog.locator('ol.repo-sources li strong').allTextContents();
  let step = 'Anmelden', errors = 0, status = 0;
  try {
    await context.route('**/*', route => {
      const req = route.request(), url = new URL(req.url());
      const mutation = !['GET', 'HEAD'].includes(req.method());
      let permitted = url.origin === server.origin && !req.headers().authorization
        && (!mutation || req.headers()['x-depot-ui'] === '1');
      if (mutation && url.pathname.startsWith('/api/v1/repositories')) {
        const key = url.pathname.split('/')[4];
        const data = req.postDataJSON();
        const repo = key === 'test' ? data.repository : data;
        permitted &&= own.includes(key && key !== 'test' ? key : repo.key);
        if (key === 'test') permitted &&= data.path === sample && repo.type === 'remote';
        if (repo?.type === 'remote') {
          permitted &&= repo.url === central && repo.auth === 'none' && !repo.username && !repo.secret;
        }
      }
      if (!permitted) { errors++; return route.abort(); }
      return route.continue();
    });
    page.on('pageerror', () => errors++);
    page.on('response', r => { if (r.status() >= 400) { errors++; status = r.status(); } });
    await page.goto(server.href);
    await page.locator('#username').fill(DEPOT_USERNAME);
    await page.locator('#password').fill(DEPOT_PASSWORD);
    await button('Anmelden').click();
    await page.locator('.workspace').waitFor();
    await menu();
    await page.getByRole('link', { name: 'Repositories', exact: true }).click();
    await page.getByLabel('Repositories durchsuchen', { exact: true }).fill(run);
    await fit();

    step = 'Lokales Repository und Gruppenfilter';
    await create('Lokal', local);
    await field('Versionen').selectOption('release');
    await expand('Gruppenfilter');
    await field('Erlaubte Gruppen').fill('com/firma');
    await click('Anlegen');
    await dialog.getByText(/Je Liste sind bis zu 32 Gruppen/).waitFor();
    await field('Erlaubte Gruppen').fill('com.firma\norg.example');
    await field('Gesperrte Gruppen').fill('com.firma.intern');
    await fit();
    await save('Anlegen', local);
    await edit(local);
    assert.equal(await field('Versionen').inputValue(), 'release');
    await expand('Gruppenfilter');
    assert.equal(await field('Erlaubte Gruppen').inputValue(), 'com.firma\norg.example');
    assert.equal(await field('Gesperrte Gruppen').inputValue(), 'com.firma.intern');
    await field('Beschreibung').fill('Interne Pakete ' + run);
    await field('Versionen').selectOption('snapshot');
    await save('Änderungen speichern', local);
    await page.getByText('Interne Pakete ' + run, { exact: true }).waitFor();
    await toggle(local, 'Deaktivieren', 'Deaktiviert');
    await toggle(local, 'Aktivieren', 'Snapshots');

    step = 'Remote und Zugangsdatenfelder';
    await create('Remote', remote);
    await field('Quell-URL').fill(central);
    await field('Authentifizierung').selectOption('basic');
    await field('Benutzername').fill('qa');
    assert.equal(await field('Passwort').getAttribute('type'), 'password');
    await field('Passwort').fill(randomUUID());
    await field('Authentifizierung').selectOption('bearer');
    assert.equal(await field('Bearer-Token').getAttribute('type'), 'password');
    assert.equal(await field('Bearer-Token').inputValue(), '');
    await field('Authentifizierung').selectOption('none');
    assert.equal(await field('Proxy').inputValue(), '');
    assert.equal(await field('Zertifikatsprofil').inputValue(), '');
    await field('Testpfad').fill(sample);
    await expand('Cache und Abrufe');
    assert.equal(await field('Snapshots (Sekunden)').inputValue(), '120');
    const timing = { 'Metadaten (Sekunden)': '200', 'Snapshots (Sekunden)': '90', 'Fehlende Dateien (Sekunden)': '0',
      'Zeitlimit (Sekunden)': '15', 'Wiederholungen': '0' };
    for (const [label, value] of Object.entries(timing)) await field(label).fill(value);
    await field('Nur Cache').check();
    await field('Bei Störungen ältere Daten nutzen').check();
    await fit();
    step = 'Verbindungstest vor Anlage im Offline-Modus';
    await click('Verbindung testen');
    await dialog.getByText(/Verbindung erfolgreich.*HTTP 200/).waitFor({ timeout: 25000 });
    await fit();
    await save('Anlegen', remote);
    step = 'Cache-Einstellungen und Umschaltung';
    await edit(remote);
    await expand('Cache und Abrufe');
    for (const [label, value] of Object.entries(timing)) assert.equal(await field(label).inputValue(), value);
    assert(await field('Nur Cache').isChecked());
    assert(await field('Bei Störungen ältere Daten nutzen').isChecked());
    await click('Abbrechen');
    await toggle(remote, 'Abrufe aktivieren', 'Proxy aktiv');
    await toggle(remote, 'Nur Cache nutzen', 'Nur Cache');

    step = 'Virtuelle Gruppe und Reihenfolge';
    await create('Virtuell', group);
    await click('Anlegen');
    await dialog.getByText('Wähle mindestens eine Quelle aus.', { exact: true }).waitFor();
    await field('Quelle hinzufügen').selectOption(remote);
    await field('Quelle hinzufügen').selectOption(local);
    await click(local + ' nach oben');
    assert.deepEqual(await order(), [local, remote]);
    await fit();
    await save('Anlegen', group);
    await edit(group);
    assert.deepEqual(await order(), [local, remote]);
    await click(local + ' entfernen');
    assert.deepEqual(await order(), [remote]);
    await field('Quelle hinzufügen').selectOption(local);
    await save('Änderungen speichern', group);
    await button(group).click();
    assert.deepEqual(await dialog.locator('dl a').allTextContents(), [remote, local]);
    await click('Bearbeiten');
    assert.deepEqual(await order(), [remote, local]);
    await click('Abbrechen');
    step = 'Löschschutz und Bestätigung';
    await edit(local);
    assert.equal(await field('Versionen').inputValue(), 'snapshot');
    await dialog.getByText('Mitglied von ' + group + '.', { exact: true }).waitFor();
    assert(await button('Repository löschen', dialog).isDisabled());
    await click('Abbrechen');
    for (const key of [group, remote, local]) {
      await edit(key);
      await click('Repository löschen');
      await field('Schlüssel zur Bestätigung').fill(key + '-falsch');
      assert(await button('Endgültig löschen', dialog).isDisabled());
      await fit();
      await field('Schlüssel zur Bestätigung').fill(key);
      await save('Endgültig löschen', key, true);
    }
    step = 'Abmelden';
    await menu();
    await button('Abmelden').click();
    await button('Anmelden').waitFor();
    assert.equal(errors, 0);
    console.log('Repository-Verwaltung ' + width + '×' + height + ' OK');
  } catch (error) {
    const line = error.stack?.match(/repo-browser\.mjs:(\d+):/)?.[1] || '?';
    // Playwright-Fehler können Formulardaten enthalten.
    throw new Error(width + '×' + height + ' – ' + step + ', Zeile ' + line
      + ', ' + error.name + (status ? ', HTTP ' + status : ''));
  } finally { await context.close(); }
}
try {
  await exercise(1440, 900);
  await exercise(390, 844);
} finally { await browser.close(); }
