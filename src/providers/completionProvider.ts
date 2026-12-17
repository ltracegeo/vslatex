import * as path from 'path';
import * as vscode from 'vscode';
import { ProjectIndex } from '../core/projectIndex';

const COMMON_ENVIRONMENTS = [
  'document', 'abstract', 'figure', 'figure*', 'table', 'table*', 'tabular', 'tabularx',
  'equation', 'equation*', 'align', 'align*', 'gather', 'gather*', 'multline', 'multline*',
  'cases', 'pmatrix', 'bmatrix', 'vmatrix', 'matrix', 'split', 'subequations',
  'itemize', 'enumerate', 'description', 'quote', 'quotation', 'verse', 'center',
  'flushleft', 'flushright', 'minipage', 'verbatim', 'lstlisting', 'minted',
  'theorem', 'lemma', 'proposition', 'corollary', 'definition', 'proof', 'remark', 'example',
  'frame', 'block', 'columns', 'column', 'tikzpicture', 'algorithm', 'algorithmic',
];

const COMMON_PACKAGES: Array<[string, string]> = [
  ['amsmath', 'AMS mathematical facilities (align, equation, cases, etc.)'],
  ['amssymb', 'Extended mathematical symbols (\\mathbb, \\mathfrak, etc.)'],
  ['amsthm', 'Theorem-like environments and proofs'],
  ['graphicx', 'Include external graphics (\\includegraphics)'],
  ['hyperref', 'Clickable hyperlinks, bookmarks, and PDF metadata'],
  ['geometry', 'Flexible page margins and paper layout'],
  ['booktabs', 'Publication-quality horizontal rules (\\toprule, \\midrule, \\bottomrule)'],
  ['xcolor', 'Color support for text, tables, and graphics'],
  ['biblatex', 'Modern bibliography management with Biber'],
  ['natbib', 'Flexible author-year and numerical citations'],
  ['cleveref', 'Intelligent cross-referencing (\\cref, \\Cref)'],
  ['subcaption', 'Subfigures and subtables'],
  ['float', 'Improved control over floating figures and tables ([H])'],
  ['enumitem', 'Customize itemize, enumerate, and description lists'],
  ['listings', 'Source code syntax highlighting'],
  ['minted', 'Pygments-powered code highlighting (requires --shell-escape)'],
  ['tikz', 'Programmatic vector graphics'],
  ['pgfplots', 'Publication-quality plots and charts'],
  ['siunitx', 'SI units and aligned numerical table columns'],
  ['microtype', 'Subliminal typographic refinements'],
  ['fontenc', 'Font encoding selection (e.g. [T1])'],
  ['inputenc', 'Input encoding selection (e.g. [utf8])'],
  ['babel', 'Multilingual hyphenation and localization'],
  ['fontspec', 'System font selection for XeLaTeX and LuaLaTeX'],
  ['fancyhdr', 'Custom headers and footers'],
  ['setspace', 'Line spacing control (\\onehalfspacing, \\doublespacing)'],
  ['multirow', 'Multi-row cells in tables'],
  ['tabularx', 'Tables with auto-sized X columns'],
  ['algorithm2e', 'Typesetting algorithms and pseudocode'],
  ['lipsum', 'Lorem ipsum placeholder text'],
];

const COMMON_COMMANDS: Array<{ cmd: string; snippet?: string; doc: string }> = [
  { cmd: 'section', snippet: 'section{$1}', doc: 'Start a numbered section' },
  { cmd: 'subsection', snippet: 'subsection{$1}', doc: 'Start a numbered subsection' },
  { cmd: 'subsubsection', snippet: 'subsubsection{$1}', doc: 'Start a numbered subsubsection' },
  { cmd: 'chapter', snippet: 'chapter{$1}', doc: 'Start a numbered chapter' },
  { cmd: 'paragraph', snippet: 'paragraph{$1}', doc: 'Start a paragraph heading' },
  { cmd: 'textbf', snippet: 'textbf{$1}', doc: 'Bold text' },
  { cmd: 'textit', snippet: 'textit{$1}', doc: 'Italic text' },
  { cmd: 'emph', snippet: 'emph{$1}', doc: 'Emphasized text' },
  { cmd: 'underline', snippet: 'underline{$1}', doc: 'Underlined text' },
  { cmd: 'texttt', snippet: 'texttt{$1}', doc: 'Monospace / typewriter text' },
  { cmd: 'textsc', snippet: 'textsc{$1}', doc: 'Small caps text' },
  { cmd: 'footnote', snippet: 'footnote{$1}', doc: 'Insert a footnote' },
  { cmd: 'label', snippet: 'label{$1}', doc: 'Define a cross-reference label' },
  { cmd: 'ref', snippet: 'ref{$1}', doc: 'Reference a label' },
  { cmd: 'eqref', snippet: 'eqref{$1}', doc: 'Reference an equation label with parentheses' },
  { cmd: 'autoref', snippet: 'autoref{$1}', doc: 'Reference with automatic prefix (Figure, Section, etc.)' },
  { cmd: 'cref', snippet: 'cref{$1}', doc: 'Cleveref intelligent reference' },
  { cmd: 'cite', snippet: 'cite{$1}', doc: 'Cite a bibliography entry' },
  { cmd: 'citep', snippet: 'citep{$1}', doc: 'Parenthetical citation (natbib)' },
  { cmd: 'citet', snippet: 'citet{$1}', doc: 'Textual citation (natbib)' },
  { cmd: 'includegraphics', snippet: 'includegraphics[width=${1:0.8}\\textwidth]{$2}', doc: 'Insert an image' },
  { cmd: 'caption', snippet: 'caption{$1}', doc: 'Caption for figure or table' },
  { cmd: 'centering', doc: 'Center content within environment' },
  { cmd: 'begin', snippet: 'begin{${1:env}}\n\t$0\n\\end{${1:env}}', doc: 'Start a LaTeX environment' },
  { cmd: 'usepackage', snippet: 'usepackage{$1}', doc: 'Load a LaTeX package' },
  { cmd: 'documentclass', snippet: 'documentclass[${1:11pt}]{${2:article}}', doc: 'Declare document class' },
  { cmd: 'input', snippet: 'input{$1}', doc: 'Include another .tex file inline' },
  { cmd: 'include', snippet: 'include{$1}', doc: 'Include a .tex file on a new page' },
  { cmd: 'bibliography', snippet: 'bibliography{$1}', doc: 'Specify BibTeX .bib file' },
  { cmd: 'addbibresource', snippet: 'addbibresource{$1}', doc: 'Add BibLaTeX .bib resource' },
  { cmd: 'newcommand', snippet: 'newcommand{\\${1:cmd}}[${2:0}]{$3}', doc: 'Define a custom macro' },
  { cmd: 'frac', snippet: 'frac{$1}{$2}', doc: 'Fraction \\frac{num}{den}' },
  { cmd: 'sqrt', snippet: 'sqrt{$1}', doc: 'Square root' },
  { cmd: 'sum', snippet: 'sum_{${1:i=1}}^{${2:n}}', doc: 'Summation operator' },
  { cmd: 'prod', snippet: 'prod_{${1:i=1}}^{${2:n}}', doc: 'Product operator' },
  { cmd: 'int', snippet: 'int_{${1:a}}^{${2:b}}', doc: 'Integral operator' },
  { cmd: 'lim', snippet: 'lim_{${1:x \\to \\infty}}', doc: 'Limit operator' },
  { cmd: 'mathbb', snippet: 'mathbb{$1}', doc: 'Blackboard bold (e.g. \\mathbb{R})' },
  { cmd: 'mathcal', snippet: 'mathcal{$1}', doc: 'Calligraphic math letters' },
  { cmd: 'mathbf', snippet: 'mathbf{$1}', doc: 'Bold math' },
  { cmd: 'text', snippet: 'text{$1}', doc: 'Upright text inside math mode' },
  { cmd: 'left', doc: 'Auto-sized left delimiter' },
  { cmd: 'right', doc: 'Auto-sized right delimiter' },
  { cmd: 'alpha', doc: 'Greek α' }, { cmd: 'beta', doc: 'Greek β' }, { cmd: 'gamma', doc: 'Greek γ' },
  { cmd: 'delta', doc: 'Greek δ' }, { cmd: 'epsilon', doc: 'Greek ϵ' }, { cmd: 'varepsilon', doc: 'Greek ε' },
  { cmd: 'theta', doc: 'Greek θ' }, { cmd: 'lambda', doc: 'Greek λ' }, { cmd: 'mu', doc: 'Greek μ' },
  { cmd: 'pi', doc: 'Greek π' }, { cmd: 'sigma', doc: 'Greek σ' }, { cmd: 'tau', doc: 'Greek τ' },
  { cmd: 'phi', doc: 'Greek ϕ' }, { cmd: 'varphi', doc: 'Greek φ' }, { cmd: 'omega', doc: 'Greek ω' },
  { cmd: 'Gamma', doc: 'Greek Γ' }, { cmd: 'Delta', doc: 'Greek Δ' }, { cmd: 'Theta', doc: 'Greek Θ' },
  { cmd: 'Lambda', doc: 'Greek Λ' }, { cmd: 'Sigma', doc: 'Greek Σ' }, { cmd: 'Omega', doc: 'Greek Ω' },
  { cmd: 'infty', doc: 'Infinity ∞' }, { cmd: 'partial', doc: 'Partial derivative ∂' },
  { cmd: 'nabla', doc: 'Nabla / gradient ∇' }, { cmd: 'cdot', doc: 'Centered dot ·' },
  { cmd: 'times', doc: 'Multiplication ×' }, { cmd: 'pm', doc: 'Plus-minus ±' },
  { cmd: 'leq', doc: 'Less than or equal ≤' }, { cmd: 'geq', doc: 'Greater than or equal ≥' },
  { cmd: 'neq', doc: 'Not equal ≠' }, { cmd: 'approx', doc: 'Approximately ≈' },
  { cmd: 'equiv', doc: 'Equivalent ≡' }, { cmd: 'in', doc: 'Element of ∈' },
  { cmd: 'subset', doc: 'Subset ⊂' }, { cmd: 'subseteq', doc: 'Subset or equal ⊆' },
  { cmd: 'cup', doc: 'Union ∪' }, { cmd: 'cap', doc: 'Intersection ∩' },
  { cmd: 'forall', doc: 'For all ∀' }, { cmd: 'exists', doc: 'There exists ∃' },
  { cmd: 'to', doc: 'Right arrow →' }, { cmd: 'rightarrow', doc: 'Right arrow →' },
  { cmd: 'Rightarrow', doc: 'Implies ⇒' }, { cmd: 'iff', doc: 'If and only if ⟺' },
  { cmd: 'tableofcontents', doc: 'Insert table of contents' },
  { cmd: 'maketitle', doc: 'Render document title block' },
  { cmd: 'newpage', doc: 'Start a new page' },
  { cmd: 'clearpage', doc: 'Flush floats and start a new page' },
  { cmd: 'url', snippet: 'url{$1}', doc: 'Typeset a URL' },
  { cmd: 'href', snippet: 'href{${1:https://}}{${2:text}}', doc: 'Insert a hyperlink' },
];

export class LatexCompletionProvider implements vscode.CompletionItemProvider {
  constructor(private projectIndex: ProjectIndex) {}

  public provideCompletionItems(
    document: vscode.TextDocument,
    position: vscode.Position
  ): vscode.CompletionItem[] {
    const linePrefix = document.lineAt(position.line).text.slice(0, position.character);

    // 1. Inside \ref{...}, \eqref{...}, \autoref{...}, \cref{...}, \pageref{...}
    if (/\\(?:ref|eqref|pageref|autoref|nameref|cref|Cref|vref)\{[^}]*$/.test(linePrefix)) {
      return this.projectIndex.getLabels().map((lbl) => {
        const item = new vscode.CompletionItem(lbl.name, vscode.CompletionItemKind.Reference);
        item.detail = `[${lbl.kind}] ${path.basename(lbl.file)}:${lbl.line + 1}`;
        item.documentation = new vscode.MarkdownString('```latex\n' + lbl.context + '\n```');
        return item;
      });
    }

    // 2. Inside \cite{...}, \citep{...}, \citet{...}, \autocite{...}, etc.
    if (/\\(?:cite|citep|citet|autocite|parencite|textcite|footcite|citeauthor|citeyear|nocite)\*?(?:\[[^\]]*\]){0,2}\{[^}]*$/.test(linePrefix)) {
      return this.projectIndex.getBibEntries().map((entry) => {
        const item = new vscode.CompletionItem(entry.key, vscode.CompletionItemKind.Value);
        const author = entry.fields.author || entry.fields.editor || '';
        const year = entry.fields.year || '';
        item.detail = `${author}${year ? ` (${year})` : ''}`;
        item.documentation = new vscode.MarkdownString(
          `**${entry.fields.title || entry.key}**\n\n_${entry.fields.journal || entry.fields.booktitle || entry.type}_`
        );
        return item;
      });
    }

    // 3. Inside \begin{...} or \end{...}
    const envMatch = linePrefix.match(/\\(begin|end)\{([^}]*)$/);
    if (envMatch) {
      const isBegin = envMatch[1] === 'begin';
      return COMMON_ENVIRONMENTS.map((env) => {
        const item = new vscode.CompletionItem(env, vscode.CompletionItemKind.Module);
        item.detail = isBegin ? `\\begin{${env}}...\\end{${env}}` : `\\end{${env}}`;
        return item;
      });
    }

    // 4. Inside \usepackage[...]{...}
    if (/\\usepackage(?:\[[^\]]*\])?\{[^}]*$/.test(linePrefix)) {
      return COMMON_PACKAGES.map(([pkg, desc]) => {
        const item = new vscode.CompletionItem(pkg, vscode.CompletionItemKind.Module);
        item.detail = desc;
        return item;
      });
    }

    // 5. Inside \includegraphics[...]{...}
    if (/\\includegraphics(?:\[[^\]]*\])?\{[^}]*$/.test(linePrefix)) {
      const baseDir = this.projectIndex.getMainFile()
        ? path.dirname(this.projectIndex.getMainFile()!)
        : path.dirname(document.uri.fsPath);
      return this.projectIndex.getImageFiles().map((img) => {
        const rel = path.relative(baseDir, img).replace(/\\/g, '/');
        const item = new vscode.CompletionItem(rel, vscode.CompletionItemKind.File);
        item.detail = 'Image file';
        return item;
      });
    }

    // 6. Inside \input{...} or \include{...} or \subfile{...}
    if (/\\(?:input|include|subfile)\{[^}]*$/.test(linePrefix)) {
      const baseDir = path.dirname(document.uri.fsPath);
      return this.projectIndex.getProjectFiles()
        .filter((f) => path.resolve(f) !== path.resolve(document.uri.fsPath))
        .map((f) => {
          const rel = path.relative(baseDir, f).replace(/\\/g, '/').replace(/\.tex$/i, '');
          const item = new vscode.CompletionItem(rel, vscode.CompletionItemKind.File);
          item.detail = path.basename(f);
          return item;
        });
    }

    // 6b. Color names inside \color{}, \textcolor{}, \colorbox{}, \colorsquare{}, or color=/fill=/draw=
    if (/(?:\\(?:text|page|box|row|cell|column)?color(?:box|square)?\{[^}]*|(?:url|link|cite|fill|draw|text)?color\s*=\s*[a-zA-Z0-9_-]*)$/.test(linePrefix)) {
      const colorDefs = this.projectIndex.getDefines().filter((d) => d.kind === 'color');
      if (colorDefs.length > 0) {
        return colorDefs.map((d) => {
          const item = new vscode.CompletionItem(d.name, vscode.CompletionItemKind.Color);
          item.detail = d.value;
          item.documentation = new vscode.MarkdownString(`\`\`\`latex\n${d.declaration}\n\`\`\``);
          return item;
        });
      }
    }

    // 7. LaTeX command after backslash `\`
    const cmdPrefixMatch = linePrefix.match(/(\\[a-zA-Z]*)$/);
    if (cmdPrefixMatch) {
      const cmdRange = new vscode.Range(
        position.line,
        position.character - cmdPrefixMatch[1].length,
        position.line,
        position.character
      );

      // Interactive VSLaTeX wizard macros (accepting erases the trigger and opens the wizard)
      const wizardMacros: Array<{ label: string; detail: string; doc: string; command: string }> = [
        {
          label: '\\table',
          detail: 'Open Visual Table Editor (VSLaTeX)',
          doc: 'Opens the interactive Visual Table Editor and inserts the generated LaTeX table at the cursor.',
          command: 'vslatex.openTableWizard',
        },
        {
          label: '\\figure',
          detail: 'Open Insert Figure Wizard (VSLaTeX)',
          doc: 'Opens the Insert Figure Wizard to pick or import an image and insert a \\begin{figure} block.',
          command: 'vslatex.insertFigure',
        },
        {
          label: '\\addcite',
          detail: 'Add New BibTeX Entry (VSLaTeX)',
          doc: 'Opens the Bibliography Wizard to create or paste a new BibTeX entry.',
          command: 'vslatex.addCitation',
        },
        {
          label: '\\symbols',
          detail: 'Open Symbol Palette (VSLaTeX)',
          doc: 'Focuses the searchable VSLaTeX Math & Symbol Palette in the sidebar.',
          command: 'vslatex.symbolsView.focus',
        },
      ];

      const items: vscode.CompletionItem[] = wizardMacros.map((w) => {
        const item = new vscode.CompletionItem(w.label, vscode.CompletionItemKind.Event);
        item.insertText = '';
        item.range = cmdRange;
        item.filterText = w.label;
        item.sortText = `0_${w.label}_1`;
        item.detail = w.detail;
        item.documentation = new vscode.MarkdownString(w.doc);
        item.command = { command: w.command, title: w.detail };
        return item;
      });

      // Inline LaTeX snippet macros for tables & figures with common options
      const snippetMacros: Array<{ label: string; filter: string; sort: string; detail: string; body: string }> = [
        {
          label: '\\table (Snippet: Booktabs)',
          filter: '\\table',
          sort: '0_\\table_2',
          detail: 'Insert booktabs table snippet with tab-stops',
          body: [
            '\\begin{table}[${1|htbp,H,t,b,p|}]',
            '\t\\centering',
            '\t\\caption{${2:Table caption}}',
            '\t\\label{tab:${3:label}}',
            '\t\\begin{tabular}{${4:lcc}}',
            '\t\t\\toprule',
            '\t\t${5:Header 1} & ${6:Header 2} & ${7:Header 3} \\\\\\\\',
            '\t\t\\midrule',
            '\t\t${8:Row 1} & ${9:Value} & ${10:Value} \\\\\\\\',
            '\t\t\\bottomrule',
            '\t\\end{tabular}',
            '\\end{table}$0',
          ].join('\n'),
        },
        {
          label: '\\tablegrid (Snippet: Bordered Grid)',
          filter: '\\tablegrid',
          sort: '0_\\table_3',
          detail: 'Insert bordered grid table snippet with \\hline',
          body: [
            '\\begin{table}[${1|htbp,H,t,b,p|}]',
            '\t\\centering',
            '\t\\caption{${2:Table caption}}',
            '\t\\label{tab:${3:label}}',
            '\t\\begin{tabular}{${4:|l|c|c|}}',
            '\t\t\\hline',
            '\t\t\\textbf{${5:Header 1}} & \\textbf{${6:Header 2}} & \\textbf{${7:Header 3}} \\\\\\\\',
            '\t\t\\hline',
            '\t\t${8:Row 1} & ${9:Value} & ${10:Value} \\\\\\\\',
            '\t\t\\hline',
            '\t\\end{tabular}',
            '\\end{table}$0',
          ].join('\n'),
        },
        {
          label: '\\figure (Snippet: Single Figure)',
          filter: '\\figure',
          sort: '0_\\figure_2',
          detail: 'Insert figure snippet with placement, width, caption & label',
          body: [
            '\\begin{figure}[${1|htbp,H,t,b,p|}]',
            '\t\\centering',
            '\t\\includegraphics[width=${2|0.8,0.6,1.0,0.5,0.9|}\\textwidth]{${3:figs/image.png}}',
            '\t\\caption{${4:Figure caption}}',
            '\t\\label{fig:${5:label}}',
            '\\end{figure}$0',
          ].join('\n'),
        },
        {
          label: '\\subfigure (Snippet: Side-by-Side Figures)',
          filter: '\\subfigure',
          sort: '0_\\figure_3',
          detail: 'Insert two side-by-side subfigures (subcaption)',
          body: [
            '\\begin{figure}[${1|htbp,H,t,b,p|}]',
            '\t\\centering',
            '\t\\begin{subfigure}[b]{${2:0.48}\\textwidth}',
            '\t\t\\centering',
            '\t\t\\includegraphics[width=\\textwidth]{${3:figs/left.png}}',
            '\t\t\\caption{${4:Left subcaption}}',
            '\t\t\\label{fig:${5:left}}',
            '\t\\end{subfigure}',
            '\t\\hfill',
            '\t\\begin{subfigure}[b]{${2:0.48}\\textwidth}',
            '\t\t\\centering',
            '\t\t\\includegraphics[width=\\textwidth]{${6:figs/right.png}}',
            '\t\t\\caption{${7:Right subcaption}}',
            '\t\t\\label{fig:${8:right}}',
            '\t\\end{subfigure}',
            '\t\\caption{${9:Overall figure caption}}',
            '\t\\label{fig:${10:combined}}',
            '\\end{figure}$0',
          ].join('\n'),
        },
      ];

      for (const s of snippetMacros) {
        const item = new vscode.CompletionItem(s.label, vscode.CompletionItemKind.Snippet);
        item.insertText = new vscode.SnippetString(s.body);
        item.range = cmdRange;
        item.filterText = s.filter;
        item.sortText = s.sort;
        item.detail = s.detail;
        items.push(item);
      }

      for (const c of COMMON_COMMANDS) {
        const item = new vscode.CompletionItem('\\' + c.cmd, vscode.CompletionItemKind.Function);
        item.insertText = c.snippet ? new vscode.SnippetString(c.snippet) : c.cmd;
        item.filterText = '\\' + c.cmd;
        item.detail = c.doc;
        items.push(item);
      }

      // Also include user-defined \newcommand macros
      for (const custom of this.projectIndex.getCustomCommands()) {
        const bare = custom.name.replace(/^\\/, '');
        const item = new vscode.CompletionItem(custom.name, vscode.CompletionItemKind.Snippet);
        if (custom.argCount > 0) {
          const placeholders = Array.from({ length: custom.argCount }, (_, idx) => `{$${idx + 1}}`).join('');
          item.insertText = new vscode.SnippetString(bare + placeholders);
        } else {
          item.insertText = bare;
        }
        item.filterText = custom.name;
        item.detail = `Custom macro: ${custom.definition}`;
        items.push(item);
      }

      return items;
    }

    return [];
  }
}
