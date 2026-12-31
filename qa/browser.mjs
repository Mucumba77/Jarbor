// Node 24, playwright-core (lokal oder NODE_PATH) und Chrome. Nur für isolierte Testdaten.
import { sessionRequest } from './session-request.mjs'
import { createRequire } from 'node:module';
import { randomUUID, createHash } from 'node:crypto';
import assert from 'node:assert/strict';
const { chromium } = createRequire(import.meta.url)('playwright-core');
const server = new URL(process.env.DEPOT_URL);
assert(['http:', 'https:'].includes(server.protocol)
  && ['127.0.0.1', '[::1]', 'localhost'].includes(server.hostname)
  && !server.username && !server.password && !server.search && !server.hash
  && server.pathname === '/', 'DEPOT_URL muss eine lokale Basis-URL sein.');
// Bei der Ersteinrichtung ohne vorgegebene Anmeldedaten wird ein Einwegkonto
// angelegt. Für reproduzierbare Ersteinrichtung und Wiederholungen beide
// Variablen setzen. Das Passwort des Administratorkontos bleibt unverändert.
const freshPassword = () => 'Qa8!' + randomUUID();
const { DEPOT_USERNAME, DEPOT_PASSWORD } = process.env;
assert(Boolean(DEPOT_USERNAME) === Boolean(DEPOT_PASSWORD), 'DEPOT_USERNAME und DEPOT_PASSWORD nur zusammen setzen.');
const admin = DEPOT_USERNAME || 'qa-admin-' + randomUUID().slice(0, 8);
const password = DEPOT_PASSWORD || freshPassword();
const browser = await chromium.launch({
  channel: process.env.DEPOT_BROWSER || 'chrome', headless: true,
  env: Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('DEPOT_')))
});

async function exercise(width, height) {
  const mobile = width < 600;
  const context = await browser.newContext({
    viewport: { width, height }, isMobile: mobile, hasTouch: mobile, acceptDownloads: true,
    locale: 'de-DE', reducedMotion: 'reduce', serviceWorkers: 'block'
  });
  const page = await context.newPage();
  page.setDefaultTimeout(7500);
  const run = 'qa-ui-' + randomUUID().slice(0, 10);
  const name = run + '-1.0.pom';
  const target = 'com/firma/qa/' + run + '/1.0/' + name;
  const file = Buffer.from(`<project><modelVersion>4.0.0</modelVersion><groupId>com.firma.qa</groupId><artifactId>${run}</artifactId><version>1.0</version></project>`);
  const hash = createHash('sha256').update(file).digest('hex');
  let step = 'Start';
  let errors = 0;
  let pendingToken;
  const pendingUsers = new Set();
  let expectLoginFailure = false;
  const button = (name, root = page) => root.getByRole('button', { name, exact: true });
  const dialog = page.getByRole('dialog');
  const menu = async () => {
    if (mobile) await button('Menü öffnen').click();
  };
  const navigate = async name => {
    await menu();
    await page.getByRole('link', { name, exact: true }).click();
    await page.getByRole('heading', { level: 1, name, exact: true }).waitFor();
  };
  const fit = async () => {
    const overflow = await page.evaluate(() => [document.documentElement, ...document.querySelectorAll('dialog[open]')]
      .some(el => el.scrollWidth > el.clientWidth + 1));
    assert(!overflow, 'Horizontales Überlaufen');
  };
  const call = async (path, method, code, action) => {
    const [response] = await Promise.all([
      page.waitForResponse(r => r.url() === server.origin + '/api/v1/' + path && r.request().method() === method),
      action()
    ]);
    assert.equal(response.status(), code);
    return response;
  };
  const status = async () => {
    const response = await context.request.get(server.origin + '/api/v1/auth/status', { maxRedirects: 0 });
    assert.equal(response.status(), 200);
    return response.json();
  };
  const signIn = async (username, secret, mode = 'login') => {
    const setup = mode === 'setup';
    const invalid = mode === 'invalid';
    await page.locator('#username').fill(username);
    await page.locator('#password').fill(secret);
    if (setup) await page.getByLabel('Passwort wiederholen', { exact: true }).fill(secret);
    expectLoginFailure = invalid;
    await call(setup ? 'auth/setup' : 'auth/login', 'POST', invalid ? 401 : 204,
      () => button(setup ? 'Administratorkonto anlegen' : 'Anmelden').click());
    expectLoginFailure = false;
    if (invalid) {
      await page.getByText('Benutzername oder Passwort ist falsch.', {exact:true}).waitFor();
      assert.equal((await status()).authenticated, false);
      return;
    }
    await page.locator('.workspace').waitFor();
    assert.equal((await status()).authenticated, true);
    const cookies = await context.cookies(server.href);
    assert(cookies.some(c => c.httpOnly && c.sameSite === 'Strict'));
    assert(await page.evaluate(() => sessionStorage.length === 0 && localStorage.length === 0));
  };
  const signOut = async () => {
    await menu();
    await call('auth/logout', 'POST', 204, () => button('Abmelden').click());
    await button('Anmelden').waitFor();
    assert.equal((await status()).authenticated, false);
    assert(await page.evaluate(() => sessionStorage.length === 0 && localStorage.length === 0));
  };
  const usersRow = username => page.locator('tbody tr').filter({ has: page.getByText(username, {exact:true}) });
  const newUser = async (username, secret, role) => {
    await button('Benutzer anlegen').click();
    await dialog.getByLabel('Benutzername', {exact:true}).fill(username);
    await dialog.getByLabel('Passwort', {exact:true}).fill(secret);
    await dialog.getByLabel('Passwort wiederholen', {exact:true}).fill(secret);
    await dialog.getByRole('combobox', {name:'Rolle'}).selectOption(role);
    await fit();
    await call('users', 'POST', 201, () => button('Anlegen', dialog).click());
    pendingUsers.add(username);
    await usersRow(username).waitFor();
  };
  const deleteUser = async username => {
    await button('Löschen', usersRow(username)).click();
    await call('users/' + username, 'DELETE', 204, () => button('Benutzer löschen', dialog).click());
    pendingUsers.delete(username);
    await usersRow(username).waitFor({ state: 'detached' });
  };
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
    page.on('response', r => {
      if (r.status() >= 400 && !(expectLoginFailure && r.status() === 401 &&
          r.url() === server.origin + '/api/v1/auth/login')) errors++;
    });
    const initial = await status();
    assert(initial.local && !initial.authenticated);
    await page.goto(server.href);
    step = 'Einrichtung';
    await page.locator('#username').waitFor();
    await fit();
    if (initial.setup) {
      assert(!mobile, 'Die Ersteinrichtung muss nach dem Desktoplauf erhalten bleiben.');
      await signIn(admin, password, 'setup');
      await page.getByRole('heading',{name:'Jarbor einrichten',level:1,exact:true}).waitFor();
      await navigate('Übersicht');
      assert.equal((await status()).setup, false);
      await signOut();
    } else assert(mobile || DEPOT_USERNAME, 'Für eingerichtete Instanzen DEPOT_USERNAME und DEPOT_PASSWORD setzen');
    step = 'Anmeldung';
    await signIn(admin, password);
    await page.reload();
    await page.getByRole('heading',{name:'Übersicht',level:1,exact:true}).waitFor();
    await navigate('Repositories');
    await button('Repository anlegen').waitFor();
    await fit();
    if (mobile) {
      step = 'Tastaturfokus im Mobilmenü';
      await menu();
      await page.keyboard.press('Escape');
      await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Menü öffnen');
    }

    step = 'Lokales Repository anlegen';
    await button('Repository anlegen').click();
    await button('Lokal', dialog).click();
    await dialog.getByLabel(/Repository-Schlüssel/).fill(run);
    await dialog.getByLabel('Versionen').selectOption('release');
    await fit();
    await button('Anlegen', dialog).click();
    await button(run).waitFor();
    await navigate('Artefakte');

    step = 'Upload';
    await button('Datei hochladen').click();
    await dialog.getByLabel('Lokales Repository').selectOption(run);
    await dialog.locator('input[type=file]').setInputFiles({ name, mimeType: 'application/xml', buffer: file });
    await dialog.getByLabel('Zielpfad mit Dateiname').fill(target);
    await fit();
    await button('Hochladen', dialog).click();
    await button(name).waitFor();

    step = 'Suche';
    const search = page.getByRole('searchbox');
    await search.fill(run + '-gibt-es-nicht');
    await page.getByText('Keine Treffer', { exact: true }).waitFor();
    await search.fill('com.firma.qa:' + run + ':1.0');
    await button(name).click();
    await dialog.getByText(hash, { exact: true }).waitFor();
    await fit();

    step = 'Download';
    const [download] = await Promise.all([page.waitForEvent('download'), button('Herunterladen', dialog).click()]);
    assert.equal(download.suggestedFilename(), name);
    const stream = await download.createReadStream();
    const chunks = [];
    for await (const chunk of stream) chunks.push(chunk);
    assert(Buffer.concat(chunks).equals(file), 'Download weicht vom Upload ab');
    await button('Schließen', dialog).click();
    await navigate('Zugriffstokens');

    step = 'Testtoken erstellen';
    await button('Token erstellen').click();
    await dialog.getByLabel('Name', { exact: true }).fill(run);
    await dialog.getByLabel('Berechtigung').selectOption('deploy');
    await dialog.getByRole('combobox', { name: 'Schreibziel', exact: true }).selectOption(run);
    await dialog.getByLabel(/Pfadpräfix/).fill('com/firma/qa');
    await dialog.getByLabel('Gültigkeit in Tagen').fill('1');
    await fit();
    const issued = await call('tokens', 'POST', 201, () => button('Token erstellen', dialog).click());
    pendingToken = (await issued.json()).id;
    assert((await dialog.getByLabel('Neues Token').inputValue()).length > 0);
    await button('Fertig', dialog).click();

    step = 'Testtoken widerrufen';
    const row = page.locator('table.tokens tbody tr').filter({ has: page.getByText(run, { exact: true }) });
    await button('Widerrufen', row).click();
    await call('tokens/' + pendingToken, 'DELETE', 204, () => button('Zugang widerrufen', dialog).click());
    await row.waitFor({ state: 'detached' });
    pendingToken = undefined;

    step = 'Benutzer anlegen';
    const read = run + '-read', write = run + '-deploy';
    const readPass = freshPassword(), writePass = freshPassword(), changed = freshPassword();
    await navigate('Benutzer');
    await usersRow(admin).waitFor();
    const selfDelete = button('Löschen', usersRow(admin));
    assert(!await selfDelete.count() || await selfDelete.isDisabled());
    await newUser(read, readPass, 'read');
    await newUser(write, writePass, 'deploy');
    await signOut();

    step = 'Leserolle';
    await signIn(read, readPass);
    await navigate('Repositories');
    assert.equal(await button('Repository anlegen').count(), 0);
    assert.equal(await page.locator('a[href="#users"],a[href="#tokens"]').count(), 0);
    await navigate('Artefakte');
    assert.equal(await button('Datei hochladen').count(), 0);

    step = 'Passwortänderung';
    await menu();
    await button('Passwort ändern').click();
    await dialog.getByLabel('Aktuelles Passwort', {exact:true}).fill(readPass);
    await dialog.getByLabel('Neues Passwort', {exact:true}).fill(changed);
    await dialog.getByLabel('Passwort wiederholen', {exact:true}).fill(changed);
    await call('auth/password', 'POST', 204, () => button('Speichern', dialog).click());
    await dialog.waitFor({state:'detached'});
    assert.equal((await status()).authenticated, true);
    await signOut();
    step = 'Abgewiesenes altes Passwort und neue Anmeldung';
    await signIn(read, readPass, 'invalid');
    await signIn(read, changed);
    await signOut();

    step = 'Veröffentlichungsrolle';
    await signIn(write, writePass);
    await navigate('Repositories');
    assert.equal(await button('Repository anlegen').count(), 0);
    assert.equal(await page.locator('a[href="#users"],a[href="#tokens"]').count(), 0);
    await navigate('Artefakte');
    await button('Datei hochladen').waitFor();
    await signOut();

    step = 'Testbenutzer löschen';
    await signIn(admin, password);
    await navigate('Benutzer');
    await deleteUser(write);
    await deleteUser(read);

    step = 'Abmelden';
    await signOut();
    await page.reload();
    await button('Anmelden').waitFor();
    assert.equal(errors, 0, 'JavaScript-, HTTP- oder externe Anfragefehler');
    console.log(`Depot UI ${width}×${height}: ${initial.setup ? 'Ersteinrichtung, ' : ''}Anmeldung, ${run}, Upload, Suche, Download, Tokens, Benutzer, Rollen, Passwortwechsel und Abmeldung erfolgreich.`);
  } catch (error) {
    // Playwright-Fehler können Feldwerte enthalten. Nur Prüfschritt und Fehlerklasse melden.
    const line = error.stack?.match(/browser\.mjs:(\d+):/)?.[1];
    throw new Error(`Depot UI ${width}×${height}: ${step} fehlgeschlagen (Zeile ${line}, ${error.name}, ${errors} Seitenfehler).`);
  } finally {
    if (pendingToken || pendingUsers.size) {
      try {
        const api = server.origin + '/api/v1/';
        const options = { headers: { 'X-Depot-UI': '1' }, maxRedirects: 0 };
        const login = await sessionRequest(context, 'post', api + 'auth/login', {
          ...options, data: {username: admin, password}
        });
        assert.equal(login.status(), 204);
        const urls = [...pendingUsers].map(u => 'users/' + u);
        if (pendingToken) urls.push('tokens/' + encodeURIComponent(pendingToken));
        for (const url of urls) assert.equal((await sessionRequest(context, 'delete', api + url, options)).status(), 204);
        await sessionRequest(context, 'post', api + 'auth/logout', {...options, data:{}});
      } catch {
        console.error('Testdaten nicht vollständig bereinigt, bitte die isolierte Instanz prüfen.');
      }
    }
    await context.close();
  }
}

try {
  for (const [width, height] of [[1440, 900], [390, 844]]) await exercise(width, height);
} finally {
  await browser.close();
}
