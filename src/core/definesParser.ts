import { stripLatexComment } from './projectIndex';

export type DefineKind =
  | 'color'
  | 'command'
  | 'environment'
  | 'theorem'
  | 'counter'
  | 'length'
  | 'tikzstyle'
  | 'function'
  | 'acronym';

export interface DefineInfo {
  name: string;
  kind: DefineKind;
  declaration: string;
  value: string;
  colorHex?: string;
  file: string;
  line: number; // 0-based
}

/**
 * Extracts all LaTeX defines (colors, commands/macros, environments, theorems,
 * counters, lengths, TikZ styles, PGF math functions, acronyms) from a .tex file.
 */
export function extractDefinesFromLatex(content: string, filePath: string): DefineInfo[] {
  const results: DefineInfo[] = [];
  const lines = content.replace(/\r\n/g, '\n').split('\n');

  for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
    const rawLine = lines[lineIdx];
    const line = stripLatexComment(rawLine);
    if (!line.trim()) continue;

    // 1. \definecolor{name}{model}{spec} / \providecolor{name}{model}{spec}
    const colorRegex = /\\(?:define|provide)color(?:\[[^\]]*\])?\{([^}]+)\}\{([^}]+)\}\{([^}]+)\}/g;
    let m: RegExpExecArray | null;
    while ((m = colorRegex.exec(line)) !== null) {
      const name = m[1].trim();
      const model = m[2].trim();
      const spec = m[3].trim();
      const colorHex = parseLatexColorToHex(model, spec);
      results.push({
        name,
        kind: 'color',
        declaration: m[0].trim(),
        value: `${model}(${spec})${colorHex ? ` · ${colorHex}` : ''}`,
        colorHex,
        file: filePath,
        line: lineIdx,
      });
    }

    // 2. \colorlet{name}{expr}
    const colorletRegex = /\\colorlet(?:\[[^\]]*\])?\{([^}]+)\}\{([^}]+)\}/g;
    while ((m = colorletRegex.exec(line)) !== null) {
      results.push({
        name: m[1].trim(),
        kind: 'color',
        declaration: m[0].trim(),
        value: m[2].trim(),
        file: filePath,
        line: lineIdx,
      });
    }

    // 3. \newcommand, \renewcommand, \providecommand, \newrobustcmd, \DeclareRobustCommand, \algnewcommand, \algrenewcommand
    const cmdRegex = /\\(?:(?:re|provide)?newcommand|newrobustcmd|renewrobustcmd|providerobustcmd|DeclareRobustCommand|alg(?:re)?newcommand)\*?\{?(\\[a-zA-Z@]+)\}?(?:\[(\d+)\])?(?:\[[^\]]*\])?\{/g;
    while ((m = cmdRegex.exec(line)) !== null) {
      const name = m[1];
      const snippet = collectMultiLineSnippet(lines, lineIdx, 6);
      results.push({
        name,
        kind: 'command',
        declaration: snippet,
        value: m[2] ? `${m[2]} arg(s)` : 'macro',
        file: filePath,
        line: lineIdx,
      });
    }

    // 4. \DeclareMathOperator*{\foo}{bar}
    const mathOpRegex = /\\DeclareMathOperator\*?\{(\\[a-zA-Z@]+)\}\{([^}]*)\}/g;
    while ((m = mathOpRegex.exec(line)) !== null) {
      results.push({
        name: m[1],
        kind: 'command',
        declaration: m[0].trim(),
        value: `\\operatorname{${m[2]}}`,
        file: filePath,
        line: lineIdx,
      });
    }

    // 5. \def\foo..., \gdef\foo..., \edef\foo..., \xdef\foo..., \let\foo=...
    const texDefRegex = /\\(?:[egx]?def|let)\s*(\\[a-zA-Z@]+)\b/g;
    while ((m = texDefRegex.exec(line)) !== null) {
      const name = m[1];
      results.push({
        name,
        kind: 'command',
        declaration: rawLine.trim(),
        value: 'TeX macro',
        file: filePath,
        line: lineIdx,
      });
    }

    // 6. \newenvironment{name} / \renewenvironment{name}
    const envRegex = /\\(?:re)?newenvironment\*?\{([^}]+)\}/g;
    while ((m = envRegex.exec(line)) !== null) {
      results.push({
        name: m[1].trim(),
        kind: 'environment',
        declaration: collectMultiLineSnippet(lines, lineIdx, 4),
        value: 'environment',
        file: filePath,
        line: lineIdx,
      });
    }

    // 7. \newtheorem{name}{Title}
    const thmRegex = /\\newtheorem\*?\{([^}]+)\}(?:\[[^\]]*\])?\{([^}]+)\}/g;
    while ((m = thmRegex.exec(line)) !== null) {
      results.push({
        name: m[1].trim(),
        kind: 'theorem',
        declaration: m[0].trim(),
        value: m[2].trim(),
        file: filePath,
        line: lineIdx,
      });
    }

    // 8. \newcounter{name}
    const counterRegex = /\\newcounter\{([^}]+)\}/g;
    while ((m = counterRegex.exec(line)) !== null) {
      results.push({
        name: m[1].trim(),
        kind: 'counter',
        declaration: m[0].trim(),
        value: 'counter',
        file: filePath,
        line: lineIdx,
      });
    }

    // 9. \newlength{\name}
    const lenRegex = /\\newlength\{?(\\[a-zA-Z@]+)\}?/g;
    while ((m = lenRegex.exec(line)) !== null) {
      results.push({
        name: m[1],
        kind: 'length',
        declaration: rawLine.trim(),
        value: 'length',
        file: filePath,
        line: lineIdx,
      });
    }

    // 10. \tikzstyle{name} = [...]
    const tikzRegex = /\\tikzstyle\{([^}]+)\}\s*=/g;
    while ((m = tikzRegex.exec(line)) !== null) {
      results.push({
        name: m[1].trim(),
        kind: 'tikzstyle',
        declaration: collectMultiLineSnippet(lines, lineIdx, 4),
        value: 'TikZ style',
        file: filePath,
        line: lineIdx,
      });
    }

    // 11. \pgfmathdeclarefunction{name}{n}{...}
    const pgfFnRegex = /\\pgfmathdeclarefunction\{([^}]+)\}\{(\d+)\}/g;
    while ((m = pgfFnRegex.exec(line)) !== null) {
      results.push({
        name: m[1].trim(),
        kind: 'function',
        declaration: collectMultiLineSnippet(lines, lineIdx, 4),
        value: `PGF function (${m[2]} args)`,
        file: filePath,
        line: lineIdx,
      });
    }

    // 12. \newacronym{key}{short}{long} / \DeclareAcronym{key}{...} / \newglossaryentry{key}{...}
    const acroRegex = /\\(?:newacronym|DeclareAcronym|newglossaryentry)(?:\[[^\]]*\])?\{([^}]+)\}/g;
    while ((m = acroRegex.exec(line)) !== null) {
      results.push({
        name: m[1].trim(),
        kind: 'acronym',
        declaration: collectMultiLineSnippet(lines, lineIdx, 3),
        value: 'acronym / glossary',
        file: filePath,
        line: lineIdx,
      });
    }
  }

  return results;
}

/**
 * Converts common LaTeX xcolor color specs (RGB, rgb, HTML, gray, cmyk) into #rrggbb hex.
 */
export function parseLatexColorToHex(model: string, spec: string): string | undefined {
  const parts = spec.split(/[,\s]+/).map((s) => s.trim()).filter(Boolean);

  if (model === 'RGB' && parts.length >= 3) {
    const [r, g, b] = parts.map((n) => clampByte(Math.round(parseFloat(n))));
    if ([r, g, b].some(Number.isNaN)) return undefined;
    return toHex(r, g, b);
  }

  if (model === 'rgb' && parts.length >= 3) {
    const [r, g, b] = parts.map((n) => clampByte(Math.round(parseFloat(n) * 255)));
    if ([r, g, b].some(Number.isNaN)) return undefined;
    return toHex(r, g, b);
  }

  if (model.toLowerCase() === 'html' && parts.length >= 1) {
    const clean = parts[0].replace(/^#/, '');
    if (/^[0-9a-fA-F]{6}$/.test(clean)) return `#${clean.toLowerCase()}`;
    if (/^[0-9a-fA-F]{3}$/.test(clean)) {
      return `#${clean[0]}${clean[0]}${clean[1]}${clean[1]}${clean[2]}${clean[2]}`.toLowerCase();
    }
  }

  if (model.toLowerCase() === 'gray' && parts.length >= 1) {
    const v = clampByte(Math.round(parseFloat(parts[0]) * 255));
    if (Number.isNaN(v)) return undefined;
    return toHex(v, v, v);
  }

  if (model.toLowerCase() === 'cmyk' && parts.length >= 4) {
    const [c, m, y, k] = parts.map(parseFloat);
    if ([c, m, y, k].some(Number.isNaN)) return undefined;
    const r = clampByte(Math.round(255 * (1 - c) * (1 - k)));
    const g = clampByte(Math.round(255 * (1 - m) * (1 - k)));
    const b = clampByte(Math.round(255 * (1 - y) * (1 - k)));
    return toHex(r, g, b);
  }

  return undefined;
}

export function buildColorSwatchDataUri(hex: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"><rect x="1" y="1" width="14" height="14" rx="3" fill="${hex}" stroke="#888" stroke-width="1"/></svg>`;
  return `data:image/svg+xml;base64,${Buffer.from(svg, 'utf8').toString('base64')}`;
}

function clampByte(n: number): number {
  if (Number.isNaN(n)) return NaN;
  return Math.max(0, Math.min(255, n));
}

function toHex(r: number, g: number, b: number): string {
  return (
    '#' +
    [r, g, b]
      .map((v) => v.toString(16).padStart(2, '0'))
      .join('')
  );
}

function collectMultiLineSnippet(lines: string[], startIdx: number, maxLines: number): string {
  const collected: string[] = [];
  let braceDepth = 0;
  let bracketDepth = 0;
  let sawDelimiter = false;

  for (let i = startIdx; i < Math.min(lines.length, startIdx + maxLines); i++) {
    const line = lines[i];
    collected.push(line.trimEnd());
    const code = stripLatexComment(line);
    for (const ch of code) {
      if (ch === '{') { braceDepth++; sawDelimiter = true; }
      else if (ch === '}') braceDepth--;
      else if (ch === '[') { bracketDepth++; sawDelimiter = true; }
      else if (ch === ']') bracketDepth--;
    }
    if (sawDelimiter && braceDepth <= 0 && bracketDepth <= 0) break;
  }
  return collected.join('\n').trim();
}
