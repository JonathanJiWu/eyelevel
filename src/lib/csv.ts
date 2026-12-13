/**
 * A small CSV reader for the files people export from IMDb and Letterboxd
 * (RFC 4180: commas, double quotes, "" for a quote inside quotes, and line
 * breaks inside quoted fields, which reviews have). It reads everything as
 * text; callers decide what each column means.
 */

/** The rows of a CSV file, each a list of fields. Blank lines are kept as `[""]`. */
export function parseCsv(text: string): string[][] {
  const source = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  let i = 0;
  const endField = () => {
    row.push(field);
    field = "";
  };
  const endRow = () => {
    endField();
    rows.push(row);
    row = [];
  };
  while (i < source.length) {
    const c = source[i];
    if (quoted) {
      if (c === '"') {
        if (source[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        quoted = false;
        i++;
        continue;
      }
      field += c;
      i++;
      continue;
    }
    if (c === '"' && field === "") {
      quoted = true;
      i++;
    } else if (c === ",") {
      endField();
      i++;
    } else if (c === "\r" || c === "\n") {
      endRow();
      i += c === "\r" && source[i + 1] === "\n" ? 2 : 1;
    } else {
      field += c;
      i++;
    }
  }
  // The last row, unless the file ended with a line break.
  if (field !== "" || row.length) endRow();
  return rows;
}

/** A row as `{ column: value }`, with column names compared without case or spaces. */
export type CsvRecord = Record<string, string>;

/** Normalizes a column name: "Letterboxd URI" → "letterboxduri", "Your Rating" → "yourrating". */
export const columnKey = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, "");

/**
 * The rows under the header row, as records keyed by `columnKey`. Rows that
 * are entirely empty are skipped.
 */
export function csvRecords(rows: string[][], headerIndex = 0): { columns: string[]; records: CsvRecord[] } {
  const header = rows[headerIndex] ?? [];
  const columns = header.map(columnKey);
  const records: CsvRecord[] = [];
  for (const row of rows.slice(headerIndex + 1)) {
    if (row.every((value) => value.trim() === "")) continue;
    const record: CsvRecord = {};
    columns.forEach((column, i) => {
      if (column && !(column in record)) record[column] = (row[i] ?? "").trim();
    });
    records.push(record);
  }
  return { columns, records };
}
