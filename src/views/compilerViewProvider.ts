import * as path from 'path';
import * as vscode from 'vscode';
import { AutoCompileMode, CompilerEngine, getConfig, updateConfig } from '../config';
import { ProjectIndex } from '../core/projectIndex';

/**
 * Compiler & Project Settings sidebar webview.
 */
export class CompilerViewProvider implements vscode.WebviewViewProvider {
  public static readonly viewId = 'vslatex.compilerView';
  private view?: vscode.WebviewView;

  constructor(private projectIndex: ProjectIndex) {
    this.projectIndex.onDidUpdate(() => this.pushState());
  }

  public resolveWebviewView(webviewView: vscode.WebviewView): void {
    this.view = webviewView;
    webviewView.webview.options = { enableScripts: true };
    webviewView.webview.html = this.getHtml();

    webviewView.webview.onDidReceiveMessage(async (msg) => {
      switch (msg.type) {
        case 'ready':
          this.pushState();
          break;
        case 'setEngine':
          await updateConfig('compiler.engine', msg.value as CompilerEngine);
          this.pushState();
          break;
        case 'setAutoCompile':
          await updateConfig('compiler.autoCompile', msg.value as AutoCompileMode);
          this.pushState();
          break;
        case 'setFastDraft':
          await updateConfig('compiler.fastDraftMode', Boolean(msg.value));
          this.pushState();
          break;
        case 'setStopOnError':
          await updateConfig('compiler.stopOnFirstError', Boolean(msg.value));
          this.pushState();
          break;
        case 'setShellEscape':
          await updateConfig('compiler.shellEscape', Boolean(msg.value));
          this.pushState();
          break;
        case 'command':
          if (typeof msg.command === 'string') {
            await vscode.commands.executeCommand(msg.command);
          }
          break;
      }
    });
  }

  public pushState(): void {
    if (!this.view) return;
    const cfg = getConfig();
    const mainFile = this.projectIndex.getMainFile();
    this.view.webview.postMessage({
      type: 'state',
      engine: cfg.engine,
      autoCompile: cfg.autoCompile,
      fastDraftMode: cfg.fastDraftMode,
      stopOnFirstError: cfg.stopOnFirstError,
      shellEscape: cfg.shellEscape,
      mainFile: mainFile ? path.basename(mainFile) : 'Not detected',
    });
  }

  private getHtml(): string {
    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<style>
  body {
    font-family: var(--vscode-font-family); font-size: 12px;
    color: var(--vscode-foreground); padding: 8px 10px; margin: 0;
  }
  .btn-row { display: flex; gap: 6px; margin-bottom: 10px; }
  button {
    background: var(--vscode-button-secondaryBackground); color: var(--vscode-button-secondaryForeground);
    border: none; border-radius: 4px; padding: 6px 8px; cursor: pointer; font-size: 12px;
  }
  button:hover { background: var(--vscode-button-secondaryHoverBackground); }
  button.primary {
    flex: 1; background: #4f9c45; color: #fff; font-weight: 600;
  }
  button.primary:hover { background: #428739; }
  .field { margin-bottom: 9px; }
  .field label { display: block; font-size: 11px; opacity: 0.8; margin-bottom: 3px; }
  select {
    width: 100%; padding: 4px 6px; border-radius: 3px;
    background: var(--vscode-dropdown-background); color: var(--vscode-dropdown-foreground);
    border: 1px solid var(--vscode-dropdown-border);
  }
  .check { display: flex; align-items: center; gap: 6px; margin-bottom: 6px; cursor: pointer; }
  .main-file {
    display: flex; align-items: center; justify-content: space-between;
    background: var(--vscode-input-background); padding: 4px 7px; border-radius: 3px;
    border: 1px solid var(--vscode-input-border, transparent);
  }
  .section-title {
    font-size: 11px; text-transform: uppercase; letter-spacing: 0.5px;
    opacity: 0.7; margin: 12px 0 6px; border-top: 1px solid var(--vscode-panel-border); padding-top: 8px;
  }
  .action-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
</style>
</head>
<body>
  <div class="btn-row">
    <button class="primary" id="compileBtn" data-tip="Compile LaTeX Project" data-key="B">▶ Recompile</button>
    <button id="previewBtn" data-tip="Open Live PDF Preview" data-key="V">📄 PDF</button>
  </div>

  <div class="field">
    <label>Main Document</label>
    <div class="main-file">
      <span id="mainFileLabel">Detecting...</span>
      <button id="changeMainBtn" style="padding:2px 6px;font-size:11px;">Change</button>
    </div>
  </div>

  <div class="field">
    <label>Compiler Engine</label>
    <select id="engineSelect">
      <option value="pdflatex">pdfLaTeX</option>
      <option value="xelatex">XeLaTeX</option>
      <option value="lualatex">LuaLaTeX</option>
      <option value="latex">LaTeX (dvipdfmx)</option>
      <option value="tectonic">Tectonic</option>
    </select>
  </div>

  <div class="field">
    <label>Auto-Compile</label>
    <select id="autoSelect">
      <option value="onSave">On Save</option>
      <option value="onType">Live (On Type)</option>
      <option value="off">Off (Manual)</option>
    </select>
  </div>

  <label class="check"><input type="checkbox" id="fastDraft" /> Fast [draft] mode</label>
  <label class="check"><input type="checkbox" id="stopOnError" /> Stop on first error</label>
  <label class="check"><input type="checkbox" id="shellEscape" /> Enable --shell-escape</label>

  <div class="section-title">Project Actions</div>
  <div class="action-grid">
    <button data-cmd="vslatex.openTableWizard" data-tip="Open Visual Table Editor" data-key="T">▦ Table Editor</button>
    <button data-cmd="vslatex.insertFigure" data-tip="Open Insert Figure Wizard" data-key="F">🖼 Insert Figure</button>
    <button data-cmd="vslatex.wordCount" data-tip="Show LaTeX Word Count" data-key="W">∑ Word Count</button>
    <button data-cmd="vslatex.newFromTemplate" data-tip="New Project from Template" data-key="N">✦ Template</button>
    <button data-cmd="vslatex.cleanAux" data-tip="Clean Auxiliary Build Files" data-key="C">🗑 Clean Aux</button>
    <button data-cmd="vslatex.exportZip" data-tip="Download Project Source as ZIP" data-key="Z">📦 Export ZIP</button>
    <button data-cmd="vslatex.showLogs" data-tip="Show Compiler Logs & Errors" data-key="L">📋 Logs</button>
    <button data-cmd="vslatex.checkEnvironment" data-tip="Check TeX Distribution & Tools" data-key="K">⚙ Check TeX</button>
  </div>

  <script>
    const vscode = acquireVsCodeApi();
    const modPrefix = /Mac|iPhone|iPad/i.test(navigator.platform) ? 'Cmd+Alt+' : 'Ctrl+Alt+';
    document.querySelectorAll('[data-tip]').forEach((el) => {
      const tip = el.dataset.tip;
      const key = el.dataset.key;
      el.title = key ? tip + ' (' + modPrefix + key + ')' : tip;
    });
    document.getElementById('compileBtn').addEventListener('click', () => vscode.postMessage({ type: 'command', command: 'vslatex.compile' }));
    document.getElementById('previewBtn').addEventListener('click', () => vscode.postMessage({ type: 'command', command: 'vslatex.viewPdf' }));
    document.getElementById('changeMainBtn').addEventListener('click', () => vscode.postMessage({ type: 'command', command: 'vslatex.selectMainFile' }));
    document.getElementById('engineSelect').addEventListener('change', (e) => vscode.postMessage({ type: 'setEngine', value: e.target.value }));
    document.getElementById('autoSelect').addEventListener('change', (e) => vscode.postMessage({ type: 'setAutoCompile', value: e.target.value }));
    document.getElementById('fastDraft').addEventListener('change', (e) => vscode.postMessage({ type: 'setFastDraft', value: e.target.checked }));
    document.getElementById('stopOnError').addEventListener('change', (e) => vscode.postMessage({ type: 'setStopOnError', value: e.target.checked }));
    document.getElementById('shellEscape').addEventListener('change', (e) => vscode.postMessage({ type: 'setShellEscape', value: e.target.checked }));
    document.querySelectorAll('[data-cmd]').forEach((btn) => {
      btn.addEventListener('click', () => vscode.postMessage({ type: 'command', command: btn.dataset.cmd }));
    });

    window.addEventListener('message', (e) => {
      const m = e.data;
      if (m.type === 'state') {
        document.getElementById('engineSelect').value = m.engine;
        document.getElementById('autoSelect').value = m.autoCompile;
        document.getElementById('fastDraft').checked = m.fastDraftMode;
        document.getElementById('stopOnError').checked = m.stopOnFirstError;
        document.getElementById('shellEscape').checked = m.shellEscape;
        document.getElementById('mainFileLabel').textContent = m.mainFile;
      }
    });
    vscode.postMessage({ type: 'ready' });
  </script>
</body>
</html>`;
  }
}
