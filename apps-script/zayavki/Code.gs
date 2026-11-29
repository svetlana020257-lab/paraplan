/**
 * Параплан — ЗАЯВКИ (отдельный проект, другие скрипты не трогает).
 *
 * Одна ссылка для точек: продавец выбирает точку, находит товар, вписывает количество, отправляет.
 * В среду после 14:00 Катя нажимает «Распределить»:
 *   сначала склад (остатки из МойСклада), остальное — поставщикам по правилам.
 * На выходе: сборка со склада по точкам, заказы поставщикам (в их же файлах прайсов), разнос по точкам.
 *
 * Установка — см. инструкцию «Установка.md».
 * Свойства скрипта: MS_TOKEN (токен МойСклада), ADMIN_PIN (пин для страницы Кати),
 *                   STORE_NAME (название склада в МойСкладе, можно выбрать на странице Кати).
 */

const TZ = 'Asia/Novosibirsk';
const DEADLINE_HOUR = 14;                       // среда до 14:00
const MS_API = 'https://api.moysklad.ru/api/remap/1.2/';

const POINTS_DEFAULT = ['Горский', 'Громова', 'Династия', 'Зорге', 'Коротаева', 'Москва',
                        'Никитина', 'Петухова', 'Планировочная', 'Титова', 'Шлюз'];

const SH = {
  points: 'Точки', rules: 'Правила', nom: 'Номенклатура', prices: 'Прайсы', binds: 'Привязки',
  orders: 'Заявки', loads: 'Загрузки', log: 'Журнал'
};
const HEAD = {
  points: ['Точка', 'Принимает заявки (да/нет)'],
  nom:    ['id МойСклад', 'Название', 'Код', 'Артикул', 'Группа', 'Остаток на складе'],
  prices: ['Поставщик', 'Ключ', 'Название у поставщика', 'Группа', 'Цена', 'Остаток у поставщика',
           'Лист', 'Строка', 'Колонка заказа', 'Файл (таблица)', 'Загружено'],
  binds:  ['Поставщик', 'Ключ', 'Название у поставщика', 'id МойСклад («-» = нет в номенклатуре)', 'Наш товар', 'Как', 'Когда'],
  orders: ['Среда', 'Отправлено', 'Точка', 'Кто', 'id товара', 'Товар', 'Кол-во', 'Комментарий'],
  loads:  ['Когда', 'Файл', 'Поставщик', 'Позиций', 'Без привязки'],
  log:    ['Когда', 'Событие', 'Детали']
};

/* ════════════════════════ УСТАНОВКА ════════════════════════ */

function setup() {
  const ss = getSS_();
  Object.keys(SH).forEach(k => sheet_(k));
  const p = sheet_('points');
  if (p.getLastRow() < 2) p.getRange(2, 1, POINTS_DEFAULT.length, 2).setValues(POINTS_DEFAULT.map(x => [x, 'да']));
  const r = sheet_('rules');
  if (r.getLastRow() < 2) {
    r.clear();
    r.getRange(1, 1, DEFAULT_RULES.length, 4).setValues(DEFAULT_RULES);
    styleHead_(r, 4); r.setColumnWidth(1, 420); r.setColumnWidth(2, 200); r.setColumnWidth(3, 140); r.setColumnWidth(4, 420);
    r.getRange(2, 1, DEFAULT_RULES.length - 1, 4).setWrap(true).setVerticalAlignment('top');
  }
  ['IN', 'DONE', 'OUT', 'DATA'].forEach(folder_);
  Logger.log('Таблица: ' + ss.getUrl());
  Logger.log('Папка для прайсов (сюда кидать файлы поставщиков): ' + folder_('IN').getUrl());
  Logger.log('Итоги распределений: ' + folder_('OUT').getUrl());
}

function getSS_() {
  const props = PropertiesService.getScriptProperties();
  let id = props.getProperty('SS_ID');
  if (id) { try { return SpreadsheetApp.openById(id); } catch (e) {} }
  const ss = SpreadsheetApp.create('Параплан — Заявки');
  ss.setSpreadsheetTimeZone(TZ);
  DriveApp.getFileById(ss.getId()).moveTo(folder_('ROOT'));
  props.setProperty('SS_ID', ss.getId());
  return ss;
}

function sheet_(k) {
  const ss = getSS_();
  let sh = ss.getSheetByName(SH[k]);
  if (!sh) {
    sh = ss.insertSheet(SH[k]);
    if (HEAD[k]) { sh.getRange(1, 1, 1, HEAD[k].length).setValues([HEAD[k]]); styleHead_(sh, HEAD[k].length); }
    const def = ss.getSheetByName('Лист1') || ss.getSheetByName('Sheet1');
    if (def && ss.getSheets().length > 1 && def.getLastRow() === 0) ss.deleteSheet(def);
  }
  return sh;
}

function styleHead_(sh, n) {
  sh.getRange(1, 1, 1, n).setBackground('#F26B1D').setFontColor('#FFFFFF').setFontWeight('bold').setVerticalAlignment('middle');
  sh.setFrozenRows(1); sh.setRowHeight(1, 30);
}

const FOLDERS = { ROOT: 'Параплан — Заявки', IN: '1. Прайсы — кидать сюда', DONE: '2. Прайсы — обработанные',
                  OUT: '3. Итоги распределений', DATA: '4. Служебное' };
function folder_(k) {
  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty('F_' + k);
  if (id) { try { return DriveApp.getFolderById(id); } catch (e) {} }
  let f;
  if (k === 'ROOT') { const it = DriveApp.getFoldersByName(FOLDERS.ROOT); f = it.hasNext() ? it.next() : DriveApp.createFolder(FOLDERS.ROOT); }
  else { const root = folder_('ROOT'); const it = root.getFoldersByName(FOLDERS[k]); f = it.hasNext() ? it.next() : root.createFolder(FOLDERS[k]); }
  props.setProperty('F_' + k, f.getId());
  return f;
}

function log_(ev, det) { try { sheet_('log').appendRow([new Date(), ev, String(det || '').slice(0, 45000)]); } catch (e) {} }
function prop_(k) { return PropertiesService.getScriptProperties().getProperty(k) || ''; }
function setProp_(k, v) { PropertiesService.getScriptProperties().setProperty(k, String(v)); }
function fmt_(d, f) { return Utilities.formatDate(d, TZ, f || 'dd.MM.yyyy HH:mm'); }
function rows_(k) { const sh = sheet_(k); const n = sh.getLastRow(); return n < 2 ? [] : sh.getRange(2, 1, n - 1, sh.getLastColumn()).getValues(); }
function writeAll_(k, data) {
  const sh = sheet_(k), w = HEAD[k].length;
  if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, Math.max(w, sh.getLastColumn())).clearContent();
  if (data.length) sh.getRange(2, 1, data.length, w).setValues(data);
}

/* ════════════════════════ ВЕБ-ПРИЛОЖЕНИЕ ════════════════════════ */

function doGet(e) {
  const admin = e && e.parameter && e.parameter.admin !== undefined;
  const t = HtmlService.createTemplateFromFile(admin ? 'Admin' : 'Index');
  t.url = ScriptApp.getService().getUrl();
  return t.evaluate()
    .setTitle(admin ? 'Параплан — Заявки (управление)' : 'Параплан — Заявка')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1, maximum-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

function points_() { return rows_('points').filter(r => String(r[0]).trim() && !/^нет/i.test(String(r[1]))).map(r => String(r[0]).trim()); }

function weekInfo_(d) {
  const w = d || orderWednesday(new Date(), DEADLINE_HOUR);
  return { key: fmt_(w, 'yyyy-MM-dd'), label: fmt_(w, 'dd.MM'), deadline: 'среда ' + fmt_(w, 'dd.MM') + ' до ' + DEADLINE_HOUR + ':00' };
}

/* ─── для продавцов ─── */

function apiInit() {
  return { points: points_(), week: weekInfo_(), catVer: prop_('CAT_VER') };
}

function apiCatalog() {
  const id = prop_('CAT_FILE');
  if (!id) return JSON.stringify({ v: '', items: [] });
  return DriveApp.getFileById(id).getBlob().getDataAsString('UTF-8');
}

function apiMyOrder(point) {
  const wk = weekInfo_().key;
  const rows = rows_('orders').filter(r => wkKey_(r[0]) === wk && r[2] === point);
  return {
    sent: rows.length ? fmt_(new Date(rows[0][1])) : '',
    who: rows.length ? rows[0][3] : '',
    comment: rows.length ? rows[0][7] : '',
    lines: rows.map(r => ({ id: String(r[4]), name: r[5], qty: Number(r[6]) }))
  };
}

function wkKey_(v) { return v instanceof Date ? fmt_(v, 'yyyy-MM-dd') : String(v); }

function apiSubmit(point, who, lines, comment) {
  if (points_().indexOf(point) < 0) throw new Error('Неизвестная точка');
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    const wk = weekInfo_().key, now = new Date();
    const sh = sheet_('orders');
    const all = rows_('orders');
    // удаляем прежнюю заявку этой точки на эту среду (снизу вверх)
    for (let i = all.length - 1; i >= 0; i--) if (wkKey_(all[i][0]) === wk && all[i][2] === point) sh.deleteRow(i + 2);
    const clean = (lines || []).filter(l => l && l.id && Number(l.qty) > 0);
    if (clean.length) {
      const rg = sh.getRange(sh.getLastRow() + 1, 1, clean.length, HEAD.orders.length);
      rg.offset(0, 0, clean.length, 1).setNumberFormat('@');
      rg.setValues(clean.map(l =>
        [wk, now, point, String(who || '').slice(0, 60), String(l.id), String(l.name || ''), Math.round(Number(l.qty)), String(comment || '').slice(0, 500)]));
    }
    return { ok: true, sent: fmt_(now), count: clean.length };
  } finally { lock.releaseLock(); }
}

/* ─── для Кати ─── */

function checkPin_(pin) {
  const p = prop_('ADMIN_PIN');
  if (!p) throw new Error('В свойствах скрипта не задан ADMIN_PIN');
  if (String(pin) !== p) throw new Error('Неверный пин');
}

function apiAdminStatus(pin) {
  checkPin_(pin);
  const wk = weekInfo_();
  const ord = rows_('orders');
  const weeks = [...new Set(ord.map(r => wkKey_(r[0])))].sort().reverse();
  const sent = {};
  ord.filter(r => wkKey_(r[0]) === wk.key).forEach(r => { sent[r[2]] = sent[r[2]] || { at: fmt_(new Date(r[1])), n: 0 }; sent[r[2]].n++; });
  const binds = bindMap_();
  const prices = rows_('prices');
  const unb = {}; prices.forEach(r => { if (!binds[r[0] + '|' + r[1]]) unb[r[0]] = (unb[r[0]] || 0) + 1; });
  const loads = {}; rows_('loads').forEach(r => { loads[r[2]] = fmt_(new Date(r[0])); });
  return {
    week: wk, weeks, points: points_().map(p => ({ p, at: sent[p] ? sent[p].at : '', n: sent[p] ? sent[p].n : 0 })),
    store: prop_('STORE_NAME'), msSync: prop_('MS_SYNC'), tokenSet: !!prop_('MS_TOKEN'),
    suppliers: Object.keys(SUPPLIERS).map(id => ({ id, name: SUPPLIERS[id].name, loaded: loads[id] || '', unbound: unb[id] || 0 })),
    inFolder: folder_('IN').getUrl(), ssUrl: getSS_().getUrl(), outFolder: folder_('OUT').getUrl()
  };
}

function apiAdminStores(pin) { checkPin_(pin); return msGet_('entity/store?limit=100').rows.map(s => s.name); }
function apiAdminSetStore(pin, name) { checkPin_(pin); setProp_('STORE_NAME', name); return apiAdminSync(pin); }

function apiAdminSync(pin) {
  checkPin_(pin);
  const n = syncMS_();
  const b = autoBind_();
  buildCatalog_();
  return 'Номенклатура из МойСклада: ' + n + ' позиций. Привязано автоматически: ' + b + '.';
}

function apiAdminLoadPrices(pin) {
  checkPin_(pin);
  const res = loadPrices_();
  const b = autoBind_();
  buildCatalog_();
  return res.concat(['Привязано автоматически: ' + b]).join('\n');
}

/** Непривязанные позиции поставщика + номенклатура для подсказок. */
function apiAdminUnbound(pin, sup) {
  checkPin_(pin);
  const binds = bindMap_();
  const wanted = {};   // что уже заказывали — показываем первым
  rows_('orders').forEach(r => { wanted[String(r[4])] = 1; });
  const list = rows_('prices').filter(r => r[0] === sup && !binds[r[0] + '|' + r[1]])
    .map(r => ({ key: String(r[1]), name: String(r[2]), group: String(r[3]), price: r[4], hot: wanted['o:' + r[0] + ':' + r[1]] ? 1 : 0 }));
  list.sort((a, b) => b.hot - a.hot);
  const nom = rows_('nom').map(r => [String(r[0]), String(r[1]), String(r[4])]);
  return { list, nom };
}

/** items: [{ key, msId }] — msId = '-' если товара нет в номенклатуре. */
function apiAdminBind(pin, sup, items) {
  checkPin_(pin);
  const nomName = {}; rows_('nom').forEach(r => nomName[String(r[0])] = r[1]);
  const offName = {}; rows_('prices').forEach(r => { if (r[0] === sup) offName[String(r[1])] = r[2]; });
  const sh = sheet_('binds'), now = new Date();
  const exist = {}; rows_('binds').forEach((r, i) => exist[r[0] + '|' + r[1]] = i + 2);
  const add = [];
  items.forEach(it => {
    const row = [sup, it.key, offName[it.key] || '', it.msId, it.msId === '-' ? '' : (nomName[it.msId] || ''), 'вручную', now];
    const at = exist[sup + '|' + it.key];
    if (at) sh.getRange(at, 1, 1, row.length).setValues([row]); else add.push(row);
  });
  if (add.length) sh.getRange(sh.getLastRow() + 1, 1, add.length, add[0].length).setValues(add);
  buildCatalog_();
  return 'Сохранено: ' + items.length;
}

function apiAdminOrders(pin, wk) {
  checkPin_(pin);
  return rows_('orders').filter(r => wkKey_(r[0]) === wk).map(r => [r[2], r[3], r[5], r[6], r[7]]);
}

function apiAdminAllocate(pin, wk) {
  checkPin_(pin);
  let note = '';
  try { syncMS_(); autoBind_(); } catch (e) { note = '⚠ Остатки МойСклада не обновились: ' + e.message + ' — взяты последние загруженные.\n'; }
  return note + allocateWeek_(wk);
}

/* ════════════════════════ МОЙСКЛАД ════════════════════════ */

function msGet_(path) {
  const token = prop_('MS_TOKEN');
  if (!token) throw new Error('Не задан MS_TOKEN в свойствах скрипта');
  const res = UrlFetchApp.fetch(MS_API + path, {
    headers: { Authorization: 'Bearer ' + token, 'Accept-Encoding': 'gzip', Accept: 'application/json;charset=utf-8' },
    muteHttpExceptions: true
  });
  const code = res.getResponseCode();
  const body = JSON.parse(res.getContentText() || '{}');
  if (code >= 400) throw new Error('МойСклад ' + code + ': ' + ((body.errors && body.errors[0] && body.errors[0].error) || ''));
  return body;
}

function store_() {
  const stores = msGet_('entity/store?limit=100').rows;
  const want = prop_('STORE_NAME');
  let s = want ? stores.find(x => x.name === want) : null;
  if (!s && !want) s = stores.find(x => /склад/i.test(x.name)) || stores[0];
  if (!s) throw new Error('Склад «' + want + '» не найден в МойСкладе');
  if (!want) setProp_('STORE_NAME', s.name);
  return s;
}

function syncMS_() {
  const st = store_();
  const filter = encodeURIComponent('stockStore=' + st.meta.href);
  const out = [];
  for (let off = 0; off < 20000; off += 1000) {
    const page = msGet_('entity/assortment?limit=1000&offset=' + off + '&filter=' + filter);
    (page.rows || []).forEach(r => {
      if (r.archived || (r.meta && r.meta.type === 'service')) return;
      const path = String(r.pathName || '').split('/').slice(0, 2).join(' / ');
      out.push([r.id, r.name, r.code || '', r.article || '', path, Math.max(0, Math.floor(Number(r.stock) || 0))]);
    });
    if (!page.rows || page.rows.length < 1000) break;
  }
  if (!out.length) throw new Error('МойСклад вернул пустую номенклатуру');
  writeAll_('nom', out);
  setProp_('MS_SYNC', fmt_(new Date()));
  log_('МойСклад', out.length + ' позиций, склад «' + st.name + '»');
  return out.length;
}

/* ════════════════════════ ПРАЙСЫ ════════════════════════ */

function loadPrices_() {
  const inF = folder_('IN'), done = folder_('DONE');
  const files = [];
  const it = inF.getFiles(); while (it.hasNext()) files.push(it.next());
  if (!files.length) return ['В папке «' + FOLDERS.IN + '» нет файлов'];
  files.sort((a, b) => a.getLastUpdated() - b.getLastUpdated());

  const msgs = [];
  files.forEach(f => {
    try {
      const ssId = toSheet_(f, done);
      const ss = SpreadsheetApp.openById(ssId);
      const sheets = {};
      ss.getSheets().forEach(s => { sheets[s.getName()] = s.getLastRow() ? s.getDataRange().getValues() : []; });
      const sup = detectSupplier(f.getName(), sheets);
      if (!sup) { msgs.push('❓ ' + f.getName() + ' — не понял, чей прайс (файл оставлен в папке)'); DriveApp.getFileById(ssId).setTrashed(true); return; }
      const offers = parsePrice(sup, sheets);
      if (!offers.length) { msgs.push('⚠ ' + f.getName() + ' — ' + SUPPLIERS[sup].name + ': не нашёл ни одной позиции'); return; }
      DriveApp.getFileById(ssId).setName(SUPPLIERS[sup].name + ' — ' + f.getName());
      replaceOffers_(sup, offers, ssId);
      if (f.getMimeType() !== MimeType.GOOGLE_SHEETS) f.moveTo(done);
      const binds = bindMap_();
      const unb = offers.filter(o => !binds[sup + '|' + o.key]).length;
      sheet_('loads').appendRow([new Date(), f.getName(), sup, offers.length, unb]);
      msgs.push('✅ ' + SUPPLIERS[sup].name + ': ' + offers.length + ' позиций (' + f.getName() + ')');
    } catch (e) {
      msgs.push('❌ ' + f.getName() + ': ' + e.message);
    }
  });
  log_('Прайсы', msgs.join(' | '));
  return msgs;
}

/** xlsx/xls → Google-таблица в папке «обработанные». Возвращает id таблицы. */
function toSheet_(file, folder) {
  if (file.getMimeType() === MimeType.GOOGLE_SHEETS) { file.moveTo(folder); return file.getId(); }
  const blob = file.getBlob();
  if (typeof Drive === 'undefined') throw new Error('Включите сервис Drive API (Редактор → Сервисы → Drive API)');
  let res;
  if (Drive.Files.create) res = Drive.Files.create({ name: file.getName(), mimeType: MimeType.GOOGLE_SHEETS, parents: [folder.getId()] }, blob);
  else res = Drive.Files.insert({ title: file.getName(), mimeType: MimeType.GOOGLE_SHEETS, parents: [{ id: folder.getId() }] }, blob, { convert: true });
  return res.id;
}

function replaceOffers_(sup, offers, ssId) {
  const keep = rows_('prices').filter(r => r[0] !== sup);
  const now = new Date();
  const add = offers.map(o => [o.sup, o.key, o.name, o.group, o.price, o.stock, o.sheet, o.row, o.orderCol, ssId, now]);
  const sh = sheet_('prices');
  if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, HEAD.prices.length).clearContent();
  const all = keep.concat(add);
  if (all.length) {
    sh.getRange(2, 2, all.length, 1).setNumberFormat('@');
    sh.getRange(2, 1, all.length, HEAD.prices.length).setValues(all);
  }
}

/* ════════════════════════ ПРИВЯЗКИ И КАТАЛОГ ════════════════════════ */

function bindMap_() { const m = {}; rows_('binds').forEach(r => { if (r[3] !== '') m[r[0] + '|' + r[1]] = String(r[3]); }); return m; }

/** Точное совпадение названия (без регистра/знаков) → привязываем сами. */
function autoBind_() {
  const byName = {};
  rows_('nom').forEach(r => { const k = norm_(r[1]); byName[k] = byName[k] === undefined ? String(r[0]) : null; });
  const binds = bindMap_(), add = [], now = new Date();
  rows_('prices').forEach(r => {
    const k = r[0] + '|' + r[1];
    if (binds[k]) return;
    const id = byName[norm_(r[2])];
    if (id) { add.push([r[0], String(r[1]), r[2], id, r[2], 'авто', now]); binds[k] = id; }
  });
  if (add.length) { const sh = sheet_('binds'); sh.getRange(sh.getLastRow() + 1, 1, add.length, add[0].length).setValues(add); }
  return add.length;
}

/** Собирает товары: наши (МойСклад) + позиции поставщиков, привязанные к ним, + непривязанные отдельно. */
function items_() {
  const items = {};
  rows_('nom').forEach(r => { items['m:' + r[0]] = { name: String(r[1]), group: String(r[4]), stock: Number(r[5]) || 0, offers: [], tag: '' }; });
  const binds = bindMap_();
  rows_('prices').forEach(r => {
    const o = { sup: r[0], key: String(r[1]), name: String(r[2]), group: String(r[3]), price: Number(r[4]),
                stock: r[5] === '' ? '' : Number(r[5]), sheet: r[6], row: Number(r[7]), orderCol: Number(r[8]), file: r[9] };
    const b = binds[o.sup + '|' + o.key];
    if (b && b !== '-' && items['m:' + b]) items['m:' + b].offers.push(o);
    else items['o:' + o.sup + ':' + o.key] = { name: o.name, group: o.group, stock: 0, offers: [o], tag: SUPPLIERS[o.sup] ? SUPPLIERS[o.sup].name : o.sup };
  });
  return items;
}

function buildCatalog_() {
  const items = items_();
  const list = [];
  Object.keys(items).forEach(id => {
    const it = items[id];
    const avail = it.offers.some(o => o.stock === '' || o.stock > 0);
    if (it.stock > 0 || avail) list.push([id, it.name, it.group || 'Без группы', it.stock, it.tag]);
  });
  list.sort((a, b) => (b[3] > 0) - (a[3] > 0) || String(a[1]).localeCompare(String(b[1]), 'ru'));
  const v = String(Date.now());
  const json = JSON.stringify({ v, items: list });
  const id = prop_('CAT_FILE');
  let f = null;
  if (id) { try { f = DriveApp.getFileById(id); f.setContent(json); } catch (e) { f = null; } }
  if (!f) { f = folder_('DATA').createFile('catalog.json', json, MimeType.PLAIN_TEXT); setProp_('CAT_FILE', f.getId()); }
  setProp_('CAT_VER', v);
  return list.length;
}

/* ════════════════════════ РАСПРЕДЕЛЕНИЕ ════════════════════════ */

function allocateWeek_(wk) {
  const reqs = rows_('orders').filter(r => wkKey_(r[0]) === wk && String(r[4]) !== '-')
    .map(r => ({ point: r[2], item: String(r[4]), qty: Number(r[6]), ts: new Date(r[1]).toISOString(), name: r[5] }));
  if (!reqs.length) return 'На среду ' + wk + ' заявок нет';
  const items = items_();
  reqs.forEach(r => { if (!items[r.item]) items[r.item] = { name: r.name + ' (товара нет в каталоге)', group: '', stock: 0, offers: [] }; });
  const rules = parseRules(rows_('rules'));
  const lines = allocate(reqs, items, rules);

  const d = new Date(wk + 'T12:00:00');
  const title = 'Заявки на ' + fmt_(d, 'dd.MM.yyyy') + ' — распределение ' + fmt_(new Date(), 'dd.MM HH:mm');
  const ss = SpreadsheetApp.create(title);
  ss.setSpreadsheetTimeZone(TZ);
  DriveApp.getFileById(ss.getId()).moveTo(folder_('OUT'));
  const supName = s => s === 'SKLAD' ? 'Склад' : (SUPPLIERS[s] ? SUPPLIERS[s].name : 'НЕТ ПОСТАВЩИКА');

  // 1. Сборка со склада — по точкам
  const sk = lines.filter(l => l.src === 'SKLAD').sort((a, b) => a.point.localeCompare(b.point, 'ru') || a.name.localeCompare(b.name, 'ru'));
  writeOut_(ss, 'Склад — сборка', ['Точка', 'Товар', 'Кол-во', 'Примечание'], sk.map(l => [l.point, l.name, l.qty, l.note]), [130, 520, 80, 220], 0);

  // 2. Заказы поставщикам — сводно по товару
  const bySup = {};
  lines.filter(l => l.src && l.src !== 'SKLAD').forEach(l => {
    const k = l.src + '|' + l.offer.key;
    const g = bySup[k] = bySup[k] || { sup: l.src, offer: l.offer, qty: 0, pts: [] };
    g.qty += l.qty; g.pts.push(l.point + ' ' + l.qty);
  });
  const sumRows = Object.values(bySup).sort((a, b) => supName(a.sup).localeCompare(supName(b.sup), 'ru') || a.offer.name.localeCompare(b.offer.name, 'ru'));
  writeOut_(ss, 'Заказы поставщикам', ['Поставщик', 'Товар (как у поставщика)', 'Кол-во', 'Цена', 'Сумма', 'По точкам'],
    sumRows.map(g => [supName(g.sup), g.offer.name, g.qty, g.offer.price, g.qty * g.offer.price, g.pts.join(', ')]), [130, 480, 70, 80, 100, 320], 0);

  // 3. Разнос — что от поставщиков ехать на какую точку (после приёмки на складе)
  const rz = lines.filter(l => l.src && l.src !== 'SKLAD').sort((a, b) => a.point.localeCompare(b.point, 'ru') || supName(a.src).localeCompare(supName(b.src), 'ru'));
  writeOut_(ss, 'Разнос поставок по точкам', ['Точка', 'Поставщик', 'Товар', 'Кол-во'], rz.map(l => [l.point, supName(l.src), l.name, l.qty]), [130, 130, 520, 80], 0);

  // 4. Проверить
  const chk = lines.filter(l => !l.src || l.note).map(l => [l.point, l.name, l.qty, supName(l.src), l.note || 'нет ни у одного поставщика']);
  writeOut_(ss, 'Проверить', ['Точка', 'Товар', 'Кол-во', 'Куда ушло', 'Что не так'], chk, [130, 480, 70, 140, 360], 0);

  // 5. Файлы заказов в формате поставщика
  const files = {};
  Object.values(bySup).forEach(g => { (files[g.sup] = files[g.sup] || []).push(g); });
  const sumBySup = [];
  Object.keys(SUPPLIERS).forEach(sup => {
    const gs = files[sup]; if (!gs) return;
    const total = gs.reduce((s, g) => s + g.qty * g.offer.price, 0);
    let link = '';
    try { link = supplierFile_(sup, gs, d); } catch (e) { link = 'не удалось: ' + e.message; }
    const min = SUPPLIERS[sup].min;
    sumBySup.push([SUPPLIERS[sup].name, gs.length, total, min || '—', min && total < min ? '⚠ меньше минималки на ' + (min - total) : '✓', link]);
  });
  const skQty = sk.reduce((s, l) => s + l.qty, 0);
  const sv = [['Склад', sk.length, '', '', skQty + ' шт к сборке', '']].concat(sumBySup);
  const svSh = writeOut_(ss, 'Сводка', ['Откуда', 'Строк', 'Сумма, ₽', 'Минималка', 'Статус', 'Файл заказа (Файл → Скачать → .xlsx)'], sv, [140, 70, 110, 100, 230, 420], 0);
  svSh.getRange(sv.length + 3, 1).setValue('Точек с заявкой: ' + [...new Set(reqs.map(r => r.point))].length + ' из ' + points_().length +
    '. Строк к проверке: ' + chk.length + '.').setFontWeight('bold');
  ss.setActiveSheet(svSh); ss.moveActiveSheet(1);
  const def = ss.getSheetByName('Лист1') || ss.getSheetByName('Sheet1'); if (def) ss.deleteSheet(def);

  log_('Распределение', wk + ': ' + lines.length + ' строк → ' + ss.getUrl());
  return 'Готово: ' + ss.getUrl() + '\nСо склада: ' + sk.length + ' строк. Поставщикам: ' +
    sumBySup.map(r => r[0] + ' ' + Math.round(r[2]) + ' ₽').join(', ') + (chk.length ? '\nПроверить: ' + chk.length + ' строк (лист «Проверить»)' : '');
}

function writeOut_(ss, name, head, data, widths, sortCol) {
  const sh = ss.insertSheet(name);
  sh.getRange(1, 1, 1, head.length).setValues([head]);
  styleHead_(sh, head.length);
  if (data.length) {
    sh.getRange(2, 1, data.length, head.length).setValues(data).setVerticalAlignment('middle');
    // полосы по первой колонке (точка/поставщик) — чтобы глазами разделять блоки
    let shade = false, prev = null;
    const bg = data.map(r => { if (r[0] !== prev) { shade = !shade; prev = r[0]; } return new Array(head.length).fill(shade ? '#FFFFFF' : '#FFF1E8'); });
    sh.getRange(2, 1, data.length, head.length).setBackgrounds(bg);
    head.forEach((h, i) => { if (/Сумма|Цена/.test(h)) sh.getRange(2, i + 1, data.length, 1).setNumberFormat('#,##0'); });
  } else sh.getRange(2, 1).setValue('— пусто —').setFontColor('#888888');
  widths.forEach((w, i) => sh.setColumnWidth(i + 1, w));
  sh.getRange(1, 1, Math.max(2, data.length + 1), head.length).setBorder(true, true, true, true, true, true, '#E0E0E0', SpreadsheetApp.BorderStyle.SOLID);
  return sh;
}

/** Копия прайса поставщика с вписанными количествами. */
function supplierFile_(sup, groups, d) {
  const byFile = {};
  groups.forEach(g => { (byFile[g.offer.file] = byFile[g.offer.file] || []).push(g); });
  const links = [];
  Object.keys(byFile).forEach(fid => {
    const copy = DriveApp.getFileById(fid).makeCopy('Заказ ' + SUPPLIERS[sup].name + ' на ' + fmt_(d, 'dd.MM'), folder_('OUT'));
    const ss = SpreadsheetApp.openById(copy.getId());
    byFile[fid].forEach(g => {
      const sh = ss.getSheetByName(g.offer.sheet); if (!sh) return;
      let col = g.offer.orderCol;
      if (col < 0) {   // своей колонки заказа нет — добавляем «ЗАКАЗ» справа
        col = Math.max(sh.getLastColumn(), 14);
        if (sh.getRange(1, col + 1).getValue() !== 'ЗАКАЗ') sh.getRange(1, col + 1).setValue('ЗАКАЗ').setFontWeight('bold').setBackground('#FFE0CC');
      }
      sh.getRange(g.offer.row + 1, col + 1).setValue(g.qty).setBackground('#FFE0CC').setFontWeight('bold');
    });
    SpreadsheetApp.flush();
    links.push('https://docs.google.com/spreadsheets/d/' + copy.getId() + '/export?format=xlsx');
  });
  return links.join('\n');
}
