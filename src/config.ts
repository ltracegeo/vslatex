import * as vscode from 'vscode';

export type CompilerEngine = 'pdflatex' | 'xelatex' | 'lualatex' | 'latex' | 'tectonic';
export type BibEngine = 'auto' | 'bibtex' | 'biber';
export type AutoCompileMode = 'onSave' | 'onType' | 'off';
export type PdfTheme = 'light' | 'dark' | 'sepia';

export interface VSLaTeXConfig {
  engine: CompilerEngine;
  useLatexmk: boolean;
  bibEngine: BibEngine;
  autoCompile: AutoCompileMode;
  autoCompileDebounceMs: number;
  fastDraftMode: boolean;
  stopOnFirstError: boolean;
  shellEscape: boolean;
  outputDirectory: string;
  mainFile: string;
  extraArgs: string[];
  customTexBinDir: string;
  pdfDefaultZoom: string;
  pdfTheme: PdfTheme;
  pdfOpenOnCompile: boolean;
  lintEnabled: boolean;
  lintUseChktex: boolean;
  hoverMathPreview: boolean;
  autoCloseEnvironment: boolean;
  smartItemEnter: boolean;
  autoSnapshotOnCompile: boolean;
  autoCheckpointOnExternalEdit: boolean;
  maxSnapshots: number;
  commentsEnabled: boolean;
  commentsAuthorName: string;
  commentsShowResolved: boolean;
}

export function getConfig(): VSLaTeXConfig {
  const cfg = vscode.workspace.getConfiguration('vslatex');
  return {
    engine: cfg.get<CompilerEngine>('compiler.engine', 'pdflatex'),
    useLatexmk: cfg.get<boolean>('compiler.useLatexmk', true),
    bibEngine: cfg.get<BibEngine>('compiler.bibEngine', 'auto'),
    autoCompile: cfg.get<AutoCompileMode>('compiler.autoCompile', 'onSave'),
    autoCompileDebounceMs: cfg.get<number>('compiler.autoCompileDebounceMs', 1500),
    fastDraftMode: cfg.get<boolean>('compiler.fastDraftMode', false),
    stopOnFirstError: cfg.get<boolean>('compiler.stopOnFirstError', false),
    shellEscape: cfg.get<boolean>('compiler.shellEscape', false),
    outputDirectory: cfg.get<string>('compiler.outputDirectory', '.out'),
    mainFile: cfg.get<string>('compiler.mainFile', ''),
    extraArgs: cfg.get<string[]>('compiler.extraArgs', []),
    customTexBinDir: cfg.get<string>('compiler.customTexBinDir', ''),
    pdfDefaultZoom: cfg.get<string>('pdf.defaultZoom', 'page-width'),
    pdfTheme: cfg.get<PdfTheme>('pdf.theme', 'light'),
    pdfOpenOnCompile: cfg.get<boolean>('pdf.openOnCompile', true),
    lintEnabled: cfg.get<boolean>('lint.enabled', true),
    lintUseChktex: cfg.get<boolean>('lint.useChktex', true),
    hoverMathPreview: cfg.get<boolean>('hover.mathPreview', true),
    autoCloseEnvironment: cfg.get<boolean>('editor.autoCloseEnvironment', true),
    smartItemEnter: cfg.get<boolean>('editor.smartItemEnter', true),
    autoSnapshotOnCompile: cfg.get<boolean>('history.autoSnapshotOnCompile', false),
    autoCheckpointOnExternalEdit: cfg.get<boolean>('history.autoCheckpointOnExternalEdit', true),
    maxSnapshots: cfg.get<number>('history.maxSnapshots', 50),
    commentsEnabled: cfg.get<boolean>('comments.enabled', true),
    commentsAuthorName: cfg.get<string>('comments.authorName', ''),
    commentsShowResolved: cfg.get<boolean>('comments.showResolved', false),
  };
}

export async function updateConfig<K extends string>(
  section: K,
  value: unknown,
  target: vscode.ConfigurationTarget = vscode.ConfigurationTarget.Workspace
): Promise<void> {
  const cfg = vscode.workspace.getConfiguration('vslatex');
  const hasWorkspace = (vscode.workspace.workspaceFolders?.length ?? 0) > 0;
  await cfg.update(section, value, hasWorkspace ? target : vscode.ConfigurationTarget.Global);
}
