import * as vscode from 'vscode';
import { stripLatexComment } from '../core/projectIndex';

const SECTION_LEVELS: Record<string, number> = {
  part: 0,
  chapter: 1,
  section: 2,
  subsection: 3,
  subsubsection: 4,
  paragraph: 5,
  subparagraph: 6,
};

export class LatexDocumentSymbolProvider implements vscode.DocumentSymbolProvider {
  public provideDocumentSymbols(document: vscode.TextDocument): vscode.DocumentSymbol[] {
    const roots: vscode.DocumentSymbol[] = [];
    const stack: Array<{ level: number; symbol: vscode.DocumentSymbol }> = [];

    for (let i = 0; i < document.lineCount; i++) {
      const raw = document.lineAt(i).text;
      const line = stripLatexComment(raw);

      const secMatch = line.match(
        /\\(part|chapter|section|subsection|subsubsection|paragraph|subparagraph)\*?(?:\[[^\]]*\])?\{([^}]*)\}/
      );
      if (secMatch) {
        const cmd = secMatch[1];
        const title = secMatch[2].trim() || '(Untitled)';
        const level = SECTION_LEVELS[cmd] ?? 2;
        const range = document.lineAt(i).range;
        const sym = new vscode.DocumentSymbol(
          title,
          `\\${cmd}`,
          vscode.SymbolKind.Namespace,
          range,
          range
        );

        while (stack.length > 0 && stack[stack.length - 1].level >= level) {
          stack.pop();
        }
        if (stack.length === 0) {
          roots.push(sym);
        } else {
          stack[stack.length - 1].symbol.children.push(sym);
        }
        stack.push({ level, symbol: sym });
        continue;
      }

      // Include figures, tables, equations as leaf symbols
      const envMatch = line.match(/\\begin\{(figure|table|equation|align|theorem|lemma|definition)\*?\}/);
      if (envMatch) {
        const envName = envMatch[1];
        const range = document.lineAt(i).range;
        const kind =
          envName === 'figure'
            ? vscode.SymbolKind.File
            : envName === 'table'
              ? vscode.SymbolKind.Struct
              : vscode.SymbolKind.Function;
        const sym = new vscode.DocumentSymbol(envName, `Line ${i + 1}`, kind, range, range);
        if (stack.length > 0) {
          stack[stack.length - 1].symbol.children.push(sym);
        } else {
          roots.push(sym);
        }
      }
    }

    return roots;
  }
}
