import * as path from 'path';

export type LogSeverity = 'error' | 'warning' | 'info';

export interface LogIssue {
  severity: LogSeverity;
  file: string;
  line: number; // 1-based line number (0 if unknown)
  message: string;
  detail: string;
  category: 'latex' | 'package' | 'bibtex' | 'badbox' | 'reference' | 'font' | 'other';
}

export interface ParsedLog {
  issues: LogIssue[];
  errors: LogIssue[];
  warnings: LogIssue[];
  info: LogIssue[];
  rawLog: string;
}

/**
 * Comprehensive LaTeX / TeX / BibTeX / Biber log parser.
 * Tracks TeX's nested `(filename ...)` file stack so errors and warnings
 * are attributed to the exact source `.tex` file and line number.
 */
export function parseLatexLog(rawLog: string, rootDir: string, defaultFile: string): ParsedLog {
  const issues: LogIssue[] = [];
  const lines = rawLog.replace(/\r\n/g, '\n').split('\n');
  const fileStack: string[] = [path.resolve(defaultFile)];

  const resolveFile = (candidate: string): string => {
    const cleaned = candidate.trim().replace(/^["']|["']$/g, '');
    if (!cleaned) return fileStack[fileStack.length - 1] || path.resolve(defaultFile);
    if (path.isAbsolute(cleaned)) return path.normalize(cleaned);
    return path.resolve(rootDir, cleaned);
  };

  const currentFile = (): string => {
    return fileStack[fileStack.length - 1] || path.resolve(defaultFile);
  };

  // Track open/close parentheses for TeX file stack
  const updateFileStack = (line: string) => {
    // Match file opens like (./sections/intro.tex or (/path/to/file.tex
    let idx = 0;
    while (idx < line.length) {
      const ch = line[idx];
      if (ch === '(') {
        const rest = line.slice(idx + 1);
        const match = rest.match(/^("([^"]+)"|([./\\a-zA-Z0-9_:-]+\.(?:tex|sty|cls|bbl|aux|bib|ltx|def|cfg|fd)))/);
        if (match) {
          const fname = match[2] || match[3];
          fileStack.push(resolveFile(fname));
          idx += 1 + match[0].length;
          continue;
        }
      } else if (ch === ')') {
        if (fileStack.length > 1) {
          fileStack.pop();
        }
      }
      idx++;
    }
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    // 1. File:line:error format (supports Windows drive letters like C:\... or h:/... as well as ./main.tex:42:)
    const fileLineErr = line.match(/^((?:[a-zA-Z]:)?[^:\n]+\.(?:tex|sty|cls|bib|ltx)):(\d+):\s*(.+)$/);
    if (fileLineErr) {
      const file = resolveFile(fileLineErr[1]);
      const lineNum = parseInt(fileLineErr[2], 10);
      const msg = fileLineErr[3].trim();
      const detailLines = [line];
      let j = i + 1;
      while (j < lines.length && j < i + 6 && lines[j].trim() !== '' && !lines[j].startsWith('!')) {
        detailLines.push(lines[j]);
        j++;
      }
      issues.push({
        severity: 'error',
        file,
        line: lineNum,
        message: msg,
        detail: detailLines.join('\n'),
        category: 'latex',
      });
      continue;
    }

    // 2. Classic TeX error starting with "! "
    if (line.startsWith('! ')) {
      const msg = line.slice(2).trim();
      const detailLines = [line];
      let lineNum = 0;
      let j = i + 1;
      while (j < lines.length && j < i + 12) {
        const nextLine = lines[j];
        detailLines.push(nextLine);
        const lMatch = nextLine.match(/^l\.(\d+)\s*(.*)$/);
        if (lMatch) {
          lineNum = parseInt(lMatch[1], 10);
          if (j + 1 < lines.length && lines[j + 1].trim() !== '') {
            detailLines.push(lines[j + 1]);
          }
          break;
        }
        if (nextLine.trim() === '' && j > i + 2) break;
        j++;
      }
      issues.push({
        severity: 'error',
        file: currentFile(),
        line: lineNum,
        message: msg,
        detail: detailLines.join('\n'),
        category: 'latex',
      });
      continue;
    }

    // 3. LaTeX / Package / Class warnings
    const warnMatch = line.match(/^(LaTeX|Package\s+[\w-]+|Class\s+[\w-]+)\s+Warning:\s*(.+)$/);
    if (warnMatch) {
      const source = warnMatch[1];
      let fullMsg = warnMatch[2].trim();
      const detailLines = [line];
      let j = i + 1;
      while (
        j < lines.length &&
        j < i + 6 &&
        (lines[j].startsWith('(') || lines[j].startsWith('               ') || /^\s+on input line \d+/.test(lines[j]))
      ) {
        detailLines.push(lines[j]);
        fullMsg += ' ' + lines[j].trim();
        j++;
      }
      const lineMatch = fullMsg.match(/on input line (\d+)/i);
      const lineNum = lineMatch ? parseInt(lineMatch[1], 10) : 0;
      const isRef = /Reference|Citation|multiply-defined labels|undefined references/i.test(fullMsg);
      const isFont = /Font/i.test(source) || /Font shape/i.test(fullMsg);

      issues.push({
        severity: 'warning',
        file: currentFile(),
        line: lineNum,
        message: `${source}: ${fullMsg}`,
        detail: detailLines.join('\n'),
        category: isRef ? 'reference' : isFont ? 'font' : source.startsWith('Package') ? 'package' : 'latex',
      });
      continue;
    }

    // 4. Overfull / Underfull \hbox or \vbox (Bad boxes)
    if (/^(?:Overfull|Underfull)\s+\\[hv]box\b/.test(line)) {
      const boxLineMatch = line.match(/(?:at lines?\s+(\d+)(?:--(\d+))?|detected at line\s+(\d+))/);
      const lineNum = boxLineMatch ? parseInt(boxLineMatch[1] || boxLineMatch[3] || '0', 10) : 0;
      issues.push({
        severity: 'info',
        file: currentFile(),
        line: lineNum,
        message: line.trim(),
        detail: line.trim(),
        category: 'badbox',
      });
      continue;
    }

    // 5. BibTeX / Biber errors & warnings
    const bibErr = line.match(/^(?:ERROR - |I couldn't open |You're missing |Illegal, another \\bib|Repeated entry---|Too many commas in name)(.+)$/i);
    if (bibErr) {
      const lineMatch = line.match(/line (\d+)/i);
      issues.push({
        severity: 'error',
        file: currentFile(),
        line: lineMatch ? parseInt(lineMatch[1], 10) : 0,
        message: line.trim(),
        detail: line.trim(),
        category: 'bibtex',
      });
      continue;
    }

    const bibWarn = line.match(/^(?:Warning--|WARN - )(.+)$/);
    if (bibWarn) {
      issues.push({
        severity: 'warning',
        file: currentFile(),
        line: 0,
        message: bibWarn[1].trim(),
        detail: line.trim(),
        category: 'bibtex',
      });
      continue;
    }

    // 6. Latexmk / MiKTeX / TeX runner warnings & errors
    const latexmkWarn = line.match(/^(?:Latexmk|latexmk):\s*((?:Missing input file|Failed to find one or more bibliography files|Non-existent bbl file).*)$/i);
    if (latexmkWarn) {
      const detailLines = [line];
      let j = i + 1;
      while (j < lines.length && j < i + 4 && /^\s+\S/.test(lines[j])) {
        detailLines.push(lines[j]);
        j++;
      }
      const lineMatch = detailLines.join(' ').match(/on input line (\d+)/i);
      issues.push({
        severity: 'warning',
        file: currentFile(),
        line: lineMatch ? parseInt(lineMatch[1], 10) : 0,
        message: `Latexmk: ${latexmkWarn[1].trim()}`,
        detail: detailLines.join('\n'),
        category: 'latex',
      });
      continue;
    }

    const latexmkErr = line.match(/^(?:Latexmk|latexmk):\s*(.+(?:errors,|error:|failed to|could not|stopping because|not found|cannot|unable|aborted|gave return code|did not complete).*)$/i);
    if (latexmkErr) {
      const detailLines = [line];
      let j = i + 1;
      while (j < lines.length && j < i + 5 && /^\s+\S/.test(lines[j])) {
        detailLines.push(lines[j]);
        j++;
      }
      issues.push({
        severity: 'error',
        file: currentFile(),
        line: 0,
        message: `Latexmk: ${latexmkErr[1].trim()}`,
        detail: detailLines.join('\n'),
        category: 'latex',
      });
      continue;
    }

    if (/^(?:Runaway argument\?|Fatal error occurred, no output PDF file produced!|Emergency stop\.)/.test(line)) {
      const detailLines = [line];
      let lineNum = 0;
      let j = i + 1;
      while (j < lines.length && j < i + 6 && lines[j].trim() !== '') {
        detailLines.push(lines[j]);
        const lMatch = lines[j].match(/^l\.(\d+)\s*/);
        if (lMatch && lineNum === 0) lineNum = parseInt(lMatch[1], 10);
        j++;
      }
      issues.push({
        severity: 'error',
        file: currentFile(),
        line: lineNum,
        message: line.trim(),
        detail: detailLines.join('\n'),
        category: 'latex',
      });
      continue;
    }

    updateFileStack(line);
  }

  // Deduplicate identical issues
  const seen = new Set<string>();
  const unique: LogIssue[] = [];
  for (const issue of issues) {
    const key = `${issue.severity}|${issue.file}|${issue.line}|${issue.message}`;
    if (!seen.has(key)) {
      seen.add(key);
      unique.push(issue);
    }
  }

  return {
    issues: unique,
    errors: unique.filter((x) => x.severity === 'error'),
    warnings: unique.filter((x) => x.severity === 'warning'),
    info: unique.filter((x) => x.severity === 'info'),
    rawLog,
  };
}
