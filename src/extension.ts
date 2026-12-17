import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { CompilerEngine, getConfig, updateConfig } from './config';
import { LatexCompiler, CompileResult } from './core/compiler';
import { LatexFormattingProvider } from './core/formatter';
import { HistoryManager } from './core/historyManager';
import { LatexLinter } from './core/linter';
import { ParsedLog } from './core/logParser';
import { MathRenderer } from './core/mathRenderer';
import { ProjectIndex } from './core/projectIndex';
import { SyncTeXEngine } from './core/synctex';
import { runNewFromTemplateWizard } from './core/templates';
import { countLatexWords, countProjectWords } from './core/wordCount';
import { createProjectZip } from './core/zipExporter';
import { LatexCompletionProvider } from './providers/completionProvider';
import { LatexDefinitionProvider } from './providers/definitionProvider';
import { LatexDocumentSymbolProvider } from './providers/documentSymbolProvider';
import { LatexFoldingProvider } from './providers/foldingProvider';
import { LatexHoverProvider } from './providers/hoverProvider';
import { LatexReferenceProvider } from './providers/referenceProvider';
import {
  promptAndSurroundCommand,
  promptAndWrapEnvironment,
  registerSmartEditListeners,
  wrapSelectionWithCommand,
  wrapSelectionWithMath,
} from './providers/smartEditProvider';
import { BibTreeItem, BibTreeProvider, runAddCitationWizard } from './views/bibTreeProvider';
import { LatexCommentsController, VSLaTeXComment } from './views/commentsController';
import { CommentsTreeProvider, CommentThreadTreeItem } from './views/commentsTreeProvider';
import { CompilerViewProvider } from './views/compilerViewProvider';
import { runFigureWizard } from './views/figureWizard';
import {
  ChangedFileTreeItem,
  compareSnapshotWithCurrent,
  HistoryTreeProvider,
  openChangedFileDiff,
  openMultiFileCheckpointReview,
  SnapshotTreeItem,
} from './views/historyTreeProvider';
import { OutlineTreeProvider } from './views/outlineTreeProvider';
import { PdfViewerCallbacks, PdfViewerPanel } from './views/pdfViewerPanel';
import { SymbolPaletteProvider } from './views/symbolPaletteProvider';
import { TableWizardPanel } from './views/tableWizardPanel';

const LATEX_SELECTOR: vscode.DocumentSelector = [
  { language: 'latex', scheme: 'file' },
  { language: 'latex', scheme: 'untitled' },
];

export async function activate(context: vscode.ExtensionContext): Promise<void> {
  const outputChannel = vscode.window.createOutputChannel('VSLaTeX');
  const compileDiagnostics = vscode.languages.createDiagnosticCollection('vslatex-compile');

  const projectIndex = new ProjectIndex();
  const compiler = new LatexCompiler(outputChannel);
  const synctex = new SyncTeXEngine();
  const linter = new LatexLinter(projectIndex);
  const mathRenderer = new MathRenderer();
  // Store checkpoints in local VS Code workspace storage (AppData), outside Google Drive
  const historyManager = new HistoryManager(context.storageUri?.fsPath);

  context.subscriptions.push(outputChannel, compileDiagnostics, linter);

  let lastCompileResult: CompileResult | null = null;
  let isCompileRunning = false;
  let isSavingBeforeCompile = false;
  let pendingCompileOptions: { fastDraft?: boolean } | null = null;
  let onTypeTimer: NodeJS.Timeout | undefined;
  let lintTimer: NodeJS.Timeout | undefined;

  const getProjectRoot = (): string | null => {
    const main = projectIndex.getMainFile();
    if (main) return path.dirname(main);
    return vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? null;
  };

  const commentsController = new LatexCommentsController(getProjectRoot);
  context.subscriptions.push(commentsController);

  // --- Status Bar Items ---
  const compileStatus = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 100);
  compileStatus.command = 'vslatex.compile';
  compileStatus.text = '$(play) VSLaTeX';
  compileStatus.tooltip = 'Compile LaTeX Project (Ctrl+Alt+B)';

  const autoStatus = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 99);
  autoStatus.command = 'vslatex.toggleAutoCompile';

  const wordCountStatus = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 98);
  wordCountStatus.command = 'vslatex.wordCount';
  wordCountStatus.tooltip = 'Click for detailed LaTeX Word Count';

  context.subscriptions.push(compileStatus, autoStatus, wordCountStatus);

  const refreshStatusBars = () => {
    const cfg = getConfig();
    const isLatexContext =
      vscode.window.activeTextEditor?.document.languageId === 'latex' ||
      vscode.window.activeTextEditor?.document.languageId === 'bibtex' ||
      projectIndex.getMainFile() !== null;

    if (!isLatexContext) {
      compileStatus.hide();
      autoStatus.hide();
      wordCountStatus.hide();
      return;
    }

    autoStatus.text = cfg.autoCompile === 'off'
      ? '$(circle-slash) Auto: Off'
      : cfg.autoCompile === 'onType'
        ? '$(sync) Auto: Live'
        : '$(sync) Auto: Save';
    autoStatus.tooltip = 'Toggle VSLaTeX Auto-Compile';

    compileStatus.show();
    autoStatus.show();

    const active = vscode.window.activeTextEditor?.document;
    if (active && active.languageId === 'latex') {
      const wc = countLatexWords(active.getText());
      wordCountStatus.text = `$(symbol-number) ${wc.totalWords} words`;
      wordCountStatus.show();
    } else {
      wordCountStatus.hide();
    }
  };

  // --- Sidebar Views ---
  const outlineProvider = new OutlineTreeProvider(projectIndex);
  const compilerViewProvider = new CompilerViewProvider(projectIndex);
  const symbolPaletteProvider = new SymbolPaletteProvider();
  const getTrackedHistoryFiles = (): string[] => [
    ...projectIndex.getProjectFiles(),
    ...projectIndex.getBibFiles(),
  ];

  // Cache of last-known clean file contents so external/agent edits can be auto-checkpointed BEFORE their changes
  const fileContentCache = new Map<string, string>();
  const recentUserSaves = new Map<string, number>();
  let lastAutoCheckpointTs = 0;

  const syncFileContentCache = () => {
    for (const f of getTrackedHistoryFiles()) {
      const resolved = path.resolve(f);
      if (fs.existsSync(resolved)) {
        try {
          fileContentCache.set(resolved, fs.readFileSync(resolved, 'utf8'));
        } catch {
          // ignore unreadable files
        }
      }
    }
  };

  const bibProvider = new BibTreeProvider(projectIndex);
  const historyProvider = new HistoryTreeProvider(
    historyManager,
    getProjectRoot,
    getTrackedHistoryFiles
  );
  const commentsTreeProvider = new CommentsTreeProvider(commentsController);

  context.subscriptions.push(
    vscode.window.registerTreeDataProvider('vslatex.outlineView', outlineProvider),
    vscode.window.registerWebviewViewProvider(CompilerViewProvider.viewId, compilerViewProvider),
    vscode.window.registerWebviewViewProvider(SymbolPaletteProvider.viewId, symbolPaletteProvider),
    vscode.window.registerTreeDataProvider('vslatex.bibView', bibProvider),
    vscode.window.registerTreeDataProvider('vslatex.historyView', historyProvider),
    vscode.window.registerTreeDataProvider('vslatex.commentsView', commentsTreeProvider)
  );

  // --- Language Providers ---
  context.subscriptions.push(
    vscode.languages.registerCompletionItemProvider(
      LATEX_SELECTOR,
      new LatexCompletionProvider(projectIndex),
      '\\', '{', ','
    ),
    vscode.languages.registerDefinitionProvider(
      LATEX_SELECTOR,
      new LatexDefinitionProvider(projectIndex)
    ),
    vscode.languages.registerReferenceProvider(
      LATEX_SELECTOR,
      new LatexReferenceProvider(projectIndex)
    ),
    vscode.languages.registerHoverProvider(
      LATEX_SELECTOR,
      new LatexHoverProvider(projectIndex, mathRenderer)
    ),
    vscode.languages.registerDocumentSymbolProvider(
      LATEX_SELECTOR,
      new LatexDocumentSymbolProvider()
    ),
    vscode.languages.registerFoldingRangeProvider(
      LATEX_SELECTOR,
      new LatexFoldingProvider()
    ),
    vscode.languages.registerDocumentFormattingEditProvider(
      LATEX_SELECTOR,
      new LatexFormattingProvider()
    )
  );

  registerSmartEditListeners(context);

  // --- Helper: Jump to file + 1-based line ---
  const jumpToLocation = async (file: string, line1Based: number): Promise<void> => {
    if (!fs.existsSync(file)) return;
    const doc = await vscode.workspace.openTextDocument(file);
    const editor = await vscode.window.showTextDocument(doc, vscode.ViewColumn.One);
    const lineIdx = Math.max(0, Math.min(doc.lineCount - 1, line1Based - 1));
    const pos = new vscode.Position(lineIdx, 0);
    editor.selection = new vscode.Selection(pos, pos);
    editor.revealRange(new vscode.Range(pos, pos), vscode.TextEditorRevealType.InCenter);
  };

  // --- Helper: Publish Compiler Diagnostics ---
  const publishCompileDiagnostics = (parsedLog: ParsedLog) => {
    compileDiagnostics.clear();
    const byFile = new Map<string, vscode.Diagnostic[]>();
    for (const issue of parsedLog.issues) {
      if (issue.severity === 'info' && issue.category === 'badbox') continue;
      const lineIdx = Math.max(0, issue.line - 1);
      const sev =
        issue.severity === 'error'
          ? vscode.DiagnosticSeverity.Error
          : issue.severity === 'warning'
            ? vscode.DiagnosticSeverity.Warning
            : vscode.DiagnosticSeverity.Information;
      const diag = new vscode.Diagnostic(
        new vscode.Range(lineIdx, 0, lineIdx, 200),
        issue.message,
        sev
      );
      diag.source = 'LaTeX Compiler';
      const arr = byFile.get(issue.file) || [];
      arr.push(diag);
      byFile.set(issue.file, arr);
    }
    for (const [file, diags] of byFile.entries()) {
      compileDiagnostics.set(vscode.Uri.file(file), diags);
    }
  };

  // --- PDF Viewer Callbacks ---
  const pdfCallbacks: PdfViewerCallbacks = {
    onRecompile: (fastDraft?: boolean) => {
      void runCompile({ fastDraft });
    },
    onToggleAutoCompile: () => {
      void vscode.commands.executeCommand('vslatex.toggleAutoCompile');
    },
    onInverseSync: async (pdfPath, page, xPt, yPt) => {
      const target = synctex.inverseSearch(pdfPath, page, xPt, yPt);
      if (target) {
        await jumpToLocation(target.file, target.line);
      } else {
        vscode.window.setStatusBarMessage('VSLaTeX: SyncTeX data not found for this PDF position.', 3000);
      }
    },
    onJumpToIssue: (file, line) => {
      void jumpToLocation(file, line);
    },
    onDownloadPdf: () => {
      void vscode.commands.executeCommand('vslatex.downloadPdf');
    },
    onCleanAux: () => {
      void vscode.commands.executeCommand('vslatex.cleanAux');
    },
  };

  // --- Core Compile Orchestrator (serialized with single-slot coalescing queue) ---
  const executeSingleCompile = async (options?: { fastDraft?: boolean }): Promise<CompileResult | null> => {
    // Save dirty LaTeX/BibTeX buffers before compiling without re-triggering auto-compile
    isSavingBeforeCompile = true;
    try {
      for (const doc of vscode.workspace.textDocuments) {
        if (doc.isDirty && (doc.languageId === 'latex' || doc.languageId === 'bibtex') && doc.uri.scheme === 'file') {
          await doc.save();
        }
      }
    } finally {
      isSavingBeforeCompile = false;
    }

    const mainFile = await projectIndex.detectMainFile();
    if (!mainFile) {
      vscode.window.showWarningMessage(
        'VSLaTeX: No LaTeX (.tex) file found. Open a .tex file or create one from a template.'
      );
      return null;
    }

    compileStatus.text = '$(sync~spin) Compiling...';
    PdfViewerPanel.currentPanel?.setCompiling(true);

    const result = await compiler.compile(mainFile, options);
    lastCompileResult = result;
    // Keep spinner active if another compile is already queued right behind this one
    if (!pendingCompileOptions) {
      PdfViewerPanel.currentPanel?.setCompiling(false);
    }
    synctex.clearCache();

    publishCompileDiagnostics(result.parsedLog);

    if (result.missingTool) {
      compileStatus.text = '$(error) TeX Not Found';
      const action = await vscode.window.showErrorMessage(
        `VSLaTeX: "${result.missingTool}" not found. Install TeX Live, MiKTeX, or Tectonic (or set vslatex.compiler.customTexBinDir).`,
        'Check TeX Environment',
        'Open Settings'
      );
      if (action === 'Check TeX Environment') {
        await vscode.commands.executeCommand('vslatex.checkEnvironment');
      } else if (action === 'Open Settings') {
        await vscode.commands.executeCommand('workbench.action.openSettings', 'vslatex.compiler');
      }
      return result;
    }

    if (result.cancelled) {
      if (!pendingCompileOptions) {
        compileStatus.text = '$(circle-slash) Cancelled';
      }
      return result;
    }

    const errCount = result.parsedLog.errors.length;
    const warnCount = result.parsedLog.warnings.length;
    if (result.success) {
      compileStatus.text = warnCount > 0
        ? `$(check) Built (${warnCount} warn)`
        : `$(check) Built (${(result.durationMs / 1000).toFixed(1)}s)`;
    } else {
      compileStatus.text = `$(error) ${errCount || 1} Error${errCount === 1 ? '' : 's'}`;
    }

    const cfg = getConfig();
    if (result.pdfPath) {
      if (PdfViewerPanel.currentPanel || cfg.pdfOpenOnCompile || !result.success) {
        const panel = PdfViewerPanel.createOrShow(context.extensionUri, pdfCallbacks, true);
        panel.loadPdf(result.pdfPath);
        panel.updateLogs(result.parsedLog, !result.success);
      }
    } else if (!result.success || PdfViewerPanel.currentPanel) {
      const panel = PdfViewerPanel.createOrShow(context.extensionUri, pdfCallbacks, true);
      panel.updateLogs(result.parsedLog, !result.success);
    }

    // Optional auto-snapshot on successful compile
    if (result.success && cfg.autoSnapshotOnCompile) {
      const root = getProjectRoot();
      if (root) {
        const files = [...projectIndex.getProjectFiles(), ...projectIndex.getBibFiles()];
        historyManager.saveSnapshot(root, `Auto (${new Date().toLocaleTimeString()})`, files, cfg.maxSnapshots);
        historyProvider.refresh();
      }
    }

    return result;
  };

  const runCompile = async (options?: { fastDraft?: boolean }): Promise<CompileResult | null> => {
    if (isCompileRunning) {
      // Coalesce rapid Ctrl+S saves while a build is already running instead of killing mid-write
      pendingCompileOptions = options ?? {};
      compileStatus.text = '$(sync~spin) Compiling (queued)...';
      return null;
    }

    isCompileRunning = true;
    let latestResult: CompileResult | null = null;
    let nextOpts: { fastDraft?: boolean } | undefined = options;
    try {
      while (true) {
        latestResult = await executeSingleCompile(nextOpts);
        if (!pendingCompileOptions) break;
        nextOpts = pendingCompileOptions;
        pendingCompileOptions = null;
      }
    } finally {
      isCompileRunning = false;
      pendingCompileOptions = null;
      PdfViewerPanel.currentPanel?.setCompiling(false);
    }
    return latestResult;
  };

  const resolveExistingPdfPath = (mainFile: string | null): string | null => {
    const candidates: Array<string | null | undefined> = [];
    if (mainFile) {
      candidates.push(compiler.getOutputPaths(mainFile).pdfPath);
      const baseName = path.basename(mainFile, path.extname(mainFile));
      candidates.push(path.join(path.dirname(mainFile), `${baseName}.pdf`));
    }
    const indexedMain = projectIndex.getMainFile();
    if (indexedMain && indexedMain !== mainFile) {
      candidates.push(compiler.getOutputPaths(indexedMain).pdfPath);
      const baseName = path.basename(indexedMain, path.extname(indexedMain));
      candidates.push(path.join(path.dirname(indexedMain), `${baseName}.pdf`));
    }
    candidates.push(PdfViewerPanel.currentPanel?.getPdfPath());
    candidates.push(lastCompileResult?.pdfPath);

    for (const c of candidates) {
      if (c && fs.existsSync(c)) return c;
    }
    return null;
  };

  // --- Commands Registration ---
  context.subscriptions.push(
    vscode.commands.registerCommand('vslatex.compile', () => runCompile()),
    vscode.commands.registerCommand('vslatex.compileFast', () => runCompile({ fastDraft: true })),
    vscode.commands.registerCommand('vslatex.stopCompile', () => {
      pendingCompileOptions = null;
      compiler.stop();
      vscode.window.showInformationMessage('VSLaTeX: Compilation stopped.');
    }),
    vscode.commands.registerCommand('vslatex.toggleAutoCompile', async () => {
      const cfg = getConfig();
      const next = cfg.autoCompile === 'off' ? 'onSave' : 'off';
      await updateConfig('compiler.autoCompile', next);
      PdfViewerPanel.currentPanel?.updateAutoCompileState(next !== 'off');
      compilerViewProvider.pushState();
      refreshStatusBars();
      vscode.window.setStatusBarMessage(`VSLaTeX: Auto-Compile ${next === 'off' ? 'Off' : 'On Save'}`, 2500);
    }),
    vscode.commands.registerCommand('vslatex.viewPdf', async () => {
      const main = await projectIndex.detectMainFile();
      const panel = PdfViewerPanel.createOrShow(context.extensionUri, pdfCallbacks, false);
      const existingPdf = resolveExistingPdfPath(main);
      if (existingPdf) {
        panel.loadPdf(existingPdf);
        if (lastCompileResult) panel.updateLogs(lastCompileResult.parsedLog, false);
        return;
      }
      // If no PDF yet, trigger compile automatically
      await runCompile();
    }),
    vscode.commands.registerCommand('vslatex.synctexForward', async () => {
      const editor = vscode.window.activeTextEditor;
      if (!editor || editor.document.languageId !== 'latex') return;
      const main = await projectIndex.detectMainFile(editor.document);
      let pdfPath = resolveExistingPdfPath(main);
      if (!pdfPath) {
        const action = await vscode.window.showWarningMessage(
          'Compile your document first to use SyncTeX.',
          'Compile Now'
        );
        if (action === 'Compile Now') {
          const res = await runCompile();
          pdfPath = res?.pdfPath ?? resolveExistingPdfPath(main);
        }
        if (!pdfPath) return;
      }
      const line1Based = editor.selection.active.line + 1;
      const target = synctex.forwardSearch(pdfPath, editor.document.uri.fsPath, line1Based);
      const panel = PdfViewerPanel.createOrShow(context.extensionUri, pdfCallbacks, true);
      if (panel.getPdfPath() !== pdfPath) {
        panel.loadPdf(pdfPath);
      }
      if (target) {
        panel.highlightSyncTeX(target);
      } else {
        vscode.window.setStatusBarMessage('VSLaTeX: No SyncTeX match for current line.', 3000);
      }
    }),
    vscode.commands.registerCommand('vslatex.showLogs', () => {
      const panel = PdfViewerPanel.createOrShow(context.extensionUri, pdfCallbacks, false);
      if (lastCompileResult) {
        panel.updateLogs(lastCompileResult.parsedLog, true);
      } else {
        panel.openLogsDrawer();
      }
    }),
    vscode.commands.registerCommand('vslatex.cleanAux', async () => {
      const main = await projectIndex.detectMainFile();
      if (!main) return;
      const removed = compiler.cleanAuxFiles(main);
      vscode.window.showInformationMessage(
        removed.length > 0
          ? `VSLaTeX: Removed ${removed.length} auxiliary file(s).`
          : 'VSLaTeX: No auxiliary files to clean.'
      );
    }),
    vscode.commands.registerCommand('vslatex.selectMainFile', async () => {
      const texUris = await vscode.workspace.findFiles('**/*.tex', '{**/node_modules/**,**/.git/**,**/.vslatex-history/**}');
      if (texUris.length === 0) {
        vscode.window.showWarningMessage('No .tex files found in workspace.');
        return;
      }
      const root = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath || '';
      const picked = await vscode.window.showQuickPick(
        texUris.map((u) => ({
          label: path.basename(u.fsPath),
          description: root ? path.relative(root, u.fsPath) : u.fsPath,
          fsPath: u.fsPath,
        })),
        { placeHolder: 'Select Main LaTeX Document' }
      );
      if (!picked) return;
      const relOrAbs = root ? path.relative(root, picked.fsPath) : picked.fsPath;
      await updateConfig('compiler.mainFile', relOrAbs);
      projectIndex.setMainFile(picked.fsPath);
      await projectIndex.rebuild();
      compilerViewProvider.pushState();
      vscode.window.showInformationMessage(`VSLaTeX: Main document set to ${picked.label}`);
    }),
    vscode.commands.registerCommand('vslatex.selectCompiler', async () => {
      const picked = await vscode.window.showQuickPick(
        [
          { label: 'pdflatex', description: 'Standard pdfLaTeX (recommended for most documents)' },
          { label: 'xelatex', description: 'XeLaTeX (Unicode & system fonts via fontspec)' },
          { label: 'lualatex', description: 'LuaLaTeX (Unicode, system fonts & Lua scripting)' },
          { label: 'latex', description: 'Classic LaTeX + dvipdfmx (for PSTricks / EPS)' },
          { label: 'tectonic', description: 'Tectonic modern self-contained TeX engine' },
        ],
        { placeHolder: 'Select LaTeX Compiler Engine' }
      );
      if (!picked) return;
      await updateConfig('compiler.engine', picked.label as CompilerEngine);
      compilerViewProvider.pushState();
      vscode.window.showInformationMessage(`VSLaTeX: Compiler set to ${picked.label}`);
    }),
    vscode.commands.registerCommand('vslatex.wordCount', async () => {
      const files = projectIndex.getProjectFiles();
      const active = vscode.window.activeTextEditor?.document;
      if (files.length === 0 && active && active.languageId === 'latex') {
        const r = countLatexWords(active.getText());
        vscode.window.showInformationMessage(
          `Word Count (${path.basename(active.fileName)}): ${r.totalWords} total (${r.textWords} text, ${r.headerWords} headers, ${r.captionWords} captions) | ${r.inlineMathCount} inline math, ${r.displayMathCount} display math`
        );
        return;
      }
      const r = countProjectWords(files);
      vscode.window.showInformationMessage(
        `Project Word Count (${r.filesCounted} file${r.filesCounted === 1 ? '' : 's'}): ${r.totalWords} total (${r.textWords} body, ${r.headerWords} headers, ${r.captionWords} captions) | ${r.inlineMathCount} inline math, ${r.displayMathCount} display math | ${r.characters} chars`
      );
    }),
    vscode.commands.registerCommand('vslatex.newFromTemplate', async () => {
      const created = await runNewFromTemplateWizard();
      if (created) {
        await projectIndex.rebuild();
        refreshStatusBars();
      }
    }),
    vscode.commands.registerCommand('vslatex.openTableWizard', () => TableWizardPanel.open()),
    vscode.commands.registerCommand('vslatex.insertFigure', () => runFigureWizard(projectIndex)),
    vscode.commands.registerCommand('vslatex.addCitation', () => runAddCitationWizard(projectIndex)),
    vscode.commands.registerCommand('vslatex.insertCitation', async (item?: BibTreeItem) => {
      const editor = vscode.window.activeTextEditor;
      if (!editor) return;
      let key = item?.entry.key;
      if (!key) {
        const entries = projectIndex.getBibEntries();
        if (entries.length === 0) {
          vscode.window.showWarningMessage('No BibTeX entries found in project.');
          return;
        }
        const pick = await vscode.window.showQuickPick(
          entries.map((e) => ({
            label: e.key,
            description: `${e.fields.author || ''} (${e.fields.year || ''})`,
            detail: e.fields.title || '',
          })),
          { placeHolder: 'Select citation to insert' }
        );
        if (!pick) return;
        key = pick.label;
      }
      await editor.edit((eb) => {
        eb.replace(editor.selection, `\\cite{${key}}`);
      });
    }),
    vscode.commands.registerCommand('vslatex.saveSnapshot', async () => {
      const root = getProjectRoot();
      if (!root) {
        vscode.window.showWarningMessage('Open a LaTeX project folder to create a checkpoint.');
        return;
      }
      const label = await vscode.window.showInputBox({
        prompt: 'Enter a label for this local checkpoint (stored locally outside Google Drive)',
        value: `Checkpoint ${new Date().toLocaleTimeString()}`,
      });
      if (label === undefined) return;
      const files = getTrackedHistoryFiles();
      const cfg = getConfig();
      const meta = historyManager.saveSnapshot(root, label, files, cfg.maxSnapshots);
      syncFileContentCache();
      historyProvider.refresh();
      vscode.window.showInformationMessage(`VSLaTeX: Saved checkpoint "${meta.label}" (${meta.files.length} files).`);
    }),
    vscode.commands.registerCommand('vslatex.reviewCheckpointChanges', async () => {
      const root = getProjectRoot();
      if (!root) {
        vscode.window.showWarningMessage('Open a LaTeX project folder to review checkpoint changes.');
        return;
      }
      await openMultiFileCheckpointReview(historyManager, root, getTrackedHistoryFiles());
    }),
    vscode.commands.registerCommand('vslatex.diffChangedFile', async (item?: ChangedFileTreeItem) => {
      if (!item) return;
      await openChangedFileDiff(item);
    }),
    vscode.commands.registerCommand('vslatex.acceptChangedFile', (item?: ChangedFileTreeItem) => {
      if (!item) return;
      historyManager.acceptFile(item.projectRoot, item.snapshot.id, item.change.relPath);
      syncFileContentCache();
      historyProvider.refresh();
      vscode.window.setStatusBarMessage(`VSLaTeX: Accepted changes in ${item.change.relPath}`, 2500);
    }),
    vscode.commands.registerCommand('vslatex.revertChangedFile', async (item?: ChangedFileTreeItem) => {
      if (!item) return;
      const confirm = await vscode.window.showWarningMessage(
        `Revert "${item.change.relPath}" back to checkpoint "${item.snapshot.label}"?`,
        { modal: true },
        'Revert'
      );
      if (confirm !== 'Revert') return;
      historyManager.revertFile(item.projectRoot, item.snapshot.id, item.change.relPath);
      syncFileContentCache();
      await projectIndex.rebuild();
      historyProvider.refresh();
      vscode.window.setStatusBarMessage(`VSLaTeX: Reverted ${item.change.relPath}`, 2500);
    }),
    vscode.commands.registerCommand('vslatex.acceptAllChanges', () => {
      const root = getProjectRoot();
      if (!root) return;
      const latest = historyManager.getLatestSnapshot(root);
      if (!latest) return;
      const changes = historyManager.getChangedFiles(root, latest.id, getTrackedHistoryFiles());
      if (changes.length === 0) {
        vscode.window.showInformationMessage('VSLaTeX: No pending changes since checkpoint.');
        return;
      }
      for (const ch of changes) {
        historyManager.acceptFile(root, latest.id, ch.relPath);
      }
      syncFileContentCache();
      historyProvider.refresh();
      vscode.window.showInformationMessage(`VSLaTeX: Accepted all ${changes.length} changed file(s).`);
    }),
    vscode.commands.registerCommand('vslatex.revertAllChanges', async () => {
      const root = getProjectRoot();
      if (!root) return;
      const latest = historyManager.getLatestSnapshot(root);
      if (!latest) return;
      const changes = historyManager.getChangedFiles(root, latest.id, getTrackedHistoryFiles());
      if (changes.length === 0) {
        vscode.window.showInformationMessage('VSLaTeX: No changes to revert.');
        return;
      }
      const confirm = await vscode.window.showWarningMessage(
        `Revert all ${changes.length} modified file(s) back to checkpoint "${latest.label}"?`,
        { modal: true },
        'Revert All'
      );
      if (confirm !== 'Revert All') return;
      for (const ch of changes) {
        historyManager.revertFile(root, latest.id, ch.relPath);
      }
      syncFileContentCache();
      await projectIndex.rebuild();
      historyProvider.refresh();
      vscode.window.showInformationMessage(`VSLaTeX: Reverted ${changes.length} file(s) to "${latest.label}".`);
    }),
    vscode.commands.registerCommand('vslatex.compareSnapshot', async (item?: SnapshotTreeItem) => {
      if (!item) return;
      await compareSnapshotWithCurrent(historyManager, item);
    }),
    vscode.commands.registerCommand('vslatex.restoreSnapshot', async (item?: SnapshotTreeItem) => {
      if (!item) return;
      const confirm = await vscode.window.showWarningMessage(
        `Restore snapshot "${item.snapshot.label}"? This will overwrite ${item.snapshot.files.length} file(s).`,
        { modal: true },
        'Restore'
      );
      if (confirm !== 'Restore') return;
      const restored = historyManager.restoreSnapshot(item.projectRoot, item.snapshot.id);
      await projectIndex.rebuild();
      vscode.window.showInformationMessage(`Restored ${restored.length} file(s) from "${item.snapshot.label}".`);
    }),
    vscode.commands.registerCommand('vslatex.deleteSnapshot', async (item?: SnapshotTreeItem) => {
      if (!item) return;
      historyManager.deleteSnapshot(item.projectRoot, item.snapshot.id);
      historyProvider.refresh();
    }),
    vscode.commands.registerCommand('vslatex.exportZip', async () => {
      const root = getProjectRoot();
      if (!root) {
        vscode.window.showWarningMessage('No project folder open to export.');
        return;
      }
      const saveUri = await vscode.window.showSaveDialog({
        defaultUri: vscode.Uri.file(path.join(root, `${path.basename(root)}-source.zip`)),
        filters: { 'ZIP Archive': ['zip'] },
      });
      if (!saveUri) return;
      const count = createProjectZip(root, saveUri.fsPath);
      vscode.window.showInformationMessage(`Exported ${count} source files to ${path.basename(saveUri.fsPath)}.`);
    }),
    vscode.commands.registerCommand('vslatex.downloadPdf', async () => {
      const main = await projectIndex.detectMainFile();
      const pdfPath = resolveExistingPdfPath(main);
      if (!pdfPath) {
        vscode.window.showWarningMessage('No compiled PDF found yet. Compile first.');
        return;
      }
      const saveUri = await vscode.window.showSaveDialog({
        defaultUri: vscode.Uri.file(pdfPath),
        filters: { 'PDF Document': ['pdf'] },
      });
      if (!saveUri) return;
      fs.copyFileSync(pdfPath, saveUri.fsPath);
      vscode.window.showInformationMessage(`Saved PDF copy to ${saveUri.fsPath}`);
    }),
    vscode.commands.registerCommand('vslatex.refreshOutline', () => projectIndex.rebuild()),
    vscode.commands.registerCommand('vslatex.refreshBib', () => projectIndex.rebuild()),
    vscode.commands.registerCommand('vslatex.formatBold', () => wrapSelectionWithCommand('textbf')),
    vscode.commands.registerCommand('vslatex.formatItalic', () => wrapSelectionWithCommand('textit')),
    vscode.commands.registerCommand('vslatex.formatUnderline', () => wrapSelectionWithCommand('underline')),
    vscode.commands.registerCommand('vslatex.formatCode', () => wrapSelectionWithCommand('texttt')),
    vscode.commands.registerCommand('vslatex.formatMath', () => wrapSelectionWithMath()),
    vscode.commands.registerCommand('vslatex.insertEnvironment', () => promptAndWrapEnvironment()),
    vscode.commands.registerCommand('vslatex.toggleComment', () =>
      vscode.commands.executeCommand('editor.action.commentLine')
    ),
    vscode.commands.registerCommand('vslatex.surroundCommand', () => promptAndSurroundCommand()),
    vscode.commands.registerCommand('vslatex.checkEnvironment', async () => {
      const statuses = await compiler.checkAllTools();
      outputChannel.clear();
      outputChannel.appendLine('=== VSLaTeX TeX Distribution & Tools Check ===\n');
      for (const s of statuses) {
        outputChannel.appendLine(`${s.available ? '[OK]     ' : '[MISSING]'} ${s.name.padEnd(10)} ${s.path || '(not found on PATH)'}`);
      }
      outputChannel.appendLine('\nTip: Install TeX Live (https://tug.org/texlive/), MiKTeX (https://miktex.org/), or Tectonic (https://tectonic-typesetting.github.io/).');
      outputChannel.show(true);
    }),
    vscode.commands.registerCommand('vslatex.comments.reply', (reply: vscode.CommentReply) =>
      commentsController.replyToThread(reply)
    ),
    vscode.commands.registerCommand('vslatex.comments.edit', (comment: VSLaTeXComment) =>
      commentsController.startEditComment(comment)
    ),
    vscode.commands.registerCommand('vslatex.comments.save', (comment: VSLaTeXComment) =>
      commentsController.saveEditedComment(comment)
    ),
    vscode.commands.registerCommand('vslatex.comments.cancelEdit', (comment: VSLaTeXComment) =>
      commentsController.cancelEditComment(comment)
    ),
    vscode.commands.registerCommand('vslatex.comments.deleteComment', (comment: VSLaTeXComment) =>
      commentsController.deleteComment(comment)
    ),
    vscode.commands.registerCommand('vslatex.comments.resolve', (target: vscode.CommentThread | CommentThreadTreeItem) => {
      const idOrThread = target instanceof CommentThreadTreeItem ? target.thread.id : target;
      commentsController.setThreadResolved(idOrThread, true);
    }),
    vscode.commands.registerCommand('vslatex.comments.reopen', (target: vscode.CommentThread | CommentThreadTreeItem) => {
      const idOrThread = target instanceof CommentThreadTreeItem ? target.thread.id : target;
      commentsController.setThreadResolved(idOrThread, false);
    }),
    vscode.commands.registerCommand('vslatex.comments.deleteThread', async (target: vscode.CommentThread | CommentThreadTreeItem) => {
      const confirm = await vscode.window.showWarningMessage(
        'Delete this comment thread for all collaborators?',
        { modal: true },
        'Delete'
      );
      if (confirm !== 'Delete') return;
      const idOrThread = target instanceof CommentThreadTreeItem ? target.thread.id : target;
      commentsController.deleteThread(idOrThread);
    }),
    vscode.commands.registerCommand('vslatex.comments.reveal', (threadId: string) =>
      commentsController.revealThread(threadId)
    ),
    vscode.commands.registerCommand('vslatex.comments.toggleResolved', async () => {
      const next = !getConfig().commentsShowResolved;
      await updateConfig('comments.showResolved', next);
      commentsController.reloadAll();
      vscode.window.setStatusBarMessage(
        `VSLaTeX: Resolved comments ${next ? 'shown' : 'hidden'}`,
        2500
      );
    }),
    vscode.commands.registerCommand('vslatex.comments.setAuthor', async () => {
      const current = commentsController.getAuthorName();
      const name = await vscode.window.showInputBox({
        prompt: 'Enter your display name for review comments',
        value: current,
      });
      if (name === undefined) return;
      await updateConfig('comments.authorName', name.trim(), vscode.ConfigurationTarget.Global);
      vscode.window.showInformationMessage(`VSLaTeX: Comment author set to "${name.trim() || current}".`);
    }),
    vscode.commands.registerCommand('vslatex.comments.refresh', () => {
      commentsController.reloadAll();
    })
  );

  // --- External / AI Agent Edit Auto-Checkpoint Watcher ---
  const externalEditWatcher = vscode.workspace.createFileSystemWatcher('**/*.{tex,bib}');
  context.subscriptions.push(
    externalEditWatcher,
    externalEditWatcher.onDidChange((uri) => {
      if (uri.scheme !== 'file') return;
      const resolved = path.resolve(uri.fsPath);
      if (resolved.includes(`${path.sep}.out${path.sep}`) || resolved.includes(`${path.sep}.vslatex-`)) {
        return;
      }

      // Ignore saves initiated by the user in VS Code within the last 2.5 seconds
      const lastSave = recentUserSaves.get(resolved) ?? 0;
      if (Date.now() - lastSave < 2500) {
        historyProvider.refresh();
        return;
      }

      let diskContent: string;
      try {
        diskContent = fs.readFileSync(resolved, 'utf8');
      } catch {
        return;
      }

      const prevContent = fileContentCache.get(resolved);
      if (prevContent === undefined) {
        fileContentCache.set(resolved, diskContent);
        return;
      }
      if (prevContent === diskContent) return;

      const cfg = getConfig();
      const root = getProjectRoot();
      if (cfg.autoCheckpointOnExternalEdit && root) {
        const now = Date.now();
        // Debounce burst edits from an AI agent touching multiple files into one clean pre-edit checkpoint
        if (now - lastAutoCheckpointTs > 8000) {
          lastAutoCheckpointTs = now;
          const files = getTrackedHistoryFiles();
          if (!files.some((f) => path.resolve(f) === resolved)) files.push(resolved);
          historyManager.saveSnapshot(
            root,
            `Before external edit (${new Date(now).toLocaleTimeString()})`,
            files,
            cfg.maxSnapshots,
            { auto: true, contentOverrides: new Map(fileContentCache) }
          );
          vscode.window.setStatusBarMessage(
            'VSLaTeX: Auto-checkpoint saved before external edit — open Local History to review changes.',
            5000
          );
        }
      }

      fileContentCache.set(resolved, diskContent);
      historyProvider.refresh();
    })
  );

  // --- Document Listeners (Auto-Compile, Indexing, Linting, Word Count) ---
  context.subscriptions.push(
    vscode.workspace.onDidSaveTextDocument(async (doc) => {
      if (doc.languageId !== 'latex' && doc.languageId !== 'bibtex') return;
      if (doc.uri.scheme === 'file') {
        const resolved = path.resolve(doc.uri.fsPath);
        recentUserSaves.set(resolved, Date.now());
        fileContentCache.set(resolved, doc.getText());
      }
      await projectIndex.rebuild(doc);
      historyProvider.refresh();
      if (doc.languageId === 'latex') {
        linter.lintDocument(doc);
        void linter.runChktexOnSave(doc);
      }
      refreshStatusBars();

      const cfg = getConfig();
      if (cfg.autoCompile === 'onSave' && !isSavingBeforeCompile) {
        void runCompile();
      }
    }),

    vscode.workspace.onDidChangeTextDocument((event) => {
      const doc = event.document;
      if (doc.languageId !== 'latex') return;

      clearTimeout(lintTimer);
      lintTimer = setTimeout(() => {
        linter.lintDocument(doc);
        refreshStatusBars();
      }, 450);

      const cfg = getConfig();
      if (cfg.autoCompile === 'onType' && doc.uri.scheme === 'file') {
        clearTimeout(onTypeTimer);
        onTypeTimer = setTimeout(() => {
          void runCompile();
        }, cfg.autoCompileDebounceMs);
      }
    }),

    vscode.window.onDidChangeActiveTextEditor(async (editor) => {
      if (editor && (editor.document.languageId === 'latex' || editor.document.languageId === 'bibtex')) {
        await projectIndex.rebuild(editor.document);
        if (editor.document.languageId === 'latex') {
          linter.lintDocument(editor.document);
        }
      }
      refreshStatusBars();
    }),

    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration('vslatex')) {
        if (e.affectsConfiguration('vslatex.compiler.mainFile')) {
          projectIndex.resetMainFile();
          void projectIndex.rebuild();
        }
        compilerViewProvider.pushState();
        commentsController.reloadAll();
        refreshStatusBars();
      }
    })
  );

  // Initial project index, comments & lint
  await projectIndex.rebuild();
  syncFileContentCache();
  historyProvider.refresh();
  commentsController.reloadAll();
  if (vscode.window.activeTextEditor?.document.languageId === 'latex') {
    linter.lintDocument(vscode.window.activeTextEditor.document);
  }
  refreshStatusBars();
}

export function deactivate(): void {
  PdfViewerPanel.currentPanel?.dispose();
}
