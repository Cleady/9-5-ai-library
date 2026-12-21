/**
 * backend/utils/csv.js
 * Small RFC 4180 CSV parser (no dependency). Handles quoted fields, "" escapes,
 * commas / new lines inside quotes, CRLF, a UTF-8 BOM, and ; or tab delimiters
 * (Excel in Vietnamese locale often saves CSV with ';').
 */

function detectDelimiter(firstLine) {
  const counts = { ',': 0, ';': 0, '\t': 0 };
  let inQuotes = false;
  for (const ch of firstLine) {
    if (ch === '"') inQuotes = !inQuotes;
    else if (!inQuotes && counts[ch] !== undefined) counts[ch]++;
  }
  return Object.keys(counts).sort((a, b) => counts[b] - counts[a])[0] || ',';
}

/**
 * Parse CSV text into rows of strings.
 * @returns {{ rows: string[][], delimiter: string, error: string|null }}
 */
function parseCsv(input) {
  const text = String(input || '').replace(/^\uFEFF/, '');
  const firstLineEnd = text.search(/\r?\n/);
  const delimiter = detectDelimiter(firstLineEnd === -1 ? text : text.slice(0, firstLineEnd));

  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  let i = 0;

  while (i < text.length) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        inQuotes = false;
        i++;
        continue;
      }
      field += ch;
      i++;
      continue;
    }
    if (ch === '"' && field === '') {
      inQuotes = true;
      i++;
      continue;
    }
    if (ch === delimiter) {
      row.push(field);
      field = '';
      i++;
      continue;
    }
    if (ch === '\r' || ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
      if (ch === '\r' && text[i + 1] === '\n') i++;
      i++;
      continue;
    }
    field += ch;
    i++;
  }
  if (inQuotes) {
    return { rows: [], delimiter, error: 'A quoted field is not closed (missing ").' };
  }
  if (field !== '' || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  // Drop fully empty lines
  const clean = rows.filter((r) => r.some((c) => String(c).trim() !== ''));
  return { rows: clean, delimiter, error: null };
}

/**
 * Turn parsed rows into objects keyed by normalised header names.
 * Each record keeps its 1-based line number in the file (header = line 1).
 */
function toRecords(rows) {
  if (!rows.length) return { headers: [], records: [] };
  const headers = rows[0].map((h) =>
    String(h || '')
      .trim()
      .toLowerCase()
      .replace(/[\s-]+/g, '_')
  );
  const records = rows.slice(1).map((cells, idx) => {
    const obj = {};
    headers.forEach((h, c) => {
      if (h) obj[h] = cells[c] === undefined ? '' : String(cells[c]).trim();
    });
    return { line: idx + 2, values: obj, extraCells: cells.length > headers.length };
  });
  return { headers, records };
}

module.exports = { parseCsv, toRecords };
