import * as vscode from 'vscode';
import { stripLatexComment } from './projectIndex';

/**
 * Pure TypeScript LaTeX document formatter.
 * Indents nested \begin{...}...\end{...} blocks (excluding document and verbatim),
 * preserves verbatim content untouched, and trims trailing whitespace.
 */
export function formatLatexSource(source: string, indentStr = '  '): string {
  const lines = source.replace(/\r\n/g, '\n').split('\n');
  const out: string[] = [];
  let indentLevel = 0;
  let inVerbatim = false;
  let verbatimEnv = '';

  const NO_INDENT_ENVS = new Set(['document']);
  const VERBATIM_ENVS = new Set(['verbatim', 'verbatim*', 'lstlisting', 'minted', 'Verbatim']);

  for (const rawLine of lines) {
    if (inVerbatim) {
      out.push(rawLine);
      if (new RegExp(`\\\\end\\{${verbatimEnv.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\}`).test(rawLine)) {
        inVerbatim = false;
        verbatimEnv = '';
      }
      continue;
    }

    const trimmed = rawLine.trim();
    if (trimmed === '') {
      out.push('');
      continue;
    }

    const codeOnly = stripLatexComment(trimmed);

    // Count \end{...} at start of line (dedent before emitting)
    const leadingEnd = codeOnly.match(/^\\end\{([^}]+)\}/);
    if (leadingEnd && !NO_INDENT_ENVS.has(leadingEnd[1].trim())) {
      indentLevel = Math.max(0, indentLevel - 1);
    }

    // \item inside lists stays at current indent; continuation lines align cleanly
    out.push(indentStr.repeat(indentLevel) + trimmed);

    // Check verbatim start
    const beginMatch = codeOnly.match(/\\begin\{([^}]+)\}/g);
    const endMatch = codeOnly.match(/\\end\{([^}]+)\}/g);

    const opens: string[] = (beginMatch || [])
      .map((s) => s.slice(7, -1).trim())
      .filter((e) => !NO_INDENT_ENVS.has(e));
    const closes: string[] = (endMatch || [])
      .map((s) => s.slice(5, -1).trim())
      .filter((e) => !NO_INDENT_ENVS.has(e));

    // Subtract leadingEnd already accounted for
    const netOpens = opens.length - (closes.length - (leadingEnd && !NO_INDENT_ENVS.has(leadingEnd[1].trim()) ? 1 : 0));
    indentLevel = Math.max(0, indentLevel + netOpens);

    for (const o of opens) {
      if (VERBATIM_ENVS.has(o) && !closes.includes(o)) {
        inVerbatim = true;
        verbatimEnv = o;
        break;
      }
    }
  }

  return out.join('\n');
}

export class LatexFormattingProvider implements vscode.DocumentFormattingEditProvider {
  public provideDocumentFormattingEdits(
    document: vscode.TextDocument,
    options: vscode.FormattingOptions
  ): vscode.TextEdit[] {
    const indentStr = options.insertSpaces ? ' '.repeat(options.tabSize) : '\t';
    const original = document.getText();
    const formatted = formatLatexSource(original, indentStr);
    if (formatted === original) return [];
    const fullRange = new vscode.Range(
      document.positionAt(0),
      document.positionAt(original.length)
    );
    return [vscode.TextEdit.replace(fullRange, formatted)];
  }
}
