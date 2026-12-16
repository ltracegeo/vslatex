import * as vscode from 'vscode';
import { stripLatexComment } from '../core/projectIndex';

const SECTION_LEVELS: Record<string, number> = {
  part: 0,
  chapter: 1,
  section: 2,
  subsection: 3,
  subsubsection: 4,
  paragraph: 5,
};

export class LatexFoldingProvider implements vscode.FoldingRangeProvider {
  public provideFoldingRanges(document: vscode.TextDocument): vscode.FoldingRange[] {
    const ranges: vscode.FoldingRange[] = [];
    const envStack: Array<{ name: string; line: number }> = [];
    const secStack: Array<{ level: number; line: number }> = [];

    let commentStart = -1;

    for (let i = 0; i < document.lineCount; i++) {
      const raw = document.lineAt(i).text;
      const trimmed = raw.trim();

      // Multi-line comment blocks
      if (trimmed.startsWith('%')) {
        if (commentStart === -1) commentStart = i;
        continue;
      } else if (commentStart !== -1) {
        if (i - 1 > commentStart) {
          ranges.push(new vscode.FoldingRange(commentStart, i - 1, vscode.FoldingRangeKind.Comment));
        }
        commentStart = -1;
      }

      const line = stripLatexComment(raw);

      // Environments
      const beginMatch = line.match(/\\begin\{([^}]+)\}/);
      if (beginMatch && !line.includes(`\\end{${beginMatch[1]}}`)) {
        envStack.push({ name: beginMatch[1], line: i });
      }
      const endMatch = line.match(/\\end\{([^}]+)\}/);
      if (endMatch) {
        for (let k = envStack.length - 1; k >= 0; k--) {
          if (envStack[k].name === endMatch[1]) {
            const start = envStack[k].line;
            envStack.splice(k, 1);
            if (i > start) {
              ranges.push(new vscode.FoldingRange(start, i));
            }
            break;
          }
        }
      }

      // Sections
      const secMatch = line.match(/\\(part|chapter|section|subsection|subsubsection|paragraph)\*?(?:\[[^\]]*\])?\{/);
      if (secMatch) {
        const level = SECTION_LEVELS[secMatch[1]] ?? 2;
        while (secStack.length > 0 && secStack[secStack.length - 1].level >= level) {
          const prev = secStack.pop()!;
          if (i - 1 > prev.line) {
            ranges.push(new vscode.FoldingRange(prev.line, i - 1));
          }
        }
        secStack.push({ level, line: i });
      }

      // Close open sections at \end{document}
      if (/\\end\{document\}/.test(line)) {
        while (secStack.length > 0) {
          const prev = secStack.pop()!;
          if (i - 1 > prev.line) {
            ranges.push(new vscode.FoldingRange(prev.line, i - 1));
          }
        }
      }
    }

    // Close trailing sections
    const lastLine = document.lineCount - 1;
    while (secStack.length > 0) {
      const prev = secStack.pop()!;
      if (lastLine > prev.line) {
        ranges.push(new vscode.FoldingRange(prev.line, lastLine));
      }
    }

    return ranges;
  }
}
