import * as fs from 'fs';
import * as vscode from 'vscode';
import { ProjectIndex } from '../core/projectIndex';
import { findBracedArgAtPosition } from './definitionProvider';

export class LatexReferenceProvider implements vscode.ReferenceProvider {
  constructor(private projectIndex: ProjectIndex) {}

  public provideReferences(
    document: vscode.TextDocument,
    position: vscode.Position
  ): vscode.Location[] {
    const line = document.lineAt(position.line).text;
    const col = position.character;

    const labelTarget = findBracedArgAtPosition(
      line,
      col,
      /\\(?:label|ref|eqref|pageref|autoref|nameref|cref|Cref|vref)\{([^}]+)\}/g
    );
    if (labelTarget) {
      return this.searchAcrossProject(
        new RegExp(`\\\\(?:label|ref|eqref|pageref|autoref|nameref|cref|Cref|vref)\\{[^}]*\\b${escapeRegex(labelTarget)}\\b[^}]*\\}`, 'g')
      );
    }

    const citeTarget = findBracedArgAtPosition(
      line,
      col,
      /\\(?:cite|citep|citet|autocite|parencite|textcite|footcite|citeauthor|citeyear)\*?(?:\[[^\]]*\]){0,2}\{([^}]+)\}/g
    );
    if (citeTarget) {
      return this.searchAcrossProject(
        new RegExp(`\\\\(?:cite|citep|citet|autocite|parencite|textcite|footcite|citeauthor|citeyear)\\*?(?:\\[[^\\]]*\\]){0,2}\\{[^}]*\\b${escapeRegex(citeTarget)}\\b[^}]*\\}`, 'g')
      );
    }

    // Indexed defines (e.g. ph4breakout, \colorsquare, abstractbox)
    const cmdRange = document.getWordRangeAtPosition(position, /\\[a-zA-Z@]+/);
    if (cmdRange) {
      const cmd = document.getText(cmdRange);
      if (this.projectIndex.getDefine(cmd)) {
        return this.searchAcrossProject(new RegExp(`${escapeRegex(cmd)}(?![a-zA-Z@])`, 'g'));
      }
    }

    const identRange = document.getWordRangeAtPosition(position, /[a-zA-Z][a-zA-Z0-9_:-]*/);
    if (identRange) {
      const ident = document.getText(identRange);
      if (this.projectIndex.getDefine(ident)) {
        return this.searchAcrossProject(new RegExp(`\\b${escapeRegex(ident)}\\b`, 'g'));
      }
    }

    return [];
  }

  private searchAcrossProject(pattern: RegExp): vscode.Location[] {
    const locations: vscode.Location[] = [];
    for (const filePath of this.projectIndex.getProjectFiles()) {
      let content = '';
      const openDoc = vscode.workspace.textDocuments.find(
        (d) => d.uri.scheme === 'file' && d.uri.fsPath === filePath
      );
      if (openDoc) {
        content = openDoc.getText();
      } else {
        try {
          content = fs.readFileSync(filePath, 'utf8');
        } catch {
          continue;
        }
      }

      const lines = content.replace(/\r\n/g, '\n').split('\n');
      for (let i = 0; i < lines.length; i++) {
        pattern.lastIndex = 0;
        let m: RegExpExecArray | null;
        while ((m = pattern.exec(lines[i])) !== null) {
          locations.push(
            new vscode.Location(
              vscode.Uri.file(filePath),
              new vscode.Range(i, m.index, i, m.index + m[0].length)
            )
          );
        }
      }
    }
    return locations;
  }
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
