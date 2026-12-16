import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { getConfig } from '../config';
import { formatBibEntryMarkdown } from '../core/bibParser';
import { buildColorSwatchDataUri, DefineInfo } from '../core/definesParser';
import { MathRenderer } from '../core/mathRenderer';
import { ProjectIndex } from '../core/projectIndex';
import { findBracedArgAtPosition } from './definitionProvider';

const MATH_ENVS = ['equation', 'equation*', 'align', 'align*', 'gather', 'gather*', 'multline', 'multline*', 'displaymath'];

export class LatexHoverProvider implements vscode.HoverProvider {
  constructor(
    private projectIndex: ProjectIndex,
    private mathRenderer: MathRenderer
  ) {}

  public provideHover(
    document: vscode.TextDocument,
    position: vscode.Position
  ): vscode.Hover | null {
    const line = document.lineAt(position.line).text;
    const col = position.character;

    // 1. Citation hover -> formatted BibTeX entry
    const citeKey = findBracedArgAtPosition(
      line,
      col,
      /\\(?:cite|citep|citet|autocite|parencite|textcite|footcite|citeauthor|citeyear)\*?(?:\[[^\]]*\]){0,2}\{([^}]+)\}/g
    );
    if (citeKey) {
      const entry = this.projectIndex.getBibEntry(citeKey);
      if (entry) {
        const md = new vscode.MarkdownString(formatBibEntryMarkdown(entry));
        md.isTrusted = true;
        return new vscode.Hover(md);
      }
    }

    // 2. Reference hover -> surrounding context of \label
    const refName = findBracedArgAtPosition(
      line,
      col,
      /\\(?:ref|eqref|pageref|autoref|nameref|cref|Cref|vref)\{([^}]+)\}/g
    );
    if (refName) {
      const labels = this.projectIndex.getLabelByName(refName);
      if (labels.length > 0) {
        const lbl = labels[0];
        const md = new vscode.MarkdownString(
          `**Label \`${lbl.name}\`** (${lbl.kind}) — *${path.basename(lbl.file)}:${lbl.line + 1}*\n\n\`\`\`latex\n${lbl.context}\n\`\`\``
        );
        return new vscode.Hover(md);
      }
    }

    // 3. Image hover -> file size & path info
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
          const full = path.resolve(dir, imgTarget + ext);
          if (fs.existsSync(full)) {
            const stat = fs.statSync(full);
            const kb = (stat.size / 1024).toFixed(1);
            const md = new vscode.MarkdownString(`**Image:** \`${path.basename(full)}\` (${kb} KB)\n\nPath: \`${full}\``);
            return new vscode.Hover(md);
          }
        }
      }
    }

    // 4. Indexed defines hover (colors with live swatch, macros, TikZ styles, environments, theorems, functions, etc.)
    const cmdRange = document.getWordRangeAtPosition(position, /\\[a-zA-Z@]+/);
    if (cmdRange) {
      const cmd = document.getText(cmdRange);
      const def = this.projectIndex.getDefine(cmd);
      if (def) {
        return new vscode.Hover(formatDefineHover(def), cmdRange);
      }
      const custom = this.projectIndex.getCustomCommand(cmd);
      if (custom) {
        const md = new vscode.MarkdownString(
          `**Custom Macro** \`${custom.name}\`${custom.argCount > 0 ? ` (${custom.argCount} args)` : ''}\n\n\`\`\`latex\n${custom.definition}\n\`\`\`\nDefined in *${path.basename(custom.file)}:${custom.line + 1}*`
        );
        return new vscode.Hover(md, cmdRange);
      }
    }

    const identRange = document.getWordRangeAtPosition(position, /[a-zA-Z][a-zA-Z0-9_:-]*/);
    if (identRange) {
      const ident = document.getText(identRange);
      const def = this.projectIndex.getDefine(ident);
      if (def) {
        return new vscode.Hover(formatDefineHover(def), identRange);
      }
    }

    // 5. Live MathJax SVG Preview on hovering math expressions
    const cfg = getConfig();
    if (cfg.hoverMathPreview) {
      const mathExpr = extractMathAtPosition(document, position);
      if (mathExpr) {
        const isDark =
          vscode.window.activeColorTheme.kind === vscode.ColorThemeKind.Dark ||
          vscode.window.activeColorTheme.kind === vscode.ColorThemeKind.HighContrast;
        const dataUri = this.mathRenderer.renderToDataUri(mathExpr.tex, mathExpr.display, isDark);
        if (dataUri) {
          const md = new vscode.MarkdownString(`![Math Preview](${dataUri})`);
          md.isTrusted = true;
          return new vscode.Hover(md, mathExpr.range);
        }
      }
    }

    return null;
  }
}

function formatDefineHover(def: DefineInfo): vscode.MarkdownString {
  const kindLabel: Record<DefineInfo['kind'], string> = {
    color: 'Color',
    command: 'Command',
    environment: 'Environment',
    theorem: 'Theorem',
    counter: 'Counter',
    length: 'Length',
    tikzstyle: 'TikZ Style',
    function: 'PGF Function',
    acronym: 'Acronym',
  };

  const parts: string[] = [];
  if (def.kind === 'color' && def.colorHex) {
    const swatchUri = buildColorSwatchDataUri(def.colorHex);
    parts.push(`![swatch](${swatchUri}) **${kindLabel[def.kind]}** \`${def.name}\` — \`${def.value}\``);
  } else {
    parts.push(`**${kindLabel[def.kind]}** \`${def.name}\`${def.value ? ` — *${def.value}*` : ''}`);
  }

  parts.push(`\`\`\`latex\n${def.declaration}\n\`\`\``);
  parts.push(`Defined in *${path.basename(def.file)}:${def.line + 1}*`);

  const md = new vscode.MarkdownString(parts.join('\n\n'));
  md.isTrusted = true;
  return md;
}

function extractMathAtPosition(
  document: vscode.TextDocument,
  position: vscode.Position
): { tex: string; display: boolean; range: vscode.Range } | null {
  const lineText = document.lineAt(position.line).text;
  const col = position.character;

  // Check inline $...$ or \(...\) on the current line
  const inlineRegex = /(?<!\\)\$(?!\$)([^$\n]+?)(?<!\\)\$|\\\((.+?)\\\)/g;
  let m: RegExpExecArray | null;
  while ((m = inlineRegex.exec(lineText)) !== null) {
    if (col >= m.index && col <= m.index + m[0].length) {
      const tex = m[1] ?? m[2];
      return {
        tex,
        display: false,
        range: new vscode.Range(position.line, m.index, position.line, m.index + m[0].length),
      };
    }
  }

  // Check multi-line $$...$$, \[...\], or math environments around current line (window of ±25 lines)
  const startLine = Math.max(0, position.line - 25);
  const endLine = Math.min(document.lineCount - 1, position.line + 25);
  const windowRange = new vscode.Range(startLine, 0, endLine, document.lineAt(endLine).text.length);
  const windowText = document.getText(windowRange);
  const cursorOffset = document.offsetAt(position) - document.offsetAt(windowRange.start);

  const envAlternation = MATH_ENVS.map((e) => e.replace('*', '\\*')).join('|');
  const displayRegex = new RegExp(
    `\\$\\$([\\s\\S]+?)\\$\\$|\\\\\\[([\\s\\S]+?)\\\\\\]|\\\\begin\\{(${envAlternation})\\}([\\s\\S]+?)\\\\end\\{\\3\\}`,
    'g'
  );

  while ((m = displayRegex.exec(windowText)) !== null) {
    const mStart = m.index;
    const mEnd = m.index + m[0].length;
    if (cursorOffset >= mStart && cursorOffset <= mEnd) {
      const tex = m[1] ?? m[2] ?? (m[3] ? `\\begin{${m[3]}}${m[4]}\\end{${m[3]}}` : '');
      if (!tex.trim()) return null;
      const baseOffset = document.offsetAt(windowRange.start);
      return {
        tex,
        display: true,
        range: new vscode.Range(document.positionAt(baseOffset + mStart), document.positionAt(baseOffset + mEnd)),
      };
    }
  }

  return null;
}
