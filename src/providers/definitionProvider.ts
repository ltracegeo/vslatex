import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { ProjectIndex } from '../core/projectIndex';

export class LatexDefinitionProvider implements vscode.DefinitionProvider {
  constructor(private projectIndex: ProjectIndex) {}

  public provideDefinition(
    document: vscode.TextDocument,
    position: vscode.Position
  ): vscode.Location | vscode.Location[] | null {
    const line = document.lineAt(position.line).text;
    const col = position.character;

    // 1. \ref{label} -> \label{label}
    const refTarget = findBracedArgAtPosition(
      line,
      col,
      /\\(?:ref|eqref|pageref|autoref|nameref|cref|Cref|vref)\{([^}]+)\}/g
    );
    if (refTarget) {
      const labels = this.projectIndex.getLabelByName(refTarget);
      if (labels.length > 0) {
        return labels.map(
          (l) => new vscode.Location(vscode.Uri.file(l.file), new vscode.Position(l.line, 0))
        );
      }
    }

    // 2. \cite{key} -> .bib entry
    const citeTarget = findBracedArgAtPosition(
      line,
      col,
      /\\(?:cite|citep|citet|autocite|parencite|textcite|footcite|citeauthor|citeyear)\*?(?:\[[^\]]*\]){0,2}\{([^}]+)\}/g
    );
    if (citeTarget) {
      const entry = this.projectIndex.getBibEntry(citeTarget);
      if (entry && entry.file) {
        return new vscode.Location(vscode.Uri.file(entry.file), new vscode.Position(entry.line, 0));
      }
    }

    // 3. \input{file} / \include{file} / \subfile{file}
    const inputTarget = findBracedArgAtPosition(
      line,
      col,
      /\\(?:input|include|subfile)\{([^}]+)\}/g
    );
    if (inputTarget) {
      const withExt = inputTarget.endsWith('.tex') ? inputTarget : `${inputTarget}.tex`;
      const baseDirs = [path.dirname(document.uri.fsPath)];
      const main = this.projectIndex.getMainFile();
      if (main) baseDirs.push(path.dirname(main));
      for (const dir of baseDirs) {
        const candidate = path.resolve(dir, withExt);
        if (fs.existsSync(candidate)) {
          return new vscode.Location(vscode.Uri.file(candidate), new vscode.Position(0, 0));
        }
      }
    }

    // 4. \includegraphics{file}
    const imgTarget = findBracedArgAtPosition(
      line,
      col,
      /\\includegraphics(?:\[[^\]]*\])?\{([^}]+)\}/g
    );
    if (imgTarget) {
      const baseDirs = [path.dirname(document.uri.fsPath)];
      const main = this.projectIndex.getMainFile();
      if (main) baseDirs.push(path.dirname(main));
      const exts = ['', '.png', '.jpg', '.jpeg', '.pdf', '.svg', '.eps'];
      for (const dir of baseDirs) {
        for (const ext of exts) {
          const candidate = path.resolve(dir, imgTarget + ext);
          if (fs.existsSync(candidate)) {
            return new vscode.Location(vscode.Uri.file(candidate), new vscode.Position(0, 0));
          }
        }
      }
    }

    // 5. Indexed defines: backslash commands (\foo, \colorsquare) or bare names (ph4breakout, ltracecolor, abstractbox, gauss)
    const cmdRange = document.getWordRangeAtPosition(position, /\\[a-zA-Z@]+/);
    if (cmdRange) {
      const cmdName = document.getText(cmdRange);
      const def = this.projectIndex.getDefine(cmdName);
      if (def) {
        return new vscode.Location(vscode.Uri.file(def.file), new vscode.Position(def.line, 0));
      }
      const custom = this.projectIndex.getCustomCommand(cmdName);
      if (custom) {
        return new vscode.Location(vscode.Uri.file(custom.file), new vscode.Position(custom.line, 0));
      }
    }

    const identRange = document.getWordRangeAtPosition(position, /[a-zA-Z][a-zA-Z0-9_:-]*/);
    if (identRange) {
      const ident = document.getText(identRange);
      const def = this.projectIndex.getDefine(ident);
      if (def) {
        return new vscode.Location(vscode.Uri.file(def.file), new vscode.Position(def.line, 0));
      }
    }

    return null;
  }
}

export function findBracedArgAtPosition(
  line: string,
  col: number,
  regex: RegExp
): string | null {
  let m: RegExpExecArray | null;
  while ((m = regex.exec(line)) !== null) {
    const start = m.index;
    const end = start + m[0].length;
    if (col >= start && col <= end) {
      const argContent = m[1];
      const argStart = line.indexOf(argContent, start);
      // Handle comma-separated keys like \cite{a, b}
      if (argContent.includes(',')) {
        let offset = argStart;
        for (const part of argContent.split(',')) {
          const partEnd = offset + part.length;
          if (col >= offset && col <= partEnd) {
            return part.trim();
          }
          offset = partEnd + 1;
        }
      }
      return argContent.trim();
    }
  }
  return null;
}
