// Parse logical records, preserving whitespace and line breaks inside quoted fields.
// Only fixed messages and row numbers may be shown to the user.
export class CsvError extends Error {}

function* records(text: string) {
  let fields: string[] = [], field = "", quoted = false, closed = false, line = 1, start = 1;
  const invalid = () => new CsvError("Check the quotation marks in the record starting on line " + start + ".");
  for (let i = text.startsWith("\uFEFF") ? 1 : 0; i <= text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === undefined) throw invalid();
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; }
        else { quoted = false; closed = true; }
      } else {
        if (c === "\n" || (c === "\r" && text[i + 1] !== "\n")) line++;
        field += c;
      }
    } else if (c === "," || c === "\n" || c === "\r" || c === undefined) {
      fields.push(field);
      if (fields.length > 64) throw new CsvError("Too many columns on line " + start + ".");
      if (c !== ",") {
        if (fields.some(value => value.trim())) yield { line: start, fields };
        fields = [];
        if (c === "\r" && text[i + 1] === "\n") i++;
        start = ++line;
      }
      field = "";
      closed = false;
    } else if (closed) throw invalid();
    else if (c === '"') {
      if (field) throw invalid();
      quoted = true;
    } else field += c;
  }
}

export function parseCSVRow(row: string) {
  return records(row).next().value?.fields ?? [""];
}

function columns(fields: string[]) {
  const names = fields.map(field => field.trim().toLowerCase());
  if (names.includes("") || new Set(names).size !== names.length)
    throw new CsvError("Each CSV column needs a unique name.");
  const missing = ["url", "username", "password"].filter(key => !names.includes(key));
  if (missing.length) throw new CsvError("Missing required columns: " + missing.join(", "));
  return Object.fromEntries(names.map((name, i) => [name, i]));
}

export function validateCSVHeader(header: string) {
  try { return { valid: true, indices: columns(parseCSVRow(header)) } as const; }
  catch (error) { return { valid: false, error: error instanceof CsvError ? error.message : "Invalid CSV header." } as const; }
}

export function* passwordRecords(text: string) {
  const rows = records(text);
  const header = rows.next().value;
  if (!header) throw new CsvError("CSV content is empty.");
  const index = columns(header.fields);
  for (const { fields, line } of rows) {
    if (fields.length !== header.fields.length) {
      yield { line, error: "Column count differs from the header." } as const;
      continue;
    }
    yield { line, url: fields[index.url], username: fields[index.username], password: fields[index.password],
      note: fields[index.note] ?? "", name: fields[index.name] ?? "" } as const;
  }
}
