export interface BibEntry {
  key: string;
  type: string;
  fields: Record<string, string>;
  file: string;
  line: number; // 0-based line number
  raw: string;
}

/**
 * Pure TypeScript BibTeX parser supporting nested braces, quoted values,
 * @string macros, concatenation (#), and accurate 0-based line tracking.
 */
export function parseBibTeX(content: string, filePath = ''): BibEntry[] {
  const entries: BibEntry[] = [];
  const strings: Record<string, string> = {
    jan: 'January',
    feb: 'February',
    mar: 'March',
    apr: 'April',
    may: 'May',
    jun: 'June',
    jul: 'July',
    aug: 'August',
    sep: 'September',
    oct: 'October',
    nov: 'November',
    dec: 'December',
  };

  let i = 0;
  const len = content.length;

  function lineAt(pos: number): number {
    let line = 0;
    for (let k = 0; k < pos && k < len; k++) {
      if (content.charCodeAt(k) === 10) line++;
    }
    return line;
  }

  function skipWsAndComments() {
    while (i < len) {
      const ch = content[i];
      if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n') {
        i++;
      } else if (ch === '%') {
        while (i < len && content[i] !== '\n') i++;
      } else {
        break;
      }
    }
  }

  function readBracedValue(): string {
    // Assumes content[i] === '{'
    i++; // skip '{'
    let depth = 1;
    const start = i;
    while (i < len && depth > 0) {
      if (content[i] === '\\' && i + 1 < len) {
        i += 2;
        continue;
      }
      if (content[i] === '{') depth++;
      else if (content[i] === '}') depth--;
      if (depth > 0) i++;
    }
    const val = content.slice(start, i);
    if (i < len && content[i] === '}') i++;
    return val;
  }

  function readQuotedValue(): string {
    // Assumes content[i] === '"'
    i++; // skip '"'
    let depth = 0;
    const start = i;
    while (i < len) {
      if (content[i] === '\\' && i + 1 < len) {
        i += 2;
        continue;
      }
      if (content[i] === '{') depth++;
      else if (content[i] === '}' && depth > 0) depth--;
      else if (content[i] === '"' && depth === 0) break;
      i++;
    }
    const val = content.slice(start, i);
    if (i < len && content[i] === '"') i++;
    return val;
  }

  function readValue(): string {
    const parts: string[] = [];
    while (i < len) {
      skipWsAndComments();
      if (i >= len) break;
      if (content[i] === '{') {
        parts.push(readBracedValue());
      } else if (content[i] === '"') {
        parts.push(readQuotedValue());
      } else {
        const start = i;
        while (i < len && !/[,}\s)#]/.test(content[i])) i++;
        const token = content.slice(start, i).trim();
        const lower = token.toLowerCase();
        parts.push(strings[lower] !== undefined ? strings[lower] : token);
      }
      skipWsAndComments();
      if (i < len && content[i] === '#') {
        i++;
        continue;
      }
      break;
    }
    return cleanBibValue(parts.join(''));
  }

  while (i < len) {
    const atPos = content.indexOf('@', i);
    if (atPos === -1) break;
    i = atPos + 1;
    const entryStart = atPos;
    const entryLine = lineAt(atPos);

    const typeStart = i;
    while (i < len && /[a-zA-Z]/.test(content[i])) i++;
    const type = content.slice(typeStart, i).toLowerCase();
    if (!type) continue;

    skipWsAndComments();
    if (i >= len || (content[i] !== '{' && content[i] !== '(')) continue;
    const openChar = content[i];
    const closeChar = openChar === '{' ? '}' : ')';
    i++; // skip openChar

    if (type === 'comment' || type === 'preamble') {
      // Skip until matching closeChar
      let depth = 1;
      while (i < len && depth > 0) {
        if (content[i] === openChar) depth++;
        else if (content[i] === closeChar) depth--;
        i++;
      }
      continue;
    }

    if (type === 'string') {
      skipWsAndComments();
      const nameStart = i;
      while (i < len && /[a-zA-Z0-9_-]/.test(content[i])) i++;
      const name = content.slice(nameStart, i).toLowerCase();
      skipWsAndComments();
      if (content[i] === '=') {
        i++;
        const val = readValue();
        if (name) strings[name] = val;
      }
      while (i < len && content[i] !== closeChar) i++;
      if (i < len) i++;
      continue;
    }

    // Normal entry: read citation key
    skipWsAndComments();
    const keyStart = i;
    while (i < len && content[i] !== ',' && content[i] !== closeChar && !/\s/.test(content[i])) {
      i++;
    }
    const key = content.slice(keyStart, i).trim();
    skipWsAndComments();
    if (content[i] === ',') i++;

    const fields: Record<string, string> = {};
    while (i < len) {
      skipWsAndComments();
      if (i >= len || content[i] === closeChar) {
        if (i < len) i++;
        break;
      }
      const fieldStart = i;
      while (i < len && /[a-zA-Z0-9_:-]/.test(content[i])) i++;
      const fieldName = content.slice(fieldStart, i).toLowerCase().trim();
      skipWsAndComments();
      if (!fieldName) {
        i++;
        continue;
      }
      if (content[i] === '=') {
        i++;
        const fieldValue = readValue();
        fields[fieldName] = fieldValue;
      }
      skipWsAndComments();
      if (content[i] === ',') i++;
    }

    if (key) {
      entries.push({
        key,
        type,
        fields,
        file: filePath,
        line: entryLine,
        raw: content.slice(entryStart, i),
      });
    }
  }

  return entries;
}

export function cleanBibValue(raw: string): string {
  return raw
    .replace(/\s+/g, ' ')
    .replace(/\{([^{}]+)\}/g, '$1')
    .replace(/\\&/g, '&')
    .replace(/---/g, '—')
    .replace(/--/g, '–')
    .trim();
}

export function formatBibEntryMarkdown(entry: BibEntry): string {
  const title = entry.fields.title || '(Untitled)';
  const author = entry.fields.author || entry.fields.editor || 'Unknown author';
  const year = entry.fields.year || 'n.d.';
  const venue =
    entry.fields.journal ||
    entry.fields.booktitle ||
    entry.fields.publisher ||
    entry.fields.school ||
    entry.fields.institution ||
    '';

  const lines = [
    `**${title}**`,
    '',
    `*${author}* (${year})`,
  ];
  if (venue) {
    lines.push(`_${venue}_`);
  }
  const extras: string[] = [];
  if (entry.fields.volume) extras.push(`Vol. ${entry.fields.volume}`);
  if (entry.fields.number) extras.push(`No. ${entry.fields.number}`);
  if (entry.fields.pages) extras.push(`pp. ${entry.fields.pages}`);
  if (extras.length > 0) {
    lines.push(extras.join(', '));
  }
  if (entry.fields.doi) {
    lines.push(`DOI: \`${entry.fields.doi}\``);
  } else if (entry.fields.url) {
    lines.push(`URL: ${entry.fields.url}`);
  }
  lines.push('', `\`@${entry.type}{${entry.key}}\``);
  return lines.join('\n');
}

export function buildBibTeXEntry(
  type: string,
  key: string,
  fields: Record<string, string>
): string {
  const cleanType = type.replace(/^@/, '').toLowerCase();
  const entries = Object.entries(fields).filter(([, v]) => v.trim().length > 0);
  const maxKeyLen = Math.max(6, ...entries.map(([k]) => k.length));
  const fieldLines = entries.map(
    ([k, v]) => `  ${k.padEnd(maxKeyLen)} = {${v.trim()}}`
  );
  return `@${cleanType}{${key.trim()},\n${fieldLines.join(',\n')}\n}\n`;
}
