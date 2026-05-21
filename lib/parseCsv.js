'use strict';

/**
 * Parser für Swissdec-Lohnkonto-CSV.
 *
 * Erwartetes Format (Semikolon-getrennt):
 *   LA;Bezeichnung;Januar;Februar;...;Dezember;Total
 *   1000;Grundlohn;4607.4475;...;13732.7325
 *
 * Zahlen sind im Punkt-Dezimalformat und teilweise mit sehr vielen
 * Nachkommastellen. Wir runden für die Darstellung auf 2 Stellen,
 * rechnen aber mit dem Originalwert wo nötig.
 */

const MONTHS = [
  'Januar', 'Februar', 'März', 'April', 'Mai', 'Juni',
  'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'
];

function stripBom(s) {
  return s.replace(/^\uFEFF/, '');
}

function parseNumber(raw) {
  if (raw === undefined || raw === null) return null;
  const t = String(raw).trim();
  if (t === '') return null;
  // Schweizer Werte können auch ' als Tausendertrenner enthalten
  const cleaned = t.replace(/'/g, '').replace(/\s/g, '');
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

/**
 * Extrahiert einen Mitarbeiternamen aus dem Dateinamen.
 * Beispiel: "202601-202612-Lohnkonto-Albert_Leuzinger-2026-05-19.csv"
 *  -> "Albert Leuzinger"
 */
function extractEmployeeName(filename) {
  if (!filename) return null;
  let base = filename.replace(/\.[^.]+$/, ''); // Endung entfernen
  // Datumsstempel am Ende entfernen (z.B. -2026-05-19)
  base = base.replace(/-\d{4}-\d{2}-\d{2}$/, '');
  // Bekanntes Schlüsselwort als Anker
  const m = base.match(/Lohnkonto[-_]+(.+)$/i);
  let namePart = m ? m[1] : base;
  // Verbleibende Periodenpräfixe (z.B. 202601-202612-) wegschneiden
  namePart = namePart.replace(/^[-_]*(\d{6}[-_]+\d{6}[-_]*)?/, '');
  namePart = namePart.replace(/[_]+/g, ' ').replace(/-+/g, ' ').trim();
  namePart = namePart.replace(/\s+/g, ' ');
  return namePart || null;
}

/**
 * Extrahiert die Abrechnungsperiode aus dem Dateinamen.
 * Beispiel: "202601-202612-..." -> { from: '01.2026', to: '12.2026', year: 2026 }
 */
function extractPeriod(filename) {
  if (!filename) return null;
  const m = filename.match(/(\d{4})(\d{2})[-_]+(\d{4})(\d{2})/);
  if (!m) return null;
  return {
    from: `${m[2]}.${m[1]}`,
    to: `${m[4]}.${m[3]}`,
    year: Number(m[1])
  };
}

function parseCsv(content, filename) {
  const text = stripBom(String(content)).replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const lines = text.split('\n').filter(l => l.trim() !== '');

  if (lines.length === 0) {
    throw new Error('Die CSV-Datei ist leer.');
  }

  const header = lines[0].split(';').map(h => h.trim());
  // Spaltenindizes der Monate ermitteln (sprachunabhängig anhand Header)
  const monthCols = MONTHS.map(name => header.findIndex(
    h => h.toLowerCase() === name.toLowerCase()
  ));
  const totalCol = header.findIndex(h => h.toLowerCase() === 'total');

  const rows = [];
  for (let i = 1; i < lines.length; i++) {
    const cells = lines[i].split(';');
    const la = (cells[0] || '').trim();
    const bezeichnung = (cells[1] || '').trim();
    if (la === '' && bezeichnung === '') continue;

    const months = monthCols.map(idx => (idx >= 0 ? parseNumber(cells[idx]) : null));
    const total = totalCol >= 0 ? parseNumber(cells[totalCol]) : null;

    rows.push({ la, bezeichnung, months, total });
  }

  // Welche Monate haben überhaupt Werte? -> nur diese im PDF zeigen
  const activeMonths = [];
  for (let m = 0; m < 12; m++) {
    const hasValue = rows.some(r => r.months[m] !== null && r.months[m] !== 0)
      || rows.some(r => r.months[m] !== null);
    if (hasValue) activeMonths.push(m);
  }

  return {
    employeeName: extractEmployeeName(filename),
    period: extractPeriod(filename),
    months: MONTHS,
    activeMonths,
    rows
  };
}

module.exports = { parseCsv, extractEmployeeName, extractPeriod, MONTHS };
