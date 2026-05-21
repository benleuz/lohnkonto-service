'use strict';

const path = require('path');
const crypto = require('crypto');
const express = require('express');
const multer = require('multer');

const { parseCsv } = require('./lib/parseCsv');
const { generatePdf } = require('./lib/generatePdf');

const app = express();
const PORT = process.env.PORT || 3000;

// ---- Basic Auth (aktiv nur wenn beide Env-Variablen gesetzt sind) ----
const AUTH_USER = process.env.BASIC_AUTH_USER || '';
const AUTH_PASS = process.env.BASIC_AUTH_PASS || '';
const AUTH_ENABLED = AUTH_USER && AUTH_PASS;

function safeEqual(a, b) {
  const aBuf = Buffer.from(a, 'utf8');
  const bBuf = Buffer.from(b, 'utf8');
  if (aBuf.length !== bBuf.length) return false;
  return crypto.timingSafeEqual(aBuf, bBuf);
}

if (AUTH_ENABLED) {
  app.use((req, res, next) => {
    const header = req.headers.authorization || '';
    const match = header.match(/^Basic\s+(.+)$/i);
    if (match) {
      const decoded = Buffer.from(match[1], 'base64').toString('utf8');
      const idx = decoded.indexOf(':');
      if (idx >= 0) {
        const user = decoded.slice(0, idx);
        const pass = decoded.slice(idx + 1);
        if (safeEqual(user, AUTH_USER) && safeEqual(pass, AUTH_PASS)) {
          return next();
        }
      }
    }
    res.setHeader('WWW-Authenticate', 'Basic realm="Lohnkonto Service"');
    res.status(401).send('Authentifizierung erforderlich.');
  });
  console.log('Basic Auth aktiviert.');
} else {
  console.log('Basic Auth NICHT aktiviert (BASIC_AUTH_USER/PASS leer).');
}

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