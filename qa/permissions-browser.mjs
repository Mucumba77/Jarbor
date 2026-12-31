// Node 24, playwright-core und Chrome. Nur gegen eine leere, eingerichtete QS-Instanz.
import { sessionRequest } from './session-request.mjs'
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
const { chromium } = createRequire(import.meta.url)('playwright-core');
const server = new URL(process.env.DEPOT_URL);
assert(['http:', 'https:'].includes(server.protocol)
  && ['127.0.0.1', '[::1]', 'localhost'].includes(server.hostname)
  && !server.username && !server.password && !server.search && !server.hash
  && server.pathname === '/', 'DEPOT_URL muss eine lokale Basis-URL sein.');
const { DEPOT_USERNAME: username, DEPOT_PASSWORD: password } = process.env;
assert(username && password, 'DEPOT_USERNAME und DEPOT_PASSWORD sind erforderlich.');
const browser = await chromium.launch({
  channel: process.env.DEPOT_BROWSER || 'chrome', headless:true,
  env:Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('DEPOT_')))
});

async function exercise(width, height) {
  const mobile = width < 600;
  const context = await browser.newContext({
    viewport:{ width, height }, isMobile:mobile, hasTouch:mobile, locale:'de-DE',
    reducedMotion:'reduce', serviceWorkers:'block'
  });
  const page = await context.newPage();
  page.setDefaultTimeout(9000);
  const run = 'qa-acl-ui-' + randomUUID().slice(0, 8);
  const user = run + '-user', group = run + '-group', token = run + '-token';
  const secret = randomUUID(), prefix = 'com/firma/qa/' + run;
  const repo = 'libs-release-local';
  const button = (name, root = page) => root.getByRole('button', { name, exact:true });
  const dialog = page.getByRole('dialog');
  const field = name => dialog.getByLabel(name, { exact:true });
  const click = name => button(name, dialog).click();
  const row = (table, name) => page.locator('table.' + table + ' tbody tr')
    .filter({ has:page.getByText(name, { exact:true }) });
  const menu = async () => { if (mobile) await button('Menü öffnen').click(); };
  const fit = async () => {
    assert(!await page.evaluate(() => [document.documentElement, ...document.querySelectorAll('dialog[open]')]
      .some(el => el.scrollWidth > el.clientWidth + 1)));
  };
  const navigate = async name => {
    await menu();
    await page.getByRole('link', { name, exact:true }).click();
    await page.getByRole('heading', { level:1, name, exact:true }).waitFor();
    await fit();
  };
  const login = async (account, pass) => {
    await page.locator('#username').fill(account);
    await page.locator('#password').fill(pass);
    await button('Anmelden').click();
    await page.locator('.workspace').waitFor();
  };
  const logout = async () => {
    await menu();
    await button('Abmelden').click();
    await button('Anmelden').waitFor();
  };
  const submit = async (label, route, method, status) => {
    await fit();
    const [response] = await Promise.all([
      page.waitForResponse(r => new URL(r.url()).pathname === '/api/v1/' + route && r.request().method() === method),
      click(label)
    ]);
    assert.equal(response.status(), status);
    if (route !== 'tokens' && route !== 'permissions/check') await dialog.waitFor({ state:'hidden' });
    return response;
  };
  const check = async (folder, expected) => {
    await button('Zugriff prüfen').click();
    await field('Benutzer').selectOption(user);
    await field('Repository').selectOption(repo);
    await field('Dateipfad').fill(folder + '/demo/1.0/demo-1.0.pom');
    const result = await submit('Prüfen', 'permissions/check', 'POST', 200);
    const access = await result.json();
    assert.equal(access.read, expected);
    assert.equal(access.deploy, expected);
    assert.equal(access.manage, false);
    assert.equal(access.remove, false);
    await dialog.getByText(expected ? 'Erlaubt' : 'Verweigert', { exact:true }).first().waitFor();
    assert.equal(await dialog.getByText('Erlaubt', { exact:true }).count(), expected ? 2 : 0);
    assert.equal(await dialog.getByText('Verweigert', { exact:true }).count(), expected ? 3 : 5);
    if (expected) await dialog.getByText('Gruppe ' + group, { exact:false }).waitFor();
    await fit();
    await click('Schließen');
  };
  let step = 'Anmelden', errors = 0, status = 0;
  let createdUser = false, createdGroup = false;
  try {
    await context.route('**/*', route => {
      const req = route.request();
      if (new URL(req.url()).origin !== server.origin || req.headers().authorization
          || (!['GET', 'HEAD'].includes(req.method()) && req.headers()['x-depot-ui'] !== '1')) {
        errors++;
        return route.abort();
      }
      return route.continue();
    });
    page.on('pageerror', () => errors++);
    page.on('response', r => { if (r.status() >= 400) { errors++; status = r.status(); } });
    await page.goto(server.href);
    await login(username, password);
    step = 'Konto mit individuellen Freigaben';
    await navigate('Benutzer');
    await button('Benutzer anlegen').click();
    await field('Benutzername').fill(user);
    await field('Passwort').fill(secret);
    await field('Passwort wiederholen').fill(secret);
    assert.equal(await field('Rolle').inputValue(), 'scoped');
    await submit('Anlegen', 'users', 'POST', 201);
    createdUser = true;
    await row('users', user).getByText('Individuell', { exact:true }).waitFor();
    step = 'Gruppe und Mitgliedschaft';
    await navigate('Gruppen');
    await button('Gruppe anlegen').click();
    await field('Gruppenname').fill(group);
    await field('Beschreibung').fill('Qualitätssicherung');
    await dialog.getByRole('checkbox', { name:user, exact:true }).check();
    await submit('Anlegen', 'groups', 'POST', 201);
    createdGroup = true;
    await row('groups', group).waitFor();
    await button(group + ' bearbeiten').click();
    assert(await dialog.getByRole('checkbox', { name:user, exact:true }).isChecked());
    await field('Beschreibung').fill('Maven-Testgruppe');
    await submit('Speichern', 'groups/' + group, 'PUT', 200);
    await row('groups', group).getByText('Maven-Testgruppe', { exact:true }).waitFor();
    await fit();

    step = 'Gruppenfreigabe und Rechteauskunft';
    await navigate('Berechtigungen');
    await button('Freigabe erteilen').click();
    await field('Empfängertyp').selectOption('group');
    await field('Empfänger').selectOption(group);
    await field('Repository').selectOption('maven-public');
    assert.equal(await field('Zugriff').locator('option').count(), 1);
    await field('Repository').selectOption(repo);
    assert.deepEqual((await field('Zugriff').locator('option').evaluateAll(options => options.map(o => o.value))).sort(),
      ['deploy', 'overwrite', 'read', 'remove']);
    await field('Pfadpräfix').fill('com/firma/');
    assert(await button('Erteilen', dialog).isDisabled());
    await field('Pfadpräfix').fill(prefix);
    await field('Zugriff').selectOption('deploy');
    const granted = await submit('Erteilen', 'permissions', 'POST', 201);
    const grant = await granted.json();
    assert.equal(grant.prefix, prefix);
    await row('permissions', group).waitFor();
    await fit();
    await check(prefix, true);
    await check(prefix + 'x', false);

    step = 'Gebundenes Zugriffstoken';
    await navigate('Zugriffstokens');
    await button('Token erstellen').click();
    await field('Name').fill(token);
    await field('Benutzerbindung').selectOption(user);
    await field('Gültigkeit in Tagen').fill('1');
    await submit('Token erstellen', 'tokens', 'POST', 201);
    assert((await field('Neues Token').inputValue()).length > 0);
    await click('Fertig');
    await row('tokens', token).getByText('Gebunden an ' + user, { exact:true }).waitFor();
    await fit();

    step = 'Anmeldung mit Gruppenrechten';
    await logout();
    await login(user, secret);
    assert.equal(await page.locator('a[href="#users"],a[href="#groups"],a[href="#permissions"],a[href="#tokens"]').count(), 0);
    await navigate('Repositories');
    await button(repo).waitFor();
    assert.equal(await page.locator('table.repos tbody tr').count(), 1);
    assert.equal(await button('Repository anlegen').count(), 0);
    await navigate('Artefakte');
    await button('Datei hochladen').waitFor();
    await logout();
    await login(username, password);

    step = 'Widerruf und Rollenwechsel';
    await navigate('Berechtigungen');
    await button('Widerrufen', row('permissions', group)).click();
    await submit('Freigabe widerrufen', 'permissions/' + grant.id, 'DELETE', 204);
    await row('permissions', group).waitFor({ state:'detached' });
    await check(prefix, false);
    await navigate('Benutzer');
    await button(user + ' bearbeiten').click();
    await field('Rolle').selectOption('read');
    await dialog.getByText(/gebundene Tokens widerrufen/).waitFor();
    await submit('Speichern', 'users/' + user, 'PUT', 204);
    await row('users', user).getByText(/Lesezugriff/).waitFor();
    const [list] = await Promise.all([
      page.waitForResponse(r => r.url() === server.origin + '/api/v1/tokens' && r.request().method() === 'GET'),
      navigate('Zugriffstokens')
    ]);
    assert(!(await list.json()).some(t => t.name === token));
    assert.equal(await row('tokens', token).count(), 0);

    step = 'Gruppe und Konto löschen';
    await navigate('Gruppen');
    await button('Löschen', row('groups', group)).click();
    await submit('Gruppe löschen', 'groups/' + group, 'DELETE', 204);
    createdGroup = false;
    await row('groups', group).waitFor({ state:'detached' });
    await navigate('Benutzer');
    await button('Löschen', row('users', user)).click();
    await submit('Benutzer löschen', 'users/' + user, 'DELETE', 204);
    createdUser = false;
    await row('users', user).waitFor({ state:'detached' });
    await logout();
    assert.equal(errors, 0);
    console.log('Rechteverwaltung ' + width + '×' + height + ' OK');
  } catch (error) {
    // Playwright-Fehler können Formulardaten enthalten.
    const line = error.stack?.match(/permissions-browser\.mjs:(\d+):/)?.[1] || '?';
    throw new Error(width + '×' + height + ' – ' + step + ', Zeile ' + line
      + ', ' + error.name + (status ? ', HTTP ' + status : ''));
  } finally {
    // Bei einem UI-Abbruch nur die in diesem Lauf erstellten Objekte entfernen.
    try {
      if (createdGroup || createdUser) {
        const api = server.origin + '/api/v1/';
        const options = { maxRedirects:0, headers:{ 'X-Depot-UI':'1', Origin:server.origin } };
        const login = await sessionRequest(context, 'post', api + 'auth/login', { ...options, data:{ username, password } });
        assert.equal(login.status(), 204);
        if (createdGroup) {
          const current = (await (await context.request.get(api + 'groups', options)).json()).find(g => g.name === group);
          if (current) assert.equal((await sessionRequest(context, 'delete', api + 'groups/' + group + '?revision=' + current.revision, options)).status(), 204);
        }
        if (createdUser) assert.equal((await sessionRequest(context, 'delete', api + 'users/' + user, options)).status(), 204);
        await sessionRequest(context, 'post', api + 'auth/logout', options);
      }
    } catch { throw new Error('Das Entfernen der Testdaten ist fehlgeschlagen: ' + run); }
    finally { await context.close(); }
  }
}
try {
  await exercise(1440, 900);
  await exercise(390, 844);
} finally { await browser.close(); }
