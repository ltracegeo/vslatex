import * as vscode from 'vscode';

interface SymbolEntry {
  glyph: string;
  cmd: string;
  cat: string;
}

const SYMBOLS: SymbolEntry[] = [
  // Greek lowercase
  { glyph: 'α', cmd: '\\alpha', cat: 'Greek' }, { glyph: 'β', cmd: '\\beta', cat: 'Greek' },
  { glyph: 'γ', cmd: '\\gamma', cat: 'Greek' }, { glyph: 'δ', cmd: '\\delta', cat: 'Greek' },
  { glyph: 'ε', cmd: '\\varepsilon', cat: 'Greek' }, { glyph: 'ζ', cmd: '\\zeta', cat: 'Greek' },
  { glyph: 'η', cmd: '\\eta', cat: 'Greek' }, { glyph: 'θ', cmd: '\\theta', cat: 'Greek' },
  { glyph: 'ι', cmd: '\\iota', cat: 'Greek' }, { glyph: 'κ', cmd: '\\kappa', cat: 'Greek' },
  { glyph: 'λ', cmd: '\\lambda', cat: 'Greek' }, { glyph: 'μ', cmd: '\\mu', cat: 'Greek' },
  { glyph: 'ν', cmd: '\\nu', cat: 'Greek' }, { glyph: 'ξ', cmd: '\\xi', cat: 'Greek' },
  { glyph: 'π', cmd: '\\pi', cat: 'Greek' }, { glyph: 'ρ', cmd: '\\rho', cat: 'Greek' },
  { glyph: 'σ', cmd: '\\sigma', cat: 'Greek' }, { glyph: 'τ', cmd: '\\tau', cat: 'Greek' },
  { glyph: 'υ', cmd: '\\upsilon', cat: 'Greek' }, { glyph: 'φ', cmd: '\\varphi', cat: 'Greek' },
  { glyph: 'χ', cmd: '\\chi', cat: 'Greek' }, { glyph: 'ψ', cmd: '\\psi', cat: 'Greek' },
  { glyph: 'ω', cmd: '\\omega', cat: 'Greek' },
  // Greek uppercase
  { glyph: 'Γ', cmd: '\\Gamma', cat: 'Greek' }, { glyph: 'Δ', cmd: '\\Delta', cat: 'Greek' },
  { glyph: 'Θ', cmd: '\\Theta', cat: 'Greek' }, { glyph: 'Λ', cmd: '\\Lambda', cat: 'Greek' },
  { glyph: 'Ξ', cmd: '\\Xi', cat: 'Greek' }, { glyph: 'Π', cmd: '\\Pi', cat: 'Greek' },
  { glyph: 'Σ', cmd: '\\Sigma', cat: 'Greek' }, { glyph: 'Φ', cmd: '\\Phi', cat: 'Greek' },
  { glyph: 'Ψ', cmd: '\\Psi', cat: 'Greek' }, { glyph: 'Ω', cmd: '\\Omega', cat: 'Greek' },
  // Operators
  { glyph: '±', cmd: '\\pm', cat: 'Operators' }, { glyph: '∓', cmd: '\\mp', cat: 'Operators' },
  { glyph: '×', cmd: '\\times', cat: 'Operators' }, { glyph: '÷', cmd: '\\div', cat: 'Operators' },
  { glyph: '·', cmd: '\\cdot', cat: 'Operators' }, { glyph: '∘', cmd: '\\circ', cat: 'Operators' },
  { glyph: '⊕', cmd: '\\oplus', cat: 'Operators' }, { glyph: '⊗', cmd: '\\otimes', cat: 'Operators' },
  { glyph: '∗', cmd: '\\ast', cat: 'Operators' }, { glyph: '★', cmd: '\\star', cat: 'Operators' },
  { glyph: '†', cmd: '\\dagger', cat: 'Operators' }, { glyph: '‡', cmd: '\\ddagger', cat: 'Operators' },
  // Relations
  { glyph: '≤', cmd: '\\leq', cat: 'Relations' }, { glyph: '≥', cmd: '\\geq', cat: 'Relations' },
  { glyph: '≠', cmd: '\\neq', cat: 'Relations' }, { glyph: '≈', cmd: '\\approx', cat: 'Relations' },
  { glyph: '≡', cmd: '\\equiv', cat: 'Relations' }, { glyph: '∼', cmd: '\\sim', cat: 'Relations' },
  { glyph: '≃', cmd: '\\simeq', cat: 'Relations' }, { glyph: '≅', cmd: '\\cong', cat: 'Relations' },
  { glyph: '∝', cmd: '\\propto', cat: 'Relations' }, { glyph: '≪', cmd: '\\ll', cat: 'Relations' },
  { glyph: '≫', cmd: '\\gg', cat: 'Relations' }, { glyph: '⊥', cmd: '\\perp', cat: 'Relations' },
  { glyph: '∥', cmd: '\\parallel', cat: 'Relations' }, { glyph: '∣', cmd: '\\mid', cat: 'Relations' },
  // Logic & Sets
  { glyph: '∀', cmd: '\\forall', cat: 'Logic' }, { glyph: '∃', cmd: '\\exists', cat: 'Logic' },
  { glyph: '¬', cmd: '\\neg', cat: 'Logic' }, { glyph: '∧', cmd: '\\land', cat: 'Logic' },
  { glyph: '∨', cmd: '\\lor', cat: 'Logic' }, { glyph: '∈', cmd: '\\in', cat: 'Logic' },
  { glyph: '∉', cmd: '\\notin', cat: 'Logic' }, { glyph: '⊂', cmd: '\\subset', cat: 'Logic' },
  { glyph: '⊆', cmd: '\\subseteq', cat: 'Logic' }, { glyph: '⊃', cmd: '\\supset', cat: 'Logic' },
  { glyph: '∪', cmd: '\\cup', cat: 'Logic' }, { glyph: '∩', cmd: '\\cap', cat: 'Logic' },
  { glyph: '∅', cmd: '\\emptyset', cat: 'Logic' }, { glyph: 'ℝ', cmd: '\\mathbb{R}', cat: 'Logic' },
  { glyph: 'ℕ', cmd: '\\mathbb{N}', cat: 'Logic' }, { glyph: 'ℤ', cmd: '\\mathbb{Z}', cat: 'Logic' },
  { glyph: 'ℂ', cmd: '\\mathbb{C}', cat: 'Logic' }, { glyph: '𝔼', cmd: '\\mathbb{E}', cat: 'Logic' },
  // Arrows
  { glyph: '→', cmd: '\\rightarrow', cat: 'Arrows' }, { glyph: '←', cmd: '\\leftarrow', cat: 'Arrows' },
  { glyph: '↔', cmd: '\\leftrightarrow', cat: 'Arrows' }, { glyph: '⇒', cmd: '\\Rightarrow', cat: 'Arrows' },
  { glyph: '⇐', cmd: '\\Leftarrow', cat: 'Arrows' }, { glyph: '⇔', cmd: '\\Leftrightarrow', cat: 'Arrows' },
  { glyph: '↦', cmd: '\\mapsto', cat: 'Arrows' }, { glyph: '↑', cmd: '\\uparrow', cat: 'Arrows' },
  { glyph: '↓', cmd: '\\downarrow', cat: 'Arrows' }, { glyph: '⟹', cmd: '\\implies', cat: 'Arrows' },
  { glyph: '⟺', cmd: '\\iff', cat: 'Arrows' },
  // Calculus & Big Ops
  { glyph: '∑', cmd: '\\sum_{i=1}^{n}', cat: 'Calculus' }, { glyph: '∏', cmd: '\\prod_{i=1}^{n}', cat: 'Calculus' },
  { glyph: '∫', cmd: '\\int_{a}^{b}', cat: 'Calculus' }, { glyph: '∮', cmd: '\\oint', cat: 'Calculus' },
  { glyph: '∂', cmd: '\\partial', cat: 'Calculus' }, { glyph: '∇', cmd: '\\nabla', cat: 'Calculus' },
  { glyph: '∞', cmd: '\\infty', cat: 'Calculus' }, { glyph: '√', cmd: '\\sqrt{}', cat: 'Calculus' },
  { glyph: 'a/b', cmd: '\\frac{}{}', cat: 'Calculus' }, { glyph: 'lim', cmd: '\\lim_{x \\to \\infty}', cat: 'Calculus' },
  // Delimiters & Misc
  { glyph: '⟨⟩', cmd: '\\langle  \\rangle', cat: 'Misc' }, { glyph: '⌊⌋', cmd: '\\lfloor  \\rfloor', cat: 'Misc' },
  { glyph: '⌈⌉', cmd: '\\lceil  \\rceil', cat: 'Misc' }, { glyph: '…', cmd: '\\ldots', cat: 'Misc' },
  { glyph: '⋯', cmd: '\\cdots', cat: 'Misc' }, { glyph: '⋮', cmd: '\\vdots', cat: 'Misc' },
  { glyph: '⋱', cmd: '\\ddots', cat: 'Misc' }, { glyph: 'ℓ', cmd: '\\ell', cat: 'Misc' },
  { glyph: 'ℏ', cmd: '\\hbar', cat: 'Misc' }, { glyph: '°', cmd: '^\\circ', cat: 'Misc' },
  { glyph: '✓', cmd: '\\checkmark', cat: 'Misc' }, { glyph: '§', cmd: '\\S', cat: 'Misc' },
];

/**
 * Searchable Math & LaTeX Symbol Palette webview sidebar.
 */
export class SymbolPaletteProvider implements vscode.WebviewViewProvider {
  public static readonly viewId = 'vslatex.symbolsView';

  public resolveWebviewView(webviewView: vscode.WebviewView): void {
    webviewView.webview.options = { enableScripts: true };
    webviewView.webview.html = this.getHtml();

    webviewView.webview.onDidReceiveMessage(async (msg) => {
      if (msg.type === 'insert' && typeof msg.cmd === 'string') {
        const editor = vscode.window.activeTextEditor;
        if (!editor) {
          vscode.window.showWarningMessage('Open a LaTeX file to insert a symbol.');
          return;
        }
        await editor.edit((eb) => {
          for (const sel of editor.selections) {
            eb.replace(sel, msg.cmd);
          }
        });
      }
    });
  }

  private getHtml(): string {
    const dataJson = JSON.stringify(SYMBOLS);
    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<style>
  body {
    font-family: var(--vscode-font-family); font-size: 12px;
    color: var(--vscode-foreground); padding: 6px 8px; margin: 0;
  }
  input {
    width: 100%; box-sizing: border-box; padding: 5px 7px; margin-bottom: 6px;
    background: var(--vscode-input-background); color: var(--vscode-input-foreground);
    border: 1px solid var(--vscode-input-border, #444); border-radius: 3px;
  }
  .cats { display: flex; flex-wrap: wrap; gap: 3px; margin-bottom: 8px; }
  .cat-btn {
    padding: 2px 6px; font-size: 11px; border-radius: 3px; cursor: pointer;
    background: var(--vscode-button-secondaryBackground); color: var(--vscode-button-secondaryForeground);
    border: none;
  }
  .cat-btn.active { background: #4f9c45; color: #fff; }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(38px, 1fr)); gap: 4px; }
  .sym {
    display: flex; align-items: center; justify-content: center;
    height: 34px; font-size: 15px; border-radius: 4px; cursor: pointer;
    background: var(--vscode-editorWidget-background);
    border: 1px solid var(--vscode-panel-border);
  }
  .sym:hover { background: var(--vscode-list-hoverBackground); border-color: #4f9c45; }
</style>
</head>
<body>
  <input id="search" type="text" placeholder="Search symbol (e.g. alpha, sum, arrow)..." />
  <div id="cats" class="cats"></div>
  <div id="grid" class="grid"></div>
  <script>
    const vscode = acquireVsCodeApi();
    const symbols = ${dataJson};
    const categories = ['All', ...Array.from(new Set(symbols.map(s => s.cat)))];
    let activeCat = 'All';

    const catsEl = document.getElementById('cats');
    const gridEl = document.getElementById('grid');
    const searchEl = document.getElementById('search');

    function renderCats() {
      catsEl.innerHTML = '';
      for (const c of categories) {
        const b = document.createElement('button');
        b.className = 'cat-btn' + (c === activeCat ? ' active' : '');
        b.textContent = c;
        b.addEventListener('click', () => { activeCat = c; renderCats(); renderGrid(); });
        catsEl.appendChild(b);
      }
    }

    function renderGrid() {
      const q = searchEl.value.trim().toLowerCase();
      gridEl.innerHTML = '';
      for (const s of symbols) {
        if (activeCat !== 'All' && s.cat !== activeCat) continue;
        if (q && !s.cmd.toLowerCase().includes(q) && !s.glyph.toLowerCase().includes(q) && !s.cat.toLowerCase().includes(q)) continue;
        const btn = document.createElement('div');
        btn.className = 'sym';
        btn.textContent = s.glyph;
        btn.title = s.cmd + ' (' + s.cat + ')';
        btn.addEventListener('click', () => vscode.postMessage({ type: 'insert', cmd: s.cmd }));
        gridEl.appendChild(btn);
      }
    }

    searchEl.addEventListener('input', renderGrid);
    renderCats();
    renderGrid();
  </script>
</body>
</html>`;
  }
}
