const fs = require('fs');
const path = require('path');
const csv = require('csv-parser');
const ExcelJS = require('exceljs');

// Column names become Mongo keys: no dots, no leading "$", never empty, never repeated
const keyMaker = () => {
  const seen = new Map();
  return (raw, i) => {
    let k = String(raw ?? '').trim().replace(/\./g, '_').replace(/^\$+/, '') || `column_${i + 1}`;
    const n = (seen.get(k) || 0) + 1;
    seen.set(k, n);
    return n > 1 ? `${k}_${n}` : k;
  };
};

const sniffSeparator = async (file) => {
  const fd = await fs.promises.open(file, 'r');
  try {
    const { buffer, bytesRead } = await fd.read(Buffer.alloc(8192), 0, 8192, 0);
    const line = buffer.toString('utf8', 0, bytesRead).split(/\r?\n/)[0] || '';
    const count = (c) => line.split(c).length;
    return [',', ';', '\t', '|'].reduce((best, c) => (count(c) > count(best) ? c : best), ',');
  } finally {
    await fd.close();
  }
};

const parseCSV = async (file) => {
  const separator = await sniffSeparator(file);
  const makeKey = keyMaker();
  const columns = [];
  const rows = [];
  await new Promise((resolve, reject) => {
    fs.createReadStream(file)
      .pipe(
        csv({
          separator,
          mapHeaders: ({ header, index }) => {
            const k = makeKey(header, index);
            columns.push(k);
            return k;
          },
          mapValues: ({ value }) => (typeof value === 'string' ? value.trim() : value),
        }),
      )
      .on('data', (row) => {
        for (const k in row) if (row[k] !== '') return rows.push(row); // skip fully blank rows
      })
      .on('end', resolve)
      .on('error', reject);
  });
  return { rows, columns };
};

const cellValue = (v) => {
  if (v === null || v === undefined) return null;
  if (v instanceof Date) return v.toISOString();
  if (typeof v === 'object') {
    if ('result' in v) return cellValue(v.result);
    if ('text' in v) return v.text;
    if ('richText' in v) return v.richText.map((t) => t.text || '').join('');
    if ('error' in v) return null;
    return JSON.stringify(v);
  }
  return typeof v === 'string' ? v.trim() : v;
};

// Streams the first worksheet row by row, so big workbooks never sit in memory twice
const parseXLSX = async (file) => {
  const reader = new ExcelJS.stream.xlsx.WorkbookReader(file, {
    sharedStrings: 'cache',
    hyperlinks: 'ignore',
    styles: 'ignore',
    worksheets: 'emit',
  });
  const rows = [];
  let columns = [];
  for await (const sheet of reader) {
    const makeKey = keyMaker();
    for await (const row of sheet) {
      const values = row.values.slice(1); // exceljs rows are 1-indexed
      if (row.number === 1) {
        columns = Array.from(values, (v, i) => makeKey(cellValue(v), i));
        continue;
      }
      const obj = {};
      let any = false;
      columns.forEach((c, i) => {
        const v = cellValue(values[i]);
        obj[c] = v;
        if (v !== null && v !== '') any = true;
      });
      if (any) rows.push(obj);
    }
    break; // first worksheet only
  }
  return { rows, columns };
};

// Resolves to { rows: object[], columns: string[] }
const parseFile = async (file) => {
  if (!file) throw new Error('File path is required');
  if (!fs.existsSync(file)) throw Object.assign(new Error('Uploaded file is no longer on the server'), { code: 'FILE_MISSING' });
  const ext = path.extname(file).toLowerCase();
  if (ext === '.csv') return parseCSV(file);
  if (ext === '.xlsx') return parseXLSX(file);
  throw Object.assign(new Error('Unsupported file format. Only CSV and XLSX files are supported'), { code: 'UNSUPPORTED_FILE' });
};

module.exports = { parseFile };
