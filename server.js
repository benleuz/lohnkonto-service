'use strict';

const path = require('path');
const express = require('express');
const multer = require('multer');

const { parseCsv } = require('./lib/parseCsv');
const { generatePdf } = require('./lib/generatePdf');

const app = express();
const PORT = process.env.PORT || 3000;

// Upload im Speicher halten (kein Schreiben auf Disk -> datenschutzfreundlich)
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 }, // 5 MB
  fileFilter: (req, file, cb) => {
    const ok = /\.csv$/i.test(file.originalname) ||
      file.mimetype === 'text/csv' ||
      file.mimetype === 'application/vnd.ms-excel';
    cb(ok ? null : new Error('Bitte eine CSV-Datei hochladen.'), ok);
  }
});

app.use(express.static(path.join(__dirname, 'public')));

function safeFilename(name) {
  return (name || 'Lohnkonto')
    .replace(/[^\p{L}\p{N}\-_. ]/gu, '')
    .replace(/\s+/g, '_')
    .substring(0, 80);
}

app.post('/api/generate', upload.single('csv'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'Keine Datei empfangen.' });
    }

    const content = req.file.buffer.toString('utf8');
    const parsed = parseCsv(content, req.file.originalname);

    // Name aus Formular hat Vorrang, sonst aus Dateiname
    const employeeName =
      (req.body.employeeName && req.body.employeeName.trim()) ||
      parsed.employeeName ||
      'Unbekannt';
    const svNr = (req.body.svNr && req.body.svNr.trim()) || '';
    const hideEmployer = !!req.body.hideEmployer;
    const hideBases = !!req.body.hideBases;

    const pdf = await generatePdf(parsed, {
      employeeName, svNr, hideEmployer, hideBases
    });

    const periodTag = parsed.period
      ? `${parsed.period.from}-${parsed.period.to}`.replace(/\./g, '')
      : 'Lohnkonto';
    const filename = `Lohnkonto_${safeFilename(employeeName)}_${periodTag}.pdf`;

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader(
      'Content-Disposition',
      `inline; filename="${filename}"`
    );
    res.send(pdf);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message || 'Interner Fehler.' });
  }
});

// Multer-/Validierungsfehler sauber zurückgeben
app.use((err, req, res, next) => {
  if (err) {
    return res.status(400).json({ error: err.message || 'Fehler beim Upload.' });
  }
  next();
});

app.listen(PORT, () => {
  console.log(`Lohnkonto Service läuft auf http://localhost:${PORT}`);
});
