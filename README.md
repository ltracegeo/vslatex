<div align="center">

# VSLaTeX

### The Complete Offline LaTeX IDE for Visual Studio Code

[![VS Code Marketplace](https://img.shields.io/visual-studio-marketplace/v/LTrace.vslatex?label=VS%20Marketplace&color=4f9c45)](https://marketplace.visualstudio.com/items?itemName=LTrace.vslatex)
[![Open VSX](https://img.shields.io/open-vsx/v/LTrace/vslatex?label=Open%20VSX&color=4f9c45)](https://open-vsx.org/extension/LTrace/vslatex)
[![Build & Test](https://github.com/ltracegeo/vslatex/actions/workflows/ci.yml/badge.svg)](https://github.com/ltracegeo/vslatex/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](https://github.com/ltracegeo/vslatex/blob/main/LICENSE)

**Write, compile, preview, review, and version LaTeX documents 100% locally — no cloud server, no account, no subscription.**

[Install from VS Marketplace](https://marketplace.visualstudio.com/items?itemName=LTrace.vslatex) · [Install from Open VSX](https://open-vsx.org/extension/LTrace/vslatex) · [Read the Full User Manual](https://github.com/ltracegeo/vslatex/blob/main/docs/USER_MANUAL.md) · [Report an Issue](https://github.com/ltracegeo/vslatex/issues)

</div>

---

## Why VSLaTeX?

**VSLaTeX** turns VS Code into a fast, self-contained LaTeX workstation built for academic papers, theses, technical reports, presentations, and CVs:

- **100% Offline & Self-Contained** — Ships with its own bundled PDF.js viewer, pure-TypeScript SyncTeX engine, MathJax SVG math renderer, BibTeX parser, static linter, formatter, word counter, and ZIP archiver.
- **Clean Project Folders** — All build artifacts (`.pdf`, `.aux`, `.log`, `.synctex.gz`, etc.) go neatly into `.out/` by default.
- **Built for Modern Workflows** — First-class support for multi-file `\subfile`/`\input` projects, **Google Drive for Desktop** inline review comments (no OAuth/API needed), and **Drive-safe Local Checkpoints** to safely review and revert AI coding agent edits.

---

## Key Features

### Live PDF Preview & Bidirectional SyncTeX
- **Side-by-Side PDF.js Viewer** bundled 100% offline with HiDPI rendering, scroll & zoom preservation across recompiles and panel resizes, `Ctrl+F` PDF text search, **Light / Dark / Sepia** themes, and a clear live compilation/rendering progress overlay.
- **Forward Sync (`Ctrl+Alt+J`)**: Jump from your `.tex` cursor straight to the exact PDF line with an animated highlight.
- **Inverse Sync (`Double-Click` or `Ctrl+Click` on PDF)**: Jump directly back to the exact `.tex` file and line number.
- **Structured Logs & Errors Drawer**: Clickable red error cards, amber warning cards, and raw `.log` viewer right inside the PDF panel and VS Code's Problems view.

### Multi-Engine Compilation
- Supports **`pdfLaTeX`**, **`XeLaTeX`**, **`LuaLaTeX`**, **`LaTeX (dvipdfmx)`**, **`Tectonic`**, and **`latexmk`** with automatic multi-pass & `bibtex`/`biber` fallback.
- **Auto-Compile** (On Save, Live On Type, or Manual) with safe serialized queueing when pressing `Ctrl+S` mid-build.
- **Fast `[draft]` mode**, **Stop on first error**, **Sticky Main Document** (stays locked across `\subfile` chapter tabs until you change it manually), and one-click **Clean Aux**.

### Smart LaTeX & BibTeX Intelligence
- **Project-Wide Defines Index & Live Color Swatches**: `Ctrl+Click` or hover over `\definecolor`, `\colorlet`, `\newcommand`, `\newrobustcmd`, `\tikzstyle`, `\pgfmathdeclarefunction`, `\newtheorem`, `\newenvironment`, `\newcounter`, `\newlength`, or acronyms to jump to their definition or preview their value (including a live color swatch for RGB/HTML/CMYK colors).
- **Live MathJax SVG Hover Previews**: Hover over `$...$`, `\[...\]`, `equation`, or `align` blocks to see rendered math instantly offline.
- **Interactive Wizard & Snippet Macros**: Type `\table`, `\figure`, `\subfigure`, `\tablegrid`, `\addcite`, or `\symbols` in the editor to launch interactive wizards or insert tab-stopped snippets with placement & width dropdowns.
- **Context-Aware Autocomplete, Go-to-Definition & References**: Works across multi-file projects for `\ref{}`, `\cite{}`, `\begin{}`, `\usepackage{}`, `\includegraphics{}`, `\input{}`, colors, and custom macros.
- **Real-Time Static Linter & Formatter**: Flags unmatched environments, undefined `\ref`/`\cite`, duplicate `\label`s, and straight quotes (plus optional `chktex`), with smart auto-closing `\begin{...}` and `\item` on Enter.

### Visual Tools, Review Comments & Drive-Safe Checkpoints
- **VSLaTeX Sidebar**: Multi-file **Document Outline**, **Compiler & Build Settings**, searchable **Symbol Palette**, **Bibliography Manager**, **Local History & Checkpoints**, and **Review Comments**.
- **Visual Table Editor & Insert Figure Wizard**: Build booktabs/grid tables visually or import & insert figures in seconds.
- **Project Templates**: Academic Article, IEEE Conference Paper, Beamer Presentation, Modern CV, Multi-File Thesis, and Homework.
- **File-Synced Review Comments (Google Drive Safe)**: Native VS Code gutter `+` inline comment threads stored as conflict-safe per-thread JSON files in `.vslatex-comments/` with automatic Google Drive conflict-copy merging and drift-resilient line re-anchoring.
- **Drive-Safe Checkpoints & AI Agent Diff Review**: Snapshots stored in local VS Code AppData (never inside Google Drive) with automatic pre-edit checkpoints when an AI agent or external tool modifies `.tex`/`.bib` files, multi-file diff review, and one-click **Accept / Revert** per file or hunk.
- **Word Count & Source ZIP Export**: LaTeX-aware word counter in the status bar + one-click `.zip` source download.

---

## Quick Start

1. **Install a TeX distribution** on your machine: [MiKTeX](https://miktex.org/), [TeX Live](https://tug.org/texlive/), or [Tectonic](https://tectonic-typesetting.github.io/).
2. **Open any `.tex` project** in VS Code (or run `VSLaTeX: New Project from Template` / `Ctrl+Alt+N`).
3. **Press `Ctrl+Alt+B`** (`Cmd+Alt+B` on macOS) — or just save (`Ctrl+S`) — to compile and open the live PDF preview!

Run **`VSLaTeX: Check TeX Distribution & Tools`** (`Ctrl+Alt+K`) from the Command Palette anytime to verify detected TeX binaries.

---

## Keyboard Shortcuts

| Action | Windows / Linux | macOS |
| :--- | :--- | :--- |
| Compile LaTeX Project | `Ctrl+Alt+B` | `Cmd+Alt+B` |
| Open Live PDF Preview | `Ctrl+Alt+V` | `Cmd+Alt+V` |
| SyncTeX: Jump to PDF | `Ctrl+Alt+J` | `Cmd+Alt+J` |
| SyncTeX: PDF → Source | `Double-Click` / `Ctrl+Click` | `Double-Click` / `Cmd+Click` |
| Visual Table Editor | `Ctrl+Alt+T` | `Cmd+Alt+T` |
| Insert Figure Wizard | `Ctrl+Alt+F` | `Cmd+Alt+F` |
| Word Count | `Ctrl+Alt+W` | `Cmd+Alt+W` |
| New Project from Template | `Ctrl+Alt+N` | `Cmd+Alt+N` |
| Clean Auxiliary Files | `Ctrl+Alt+C` | `Cmd+Alt+C` |
| Export Source as ZIP | `Ctrl+Alt+Z` | `Cmd+Alt+Z` |
| Show Compiler Logs & Errors | `Ctrl+Alt+L` | `Cmd+Alt+L` |
| Check TeX Tools | `Ctrl+Alt+K` | `Cmd+Alt+K` |
| Create Local Checkpoint | `Ctrl+Alt+S` | `Cmd+Alt+S` |
| Review Changes Since Checkpoint | `Ctrl+Alt+R` | `Cmd+Alt+R` |
| Bold / Italic / Inline Math | `Ctrl+Shift+B` / `I` / `M` | `Cmd+Shift+B` / `I` / `M` |

---

## Troubleshooting

### Windows: `latexmk` fails with "The script engine could not be found" or Perl not found

`latexmk` is a Perl script and requires Perl to be installed and available on your system `PATH` (MiKTeX does not bundle Perl by default).

1. Install **[Strawberry Perl](https://strawberryperl.com/)** on Windows.
2. **Completely close and reopen VS Code** (all windows) so it picks up the updated `PATH` environment variable.
3. If `latexmk` still fails to find Perl after restarting VS Code, **restart your PC** so Windows refreshes the system environment variables for all processes.
4. *(Optional workaround)* If you prefer not to install Perl, disable `vslatex.compiler.useLatexmk` in VS Code Settings to use VSLaTeX's built-in multi-pass compiler (`pdflatex`/`xelatex`/`lualatex` + `bibtex`/`biber`).

For full setup guides, workflows, settings reference, and FAQ, see the **[VSLaTeX User Manual](https://github.com/ltracegeo/vslatex/blob/main/docs/USER_MANUAL.md)**.

---

## Development

```bash
npm install
npm run typecheck
npm run build
npm test
```

## License

MIT — Copyright (c) 2026 LTrace. See [LICENSE](https://github.com/ltracegeo/vslatex/blob/main/LICENSE).
