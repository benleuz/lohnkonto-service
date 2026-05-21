'use strict';

const PDFDocument = require('pdfkit');

/**
 * Erzeugt ein Lohnkontoblatt als PDF, angelehnt an das Swissdec-Layout.
 *
 * Wichtige Designentscheidungen gegen PDFKit-Auto-Pagination:
 *  - KEIN bufferPages / switchToPage (führte zu Geisterseiten, weil
 *    doc.text() nach switchToPage an veralteter doc.y-Position
 *    Seitenumbrüche triggerte).
 *  - Footer wird direkt beim Aufbau jeder Seite gezeichnet.
 *  - Seitenanzahl wird vorab berechnet, damit "Seite x / n" stimmt.
 *  - Jeder Textaufruf nutzt lineBreak:false + feste height.
 */
function generatePdf(data, opts = {}) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      layout: 'landscape',
      margin: 32,
      autoFirstPage: true,
      info: {
        Title: `Lohnkonto ${opts.employeeName || ''}`.trim(),
        Author: 'Lohnkonto Service',
        Subject: 'Lohnkontoblatt'
      }
    });

    const chunks = [];
    doc.on('data', c => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const pageW = doc.page.width;
    const pageH = doc.page.height;
    const ml = doc.page.margins.left;
    const mr = doc.page.margins.right;
    const contentW = pageW - ml - mr;

    const C = {
      ink: '#1a1a1a', sub: '#5a5a5a', line: '#9aa0a6',
      hairline: '#d4d7db', headBg: '#e8eaed', groupBg: '#eef1f4',
      accent: '#0b3d63', zebra: '#fafbfc', total: '#eaf1f7', neg: '#a32b1c'
    };

    const months = data.months;
    // Immer alle 12 Monate aufführen, auch wenn leer
    const activeMonths = months.map((_, i) => i);

    const colLA = 40;
    const colBez = 165;
    const colTotal = 80;
    const monthsW = contentW - colLA - colBez - colTotal;
    const colMonth = monthsW / activeMonths.length;

    const fmt = (n) => {
      if (n === null || n === undefined) return '';
      return n.toLocaleString('de-CH', {
        minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: true
      }).replace(/\u2019/g, "'").replace(/\u00A0/g, "'");
    };

    function groupFor(la) {
      const n = parseInt(la, 10);
      if (isNaN(n)) return 'Übrige';
      if (n < 5000) return 'Lohnbestandteile';
      if (n < 6000) return 'Abzüge Arbeitnehmer';
      if (n < 7000) return 'Zulagen / Spesen / Auszahlung';
      if (n < 8000) return 'Arbeitgeberbeiträge';
      if (n < 9000) return 'Auszahlung & Buchung';
      return 'Basen / Grundlagen';
    }
    const ALL_GROUPS = [
      'Lohnbestandteile', 'Abzüge Arbeitnehmer',
      'Zulagen / Spesen / Auszahlung', 'Arbeitgeberbeiträge',
      'Auszahlung & Buchung', 'Basen / Grundlagen', 'Übrige'
    ];
    const GROUP_ORDER = ALL_GROUPS.filter(g => {
      if (opts.hideEmployer && g === 'Arbeitgeberbeiträge') return false;
      if (opts.hideBases && g === 'Basen / Grundlagen') return false;
      return true;
    });
    const grouped = {};
    for (const row of data.rows) {
      const g = groupFor(row.la);
      (grouped[g] = grouped[g] || []).push(row);
    }

    const HEADER_H = 56;
    const TABLEHEAD_H = 24;
    const GROUP_H = 17;
    const ROW_H = 15;
    const TOP = doc.page.margins.top;
    const BOTTOM_LIMIT = pageH - doc.page.margins.bottom - 16;
    const START_Y = TOP + HEADER_H + TABLEHEAD_H;

    // ---- Seitenanzahl vorab berechnen (für "Seite x / n") ----
    function computePageCount() {
      let y = START_Y;
      let pages = 1;
      for (const groupName of GROUP_ORDER) {
        const rows = grouped[groupName];
        if (!rows || rows.length === 0) continue;
        if (y + GROUP_H + ROW_H > BOTTOM_LIMIT) {
          pages++; y = START_Y;
        }
        y += GROUP_H;
        for (let i = 0; i < rows.length; i++) {
          if (y + ROW_H > BOTTOM_LIMIT) {
            pages++; y = START_Y + GROUP_H;
          }
          y += ROW_H;
        }
      }
      return pages;
    }
    const TOTAL_PAGES = computePageCount();
    let currentPage = 0;

    function cell(text, x, y, w, align, font, size, color) {
      doc.font(font).fontSize(size).fillColor(color);
      doc.text(String(text), x, y, {
        width: w, align: align || 'left',
        lineBreak: false, ellipsis: true, height: size + 4
      });
    }

    function drawHeader() {
      const top = TOP;
      cell('Lohnkonto', ml, top, 300, 'left', 'Helvetica-Bold', 16, C.accent);

      const period = data.period;
      const info = [];
      if (opts.employeeName) info.push(['Arbeitnehmer/in', opts.employeeName]);
      if (opts.svNr) info.push(['Sozialvers. Nr', opts.svNr]);
      if (period) info.push(['Periode', `${period.from} \u2013 ${period.to}`]);
      info.push(['Erstellt am', new Date().toLocaleDateString('de-CH')]);

      const boxW = 270;
      const boxX = pageW - mr - boxW;
      let by = top;
      for (const [k, v] of info) {
        cell(k, boxX, by, 92, 'left', 'Helvetica', 8.5, C.sub);
        cell(v, boxX + 94, by, boxW - 94, 'left', 'Helvetica-Bold', 8.5, C.ink);
        by += 12;
      }

      doc.moveTo(ml, top + HEADER_H - 8).lineTo(pageW - mr, top + HEADER_H - 8)
        .lineWidth(1.2).strokeColor(C.accent).stroke();
    }

    function drawTableHead() {
      const y = TOP + HEADER_H;
      doc.rect(ml, y, contentW, TABLEHEAD_H).fill(C.headBg);
      let x = ml;
      cell('LA', x + 3, y + 8, colLA - 6, 'left', 'Helvetica-Bold', 7.5, C.ink);
      x += colLA;
      cell('Bezeichnung', x + 3, y + 8, colBez - 6, 'left', 'Helvetica-Bold', 7.5, C.ink);
      x += colBez;
      for (const m of activeMonths) {
        cell(months[m].substring(0, 3), x + 2, y + 8, colMonth - 4, 'right',
          'Helvetica-Bold', 7.5, C.ink);
        x += colMonth;
      }
      cell('Total', x + 2, y + 8, colTotal - 4, 'right', 'Helvetica-Bold', 7.5, C.ink);
      doc.moveTo(ml, y + TABLEHEAD_H).lineTo(ml + contentW, y + TABLEHEAD_H)
        .lineWidth(0.8).strokeColor(C.line).stroke();
    }

    function drawFooter() {
      const fy = pageH - doc.page.margins.bottom + 4;
      cell(`Seite ${currentPage} / ${TOTAL_PAGES}`,
        pageW - mr - 80, fy, 80, 'right', 'Helvetica', 6.5, C.sub);
    }

    function startPage(isFirst) {
      if (!isFirst) doc.addPage();
      currentPage++;
      drawHeader();
      drawTableHead();
      drawFooter();
      return START_Y;
    }

    function drawGroupHeader(y, label) {
      doc.rect(ml, y, contentW, GROUP_H).fill(C.groupBg);
      cell(label.toUpperCase(), ml + 4, y + 5, contentW - 8, 'left',
        'Helvetica-Bold', 8, C.accent);
      return y + GROUP_H;
    }

    function drawRow(y, row, zebra) {
      const isTotalRow =
        /total|nettolohn|bruttolohn|auszahlung|abgerechnet/i.test(row.bezeichnung);
      if (isTotalRow) doc.rect(ml, y, contentW, ROW_H).fill(C.total);
      else if (zebra) doc.rect(ml, y, contentW, ROW_H).fill(C.zebra);

      const font = isTotalRow ? 'Helvetica-Bold' : 'Helvetica';
      let x = ml;
      cell(row.la, x + 3, y + 4, colLA - 6, 'left', font, 7.3, C.ink);
      x += colLA;
      cell(row.bezeichnung, x + 3, y + 4, colBez - 6, 'left', font, 7.3, C.ink);
      x += colBez;
      for (const m of activeMonths) {
        const val = row.months[m];
        cell(fmt(val), x + 2, y + 4, colMonth - 4, 'right', font, 7.3,
          !isTotalRow && val !== null && val < 0 ? C.neg : C.ink);
        x += colMonth;
      }
      cell(fmt(row.total), x + 2, y + 4, colTotal - 4, 'right', 'Helvetica-Bold',
        7.3, !isTotalRow && row.total !== null && row.total < 0 ? C.neg : C.ink);
      doc.moveTo(ml, y + ROW_H).lineTo(ml + contentW, y + ROW_H)
        .lineWidth(0.4).strokeColor(C.hairline).stroke();
      return y + ROW_H;
    }

    // ---- Render ----
    let y = startPage(true);
    let zebra = false;

    for (const groupName of GROUP_ORDER) {
      const rows = grouped[groupName];
      if (!rows || rows.length === 0) continue;

      if (y + GROUP_H + ROW_H > BOTTOM_LIMIT) {
        y = startPage(false);
      }
      y = drawGroupHeader(y, groupName);
      zebra = false;

      for (const row of rows) {
        if (y + ROW_H > BOTTOM_LIMIT) {
          y = startPage(false);
          y = drawGroupHeader(y, groupName + ' (Fortsetzung)');
          zebra = false;
        }
        y = drawRow(y, row, zebra);
        zebra = !zebra;
      }
    }

    doc.end();
  });
}

module.exports = { generatePdf };
