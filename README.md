# VSLaTeX — Complete Offline LaTeX IDE for VS Code

**VSLaTeX** brings a complete, modern LaTeX authoring environment directly to Visual Studio Code — 100% local and offline, with zero server or account dependencies.

## Features

- **Multi-Engine LaTeX Compilation**: Supports `pdfLaTeX`, `XeLaTeX`, `LuaLaTeX`, `LaTeX (dvipdfmx)`, `Tectonic`, and `latexmk` with automatic multi-pass & `bibtex`/`biber` orchestration.
- **Auto-Compile & Fast [draft] Mode**: Toggle auto-compile on save, live on-type (debounced), or manual, plus Fast Draft mode and Stop-on-First-Error.
- **Integrated Live PDF.js Preview**: Side-by-side split-screen PDF viewer bundled 100% offline with HiDPI rendering, scroll & zoom preservation across recompiles, `Ctrl+F` PDF text search, Light / Dark / Sepia themes, and Download PDF.
- **Bidirectional SyncTeX**: Jump from LaTeX source to PDF (`Ctrl+Alt+J`) with animated highlight, and double-click (or `Ctrl+Click`) anywhere in the PDF to jump back to the exact `.tex` line — powered by a built-in cross-platform `.synctex.gz` parser.
- **Structured Logs & Diagnostics**: Parses `.log` files into clickable error/warning cards inside the PDF panel AND VS Code's Problems panel.
- **Rich LaTeX IDE Intelligence**:
  - TextMate syntax highlighting & snippets for LaTeX and BibTeX.
  - Context-aware autocomplete for `\ref{}`, `\cite{}`, `\begin{}`, `\usepackage{}`, `\includegraphics{}`, `\input{}`, LaTeX commands, and custom `\newcommand` macros.
  - Go to Definition & Find All References across multi-file projects.
  - **Live MathJax SVG Hover Previews** for inline and display equations, plus formatted BibTeX citation & `\ref` context hovers.
  - Real-time static linter (unmatched environments, undefined refs/citations, duplicate labels, straight quotes) + optional `chktex` integration.
  - Built-in LaTeX code formatter, code folding, auto-closing `\begin{...}`, smart `\item` on Enter, and formatting shortcuts (`Ctrl+Shift+B` Bold, `Ctrl+Shift+I` Italic, `Ctrl+Shift+M` Math).
- **VSLaTeX Sidebar & Visual Wizards**:
  - Multi-file **Document Outline** tree view.
  - **Compiler & Build Settings** panel.
  - Searchable **Symbol Palette** (click to insert Greek, operators, relations, logic, arrows, calculus).
  - **Visual Table Editor** (interactive grid with booktabs/borders & live LaTeX generation).
  - **Insert Figure Wizard** & **Bibliography Manager**.
  - **Project Templates** (Academic Article, IEEE Conference, Beamer Presentation, Modern CV, Multi-File Thesis, Homework).
- **Word Count, Drive-Safe Checkpoints & Export**:
  - Built-in LaTeX-aware Word Counter (body, headers, captions, math counts) + status bar counter.
  - **Drive-Safe Local Checkpoints & Agent Change Review**: Stores snapshots in VS Code's local AppData storage (never inside Google Drive), automatically creates a pre-edit checkpoint when an AI agent or external tool modifies `.tex`/`.bib` files on disk, and lets you review all changed files in a multi-file diff with per-file **Accept** / **Revert** controls.
  - **Download Source (.zip)** pure-TypeScript project archiver.
- **File-Synced Inline Review Comments (Google Drive for Desktop / Local Sync)**:
  - Native VS Code gutter `+` inline comment threads on `.tex` and `.bib` files (reply, edit, delete, resolve/reopen) plus a **Review Comments** sidebar view.
  - Stored conflict-safely as one JSON file per thread in `.vslatex-comments/` with automatic Google Drive conflict-copy merging, live `FileSystemWatcher` reload, and drift-resilient text-quote line re-anchoring — zero login or API keys required.

## Requirements

- A local TeX distribution for compiling PDFs: **TeX Live**, **MiKTeX**, or **Tectonic**.
- Run `VSLaTeX: Check TeX Distribution & Tools` from the Command Palette to verify detected binaries.

## Troubleshooting

### Windows: `latexmk` fails with "The script engine could not be found" or Perl not found

`latexmk` is a Perl script and requires Perl to be installed and available on your system `PATH` (MiKTeX does not bundle Perl by default).

1. Install **[Strawberry Perl](https://strawberryperl.com/)** on Windows.
2. **Completely close and reopen VS Code** (all windows) so it picks up the updated `PATH` environment variable.
3. If `latexmk` still fails to find Perl after restarting VS Code, **restart your PC** so Windows refreshes the system environment variables for all processes.
4. *(Optional workaround)* If you prefer not to install Perl, disable `vslatex.compiler.useLatexmk` in VS Code Settings to use VSLaTeX's built-in multi-pass compiler (`pdflatex`/`xelatex`/`lualatex` + `bibtex`/`biber`).

## Development

```bash
npm install
npm run typecheck
npm run build
npm test
```
