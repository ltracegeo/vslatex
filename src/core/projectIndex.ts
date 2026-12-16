import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { BibEntry, parseBibTeX } from './bibParser';
import { DefineInfo, extractDefinesFromLatex } from './definesParser';
import { getConfig } from '../config';

export interface LabelInfo {
  name: string;
  file: string;
  line: number; // 0-based
  context: string; // surrounding snippet
  kind: 'section' | 'equation' | 'figure' | 'table' | 'other';
}

export interface SectionInfo {
  level: number; // 0=part, 1=chapter, 2=section, 3=subsection, 4=subsubsection, 5=paragraph
  command: string;
  title: string;
  file: string;
  line: number; // 0-based
  children: SectionInfo[];
}

export interface CustomCommandInfo {
  name: string;
  argCount: number;
  definition: string;
  file: string;
  line: number; // 0-based
}

export interface ProjectFileNode {
  file: string;
  includes: string[];
}

const SECTION_LEVELS: Record<string, number> = {
  part: 0,
  chapter: 1,
  section: 2,
  subsection: 3,
  subsubsection: 4,
  paragraph: 5,
  subparagraph: 6,
};

/**
 * Multi-file LaTeX project indexer.
 * Tracks main .tex file, included .tex files, labels, citations, sections,
 * custom commands, BibTeX entries, and image assets.
 */
export class ProjectIndex {
  private labels = new Map<string, LabelInfo[]>();
  private bibEntries = new Map<string, BibEntry>();
  private customCommands = new Map<string, CustomCommandInfo>();
  private defines = new Map<string, DefineInfo>();
  private outline: SectionInfo[] = [];
  private projectFiles: string[] = [];
  private bibFiles: string[] = [];
  private imageFiles: string[] = [];
  private mainFile: string | null = null;
  private _onDidUpdate = new vscode.EventEmitter<void>();
  public readonly onDidUpdate = this._onDidUpdate.event;

  public getMainFile(): string | null {
    return this.mainFile;
  }

  public setMainFile(filePath: string | null): void {
    this.mainFile = filePath ? path.resolve(filePath) : null;
  }

  public resetMainFile(): void {
    this.mainFile = null;
  }

  public getLabels(): LabelInfo[] {
    const all: LabelInfo[] = [];
    for (const arr of this.labels.values()) {
      all.push(...arr);
    }
    return all;
  }

  public getLabelByName(name: string): LabelInfo[] {
    return this.labels.get(name) || [];
  }

  public getBibEntries(): BibEntry[] {
    return Array.from(this.bibEntries.values());
  }

  public getBibEntry(key: string): BibEntry | undefined {
    return this.bibEntries.get(key);
  }

  public getCustomCommands(): CustomCommandInfo[] {
    return Array.from(this.customCommands.values());
  }

  public getCustomCommand(name: string): CustomCommandInfo | undefined {
    return this.customCommands.get(name);
  }

  public getDefines(): DefineInfo[] {
    return Array.from(this.defines.values());
  }

  public getDefine(name: string): DefineInfo | undefined {
    return this.defines.get(name);
  }

  public getOutline(): SectionInfo[] {
    return this.outline;
  }

  public getProjectFiles(): string[] {
    return this.projectFiles;
  }

  public getBibFiles(): string[] {
    return this.bibFiles;
  }

  public getImageFiles(): string[] {
    return this.imageFiles;
  }

  /**
   * Detects the main .tex file and keeps it sticky until the user changes it manually:
   * 1. Explicit `vslatex.compiler.mainFile` setting
   * 2. Existing selected/detected `this.mainFile` (if still present on disk)
   * 3. Initial auto-detection only:
   *    a. `%! TeX root = ...` magic comment or `\documentclass[../main.tex]{subfiles}`
   *    b. Workspace scan preferring `main.tex` or non-subfile `.tex` containing `\documentclass`
   *    c. Active `.tex` document as fallback
   */
  public async detectMainFile(activeDoc?: vscode.TextDocument): Promise<string | null> {
    const workspaceRoot = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
    const cfg = getConfig();

    // 1. Explicit setting always wins
    if (cfg.mainFile) {
      const resolved = path.isAbsolute(cfg.mainFile)
        ? cfg.mainFile
        : workspaceRoot
          ? path.resolve(workspaceRoot, cfg.mainFile)
          : cfg.mainFile;
      if (fs.existsSync(resolved)) {
        this.mainFile = path.resolve(resolved);
        return this.mainFile;
      }
    }

    // 2. Keep already-selected/detected main file sticky until manually changed
    if (this.mainFile && fs.existsSync(this.mainFile)) {
      return this.mainFile;
    }

    // 3a. Initial detection: magic comment %! TeX root or \documentclass[root]{subfiles}
    const doc = activeDoc || vscode.window.activeTextEditor?.document;
    if (doc && doc.uri.scheme === 'file' && doc.languageId === 'latex') {
      const text = doc.getText();
      const rootMatch = text.match(/^\s*%\s*!\s*TeX\s+root\s*=\s*(.+)$/im);
      if (rootMatch) {
        const target = path.resolve(path.dirname(doc.uri.fsPath), rootMatch[1].trim());
        if (fs.existsSync(target)) {
          this.mainFile = target;
          return target;
        }
      }

      const subfileMatch = text.match(/^\s*\\documentclass\[([^\]]+)\]\{subfiles\}/m);
      if (subfileMatch) {
        const rawRoot = subfileMatch[1].trim();
        const withExt = rawRoot.endsWith('.tex') ? rawRoot : `${rawRoot}.tex`;
        const target = path.resolve(path.dirname(doc.uri.fsPath), withExt);
        if (fs.existsSync(target)) {
          this.mainFile = target;
          return target;
        }
      }

      // Active file is a standalone root document (not a subfile)
      if (/^\s*\\documentclass\b/m.test(text) && !/\\documentclass(?:\[[^\]]*\])?\{subfiles\}/.test(text)) {
        this.mainFile = path.resolve(doc.uri.fsPath);
        return this.mainFile;
      }
    }

    // 3b. Scan workspace for non-subfile .tex files with \documentclass
    if (workspaceRoot) {
      const texUris = await vscode.workspace.findFiles(
        '**/*.tex',
        '{**/node_modules/**,**/.git/**,**/.vslatex-history/**,**/.out/**,**/dist/**}',
        200
      );
      const candidates: string[] = [];
      for (const uri of texUris) {
        try {
          const content = fs.readFileSync(uri.fsPath, 'utf8');
          if (
            /^\s*\\documentclass\b/m.test(content) &&
            !/\\documentclass(?:\[[^\]]*\])?\{subfiles\}/.test(content)
          ) {
            candidates.push(path.resolve(uri.fsPath));
          }
        } catch {
          // ignore unreadable files
        }
      }
      if (candidates.length > 0) {
        // Prefer main.tex at root
        const mainPreferred = candidates.find(
          (c) => path.basename(c).toLowerCase() === 'main.tex'
        );
        this.mainFile = mainPreferred || candidates[0];
        return this.mainFile;
      }
      if (texUris.length > 0) {
        this.mainFile = path.resolve(texUris[0].fsPath);
        return this.mainFile;
      }
    }

    if (doc && doc.uri.scheme === 'file' && doc.fileName.endsWith('.tex')) {
      this.mainFile = path.resolve(doc.uri.fsPath);
      return this.mainFile;
    }

    return this.mainFile;
  }

  public async rebuild(activeDoc?: vscode.TextDocument): Promise<void> {
    const main = await this.detectMainFile(activeDoc);
    this.labels.clear();
    this.bibEntries.clear();
    this.customCommands.clear();
    this.defines.clear();
    this.outline = [];
    this.projectFiles = [];
    this.bibFiles = [];
    this.imageFiles = [];

    const visitedTex = new Set<string>();
    const discoveredBib = new Set<string>();
    const flatSections: SectionInfo[] = [];

    const readText = (filePath: string): string | null => {
      // Prefer open dirty buffer in VS Code
      const openDoc = vscode.workspace.textDocuments.find(
        (d) => d.uri.scheme === 'file' && path.resolve(d.uri.fsPath) === path.resolve(filePath)
      );
      if (openDoc) return openDoc.getText();
      try {
        return fs.readFileSync(filePath, 'utf8');
      } catch {
        return null;
      }
    };

    const indexTexFile = (filePath: string) => {
      const abs = path.resolve(filePath);
      if (visitedTex.has(abs)) return;
      const content = readText(abs);
      if (content === null) return;

      visitedTex.add(abs);
      this.projectFiles.push(abs);
      const dir = path.dirname(abs);
      const lines = content.replace(/\r\n/g, '\n').split('\n');

      for (const def of extractDefinesFromLatex(content, abs)) {
        this.defines.set(def.name, def);
      }

      let currentEnv = '';

      for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
        const rawLine = lines[lineIdx];
        const line = stripLatexComment(rawLine);
        if (!line.trim()) continue;

        // Track environment for label kind classification
        const beginMatch = line.match(/\\begin\{([^}]+)\}/);
        if (beginMatch) currentEnv = beginMatch[1].replace(/\*$/, '');
        const endMatch = line.match(/\\end\{([^}]+)\}/);
        if (endMatch && endMatch[1].replace(/\*$/, '') === currentEnv) currentEnv = '';

        // Sections
        const secRegex = /\\(part|chapter|section|subsection|subsubsection|paragraph|subparagraph)\*?(?:\[[^\]]*\])?\{([^}]*)\}/g;
        let secM: RegExpExecArray | null;
        while ((secM = secRegex.exec(line)) !== null) {
          const cmd = secM[1];
          flatSections.push({
            level: SECTION_LEVELS[cmd] ?? 2,
            command: cmd,
            title: secM[2].trim() || '(Untitled)',
            file: abs,
            line: lineIdx,
            children: [],
          });
        }

        // Labels
        const labelRegex = /\\label\{([^}]+)\}/g;
        let labM: RegExpExecArray | null;
        while ((labM = labelRegex.exec(line)) !== null) {
          const name = labM[1].trim();
          const ctxStart = Math.max(0, lineIdx - 2);
          const ctxEnd = Math.min(lines.length - 1, lineIdx + 2);
          const context = lines.slice(ctxStart, ctxEnd + 1).join('\n').trim();
          let kind: LabelInfo['kind'] = 'other';
          if (name.startsWith('eq:') || ['equation', 'align', 'gather', 'multline'].includes(currentEnv)) {
            kind = 'equation';
          } else if (name.startsWith('fig:') || currentEnv === 'figure') {
            kind = 'figure';
          } else if (name.startsWith('tab:') || currentEnv === 'table') {
            kind = 'table';
          } else if (name.startsWith('sec:') || name.startsWith('subsec:') || name.startsWith('ch:')) {
            kind = 'section';
          }
          const arr = this.labels.get(name) || [];
          arr.push({ name, file: abs, line: lineIdx, context, kind });
          this.labels.set(name, arr);
        }

        // Custom commands (\newcommand, \renewcommand, \providecommand, \DeclareMathOperator)
        const cmdRegex = /\\(?:re|provide)?newcommand\*?\{?(\\[a-zA-Z]+)\}?(?:\[(\d+)\])?(?:\[[^\]]*\])?\{([^}]*)\}/g;
        let cmdM: RegExpExecArray | null;
        while ((cmdM = cmdRegex.exec(line)) !== null) {
          this.customCommands.set(cmdM[1], {
            name: cmdM[1],
            argCount: cmdM[2] ? parseInt(cmdM[2], 10) : 0,
            definition: cmdM[3],
            file: abs,
            line: lineIdx,
          });
        }

        const mathOpRegex = /\\DeclareMathOperator\*?\{(\\[a-zA-Z]+)\}\{([^}]*)\}/g;
        let opM: RegExpExecArray | null;
        while ((opM = mathOpRegex.exec(line)) !== null) {
          this.customCommands.set(opM[1], {
            name: opM[1],
            argCount: 0,
            definition: `\\operatorname{${opM[2]}}`,
            file: abs,
            line: lineIdx,
          });
        }

        // Bibliography declarations
        const bibRegex = /\\(?:bibliography|addbibresource)(?:\[[^\]]*\])?\{([^}]+)\}/g;
        let bibM: RegExpExecArray | null;
        while ((bibM = bibRegex.exec(line)) !== null) {
          for (const rawName of bibM[1].split(',')) {
            const trimmed = rawName.trim();
            if (!trimmed) continue;
            const withExt = trimmed.endsWith('.bib') ? trimmed : `${trimmed}.bib`;
            const resolved = path.resolve(dir, withExt);
            if (fs.existsSync(resolved)) {
              discoveredBib.add(resolved);
            } else if (main) {
              const fromMain = path.resolve(path.dirname(main), withExt);
              if (fs.existsSync(fromMain)) discoveredBib.add(fromMain);
            }
          }
        }

        // Follow \input, \include, \subfile
        const incRegex = /\\(?:input|include|subfile)\{([^}]+)\}/g;
        let incM: RegExpExecArray | null;
        while ((incM = incRegex.exec(line)) !== null) {
          const target = incM[1].trim();
          const withExt = target.endsWith('.tex') ? target : `${target}.tex`;
          const candidate1 = path.resolve(dir, withExt);
          const candidate2 = main ? path.resolve(path.dirname(main), withExt) : '';
          if (fs.existsSync(candidate1)) {
            indexTexFile(candidate1);
          } else if (candidate2 && fs.existsSync(candidate2)) {
            indexTexFile(candidate2);
          }
        }
      }
    };

    if (main) {
      indexTexFile(main);
    }

    // Also index any other open LaTeX files not yet visited
    for (const doc of vscode.workspace.textDocuments) {
      if (doc.uri.scheme === 'file' && doc.languageId === 'latex') {
        if (!visitedTex.has(path.resolve(doc.uri.fsPath))) {
          indexTexFile(doc.uri.fsPath);
        }
      }
    }

    // Scan workspace for .bib and image files
    if (vscode.workspace.workspaceFolders?.length) {
      const bibUris = await vscode.workspace.findFiles(
        '**/*.bib',
        '{**/node_modules/**,**/.git/**,**/.vslatex-history/**,**/.out/**}',
        100
      );
      for (const u of bibUris) discoveredBib.add(path.resolve(u.fsPath));

      const imgUris = await vscode.workspace.findFiles(
        '**/*.{png,jpg,jpeg,pdf,svg,eps,webp}',
        '{**/node_modules/**,**/.git/**,**/.vslatex-history/**,**/.out/**,**/dist/**}',
        300
      );
      this.imageFiles = imgUris.map((u) => path.resolve(u.fsPath));
    }

    // Parse all discovered .bib files
    this.bibFiles = Array.from(discoveredBib);
    for (const bf of this.bibFiles) {
      const content = readText(bf);
      if (!content) continue;
      for (const entry of parseBibTeX(content, bf)) {
        this.bibEntries.set(entry.key, entry);
      }
    }

    this.outline = buildSectionTree(flatSections);
    this._onDidUpdate.fire();
  }
}

export function stripLatexComment(line: string): string {
  for (let i = 0; i < line.length; i++) {
    if (line[i] === '%') {
      // Count preceding backslashes
      let bs = 0;
      let j = i - 1;
      while (j >= 0 && line[j] === '\\') {
        bs++;
        j--;
      }
      if (bs % 2 === 0) {
        return line.slice(0, i);
      }
    }
  }
  return line;
}

export function buildSectionTree(flat: SectionInfo[]): SectionInfo[] {
  const roots: SectionInfo[] = [];
  const stack: SectionInfo[] = [];

  for (const item of flat) {
    const node: SectionInfo = { ...item, children: [] };
    while (stack.length > 0 && stack[stack.length - 1].level >= node.level) {
      stack.pop();
    }
    if (stack.length === 0) {
      roots.push(node);
    } else {
      stack[stack.length - 1].children.push(node);
    }
    stack.push(node);
  }
  return roots;
}
