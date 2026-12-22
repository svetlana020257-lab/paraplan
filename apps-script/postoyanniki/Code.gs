/**
 * Параплан — Постоянники (отдельный скрипт, остальные не трогает).
 *
 * Читает и пишет заказы постоянников прямо в таблицы точек («Заказы постоянников <точка>»),
 * поэтому продавцы могут работать и в приложении, и в таблице — данные одни и те же.
 * Список таблиц точек берётся с листа «Источники» общей таблицы
 * «Постоянники Параплан — все точки (живая)». Там же лист «Коды» с кодами клиентов.
 *
 * Действия:
 *   GET  ?action=points                     — точки и их листы
 *   GET  ?action=getOrders&shopName=Точка   — все заказы точки (для кассы)
 *   GET  ?action=status&code=1234           — статусы заказов клиента БЕЗ названий товаров (для клиента)
 *   POST {action:'saveOrder', by, order}    — новый заказ или изменение (касса)
 *   POST {action:'wish', code, text}        — пожелание клиента со страницы статуса
 */

const MASTER_ID = '1y_Ew9aU9Hjopc_2yoHnRX6YD6MoLSkQcCN_rlr5CF6U'; // общая таблица постоянников
const TZ = 'Asia/Novosibirsk';
const SRC_SHEET = 'Источники';
const CODES_SHEET = 'Коды';
const CODE_LETTERS = 'АБВГДЕЖКЛМНПРСТ';

// колонки таблицы точки (одинаковые у всех точек), с 0
const C = { item: 0, name: 1, phone: 2, avail: 3, how: 4, where: 5, deliv: 6, call: 7, callDate: 8, took: 9, comment: 10 };
const WIDTH = 11;

const ST = ['Заказать', 'Заказали', 'Пришло', 'Написали', 'Забрал', 'Отказ'];
// что видит клиент вместо названия товара
const CLIENT_ST = { 'Заказать': 'принят', 'Заказали': 'в пути', 'Пришло': 'на точке', 'Написали': 'на точке', 'Забрал': 'выдан', 'Отказ': 'отменён' };

/* ═══════════ веб-приложение ═══════════ */
function doGet(e) {
  const p = (e && e.parameter) || {};
  try {
    if (p.action === 'points') return out_({ ok: true, data: points_() });
    if (p.action === 'getOrders') return out_({ ok: true, data: getOrders_(p.shopName || '') });
    if (p.action === 'status') return out_(status_(p.code || ''));
    return out_({ ok: true, info: 'Параплан — Постоянники' });
  } catch (err) { return out_({ ok: false, error: String(err && err.message || err) }); }
}

function doPost(e) {
  let d = {};
  try { d = JSON.parse(e.postData.contents || '{}'); } catch (err) { return out_({ ok: false, error: 'Плохой запрос' }); }
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return out_({ ok: false, error: 'Таблица занята, попробуйте ещё раз' });
  try {
    if (d.action === 'saveOrder') return out_(saveOrder_(d.order || {}, d.by || ''));
    if (d.action === 'wish') return out_(wish_(d.code || '', d.text || ''));
    return out_({ ok: false, error: 'Неизвестное действие' });
  } catch (err) { return out_({ ok: false, error: String(err && err.message || err) }); }
  finally { lock.releaseLock(); }
}

function out_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

/* ═══════════ источники ═══════════ */
function sources_() {
  const v = SpreadsheetApp.openById(MASTER_ID).getSheetByName(SRC_SHEET).getRange(2, 1, 40, 3).getDisplayValues();
  const res = [];
  v.forEach((r, i) => {
    const point = r[0].trim(), sheet = r[1].trim(), url = r[2].trim();
    if (point && sheet && url) res.push({ idx: i, point: point, sheet: sheet, url: url });
  });
  return res;
}

function points_() {
  const map = {};
  sources_().forEach(s => { (map[s.point] = map[s.point] || []).push({ src: s.idx, sheet: s.sheet }); });
  return Object.keys(map).sort().map(k => ({ point: k, sheets: map[k] }));
}

const ssCache_ = {};
function srcSheet_(s) {
  if (!ssCache_[s.url]) ssCache_[s.url] = SpreadsheetApp.openByUrl(s.url);
  const sh = ssCache_[s.url].getSheetByName(s.sheet);
  if (!sh) throw new Error('В таблице точки ' + s.point + ' нет листа «' + s.sheet + '»');
  return sh;
}

function rows_(s) {
  const sh = srcSheet_(s);
  const last = sh.getLastRow();
  if (last < 2) return [];
  return sh.getRange(2, 1, last - 1, WIDTH).getDisplayValues();
}

/* ═══════════ статусы: таблица ↔ приложение ═══════════ */
function low_(x) { return String(x || '').toLowerCase().trim(); }
function filled_(x) { const t = low_(x); return t !== '' && t !== '-' && t !== '—' && t !== 'нет'; }

function readStatus_(r) {
  const deliv = low_(r[C.deliv]), call = low_(r[C.call]), avail = low_(r[C.avail]), comm = low_(r[C.comment]);
  if (filled_(r[C.took])) return 'Забрал';
  if (deliv.indexOf('не нужно') > -1 || avail.indexOf('не нужно') > -1 || comm.indexOf('больше не нужно') > -1) return 'Отказ';
  if (/написал|позвонил|связал|сообщил/.test(call)) return 'Написали';
  if (/достав|пришл|на точке|приех/.test(deliv) || avail === 'да') return 'Пришло';
  if (deliv.indexOf('заказ') > -1) return 'Заказали';
  return 'Заказать';
}

function readContact_(r) {
  const how = low_(r[C.how]), where = low_(r[C.where]);
  if (where.indexOf('макс') > -1) return 'Макс';
  if (where.indexOf('телег') > -1 || where.indexOf('тг') === 0) return 'Телеграм';
  if (where.indexOf('ватс') > -1 || where.indexOf('whats') > -1) return 'Ватсап';
  if (how.indexOf('звон') > -1) return 'Звонок';
  if (how.indexOf('не связ') > -1) return 'Не связываться';
  return '';
}

function today_() { return Utilities.formatDate(new Date(), TZ, 'dd.MM.yyyy'); }

/* ═══════════ телефоны и коды ═══════════ */
function phoneNorm_(p) {
  let d = String(p || '').replace(/\D/g, '');
  if (d.length === 11 && (d[0] === '8' || d[0] === '7')) d = '7' + d.slice(1);
  else if (d.length === 10) d = '7' + d;
  return d.length === 11 ? d : '';
}

function codesSheet_() {
  const ss = SpreadsheetApp.openById(MASTER_ID);
  let sh = ss.getSheetByName(CODES_SHEET);
  if (!sh) {
    sh = ss.insertSheet(CODES_SHEET);
    sh.getRange(1, 1, 1, 5).setValues([['Код', 'Телефон', 'Точка', 'Имя', 'Выдан']])
      .setFontWeight('bold').setBackground('#E87A1E');
    sh.setFrozenRows(1);
    sh.getRange('B:B').setNumberFormat('@');
  }
  return sh;
}

/** Коды всех известных телефонов: {телефон: код}. Новым телефонам выдаёт код и записывает на лист «Коды». */
function codes_(newOnes) {
  const sh = codesSheet_();
  const v = sh.getLastRow() > 1 ? sh.getRange(2, 1, sh.getLastRow() - 1, 2).getDisplayValues() : [];
  const byPhone = {}, used = {};
  v.forEach(r => { const ph = phoneNorm_(r[1]); if (ph && r[0]) { byPhone[ph] = r[0]; used[r[0].toUpperCase()] = true; } });
  const add = [];
  (newOnes || []).forEach(n => {
    if (!n.phone || byPhone[n.phone]) return;
    let code = n.phone.slice(-4);
    // повтор последних 4 цифр — добавляем 2 буквы
    while (used[code.toUpperCase()]) {
      code = n.phone.slice(-4) + CODE_LETTERS[Math.floor(Math.random() * CODE_LETTERS.length)] +
        CODE_LETTERS[Math.floor(Math.random() * CODE_LETTERS.length)];
    }
    used[code.toUpperCase()] = true; byPhone[n.phone] = code;
    add.push([code, n.phone, n.point, n.name || '', today_()]);
  });
  if (add.length) sh.getRange(sh.getLastRow() + 1, 1, add.length, 5).setValues(add);
  return byPhone;
}

function findCode_(code) {
  const want = String(code || '').toUpperCase().replace(/\s/g, '');
  if (!want) return null;
  const sh = codesSheet_();
  if (sh.getLastRow() < 2) return null;
  const v = sh.getRange(2, 1, sh.getLastRow() - 1, 4).getDisplayValues();
  for (let i = 0; i < v.length; i++) if (v[i][0].toUpperCase() === want) return { code: v[i][0], phone: phoneNorm_(v[i][1]), point: v[i][2], name: v[i][3] };
  return null;
}

/* ═══════════ заказы ═══════════ */
function getOrders_(point) {
  if (!point) throw new Error('Не выбрана точка');
  const res = [], fresh = [];
  sources_().filter(s => s.point === point).forEach(s => {
    rows_(s).forEach((r, i) => {
      if (!String(r[C.item]).trim() && !String(r[C.phone]).trim() && !String(r[C.name]).trim()) return;
      const ph = phoneNorm_(r[C.phone]);
      if (ph) fresh.push({ phone: ph, point: point, name: r[C.name].trim() });
      res.push({
        id: s.idx + ':' + (i + 2), src: s.idx, sheet: s.sheet, row: i + 2,
        shopName: point, item: r[C.item].trim(), name: r[C.name].trim(),
        phone: ph || r[C.phone].trim(), contact: readContact_(r), status: readStatus_(r),
        comment: r[C.comment].trim(), updated: r[C.callDate].trim(), qty: '',
        raw: { deliv: r[C.deliv], call: r[C.call], took: r[C.took], avail: r[C.avail] }
      });
    });
  });
  const codes = codes_(fresh);
  res.forEach(o => { o.code = codes[phoneNorm_(o.phone)] || ''; });
  return res;
}

function saveOrder_(o, by) {
  if (!o.shopName) return { ok: false, error: 'Нет точки' };
  if (!String(o.item || '').trim()) return { ok: false, error: 'Напишите, что заказать' };
  if (o.status && ST.indexOf(o.status) < 0) return { ok: false, error: 'Неизвестный статус' };
  const srcs = sources_().filter(s => s.point === o.shopName);
  if (!srcs.length) return { ok: false, error: 'Для точки ' + o.shopName + ' нет таблицы на листе «Источники»' };

  let s, row;
  if (o.id) {
    const parts = String(o.id).split(':');
    s = srcs.filter(x => String(x.idx) === parts[0])[0];
    if (!s) return { ok: false, error: 'Таблица заказа не найдена, обновите список' };
    row = locateRow_(s, +parts[1], o.origItem, o.origPhone);
    if (!row) return { ok: false, error: 'Строку в таблице точки изменили или удалили. Обновите список.' };
  } else {
    s = (o.src != null && srcs.filter(x => String(x.idx) === String(o.src))[0]) || srcs[0];
    row = firstEmptyRow_(s);
  }

  const sh = srcSheet_(s);
  const cur = sh.getRange(row, 1, 1, WIDTH).getDisplayValues()[0];
  const r = cur.slice();
  const item = String(o.item).trim() + (o.qty && String(o.qty).trim() ? ' — ' + String(o.qty).trim() + ' шт' : '');
  r[C.item] = item;
  r[C.name] = String(o.name || '').trim();
  const ph = phoneNorm_(o.phone);
  r[C.phone] = ph ? ph.replace(/^7/, '8') : String(o.phone || '').trim();
  writeContact_(r, o.contact);
  writeStatus_(r, o.status || 'Заказать', readStatus_(cur));
  r[C.comment] = String(o.comment || '').trim();
  sh.getRange(row, 1, 1, WIDTH).setNumberFormat('@').setValues([r]);

  if (ph) codes_([{ phone: ph, point: o.shopName, name: r[C.name] }]);
  log_(o.shopName, s.sheet, row, o.id ? 'изменён' : 'новый', by);
  return { ok: true, id: s.idx + ':' + row };
}

/** Строка могла сдвинуться, если в таблице точки удалили строки выше: ищем по товару и телефону. */
function locateRow_(s, row, origItem, origPhone) {
  const v = rows_(s);
  const same = (r) => (origItem == null || r[C.item].trim() === String(origItem).trim()) &&
    (origPhone == null || phoneNorm_(r[C.phone]) === phoneNorm_(origPhone) || r[C.phone].trim() === String(origPhone).trim());
  if (v[row - 2] && same(v[row - 2])) return row;
  for (let i = 0; i < v.length; i++) if (same(v[i])) return i + 2;
  return 0;
}

function firstEmptyRow_(s) {
  const v = rows_(s);
  for (let i = 0; i < v.length; i++) if (!v[i][C.item].trim() && !v[i][C.name].trim() && !v[i][C.phone].trim()) return i + 2;
  return v.length + 2;
}

function writeContact_(r, c) {
  if (!c) return;
  if (c === 'Звонок') { r[C.how] = 'звонок'; return; }
  if (c === 'Не связываться') { r[C.how] = 'не связываться'; return; }
  r[C.how] = 'сообщение';
  r[C.where] = { 'Макс': 'макс', 'Телеграм': 'телеграм', 'Ватсап': 'ватсап' }[c] || r[C.where];
}

function writeStatus_(r, st, was) {
  if (st === was) return;                 // статус не меняли — таблицу не трогаем
  const d = today_();
  if (st === 'Заказать') { r[C.deliv] = ''; r[C.took] = ''; }
  if (st === 'Заказали') { r[C.deliv] = 'заказали'; r[C.took] = ''; }
  if (st === 'Пришло') { r[C.deliv] = 'доставили'; r[C.avail] = 'да'; r[C.took] = ''; }
  if (st === 'Написали') { if (!/достав/.test(low_(r[C.deliv]))) r[C.deliv] = 'доставили'; r[C.call] = 'написали'; r[C.callDate] = d; r[C.took] = ''; }
  if (st === 'Забрал') { r[C.took] = 'забрали ' + d; }
  if (st === 'Отказ') { r[C.deliv] = 'не нужно'; r[C.took] = ''; }
}

function log_(point, sheet, row, what, by) {
  const ss = SpreadsheetApp.openById(MASTER_ID);
  let sh = ss.getSheetByName('Журнал');
  if (!sh) { sh = ss.insertSheet('Журнал'); sh.appendRow(['Когда', 'Точка', 'Лист', 'Строка', 'Что', 'Кто']); sh.setFrozenRows(1); }
  sh.appendRow([Utilities.formatDate(new Date(), TZ, 'dd.MM.yyyy HH:mm'), point, sheet, row, what, by]);
}

/* ═══════════ страница клиента ═══════════ */
function status_(code) {
  const c = findCode_(code);
  if (!c) return { ok: false, error: 'Код не найден. Проверьте код на визитке или спросите на точке.' };
  const items = [];
  sources_().filter(s => s.point === c.point).forEach(s => {
    rows_(s).forEach(r => {
      if (phoneNorm_(r[C.phone]) !== c.phone) return;
      const st = readStatus_(r);
      if (st === 'Отказ') return;
      items.push({ status: CLIENT_ST[st], done: st === 'Забрал' });
    });
  });
  // названия товаров клиенту не показываем — только статусы
  // имя клиента тоже не отдаём: код короткий, его можно угадать
  return { ok: true, point: c.point, items: items.filter(i => !i.done), done: items.filter(i => i.done).length };
}

function wish_(code, text) {
  text = String(text || '').trim().slice(0, 300);
  if (!text) return { ok: false, error: 'Напишите пожелание' };
  const c = findCode_(code);
  if (!c) return { ok: false, error: 'Код не найден' };
  const props = PropertiesService.getScriptProperties();
  const key = 'wish_' + c.code + '_' + today_();
  const n = +(props.getProperty(key) || 0);
  if (n >= 5) return { ok: false, error: 'На сегодня пожеланий достаточно, мы всё увидели' };
  props.setProperty(key, String(n + 1));
  const s = sources_().filter(x => x.point === c.point)[0];
  if (!s) return { ok: false, error: 'Точка не найдена' };
  const row = firstEmptyRow_(s);
  const r = new Array(WIDTH).fill('');
  r[C.item] = text; r[C.name] = c.name; r[C.phone] = c.phone.replace(/^7/, '8');
  r[C.comment] = 'пожелание с сайта ' + today_();
  srcSheet_(s).getRange(row, 1, 1, WIDTH).setNumberFormat('@').setValues([r]);
  log_(c.point, s.sheet, row, 'пожелание клиента', 'код ' + c.code);
  return { ok: true };
}

/* ═══════════ запускать вручную ═══════════ */
/** Шаг установки: проверяет, что скрипт может открыть и изменить каждую таблицу точки. Смотри «Журнал выполнения». */
function proverka() {
  sources_().forEach(s => {
    try {
      const sh = srcSheet_(s);
      const prot = sh.getProtections(SpreadsheetApp.ProtectionType.SHEET).length;
      const access = String(DriveApp.getFileById(ssCache_[s.url].getId()).getAccess(Session.getEffectiveUser()));
      const ok = access === 'EDIT' || access === 'OWNER';
      Logger.log((ok ? '✓ ' : '✗ НЕТ ПРАВ НА ЗАПИСЬ — ') + s.point + ' / ' + s.sheet + ' — строк: ' + (sh.getLastRow() - 1) +
        ', доступ: ' + access + (prot ? ', есть защита листа' : ''));
    } catch (err) { Logger.log('✗ ' + s.point + ' / ' + s.sheet + ' — ' + err.message); }
  });
}

/** Выдать коды всем телефонам всех точек разом (можно запускать сколько угодно раз). */
function vydatKody() {
  points_().forEach(p => { try { getOrders_(p.point); } catch (err) { Logger.log(p.point + ': ' + err.message); } });
  Logger.log('Готово, см. лист «Коды»');
}
