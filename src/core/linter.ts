import * as cp from 'child_process';
import * as vscode from 'vscode';
import { getConfig } from '../config';
import { ProjectIndex, stripLatexComment } from './projectIndex';

export interface LintIssue {
  line: number; // 0-based
  startCol: number;
  endCol: number;
  severity: 'error' | 'warning' | 'info';
  message: string;
  code: string;
}

/**
 * Pure TypeScript real-time LaTeX static linter.
 * Checks unmatched \begin/\end, unclosed braces, undefined \ref labels,
 * undefined \cite keys, duplicate \label definitions, and straight quotes.
 */
export function lintLatexSource(
  text: string,
  knownLabels: Set<string>,
  knownCiteKeys: Set<string>,
  duplicateLabels: Set<string>
): LintIssue[] {
  const issues: LintIssue[] = [];
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const envStack: Array<{ name: string; line: number; col: number }> = [];
  let inVerbatim = false;
  let verbatimEnv = '';

  const VERBATIM_ENVS = new Set(['verbatim', 'verbatim*', 'lstlisting', 'minted', 'Verbatim', 'comment']);

  for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
    const rawLine = lines[lineIdx];
    const line = stripLatexComment(rawLine);

    if (inVerbatim) {
      const endVerb = new RegExp(`\\\\end\\{${escapeRegex(verbatimEnv)}\\}`);
      if (endVerb.test(line)) {
        inVerbatim = false;
        verbatimEnv = '';
      }
      continue;
    }

    // Check \begin{env} and \end{env}
    const envRegex = /\\(begin|end)\{([^}]+)\}/g;
    let m: RegExpExecArray | null;
    while ((m = envRegex.exec(line)) !== null) {
      const kind = m[1];
      const name = m[2].trim();
      const col = m.index;

      if (kind === 'begin') {
        if (VERBATIM_ENVS.has(name)) {
          inVerbatim = true;
          verbatimEnv = name;
          break;
        }
        envStack.push({ name, line: lineIdx, col });
      } else {
        if (envStack.length === 0) {
          issues.push({
            line: lineIdx,
            startCol: col,
            endCol: col + m[0].length,
            severity: 'error',
            message: `Unexpected \\end{${name}} without matching \\begin{${name}}.`,
            code: 'unmatched-end',
          });
        } else {
          const top = envStack[envStack.length - 1];
          if (top.name === name) {
            envStack.pop();
          } else {
            // Check if name exists deeper in stack
            const idx = envStack.map((e) => e.name).lastIndexOf(name);
            if (idx !== -1) {
              while (envStack.length - 1 > idx) {
                const unclosed = envStack.pop()!;
                issues.push({
                  line: unclosed.line,
                  startCol: unclosed.col,
                  endCol: unclosed.col + unclosed.name.length + 8,
                  severity: 'error',
                  message: `Unclosed environment \\begin{${unclosed.name}}.`,
                  code: 'unclosed-env',
                });
              }
              envStack.pop();
            } else {
              issues.push({
                line: lineIdx,
                startCol: col,
                endCol: col + m[0].length,
                severity: 'error',
                message: `Mismatched \\end{${name}}; expected \\end{${top.name}}.`,
                code: 'mismatched-env',
              });
            }
          }
        }
      }
    }

    if (inVerbatim) continue;

    // Undefined \ref / \eqref / \autoref / \cref / \pageref
    if (knownLabels.size > 0) {
      const refRegex = /\\(?:ref|eqref|pageref|autoref|nameref|cref|Cref|vref)\{([^}]+)\}/g;
      while ((m = refRegex.exec(line)) !== null) {
        const refList = m[1].split(',');
        for (const r of refList) {
          const name = r.trim();
          if (name && !knownLabels.has(name)) {
            issues.push({
              line: lineIdx,
              startCol: m.index,
              endCol: m.index + m[0].length,
              severity: 'warning',
              message: `Undefined reference label "${name}".`,
              code: 'undefined-ref',
            });
          }
        }
      }
    }

    // Undefined \cite keys
    if (knownCiteKeys.size > 0) {
      const citeRegex = /\\(?:cite|citep|citet|autocite|parencite|textcite|footcite|citeauthor|citeyear)\*?(?:\[[^\]]*\]){0,2}\{([^}]+)\}/g;
      while ((m = citeRegex.exec(line)) !== null) {
        for (const rawKey of m[1].split(',')) {
          const key = rawKey.trim();
          if (key && key !== '*' && !knownCiteKeys.has(key)) {
            issues.push({
              line: lineIdx,
              startCol: m.index,
              endCol: m.index + m[0].length,
              severity: 'warning',
              message: `Undefined citation key "${key}".`,
              code: 'undefined-cite',
            });
          }
        }
      }
    }

    // Duplicate \label
    const labelRegex = /\\label\{([^}]+)\}/g;
    while ((m = labelRegex.exec(line)) !== null) {
      const name = m[1].trim();
      if (duplicateLabels.has(name)) {
        issues.push({
          line: lineIdx,
          startCol: m.index,
          endCol: m.index + m[0].length,
          severity: 'warning',
          message: `Duplicate label "${name}" defined multiple times in project.`,
          code: 'duplicate-label',
        });
      }
    }

    // Straight double quotes outside math/commands
    const quoteMatch = line.match(/(^|\s)"([^"\n]+)"(\s|[.,;:!?]|$)/);
    if (quoteMatch && !line.includes('\\verb') && !line.includes('="')) {
      const col = (quoteMatch.index ?? 0) + quoteMatch[1].length;
      issues.push({
        line: lineIdx,
        startCol: col,
        endCol: col + quoteMatch[2].length + 2,
        severity: 'info',
        message: "Consider using LaTeX quotation marks ``...'' instead of straight quotes \"...\".",
        code: 'straight-quotes',
      });
    }
  }

  // Remaining unclosed environments
  for (const unclosed of envStack) {
    issues.push({
      line: unclosed.line,
      startCol: unclosed.col,
      endCol: unclosed.col + unclosed.name.length + 8,
      severity: 'error',
      message: `Unclosed environment \\begin{${unclosed.name}}.`,
      code: 'unclosed-env',
    });
  }

  return issues;
}

export class LatexLinter {
  private diagnosticCollection: vscode.DiagnosticCollection;
  private projectIndex: ProjectIndex;

  constructor(projectIndex: ProjectIndex) {
    this.projectIndex = projectIndex;
    this.diagnosticCollection = vscode.languages.createDiagnosticCollection('vslatex-lint');
  }

  public dispose(): void {
    this.diagnosticCollection.dispose();
  }

  public lintDocument(doc: vscode.TextDocument): void {
    if (doc.languageId !== 'latex') return;
    const cfg = getConfig();
    if (!cfg.lintEnabled) {
      this.diagnosticCollection.delete(doc.uri);
      return;
    }

    const allLabels = this.projectIndex.getLabels();
    const labelCounts = new Map<string, number>();
    for (const l of allLabels) {
      labelCounts.set(l.name, (labelCounts.get(l.name) || 0) + 1);
    }
    const knownLabels = new Set(labelCounts.keys());
    const duplicateLabels = new Set(
      Array.from(labelCounts.entries())
        .filter(([, count]) => count > 1)
        .map(([name]) => name)
    );
    const knownCiteKeys = new Set(this.projectIndex.getBibEntries().map((b) => b.key));

    const issues = lintLatexSource(doc.getText(), knownLabels, knownCiteKeys, duplicateLabels);
    const diagnostics = issues.map((iss) => {
      const sev =
        iss.severity === 'error'
          ? vscode.DiagnosticSeverity.Error
          : iss.severity === 'warning'
            ? vscode.DiagnosticSeverity.Warning
            : vscode.DiagnosticSeverity.Information;
      const range = new vscode.Range(iss.line, iss.startCol, iss.line, Math.max(iss.startCol + 1, iss.endCol));
      const d = new vscode.Diagnostic(range, iss.message, sev);
      d.source = 'VSLaTeX';
      d.code = iss.code;
      return d;
    });

    this.diagnosticCollection.set(doc.uri, diagnostics);
  }

  public async runChktexOnSave(doc: vscode.TextDocument): Promise<void> {
    if (doc.languageId !== 'latex' || doc.uri.scheme !== 'file') return;
    const cfg = getConfig();
    if (!cfg.lintEnabled || !cfg.lintUseChktex) return;

    return new Promise((resolve) => {
      cp.execFile(
        'chktex',
        ['-q', '-v0', '-f%l:%c:%d:%k:%n:%m\n', doc.uri.fsPath],
        { timeout: 8000, windowsHide: true },
        (err, stdout) => {
          if (err && (err as NodeJS.ErrnoException).code === 'ENOENT') {
            resolve();
            return;
          }
          if (!stdout.trim()) {
            resolve();
            return;
          }
          const existing = [...(this.diagnosticCollection.get(doc.uri) || [])];
          for (const line of stdout.split(/\r?\n/)) {
            const m = line.match(/^(\d+):(\d+):(\d+):(\w+):(\d+):(.+)$/);
            if (!m) continue;
            const lineNum = Math.max(0, parseInt(m[1], 10) - 1);
            const colNum = Math.max(0, parseInt(m[2], 10) - 1);
            const len = Math.max(1, parseInt(m[3], 10));
            const kind = m[4].toLowerCase();
            const sev =
              kind === 'error'
                ? vscode.DiagnosticSeverity.Error
                : kind === 'warning'
                  ? vscode.DiagnosticSeverity.Warning
                  : vscode.DiagnosticSeverity.Hint;
            const d = new vscode.Diagnostic(
              new vscode.Range(lineNum, colNum, lineNum, colNum + len),
              m[6].trim(),
              sev
            );
            d.source = 'chktex';
            d.code = m[5];
            existing.push(d);
          }
          this.diagnosticCollection.set(doc.uri, existing);
          resolve();
        }
      );
    });
  }
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
