/**
 * Параплан — ЗАЯВКИ. Чистая логика (без обращений к Google): разбор прайсов,
 * привязка к номенклатуре, выбор поставщика и распределение склад → поставщики.
 * Этот файл можно править, не трогая остальной код.
 */

/* ═══════════════ ПОСТАВЩИКИ ═══════════════ */

// id → как показываем. Минималка — только для предупреждения (заказ общий на все точки).
const SUPPLIERS = {
  VIP: { name: 'Вип Вейп',     min: 11000 },
  DYM: { name: 'Дымок',        min: 10000 },
  VR:  { name: 'Вейп Решения', min: 15000 },
  PU1: { name: 'ПУ 1',         min: 10000 },   // Price PU NEW — табаки, чаши, колбы, шахты
  PU2: { name: 'ПУ 2',         min: 10000 },   // Price (3) — Duall, Lost Mary
  STD: { name: 'СТД Эра',      min: 0 }        // Banger, Black Burn, Overdose, угли
};

function supplierIdByName_(name) {
  const n = norm_(name);
  for (const id in SUPPLIERS) if (norm_(SUPPLIERS[id].name) === n || norm_(id) === n) return id;
  return '';
}

/* ═══════════════ РАСПОЗНАВАНИЕ ФАЙЛА ═══════════════ */

/**
 * sheets — { 'Имя листа': [[...строка...], ...] } (как getValues()).
 * Возвращает id поставщика или ''.
 */
function detectSupplier(fileName, sheets) {
  const fn = String(fileName || '').toLowerCase();
  let head = '';
  for (const sn in sheets) head += ' ' + sheets[sn].slice(0, 8).map(r => r.join(' ')).join(' ');
  head = head.toLowerCase();

  if (/uuid/.test(head) && /опт 1/.test(head)) return 'VIP';
  if (/uuid/.test(head) && /штучно/.test(head)) return 'DYM';
  if (/тдк/.test(head) || (/цена/.test(head) && /остаток/.test(head) && !/uuid/.test(head))) return 'STD';
  if (/номенклатура/.test(head) && /оптовая цена 1/.test(head)) return 'PU1';
  if (/номенклатура/.test(head) && /оптовая цена/.test(head)) return 'PU2';
  if (/(^|\s)код(\s|$)/.test(head) && /наименование/.test(head) && /цена/.test(head)) return 'VR';

  // запасной вариант — по названию файла
  if (/vip/.test(fn)) return 'VIP';
  if (/стд|эра/.test(fn)) return 'STD';
  if (/железо|расходник/.test(fn)) return 'VR';
  if (/pu new|pu_new/.test(fn)) return 'PU1';
  if (/price.?\(?3/.test(fn)) return 'PU2';
  if (/прайс-лист от/.test(fn)) return 'DYM';
  return '';
}

/* ═══════════════ РАЗБОР ПРАЙСОВ ═══════════════ */
// Каждая позиция прайса (offer):
// { sup, key, name, group, price, stock, sheet, row, orderCol }
// row и orderCol — 0-based, чтобы потом вписать количество в копию файла поставщика.
// orderCol = -1 → колонки заказа нет, допишем свою справа.

function num_(v) {
  if (typeof v === 'number') return v;
  const s = String(v == null ? '' : v).replace(/\s/g, '').replace(',', '.');
  if (s === '' || isNaN(Number(s))) return NaN;
  return Number(s);
}
function str_(v) { return String(v == null ? '' : v).trim(); }

function parsePrice(sup, sheets) {
  const out = [];
  for (const sn in sheets) {
    const rows = sheets[sn];
    if (!rows || !rows.length) continue;
    if (sup === 'VIP' || sup === 'DYM') parseUuid_(sup, sn, rows, out);
    else if (sup === 'VR') parseVR_(sn, rows, out);
    else if (sup === 'PU1' || sup === 'PU2') parsePU_(sup, sn, rows, out);
    else if (sup === 'STD') parseSTD_(sn, rows, out);
  }
  // убираем повторы ключа (оставляем первое вхождение)
  const seen = {};
  return out.filter(o => (seen[o.key] ? false : (seen[o.key] = true)));
}

// Вип Вейп / Дымок: UUID | Наименование | КОЛИЧЕСТВО | цена …
function parseUuid_(sup, sn, rows, out) {
  let h = rows.findIndex(r => str_(r[0]).toUpperCase() === 'UUID');
  if (h < 0) return;
  let group = '';
  for (let i = h + 1; i < rows.length; i++) {
    const r = rows[i], id = str_(r[0]), name = str_(r[1]);
    if (!id && name) { group = name; continue; }
    const price = num_(r[3]);
    if (!id || !name || !(price > 0)) continue;
    out.push({ sup, key: id, name, group: cleanGroup_(group), price, stock: '', sheet: sn, row: i, orderCol: 2 });
  }
}

// Вейп Решения: Код | Наименование | Цена | Количество | Сумма
function parseVR_(sn, rows, out) {
  let h = rows.findIndex(r => str_(r[0]).toLowerCase() === 'код');
  if (h < 0) return;
  let group = '';
  for (let i = h + 1; i < rows.length; i++) {
    const r = rows[i], code = str_(r[0]), name = str_(r[1]);
    if (code && !name) { group = code; continue; }
    const price = num_(r[2]);
    if (!name || !(price > 0)) continue;
    out.push({ sup: 'VR', key: code || name, name, group: cleanGroup_(group), price, stock: '', sheet: sn, row: i, orderCol: 3 });
  }
}

// ПУ: Номенклатура | Характеристика | Оптовая цена (1) | (Оптовая цена 2) | ВАШ ЗАКАЗ
// На листах без шапки (Лист1 у ПУ) — Название | Цена.
function parsePU_(sup, sn, rows, out) {
  const h = rows.findIndex(r => str_(r[0]).toLowerCase() === 'номенклатура');
  if (h < 0) {
    for (let i = 0; i < rows.length; i++) {
      const name = str_(rows[i][0]), price = num_(rows[i][1]);
      if (name && price > 0) out.push({ sup, key: sn + '|' + name, name, group: sn, price, stock: '', sheet: sn, row: i, orderCol: -1 });
    }
    return;
  }
  const head = rows[h].map(x => str_(x).toLowerCase());
  let orderCol = head.indexOf('ваш заказ');
  if (orderCol < 0) orderCol = -1;
  for (let i = h + 1; i < rows.length; i++) {
    const r = rows[i], nom = str_(r[0]), ch = str_(r[1]);
    const price = num_(r[2]);
    if (!nom || !(price > 0)) continue;
    out.push({
      sup, key: nom + '|' + ch, name: ch ? nom + ' — ' + ch : nom,
      group: /^price$/i.test(sn.trim()) ? nom.split(' ')[0] : sn.trim(), price, stock: '', sheet: sn, row: i, orderCol
    });
  }
}

// СТД Эра (ТДК): Номенклатура в A, Цена и Остаток справа (ищем по шапке)
function parseSTD_(sn, rows, out) {
  let pc = -1, sc = -1, h = -1;
  for (let i = 0; i < Math.min(rows.length, 15) && pc < 0; i++) {
    const r = rows[i].map(x => str_(x).toLowerCase());
    if (r.indexOf('цена') >= 0) { pc = r.indexOf('цена'); sc = r.indexOf('остаток'); h = i; }
  }
  if (pc < 0) return;
  let group = '';
  for (let i = h + 1; i < rows.length; i++) {
    const r = rows[i], name = str_(r[0]);
    if (!name) continue;
    const price = num_(r[pc]);
    if (!(price > 0)) { group = name; continue; }
    const stock = sc >= 0 ? num_(r[sc]) : NaN;
    out.push({ sup: 'STD', key: name, name, group, price, stock: isNaN(stock) ? '' : stock, sheet: sn, row: i, orderCol: -1 });
  }
}

function cleanGroup_(g) {
  // «3. Жидкости/Black Jack/Black Jack 2» → «Жидкости / Black Jack»
  const parts = String(g || '').split('/').map(s => s.replace(/^\s*\d+\.\s*/, '').trim()).filter(Boolean);
  return parts.slice(0, 2).join(' / ');
}

/* ═══════════════ НОРМАЛИЗАЦИЯ И ПОХОЖЕСТЬ ═══════════════ */

function norm_(s) {
  return String(s == null ? '' : s).toLowerCase().replace(/ё/g, 'е')
    .replace(/(\d)([a-zа-я])/g, '$1 $2').replace(/([a-zа-я])(\d)/g, '$1 $2')
    .replace(/[«»"'`()\[\],.;:!?\/\\|—–_+*#№-]/g, ' ')
    .replace(/\s+/g, ' ').trim();
}
const STOP_ = { 'с': 1, 'и': 1, 'для': 1, 'в': 1, 'на': 1, 'шт': 1, 'ароматом': 1, 'маркированный': 1, 'new': 1 };
function tokens_(s) { return norm_(s).split(' ').filter(t => t && !STOP_[t]); }

/** Похожесть 0..1: доля общих слов, цифры (крепость, объём, затяжки) весят больше. */
function similarity(a, b) {
  const A = tokens_(a), B = tokens_(b);
  if (!A.length || !B.length) return 0;
  const w = t => (/\d/.test(t) ? 2 : 1);
  const setB = {}; B.forEach(t => setB[t] = 1);
  let inter = 0, tot = 0;
  const setA = {};
  A.forEach(t => { if (setA[t]) return; setA[t] = 1; tot += w(t); if (setB[t]) inter += w(t); });
  Object.keys(setB).forEach(t => { if (!setA[t]) tot += w(t); });
  return tot ? inter / tot : 0;
}

/* ═══════════════ ПРАВИЛА ВЫБОРА ПОСТАВЩИКА ═══════════════ */
// rules: [{ words:['vlaga','влага'], order:['VIP','DYM'], exclude:[] }, …] — по порядку листа «Правила».
// Приоритет берётся из первого подходящего правила, исключения — из всех подходящих.

// Стартовые правила — из «Стажировочной тетради». Дальше Катя правит их на листе «Правила».
// Порядок важен: сверху вниз, первое подходящее правило задаёт приоритет.
const DEFAULT_RULES = [
  ['Ключевые слова (через запятую)', 'Сначала у (по порядку)', 'Не брать у', 'Пояснение'],
  ['картридж, испарител, pod систем, под систем, акб, аккумулятор, устройство, набор geekvape, набор vaporesso, набор voopoo, железо',
    'Вейп Решения', 'ПУ 1, ПУ 2', 'Железо, поды, картриджи, испарители — только Вейп Решения; у ПУ не берём'],
  ['монстрвейпор, monstervapor, скала, skala', '', 'Вип Вейп', 'У Вип Вейп не заказываем'],
  ['vlaga, влага', 'Вип Вейп, Дымок', '', 'Vlaga — сначала Вип Вейп, если нет — Дымок'],
  ['lost mary', 'Дымок, ПУ 2', '', 'Lost Mary — Дымок, если нет — ПУ (2-й прайс)'],
  ['inflave', 'Дымок, Вип Вейп', '', ''],
  ['duall', 'ПУ 2, Вип Вейп', '', 'Duall — ПУ (2-й прайс)'],
  ['black jack, bryzgi, brzg, chrome, narcoz, бустер', 'Вип Вейп', '', ''],
  ['banger, black burn, burn, overdose, углище', 'СТД Эра, ПУ 1', '', 'Табаки Burn Tobacco — СТД Эра'],
  ['табак для кальяна, кальян, чаша, колба, шахта, жевательный', 'ПУ 1', '', 'Кальянное — ПУ (1-й прайс)']
];

function parseRules(rows) {
  const ids = s => String(s || '').split(',').map(x => supplierIdByName_(x)).filter(Boolean);
  return rows.filter(r => str_(r[0])).map(r => ({
    words: String(r[0]).split(',').map(w => norm_(w)).filter(Boolean),
    order: ids(r[1]),
    exclude: ids(r[2])
  }));
}

function matchRules_(text, rules) {
  const t = ' ' + norm_(text) + ' ';
  let order = null; const exclude = {};
  rules.forEach(rl => {
    if (!rl.words.some(w => t.indexOf(w) >= 0)) return;
    if (!order && rl.order.length) order = rl.order;
    rl.exclude.forEach(x => exclude[x] = 1);
  });
  return { order: order || [], exclude };
}

/**
 * offers — все позиции поставщиков по этому товару; text — название+группа товара.
 * Возвращает { offer, note } — какому поставщику заказываем.
 */
function chooseSupplier(text, offers, rules) {
  if (!offers || !offers.length) return { offer: null, note: 'нет ни у одного поставщика' };
  const m = matchRules_(text, rules);
  if (offers.length === 1 && !m.exclude[offers[0].sup]) return { offer: offers[0], note: '' };
  const allowed = offers.filter(o => !m.exclude[o.sup] && !(o.stock !== '' && o.stock <= 0));
  for (const id of m.order) {
    const o = allowed.filter(x => x.sup === id).sort((a, b) => a.price - b.price)[0];
    if (o) return { offer: o, note: '' };
  }
  if (allowed.length) {
    const o = allowed.slice().sort((a, b) => a.price - b.price)[0];
    return { offer: o, note: m.order.length ? 'нет у ' + m.order.map(x => SUPPLIERS[x].name).join(', ') + ' — взяли где дешевле' : '' };
  }
  const o = offers.slice().sort((a, b) => a.price - b.price)[0];
  return { offer: o, note: 'по правилам у ' + SUPPLIERS[o.sup].name + ' не берём — согласовать' };
}

/* ═══════════════ РАСПРЕДЕЛЕНИЕ ═══════════════ */

/**
 * requests — [{ point, item, qty, ts }] (item — id товара каталога)
 * items    — { id: { name, group, stock (склад), offers:[...] } }
 * Правила склада (договорились):
 *   1) заявку одной точки по позиции не делим, пока можно закрыть целиком;
 *   2) сначала точке, чью заявку склад закрывает целиком; из таких — кто просит больше (раньше отправил — при равенстве);
 *   3) если целиком никому не хватает — остаток склада одной точке (кто просит больше), ей же дозаказ у поставщика.
 * Остальное — поставщику по правилам.
 * Возвращает строки: { point, item, name, qty, src: 'SKLAD'|supId|'', price, offer, note }
 */
function allocate(requests, items, rules) {
  const byItem = {};
  requests.forEach(r => { if (r.qty > 0) (byItem[r.item] = byItem[r.item] || []).push(Object.assign({}, r)); });
  const lines = [];

  Object.keys(byItem).forEach(id => {
    const it = items[id] || { name: id, group: '', stock: 0, offers: [] };
    let avail = Math.max(0, Math.floor(Number(it.stock) || 0));
    const left = byItem[id].sort((a, b) => String(a.ts).localeCompare(String(b.ts)));
    const rest = [];  // { point, qty, ts }

    while (left.length && avail > 0) {
      const full = left.filter(r => r.qty <= avail);
      let pick;
      if (full.length) {
        pick = full.reduce((b, r) => (r.qty > b.qty ? r : b), full[0]);
        lines.push({ point: pick.point, item: id, name: it.name, qty: pick.qty, src: 'SKLAD', price: '', offer: null, note: '' });
        avail -= pick.qty;
      } else {
        pick = left.reduce((b, r) => (r.qty > b.qty ? r : b), left[0]);
        lines.push({ point: pick.point, item: id, name: it.name, qty: avail, src: 'SKLAD', price: '', offer: null, note: 'частично со склада' });
        rest.push({ point: pick.point, qty: pick.qty - avail, ts: pick.ts });
        avail = 0;
      }
      left.splice(left.indexOf(pick), 1);
    }
    left.forEach(r => rest.push(r));
    if (!rest.length) return;

    const ch = chooseSupplier(it.name + ' ' + (it.group || ''), it.offers, rules);
    rest.forEach(r => lines.push({
      point: r.point, item: id, name: it.name, qty: r.qty,
      src: ch.offer ? ch.offer.sup : '', price: ch.offer ? ch.offer.price : '',
      offer: ch.offer, note: ch.note
    }));
  });
  return lines;
}

/* ═══════════════ НЕДЕЛЯ ЗАЯВОК ═══════════════ */

/** Среда, к которой относится заявка, поданная в момент now (дедлайн — среда DEADLINE_HOUR:00). */
function orderWednesday(now, deadlineHour) {
  const d = new Date(now.getTime());
  const day = d.getDay();               // 0 вс … 3 ср
  let add = (3 - day + 7) % 7;
  if (add === 0 && d.getHours() >= deadlineHour) add = 7;
  d.setDate(d.getDate() + add);
  d.setHours(deadlineHour, 0, 0, 0);
  return d;
}

if (typeof module !== 'undefined') module.exports = { DEFAULT_RULES, SUPPLIERS, detectSupplier, parsePrice, similarity, parseRules, chooseSupplier, allocate, orderWednesday, norm_ };
