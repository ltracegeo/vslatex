import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { getConfig, PdfTheme, updateConfig } from '../config';
import { LogIssue, ParsedLog } from '../core/logParser';
import { SyncTeXForwardResult } from '../core/synctex';

export interface PdfViewerCallbacks {
  onRecompile: (fastDraft?: boolean) => void;
  onToggleAutoCompile: () => void;
  onInverseSync: (pdfPath: string, page: number, xPt: number, yPt: number) => void;
  onJumpToIssue: (file: string, line: number) => void;
  onDownloadPdf: () => void;
  onCleanAux: () => void;
}

/**
 * Integrated Live PDF Preview panel powered by locally bundled PDF.js.
 * Supports HiDPI rendering, scroll preservation on recompile, PDF text search,
 * Light/Dark/Sepia themes, inline Logs & Errors drawer, and bidirectional SyncTeX.
 */
export class PdfViewerPanel {
  public static currentPanel: PdfViewerPanel | undefined;
  private readonly panel: vscode.WebviewPanel;
  private readonly extensionUri: vscode.Uri;
  private readonly callbacks: PdfViewerCallbacks;
  private currentPdfPath: string | null = null;
  private lastParsedLog: ParsedLog | null = null;
  private isReady = false;
  private pendingMessages: unknown[] = [];
  private disposables: vscode.Disposable[] = [];

  private constructor(
    panel: vscode.WebviewPanel,
    extensionUri: vscode.Uri,
    callbacks: PdfViewerCallbacks
  ) {
    this.panel = panel;
    this.extensionUri = extensionUri;
    this.callbacks = callbacks;

    this.panel.webview.html = this.getHtml();

    this.panel.webview.onDidReceiveMessage(
      (msg) => this.handleMessage(msg),
      null,
      this.disposables
    );

    this.panel.onDidDispose(() => this.dispose(), null, this.disposables);
  }

  public static createOrShow(
    extensionUri: vscode.Uri,
    callbacks: PdfViewerCallbacks,
    preserveFocus = true
  ): PdfViewerPanel {
    if (PdfViewerPanel.currentPanel) {
      PdfViewerPanel.currentPanel.panel.reveal(vscode.ViewColumn.Beside, preserveFocus);
      return PdfViewerPanel.currentPanel;
    }

    const panel = vscode.window.createWebviewPanel(
      'vslatex.pdfViewer',
      'VSLaTeX PDF Preview',
      { viewColumn: vscode.ViewColumn.Beside, preserveFocus },
      {
        enableScripts: true,
        retainContextWhenHidden: true,
        localResourceRoots: [
          vscode.Uri.joinPath(extensionUri, 'media'),
        ],
      }
    );

    PdfViewerPanel.currentPanel = new PdfViewerPanel(panel, extensionUri, callbacks);
    return PdfViewerPanel.currentPanel;
  }

  public getPdfPath(): string | null {
    return this.currentPdfPath;
  }

  public loadPdf(pdfPath: string): void {
    this.currentPdfPath = pdfPath;
    if (!fs.existsSync(pdfPath)) {
      this.postMessage({ type: 'error', message: `PDF file not found: ${path.basename(pdfPath)}` });
      return;
    }
    this.panel.title = `PDF: ${path.basename(pdfPath)}`;
    const buf = fs.readFileSync(pdfPath);
    const base64 = buf.toString('base64');
    const cfg = getConfig();
    this.postMessage({
      type: 'loadPdf',
      data: base64,
      fileName: path.basename(pdfPath),
      defaultZoom: cfg.pdfDefaultZoom,
      theme: cfg.pdfTheme,
      autoCompile: cfg.autoCompile !== 'off',
    });
  }

  public setCompiling(compiling: boolean): void {
    this.postMessage({ type: 'compiling', compiling });
  }

  public updateLogs(parsedLog: ParsedLog, openDrawer = false): void {
    this.lastParsedLog = parsedLog;
    this.postMessage({
      type: 'logs',
      errors: parsedLog.errors.map(serializeIssue),
      warnings: parsedLog.warnings.map(serializeIssue),
      info: parsedLog.info.map(serializeIssue),
      rawLog: parsedLog.rawLog.slice(-60000),
      openDrawer,
    });
  }

  public openLogsDrawer(): void {
    if (this.lastParsedLog) {
      this.updateLogs(this.lastParsedLog, true);
    } else {
      this.postMessage({ type: 'toggleLogs', open: true });
    }
  }

  public updateAutoCompileState(enabled: boolean): void {
    this.postMessage({ type: 'autoCompileState', enabled });
  }

  public highlightSyncTeX(target: SyncTeXForwardResult): void {
    this.postMessage({ type: 'synctexForward', target });
  }

  private postMessage(msg: unknown): void {
    if (!this.isReady) {
      this.pendingMessages.push(msg);
      return;
    }
    this.panel.webview.postMessage(msg);
  }

  private handleMessage(msg: { type: string; [key: string]: unknown }): void {
    switch (msg.type) {
      case 'ready': {
        this.isReady = true;
        const cfg = getConfig();
        this.panel.webview.postMessage({
          type: 'initConfig',
          theme: cfg.pdfTheme,
          defaultZoom: cfg.pdfDefaultZoom,
          autoCompile: cfg.autoCompile !== 'off',
        });
        while (this.pendingMessages.length > 0) {
          this.panel.webview.postMessage(this.pendingMessages.shift());
        }
        break;
      }
      case 'recompile':
        this.callbacks.onRecompile(Boolean(msg.fastDraft));
        break;
      case 'toggleAutoCompile':
        this.callbacks.onToggleAutoCompile();
        break;
      case 'inverseSync':
        if (this.currentPdfPath && typeof msg.page === 'number' && typeof msg.x === 'number' && typeof msg.y === 'number') {
          this.callbacks.onInverseSync(this.currentPdfPath, msg.page, msg.x, msg.y);
        }
        break;
      case 'jumpToIssue':
        if (typeof msg.file === 'string' && typeof msg.line === 'number') {
          this.callbacks.onJumpToIssue(msg.file, msg.line);
        }
        break;
      case 'downloadPdf':
        this.callbacks.onDownloadPdf();
        break;
      case 'cleanAux':
        this.callbacks.onCleanAux();
        break;
      case 'setTheme':
        if (msg.theme === 'light' || msg.theme === 'dark' || msg.theme === 'sepia') {
          void updateConfig('pdf.theme', msg.theme as PdfTheme);
        }
        break;
    }
  }

  public dispose(): void {
    PdfViewerPanel.currentPanel = undefined;
    while (this.disposables.length) {
      this.disposables.pop()?.dispose();
    }
  }

  private getHtml(): string {
    const webview = this.panel.webview;
    const pdfJsUri = webview.asWebviewUri(vscode.Uri.joinPath(this.extensionUri, 'media', 'pdfjs', 'pdf.min.mjs'));
    const pdfWorkerUri = webview.asWebviewUri(vscode.Uri.joinPath(this.extensionUri, 'media', 'pdfjs', 'pdf.worker.min.mjs'));
    const cmapsUri = webview.asWebviewUri(vscode.Uri.joinPath(this.extensionUri, 'media', 'pdfjs', 'cmaps')) + '/';
    const standardFontsUri = webview.asWebviewUri(vscode.Uri.joinPath(this.extensionUri, 'media', 'pdfjs', 'standard_fonts')) + '/';
    const nonce = getNonce();

    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${webview.cspSource} data: blob:; style-src ${webview.cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}' ${webview.cspSource}; worker-src ${webview.cspSource} blob:; connect-src ${webview.cspSource} data: blob:;" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>VSLaTeX PDF Preview</title>
  <style>
    :root {
      --toolbar-bg: var(--vscode-editorWidget-background, #1e1e1e);
      --toolbar-border: var(--vscode-panel-border, #333);
      --fg: var(--vscode-foreground, #cccccc);
      --btn-bg: var(--vscode-button-secondaryBackground, #3a3d41);
      --btn-hover: var(--vscode-button-secondaryHoverBackground, #45494e);
      --accent: #4f9c45;
      --accent-hover: #428739;
      --err: #e5534b;
      --warn: #d29922;
      --canvas-bg: #2b2d30;
    }
    * { box-sizing: border-box; }
    html, body {
      margin: 0; padding: 0; height: 100%; width: 100%; overflow: hidden;
      background: var(--canvas-bg); color: var(--fg);
      font-family: var(--vscode-font-family, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif);
      font-size: 12px;
      display: flex; flex-direction: column;
    }
    .toolbar {
      display: flex; align-items: center; gap: 6px; padding: 6px 10px;
      background: var(--toolbar-bg); border-bottom: 1px solid var(--toolbar-border);
      flex-wrap: wrap; z-index: 20; user-select: none;
    }
    .toolbar-group { display: flex; align-items: center; gap: 4px; }
    .spacer { flex: 1; }
    button, select, input {
      background: var(--btn-bg); color: var(--fg); border: 1px solid transparent;
      border-radius: 4px; padding: 4px 8px; font-size: 12px; cursor: pointer;
    }
    button:hover, select:hover { background: var(--btn-hover); }
    button.primary {
      background: var(--accent); color: #fff; font-weight: 600;
      display: inline-flex; align-items: center; gap: 5px;
    }
    button.primary:hover { background: var(--accent-hover); }
    button.primary.compiling { opacity: 0.85; }
    .pill {
      font-size: 11px; padding: 3px 7px; border-radius: 10px;
      border: 1px solid var(--toolbar-border);
    }
    .pill.active { background: rgba(79, 156, 69, 0.25); border-color: var(--accent); color: #8be27e; }
    .badge {
      display: inline-flex; align-items: center; justify-content: center;
      min-width: 18px; height: 18px; padding: 0 5px; border-radius: 9px;
      font-size: 11px; font-weight: 700; margin-left: 3px;
    }
    .badge-err { background: var(--err); color: #fff; }
    .badge-warn { background: var(--warn); color: #111; }
    .badge-ok { background: var(--accent); color: #fff; }
    #pageInput { width: 42px; text-align: center; cursor: text; background: var(--vscode-input-background, #252526); border: 1px solid var(--toolbar-border); }
    .search-bar {
      display: none; align-items: center; gap: 6px; padding: 5px 10px;
      background: var(--toolbar-bg); border-bottom: 1px solid var(--toolbar-border);
    }
    .search-bar.open { display: flex; }
    .search-bar input { width: 220px; cursor: text; background: var(--vscode-input-background, #252526); border: 1px solid var(--toolbar-border); }
    .main-area { position: relative; flex: 1; overflow: hidden; display: flex; }
    #viewerContainer {
      flex: 1; overflow: auto; padding: 16px; display: flex; flex-direction: column;
      align-items: center; gap: 14px; position: relative;
    }
    .page-wrapper {
      position: relative; background: #fff;
      box-shadow: 0 3px 14px rgba(0,0,0,0.45);
      transition: filter 0.15s ease;
    }
    body.theme-dark .page-wrapper { filter: invert(0.88) hue-rotate(180deg); }
    body.theme-sepia .page-wrapper { filter: sepia(0.28) brightness(0.97); }
    .page-wrapper canvas { display: block; }
    .text-layer {
      position: absolute; inset: 0; overflow: hidden; opacity: 0.25; line-height: 1;
      pointer-events: auto;
    }
    .text-layer span {
      position: absolute; white-space: pre; color: transparent; transform-origin: 0% 0%;
      cursor: text;
    }
    .text-layer span.search-hit { background: rgba(255, 210, 0, 0.75); border-radius: 2px; }
    .synctex-highlight {
      position: absolute; pointer-events: none;
      background: rgba(79, 156, 69, 0.35); border: 2px solid #4f9c45;
      border-radius: 3px; animation: pulseFade 2.4s ease-out forwards;
      z-index: 10;
    }
    @keyframes pulseFade {
      0% { opacity: 1; transform: scale(1.03); }
      20% { opacity: 0.95; transform: scale(1); }
      100% { opacity: 0; }
    }
    .empty-state {
      margin: auto; text-align: center; max-width: 380px; padding: 28px;
      background: var(--toolbar-bg); border: 1px solid var(--toolbar-border); border-radius: 8px;
    }
    .empty-state h2 { margin: 0 0 8px; font-size: 16px; }
    .empty-state p { margin: 0 0 14px; opacity: 0.8; line-height: 1.5; }
    /* Logs Drawer */
    .logs-drawer {
      position: absolute; inset: 0; background: var(--vscode-editor-background, #1e1e1e);
      z-index: 30; display: none; flex-direction: column;
    }
    .logs-drawer.open { display: flex; }
    .logs-header {
      display: flex; align-items: center; gap: 8px; padding: 8px 12px;
      background: var(--toolbar-bg); border-bottom: 1px solid var(--toolbar-border);
    }
    .tab-btn { background: transparent; border: 1px solid transparent; padding: 4px 10px; }
    .tab-btn.active { background: var(--btn-bg); border-color: var(--toolbar-border); font-weight: 600; }
    .logs-body { flex: 1; overflow: auto; padding: 12px; }
    .issue-card {
      border-left: 4px solid var(--err); background: var(--toolbar-bg);
      border-radius: 4px; padding: 10px 12px; margin-bottom: 10px; cursor: pointer;
    }
    .issue-card:hover { filter: brightness(1.08); }
    .issue-card.warning { border-left-color: var(--warn); }
    .issue-card.info { border-left-color: #3794ff; }
    .issue-meta { font-size: 11px; opacity: 0.8; margin-bottom: 4px; display: flex; justify-content: space-between; }
    .issue-msg { font-weight: 600; margin-bottom: 4px; }
    .issue-detail {
      font-family: var(--vscode-editor-font-family, monospace); font-size: 11px;
      white-space: pre-wrap; opacity: 0.85; background: rgba(0,0,0,0.2); padding: 6px; border-radius: 3px;
    }
    .raw-log {
      font-family: var(--vscode-editor-font-family, monospace); font-size: 11px;
      white-space: pre-wrap; word-break: break-word; line-height: 1.45;
    }
    .spinner {
      width: 12px; height: 12px; border: 2px solid rgba(255,255,255,0.3);
      border-top-color: #fff; border-radius: 50%; display: none;
      animation: spin 0.7s linear infinite;
    }
    .compiling .spinner { display: inline-block; }
    @keyframes spin { to { transform: rotate(360deg); } }
    /* Main Preview Loading / Rendering Overlay */
    .loading-overlay {
      position: absolute; inset: 0; z-index: 25;
      display: none; align-items: center; justify-content: center;
      background: rgba(24, 26, 30, 0.72);
      backdrop-filter: blur(2px);
    }
    .loading-overlay.visible { display: flex; }
    .loading-card {
      display: flex; flex-direction: column; align-items: center; gap: 12px;
      padding: 24px 36px; border-radius: 10px;
      background: var(--toolbar-bg); border: 1px solid var(--toolbar-border);
      box-shadow: 0 8px 28px rgba(0, 0, 0, 0.5);
      min-width: 240px; text-align: center;
    }
    .loading-ring {
      width: 38px; height: 38px;
      border: 4px solid rgba(79, 156, 69, 0.22);
      border-top-color: #4f9c45;
      border-radius: 50%;
      animation: spin 0.75s linear infinite;
    }
    .loading-title { font-size: 14px; font-weight: 600; color: var(--fg); }
    .loading-sub { font-size: 12px; opacity: 0.78; color: var(--fg); min-height: 16px; }
    .hint-bar {
      font-size: 11px; padding: 3px 10px; background: var(--toolbar-bg);
      border-top: 1px solid var(--toolbar-border); opacity: 0.75;
      display: flex; justify-content: space-between;
    }
  </style>
</head>
<body>
  <div class="toolbar">
    <div class="toolbar-group">
      <button id="recompileBtn" class="primary" title="Recompile LaTeX (Ctrl+Alt+B)">
        <span class="spinner"></span>
        <span>Recompile</span>
      </button>
      <button id="fastBtn" title="Fast Draft Compile">⚡</button>
      <button id="autoCompileBtn" class="pill active" title="Toggle Auto-Compile on Save">Auto: On</button>
      <button id="logsBtn" title="Logs & Output Files (Ctrl+Alt+L)">
        Logs <span id="logsBadge" class="badge badge-ok">0</span>
      </button>
    </div>

    <div class="spacer"></div>

    <div class="toolbar-group">
      <button id="prevPage" title="Previous Page">◀</button>
      <input id="pageInput" type="number" min="1" value="1" />
      <span>/ <span id="pageCount">0</span></span>
      <button id="nextPage" title="Next Page">▶</button>
    </div>

    <div class="toolbar-group">
      <button id="zoomOut" title="Zoom Out">−</button>
      <select id="zoomSelect" title="Zoom Level">
        <option value="page-width">Fit Width</option>
        <option value="page-fit">Fit Page</option>
        <option value="0.75">75%</option>
        <option value="1.0">100%</option>
        <option value="1.25">125%</option>
        <option value="1.5">150%</option>
        <option value="2.0">200%</option>
      </select>
      <button id="zoomIn" title="Zoom In">+</button>
    </div>

    <div class="toolbar-group">
      <button id="searchToggle" title="Search in PDF (Ctrl+F)">🔍</button>
      <select id="themeSelect" title="PDF Appearance">
        <option value="light">Light</option>
        <option value="dark">Dark</option>
        <option value="sepia">Sepia</option>
      </select>
      <button id="downloadBtn" title="Save Copy of PDF">⬇</button>
    </div>
  </div>

  <div id="searchBar" class="search-bar">
    <input id="searchInput" type="text" placeholder="Find in PDF..." />
    <span id="searchStatus"></span>
    <button id="searchPrev">◀</button>
    <button id="searchNext">▶</button>
    <button id="searchClose">✕</button>
  </div>

  <div class="main-area">
    <div id="viewerContainer">
      <div class="empty-state" id="emptyState">
        <h2>VSLaTeX Live Preview</h2>
        <p>Click <strong>Recompile</strong> or press <code>Ctrl+Alt+B</code> to build your LaTeX document and preview the PDF here.</p>
        <button id="emptyCompileBtn" class="primary">Compile Now</button>
      </div>
    </div>

    <div id="loadingOverlay" class="loading-overlay">
      <div class="loading-card">
        <div class="loading-ring"></div>
        <div id="loadingTitle" class="loading-title">Compiling LaTeX...</div>
        <div id="loadingSub" class="loading-sub"></div>
      </div>
    </div>

    <div id="logsDrawer" class="logs-drawer">
      <div class="logs-header">
        <strong>Logs &amp; Output</strong>
        <button class="tab-btn active" data-tab="all">All</button>
        <button class="tab-btn" data-tab="errors">Errors (<span id="errCount">0</span>)</button>
        <button class="tab-btn" data-tab="warnings">Warnings (<span id="warnCount">0</span>)</button>
        <button class="tab-btn" data-tab="raw">Raw Log</button>
        <div class="spacer"></div>
        <button id="cleanAuxBtn" title="Clean Auxiliary Files">Clean Aux</button>
        <button id="closeLogsBtn">✕ Close</button>
      </div>
      <div id="logsBody" class="logs-body"></div>
    </div>
  </div>

  <div class="hint-bar">
    <span id="statusText">Ready</span>
    <span>Double-click PDF to jump to LaTeX source (SyncTeX)</span>
  </div>

  <script type="module" nonce="${nonce}">
    import * as pdfjsLib from '${pdfJsUri}';
    pdfjsLib.GlobalWorkerOptions.workerSrc = '${pdfWorkerUri}';

    const vscode = acquireVsCodeApi();
    const viewerContainer = document.getElementById('viewerContainer');
    const emptyState = document.getElementById('emptyState');
    const pageInput = document.getElementById('pageInput');
    const pageCountEl = document.getElementById('pageCount');
    const zoomSelect = document.getElementById('zoomSelect');
    const themeSelect = document.getElementById('themeSelect');
    const recompileBtn = document.getElementById('recompileBtn');
    const autoCompileBtn = document.getElementById('autoCompileBtn');
    const logsBtn = document.getElementById('logsBtn');
    const logsBadge = document.getElementById('logsBadge');
    const logsDrawer = document.getElementById('logsDrawer');
    const logsBody = document.getElementById('logsBody');
    const loadingOverlay = document.getElementById('loadingOverlay');
    const loadingTitle = document.getElementById('loadingTitle');
    const loadingSub = document.getElementById('loadingSub');

    function showLoading(title, sub = '') {
      loadingTitle.textContent = title;
      loadingSub.textContent = sub;
      loadingOverlay.classList.add('visible');
    }

    function hideLoading() {
      loadingOverlay.classList.remove('visible');
    }
    const statusText = document.getElementById('statusText');
    const searchBar = document.getElementById('searchBar');
    const searchInput = document.getElementById('searchInput');
    const searchStatus = document.getElementById('searchStatus');

    let pdfDoc = null;
    let currentScale = 1.0;
    let zoomMode = 'page-width';
    let pageWrappers = [];
    let pageViewports = [];
    let renderGeneration = 0;
    let isRendering = false;
    let savedScrollRatioY = 0;
    let savedScrollLeft = 0;
    let lastRenderWidth = 0;
    let lastRenderHeight = 0;
    let logsData = { errors: [], warnings: [], info: [], rawLog: '' };
    let activeLogTab = 'all';
    let searchHits = [];
    let searchIndex = -1;
    let pendingSyncTarget = null;

    function applySyncTeXHighlight(t) {
      if (!t || !pageWrappers[t.page]) return false;
      const wrapper = pageWrappers[t.page];
      const hl = document.createElement('div');
      hl.className = 'synctex-highlight';
      const left = Math.max(0, t.x * currentScale - 4);
      const top = Math.max(0, (t.y - t.height) * currentScale - 2);
      hl.style.left = left + 'px';
      hl.style.top = top + 'px';
      hl.style.width = Math.max(40, t.width * currentScale + 8) + 'px';
      hl.style.height = Math.max(18, t.height * currentScale + 6) + 'px';
      wrapper.appendChild(hl);
      hl.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setTimeout(() => hl.remove(), 2500);
      return true;
    }

    function base64ToUint8Array(base64) {
      const bin = atob(base64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return bytes;
    }

    function applyTheme(theme) {
      document.body.classList.remove('theme-light', 'theme-dark', 'theme-sepia');
      document.body.classList.add('theme-' + theme);
      themeSelect.value = theme;
    }

    async function computeScale(page) {
      const unscaled = page.getViewport({ scale: 1 });
      const availWidth = Math.max(200, viewerContainer.clientWidth - 40);
      const availHeight = Math.max(200, viewerContainer.clientHeight - 40);
      if (zoomMode === 'page-width') return availWidth / unscaled.width;
      if (zoomMode === 'page-fit') return Math.min(availWidth / unscaled.width, availHeight / unscaled.height);
      const num = parseFloat(zoomMode);
      return Number.isFinite(num) ? num : 1.0;
    }

    async function renderAllPages(preserveScroll = true) {
      if (!pdfDoc) return;
      const gen = ++renderGeneration;
      // Capture current scroll only if not already mid-render (avoids reading 0 from a cleared container)
      if (preserveScroll && !isRendering && viewerContainer.scrollHeight > 0 && pageWrappers.length > 1) {
        savedScrollRatioY = viewerContainer.scrollTop / viewerContainer.scrollHeight;
        savedScrollLeft = viewerContainer.scrollLeft;
      }
      const targetRatioY = preserveScroll ? savedScrollRatioY : 0;
      const targetScrollLeft = preserveScroll ? savedScrollLeft : 0;
      isRendering = true;

      try {
        const firstPage = await pdfDoc.getPage(1);
        if (gen !== renderGeneration) return;
        currentScale = await computeScale(firstPage);
        lastRenderWidth = viewerContainer.clientWidth;
        lastRenderHeight = viewerContainer.clientHeight;

        const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
        const pages = [];
        const frag = document.createDocumentFragment();
        const newWrappers = [];
        const newViewports = [];

        // Phase 1: Create all page placeholders with exact scaled dimensions first so scrollHeight is immediately accurate
        for (let p = 1; p <= pdfDoc.numPages; p++) {
          if (gen !== renderGeneration) return;
          const page = p === 1 ? firstPage : await pdfDoc.getPage(p);
          const viewport = page.getViewport({ scale: currentScale });
          newViewports[p] = { viewport, scale: currentScale, unscaledHeight: viewport.height / currentScale };

          const wrapper = document.createElement('div');
          wrapper.className = 'page-wrapper';
          wrapper.dataset.page = String(p);
          wrapper.style.width = Math.floor(viewport.width) + 'px';
          wrapper.style.height = Math.floor(viewport.height) + 'px';

          const canvas = document.createElement('canvas');
          canvas.width = Math.floor(viewport.width * dpr);
          canvas.height = Math.floor(viewport.height * dpr);
          canvas.style.width = Math.floor(viewport.width) + 'px';
          canvas.style.height = Math.floor(viewport.height) + 'px';
          wrapper.appendChild(canvas);

          const textLayerDiv = document.createElement('div');
          textLayerDiv.className = 'text-layer';
          wrapper.appendChild(textLayerDiv);

          // Inverse SyncTeX on double-click or Ctrl+Click
          wrapper.addEventListener('dblclick', (e) => triggerInverseSync(p, wrapper, e));
          wrapper.addEventListener('click', (e) => {
            if (e.ctrlKey || e.metaKey) triggerInverseSync(p, wrapper, e);
          });

          frag.appendChild(wrapper);
          newWrappers[p] = wrapper;
          pages.push({ p, page, viewport, canvas, textLayerDiv });
        }

        if (gen !== renderGeneration) return;
        viewerContainer.innerHTML = '';
        viewerContainer.appendChild(frag);
        pageWrappers = newWrappers;
        pageViewports = newViewports;

        // Immediately restore scroll position BEFORE rendering canvases so the viewport never jumps to page 1
        if (preserveScroll && targetRatioY > 0) {
          viewerContainer.scrollTop = targetRatioY * viewerContainer.scrollHeight;
          viewerContainer.scrollLeft = targetScrollLeft;
        }
        updateCurrentPageIndicator();

        // Phase 2: Render canvases prioritizing pages closest to the current viewport
        const viewCenter = viewerContainer.scrollTop + viewerContainer.clientHeight / 2;
        const ordered = [...pages].sort((a, b) => {
          const wa = pageWrappers[a.p];
          const wb = pageWrappers[b.p];
          const da = wa ? Math.abs(wa.offsetTop + wa.offsetHeight / 2 - viewCenter) : a.p;
          const db = wb ? Math.abs(wb.offsetTop + wb.offsetHeight / 2 - viewCenter) : b.p;
          return da - db;
        });

        let renderedCount = 0;
        for (const item of ordered) {
          if (gen !== renderGeneration) return;
          renderedCount++;
          const ctx = item.canvas.getContext('2d');
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          if (loadingOverlay.classList.contains('visible')) {
            loadingSub.textContent = 'Page ' + renderedCount + ' of ' + pdfDoc.numPages;
          }
          await item.page.render({ canvasContext: ctx, viewport: item.viewport }).promise;

          // Lightweight text layer for copy & search
          try {
            const textContent = await item.page.getTextContent();
            for (const ti of textContent.items) {
              if (!ti.str) continue;
              const tx = pdfjsLib.Util.transform(item.viewport.transform, ti.transform);
              const span = document.createElement('span');
              span.textContent = ti.str;
              const fontSize = Math.hypot(tx[2], tx[3]);
              span.style.left = tx[4] + 'px';
              span.style.top = (tx[5] - fontSize) + 'px';
              span.style.fontSize = fontSize + 'px';
              item.textLayerDiv.appendChild(span);
            }
          } catch {}
        }

        if (pendingSyncTarget) {
          const t = pendingSyncTarget;
          pendingSyncTarget = null;
          applySyncTeXHighlight(t);
        }
      } finally {
        if (gen === renderGeneration) {
          isRendering = false;
        }
      }
    }

    function triggerInverseSync(pageNum, wrapper, evt) {
      const rect = wrapper.getBoundingClientRect();
      const xPx = evt.clientX - rect.left;
      const yPx = evt.clientY - rect.top;
      const xPt = xPx / currentScale;
      const yPt = yPx / currentScale;
      vscode.postMessage({ type: 'inverseSync', page: pageNum, x: xPt, y: yPt });
    }

    function scrollToPage(pageNum) {
      const clamped = Math.max(1, Math.min(pdfDoc ? pdfDoc.numPages : 1, pageNum));
      const wrapper = pageWrappers[clamped];
      if (wrapper) {
        wrapper.scrollIntoView({ behavior: 'smooth', block: 'start' });
        pageInput.value = String(clamped);
      }
    }

    function updateCurrentPageIndicator() {
      if (!pdfDoc) return;
      const containerTop = viewerContainer.scrollTop + 40;
      for (let p = 1; p < pageWrappers.length; p++) {
        const w = pageWrappers[p];
        if (!w) continue;
        if (w.offsetTop + w.offsetHeight >= containerTop) {
          pageInput.value = String(p);
          break;
        }
      }
    }

    function renderLogs() {
      document.getElementById('errCount').textContent = String(logsData.errors.length);
      document.getElementById('warnCount').textContent = String(logsData.warnings.length);

      if (logsData.errors.length > 0) {
        logsBadge.className = 'badge badge-err';
        logsBadge.textContent = String(logsData.errors.length);
      } else if (logsData.warnings.length > 0) {
        logsBadge.className = 'badge badge-warn';
        logsBadge.textContent = String(logsData.warnings.length);
      } else {
        logsBadge.className = 'badge badge-ok';
        logsBadge.textContent = '✓';
      }

      logsBody.innerHTML = '';
      if (activeLogTab === 'raw') {
        const pre = document.createElement('pre');
        pre.className = 'raw-log';
        pre.textContent = logsData.rawLog || 'No compiler log available yet.';
        logsBody.appendChild(pre);
        return;
      }

      let items = [];
      if (activeLogTab === 'errors') items = logsData.errors;
      else if (activeLogTab === 'warnings') items = [...logsData.warnings, ...logsData.info];
      else items = [...logsData.errors, ...logsData.warnings, ...logsData.info];

      if (items.length === 0) {
        logsBody.innerHTML = '<p style="opacity:0.75;">No errors or warnings reported.</p>';
        return;
      }

      for (const item of items) {
        const card = document.createElement('div');
        card.className = 'issue-card ' + item.severity;
        const meta = document.createElement('div');
        meta.className = 'issue-meta';
        meta.innerHTML = '<span>' + escapeHtml(item.baseName) + (item.line ? ':' + item.line : '') + '</span><span>' + escapeHtml(item.category.toUpperCase()) + '</span>';
        const msg = document.createElement('div');
        msg.className = 'issue-msg';
        msg.textContent = item.message;
        const det = document.createElement('div');
        det.className = 'issue-detail';
        det.textContent = item.detail;
        card.appendChild(meta);
        card.appendChild(msg);
        if (item.detail && item.detail !== item.message) card.appendChild(det);
        card.addEventListener('click', () => {
          vscode.postMessage({ type: 'jumpToIssue', file: item.file, line: item.line || 1 });
        });
        logsBody.appendChild(card);
      }
    }

    function escapeHtml(s) {
      return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    }

    function runSearch() {
      const q = searchInput.value.trim().toLowerCase();
      for (const el of searchHits) el.classList.remove('search-hit');
      searchHits = [];
      searchIndex = -1;
      if (!q) { searchStatus.textContent = ''; return; }
      const spans = viewerContainer.querySelectorAll('.text-layer span');
      for (const sp of spans) {
        if (sp.textContent && sp.textContent.toLowerCase().includes(q)) {
          sp.classList.add('search-hit');
          searchHits.push(sp);
        }
      }
      if (searchHits.length > 0) {
        searchIndex = 0;
        searchHits[0].scrollIntoView({ behavior: 'smooth', block: 'center' });
        searchStatus.textContent = '1 / ' + searchHits.length;
      } else {
        searchStatus.textContent = '0 matches';
      }
    }

    // Event bindings
    viewerContainer.addEventListener('scroll', () => {
      if (!isRendering && viewerContainer.scrollHeight > 0 && pageWrappers.length > 1) {
        savedScrollRatioY = viewerContainer.scrollTop / viewerContainer.scrollHeight;
        savedScrollLeft = viewerContainer.scrollLeft;
      }
      updateCurrentPageIndicator();
    });
    recompileBtn.addEventListener('click', () => vscode.postMessage({ type: 'recompile', fastDraft: false }));
    document.getElementById('emptyCompileBtn').addEventListener('click', () => vscode.postMessage({ type: 'recompile', fastDraft: false }));
    document.getElementById('fastBtn').addEventListener('click', () => vscode.postMessage({ type: 'recompile', fastDraft: true }));
    autoCompileBtn.addEventListener('click', () => vscode.postMessage({ type: 'toggleAutoCompile' }));
    logsBtn.addEventListener('click', () => logsDrawer.classList.toggle('open'));
    document.getElementById('closeLogsBtn').addEventListener('click', () => logsDrawer.classList.remove('open'));
    document.getElementById('cleanAuxBtn').addEventListener('click', () => vscode.postMessage({ type: 'cleanAux' }));
    document.getElementById('downloadBtn').addEventListener('click', () => vscode.postMessage({ type: 'downloadPdf' }));

    document.querySelectorAll('.tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        activeLogTab = btn.dataset.tab;
        renderLogs();
      });
    });

    document.getElementById('prevPage').addEventListener('click', () => scrollToPage(parseInt(pageInput.value, 10) - 1));
    document.getElementById('nextPage').addEventListener('click', () => scrollToPage(parseInt(pageInput.value, 10) + 1));
    pageInput.addEventListener('change', () => scrollToPage(parseInt(pageInput.value, 10)));

    zoomSelect.addEventListener('change', () => {
      zoomMode = zoomSelect.value;
      renderAllPages(true);
    });
    document.getElementById('zoomIn').addEventListener('click', () => {
      const next = Math.min(4.0, Math.round((currentScale + 0.15) * 100) / 100);
      zoomMode = String(next);
      renderAllPages(true);
    });
    document.getElementById('zoomOut').addEventListener('click', () => {
      const next = Math.max(0.4, Math.round((currentScale - 0.15) * 100) / 100);
      zoomMode = String(next);
      renderAllPages(true);
    });

    themeSelect.addEventListener('change', () => {
      applyTheme(themeSelect.value);
      vscode.postMessage({ type: 'setTheme', theme: themeSelect.value });
    });

    document.getElementById('searchToggle').addEventListener('click', () => {
      searchBar.classList.toggle('open');
      if (searchBar.classList.contains('open')) searchInput.focus();
    });
    document.getElementById('searchClose').addEventListener('click', () => {
      searchBar.classList.remove('open');
      searchInput.value = '';
      runSearch();
    });
    searchInput.addEventListener('input', runSearch);
    document.getElementById('searchNext').addEventListener('click', () => {
      if (!searchHits.length) return;
      searchIndex = (searchIndex + 1) % searchHits.length;
      searchHits[searchIndex].scrollIntoView({ behavior: 'smooth', block: 'center' });
      searchStatus.textContent = (searchIndex + 1) + ' / ' + searchHits.length;
    });
    document.getElementById('searchPrev').addEventListener('click', () => {
      if (!searchHits.length) return;
      searchIndex = (searchIndex - 1 + searchHits.length) % searchHits.length;
      searchHits[searchIndex].scrollIntoView({ behavior: 'smooth', block: 'center' });
      searchStatus.textContent = (searchIndex + 1) + ' / ' + searchHits.length;
    });

    window.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        searchBar.classList.add('open');
        searchInput.focus();
      }
    });

    let resizeTimer = null;
    window.addEventListener('resize', () => {
      if (!pdfDoc) return;
      if (zoomMode === 'page-width' || zoomMode === 'page-fit') {
        clearTimeout(resizeTimer);
        resizeTimer = setTimeout(() => {
          const dw = Math.abs(viewerContainer.clientWidth - lastRenderWidth);
          const dh = Math.abs(viewerContainer.clientHeight - lastRenderHeight);
          if (zoomMode === 'page-width' && dw < 4) return;
          if (zoomMode === 'page-fit' && dw < 4 && dh < 4) return;
          renderAllPages(true);
        }, 250);
      }
    });

    window.addEventListener('message', async (event) => {
      const msg = event.data;
      switch (msg.type) {
        case 'initConfig':
          applyTheme(msg.theme || 'light');
          zoomMode = msg.defaultZoom || 'page-width';
          zoomSelect.value = zoomMode;
          autoCompileBtn.textContent = msg.autoCompile ? 'Auto: On' : 'Auto: Off';
          autoCompileBtn.classList.toggle('active', Boolean(msg.autoCompile));
          break;
        case 'compiling':
          recompileBtn.classList.toggle('compiling', Boolean(msg.compiling));
          statusText.textContent = msg.compiling ? 'Compiling LaTeX...' : 'Ready';
          if (msg.compiling) {
            showLoading('Compiling LaTeX...', 'Running compiler & updating PDF');
          } else if (!loadingTitle.textContent.startsWith('Rendering')) {
            hideLoading();
          }
          break;
        case 'autoCompileState':
          autoCompileBtn.textContent = msg.enabled ? 'Auto: On' : 'Auto: Off';
          autoCompileBtn.classList.toggle('active', Boolean(msg.enabled));
          break;
        case 'logs':
          logsData = {
            errors: msg.errors || [],
            warnings: msg.warnings || [],
            info: msg.info || [],
            rawLog: msg.rawLog || '',
          };
          renderLogs();
          if (msg.openDrawer) logsDrawer.classList.add('open');
          break;
        case 'toggleLogs':
          logsDrawer.classList.toggle('open', msg.open);
          break;
        case 'loadPdf': {
          const fname = msg.fileName || 'PDF';
          try {
            if (msg.theme) applyTheme(msg.theme);
            statusText.textContent = 'Rendering ' + fname + '...';
            showLoading('Rendering ' + fname + '...', 'Loading document...');
            const bytes = base64ToUint8Array(msg.data);
            const loadingTask = pdfjsLib.getDocument({
              data: bytes,
              cMapUrl: '${cmapsUri}',
              cMapPacked: true,
              standardFontDataUrl: '${standardFontsUri}',
            });
            pdfDoc = await loadingTask.promise;
            pageCountEl.textContent = String(pdfDoc.numPages);
            loadingSub.textContent = 'Page 1 of ' + pdfDoc.numPages;
            await renderAllPages(true);
            statusText.textContent = fname + ' (' + pdfDoc.numPages + ' pages)';
          } catch (err) {
            statusText.textContent = 'PDF render error: ' + err.message;
          } finally {
            hideLoading();
          }
          break;
        }
        case 'synctexForward': {
          const t = msg.target;
          if (!t) break;
          if (!applySyncTeXHighlight(t)) {
            pendingSyncTarget = t;
          }
          break;
        }
      }
    });

    vscode.postMessage({ type: 'ready' });
  </script>
</body>
</html>`;
  }
}

function serializeIssue(issue: LogIssue) {
  return {
    severity: issue.severity,
    file: issue.file,
    baseName: path.basename(issue.file),
    line: issue.line,
    message: issue.message,
    detail: issue.detail,
    category: issue.category,
  };
}

function getNonce(): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  let out = '';
  for (let i = 0; i < 32; i++) {
    out += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return out;
}
