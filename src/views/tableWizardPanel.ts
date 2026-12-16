import * as vscode from 'vscode';

/**
 * Visual Table Editor webview modal.
 * Lets users visually edit rows/columns, alignments, booktabs/grid borders,
 * caption & label, preview generated LaTeX live, and insert into the active editor.
 */
export class TableWizardPanel {
  public static open(): void {
    const targetEditor = vscode.window.activeTextEditor;
    const panel = vscode.window.createWebviewPanel(
      'vslatex.tableWizard',
      'VSLaTeX Visual Table Editor',
      vscode.ViewColumn.Beside,
      { enableScripts: true }
    );

    panel.webview.html = getTableWizardHtml();

    panel.webview.onDidReceiveMessage(async (msg) => {
      if (msg.type === 'insert' && typeof msg.latex === 'string') {
        const editor = targetEditor && !targetEditor.document.isClosed
          ? targetEditor
          : vscode.window.activeTextEditor;
        if (!editor) {
          await vscode.env.clipboard.writeText(msg.latex);
          vscode.window.showInformationMessage('No active editor — table LaTeX copied to clipboard.');
          return;
        }
        await editor.edit((eb) => {
          eb.replace(editor.selection, msg.latex);
        });
        panel.dispose();
      } else if (msg.type === 'copy' && typeof msg.latex === 'string') {
        await vscode.env.clipboard.writeText(msg.latex);
        vscode.window.showInformationMessage('Table LaTeX copied to clipboard.');
      }
    });
  }
}

function getTableWizardHtml(): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<style>
  body {
    font-family: var(--vscode-font-family); font-size: 13px;
    color: var(--vscode-foreground); background: var(--vscode-editor-background);
    padding: 16px; margin: 0;
  }
  h2 { margin: 0 0 12px; font-size: 16px; }
  .controls { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 12px; align-items: center; }
  button, select, input {
    background: var(--vscode-button-secondaryBackground); color: var(--vscode-button-secondaryForeground);
    border: 1px solid var(--vscode-panel-border); border-radius: 4px; padding: 5px 10px; font-size: 12px;
  }
  button { cursor: pointer; }
  button.primary { background: #4f9c45; color: #fff; border-color: #4f9c45; font-weight: 600; }
  input[type="text"] { background: var(--vscode-input-background); color: var(--vscode-input-foreground); }
  table.grid { border-collapse: collapse; margin-bottom: 14px; width: 100%; }
  table.grid td, table.grid th {
    border: 1px solid var(--vscode-panel-border); padding: 4px;
  }
  table.grid input {
    width: 100%; box-sizing: border-box; border: none; background: transparent;
    color: var(--vscode-foreground); padding: 4px;
  }
  table.grid tr:first-child td { background: rgba(79,156,69,0.12); font-weight: 600; }
  .align-row td { text-align: center; background: var(--vscode-editorWidget-background); }
  pre {
    background: var(--vscode-textCodeBlock-background, #1e1e1e);
    border: 1px solid var(--vscode-panel-border); border-radius: 4px;
    padding: 10px; overflow: auto; font-size: 12px; max-height: 220px;
  }
  .meta-row { display: flex; gap: 10px; margin-bottom: 10px; flex-wrap: wrap; }
  .meta-row label { display: flex; flex-direction: column; gap: 3px; font-size: 11px; flex: 1; min-width: 160px; }
</style>
</head>
<body>
  <h2>Visual LaTeX Table Editor</h2>
  <div class="controls">
    <button id="addRow">+ Row</button>
    <button id="delRow">− Row</button>
    <button id="addCol">+ Column</button>
    <button id="delCol">− Column</button>
    <select id="styleSelect">
      <option value="booktabs">Booktabs (Academic)</option>
      <option value="grid">Full Grid Borders</option>
      <option value="minimal">Horizontal Lines Only</option>
    </select>
    <label><input type="checkbox" id="boldHeader" checked /> Bold Header</label>
  </div>

  <div class="meta-row">
    <label>Caption <input type="text" id="caption" value="Sample comparison table" /></label>
    <label>Label <input type="text" id="label" value="tab:results" /></label>
    <label>Placement <input type="text" id="placement" value="htbp" /></label>
  </div>

  <table id="grid" class="grid"></table>

  <div class="controls">
    <button id="insertBtn" class="primary">Insert into Editor</button>
    <button id="copyBtn">Copy LaTeX</button>
  </div>

  <pre id="preview"></pre>

  <script>
    const vscode = acquireVsCodeApi();
    let rows = 3;
    let cols = 3;
    let aligns = ['l', 'c', 'c'];
    let data = [
      ['Method', 'Accuracy (%)', 'Time (ms)'],
      ['Baseline', '84.2', '12.5'],
      ['Proposed', '91.7', '9.8'],
    ];

    const gridEl = document.getElementById('grid');
    const previewEl = document.getElementById('preview');

    function ensureShape() {
      while (aligns.length < cols) aligns.push('c');
      aligns.length = cols;
      while (data.length < rows) data.push(Array(cols).fill(''));
      data.length = rows;
      for (let r = 0; r < rows; r++) {
        while (data[r].length < cols) data[r].push('');
        data[r].length = cols;
      }
    }

    function renderGrid() {
      ensureShape();
      gridEl.innerHTML = '';

      // Alignment selector row
      const alignTr = document.createElement('tr');
      alignTr.className = 'align-row';
      for (let c = 0; c < cols; c++) {
        const td = document.createElement('td');
        const sel = document.createElement('select');
        for (const [val, lbl] of [['l', 'Left (l)'], ['c', 'Center (c)'], ['r', 'Right (r)']]) {
          const opt = document.createElement('option');
          opt.value = val; opt.textContent = lbl;
          if (aligns[c] === val) opt.selected = true;
          sel.appendChild(opt);
        }
        sel.addEventListener('change', (e) => { aligns[c] = e.target.value; updatePreview(); });
        td.appendChild(sel);
        alignTr.appendChild(td);
      }
      gridEl.appendChild(alignTr);

      for (let r = 0; r < rows; r++) {
        const tr = document.createElement('tr');
        for (let c = 0; c < cols; c++) {
          const td = document.createElement('td');
          const inp = document.createElement('input');
          inp.value = data[r][c];
          inp.placeholder = r === 0 ? 'Header ' + (c + 1) : 'Cell';
          inp.addEventListener('input', (e) => { data[r][c] = e.target.value; updatePreview(); });
          td.appendChild(inp);
          tr.appendChild(td);
        }
        gridEl.appendChild(tr);
      }
      updatePreview();
    }

    function generateLatex() {
      const style = document.getElementById('styleSelect').value;
      const boldHeader = document.getElementById('boldHeader').checked;
      const caption = document.getElementById('caption').value.trim();
      const label = document.getElementById('label').value.trim();
      const placement = document.getElementById('placement').value.trim() || 'htbp';

      const colSpec = style === 'grid' ? '|' + aligns.join('|') + '|' : aligns.join('');
      const lines = [
        '\\\\begin{table}[' + placement + ']',
        '  \\\\centering',
      ];
      if (caption) lines.push('  \\\\caption{' + caption + '}');
      if (label) lines.push('  \\\\label{' + label + '}');
      lines.push('  \\\\begin{tabular}{' + colSpec + '}');

      if (style === 'booktabs') lines.push('    \\\\toprule');
      else lines.push('    \\\\hline');

      for (let r = 0; r < rows; r++) {
        const cells = data[r].map((cell) => {
          const text = cell.trim();
          return r === 0 && boldHeader && text ? '\\\\textbf{' + text + '}' : text;
        });
        lines.push('    ' + cells.join(' & ') + ' \\\\\\\\');
        if (r === 0) {
          lines.push(style === 'booktabs' ? '    \\\\midrule' : '    \\\\hline');
        } else if (style === 'grid') {
          lines.push('    \\\\hline');
        }
      }

      if (style === 'booktabs') lines.push('    \\\\bottomrule');
      else if (style === 'minimal') lines.push('    \\\\hline');

      lines.push('  \\\\end{tabular}');
      lines.push('\\\\end{table}');
      return lines.join('\\n');
    }

    function updatePreview() {
      previewEl.textContent = generateLatex();
    }

    document.getElementById('addRow').addEventListener('click', () => { rows++; renderGrid(); });
    document.getElementById('delRow').addEventListener('click', () => { if (rows > 2) { rows--; renderGrid(); } });
    document.getElementById('addCol').addEventListener('click', () => { cols++; renderGrid(); });
    document.getElementById('delCol').addEventListener('click', () => { if (cols > 1) { cols--; renderGrid(); } });
    document.getElementById('styleSelect').addEventListener('change', updatePreview);
    document.getElementById('boldHeader').addEventListener('change', updatePreview);
    document.getElementById('caption').addEventListener('input', updatePreview);
    document.getElementById('label').addEventListener('input', updatePreview);
    document.getElementById('placement').addEventListener('input', updatePreview);
    document.getElementById('insertBtn').addEventListener('click', () => vscode.postMessage({ type: 'insert', latex: generateLatex() }));
    document.getElementById('copyBtn').addEventListener('click', () => vscode.postMessage({ type: 'copy', latex: generateLatex() }));

    renderGrid();
  </script>
</body>
</html>`;
}
