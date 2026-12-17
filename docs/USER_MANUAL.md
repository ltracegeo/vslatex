# VSLaTeX User Manual

Welcome to **VSLaTeX**, a complete offline LaTeX IDE for Visual Studio Code. This manual covers installation, compilation, PDF preview & SyncTeX, editing productivity, Google Drive collaboration, AI-agent change review, shortcuts, settings, and troubleshooting.

---

## Table of Contents

1. [Getting Started & TeX Installation](#1-getting-started--tex-installation)
2. [Compiling & Multi-File Projects](#2-compiling--multi-file-projects)
3. [Live PDF Preview & Bidirectional SyncTeX](#3-live-pdf-preview--bidirectional-synctex)
4. [Smart Editing, Macros & Defines Index](#4-smart-editing-macros--defines-index)
5. [Sidebar Views & Visual Wizards](#5-sidebar-views--visual-wizards)
6. [Collaborating via Google Drive (Review Comments)](#6-collaborating-via-google-drive-review-comments)
7. [Drive-Safe Checkpoints & AI Agent Change Review](#7-drive-safe-checkpoints--ai-agent-change-review)
8. [Keyboard Shortcuts Reference](#8-keyboard-shortcuts-reference)
9. [Settings Reference](#9-settings-reference)
10. [Troubleshooting & FAQ](#10-troubleshooting--faq)

---

## 1. Getting Started & TeX Installation

VSLaTeX bundles its own PDF viewer, SyncTeX parser, MathJax renderer, BibTeX parser, linter, formatter, and word counter — the only external prerequisite is a local TeX distribution to compile PDFs:

- **Windows:** [MiKTeX](https://miktex.org/) (recommended for lightweight on-demand package installs) or [TeX Live](https://tug.org/texlive/). If using MiKTeX with `latexmk`, also install [Strawberry Perl](https://strawberryperl.com/).
- **macOS:** [MacTeX](https://tug.org/mactex/) or Homebrew `tectonic`.
- **Linux:** `sudo apt install texlive-full latexmk` (or `texlive-base` + packages as needed).
- **Single-binary alternative (all OS):** [Tectonic](https://tectonic-typesetting.github.io/).

### Verifying Your Environment
Open the Command Palette (`Ctrl+Shift+P` / `Cmd+Shift+P`) and run:
- **`VSLaTeX: Check TeX Distribution & Tools`** (`Ctrl+Alt+K`)

This opens the **VSLaTeX** output channel listing every detected binary (`pdflatex`, `xelatex`, `lualatex`, `latex`, `latexmk`, `tectonic`, `bibtex`, `biber`, `chktex`, `texcount`). If your TeX binaries are installed in a non-standard folder, set `vslatex.compiler.customTexBinDir` in Settings.

### Creating Your First Project
Run **`VSLaTeX: New Project from Template`** (`Ctrl+Alt+N`) and choose from:
- Academic Article
- IEEE Conference Paper
- Beamer Presentation
- Modern Academic / Tech CV
- Multi-File Thesis / Book
- Homework / Problem Set

---

## 2. Compiling & Multi-File Projects

### Triggering a Build
- **Manual compile:** `Ctrl+Alt+B` (`Cmd+Alt+B` on macOS), or click **▶ Recompile** in the PDF toolbar / Compiler sidebar.
- **Auto-compile on save (default):** Every `Ctrl+S` compiles automatically. If you press `Ctrl+S` while a compilation is already running, VSLaTeX safely queues **one** follow-up build (`Compiling (queued)...`) instead of killing `pdflatex` mid-write.
- **Live on-type mode:** Set `vslatex.compiler.autoCompile` to `onType` for debounced compilation while typing.
- **Fast `[draft]` mode:** Click **⚡** in the PDF toolbar or enable `Fast [draft] mode` for rapid single-pass iteration.

### Output Directory (`.out/`)
By default (`vslatex.compiler.outputDirectory: ".out"`), all generated files (`.pdf`, `.aux`, `.log`, `.synctex.gz`, `.fdb_latexmk`, `.bbl`, `.toc`, etc.) are placed inside `.out/` so your project root stays clean. Set `vslatex.compiler.outputDirectory` to `""` if you prefer output files alongside your main `.tex` file.

### Main Document Detection (Sticky)
VSLaTeX automatically detects your root `.tex` file using:
1. Explicit `vslatex.compiler.mainFile` setting.
2. `%! TeX root = ../main.tex` magic comments or `\documentclass[../main.tex]{subfiles}`.
3. Workspace scan preferring `main.tex` or a non-subfile `.tex` containing `\documentclass`.

Once detected or selected, the **Main Document stays locked** when you open chapter/subfile tabs until you change it manually via **Change** in the Compiler sidebar or **`VSLaTeX: Set Main LaTeX Document`**.

### Compiler Engines & Bibliography
Switch between `pdflatex`, `xelatex`, `lualatex`, `latex` (`dvipdfmx`), and `tectonic` in the **Compiler & Build** sidebar or via `VSLaTeX: Select LaTeX Compiler Engine`.
- When `latexmk` is installed and `vslatex.compiler.useLatexmk` is enabled, `latexmk` orchestrates multi-pass and bibliography builds.
- Otherwise, VSLaTeX automatically runs multi-pass compilation (`engine → bibtex/biber → engine → engine`), auto-detecting `biber` (`biblatex`) vs `bibtex`.

### Logs & Error Diagnostics
- Compiler errors and warnings appear both in VS Code's **Problems** panel and in the PDF panel's **Logs** drawer (`Ctrl+Alt+L`).
- Clicking any error or warning card jumps directly to the exact `.tex` file and line.
- Failed builds automatically open the Logs drawer with the parsed errors and raw `.log` tab.

---

## 3. Live PDF Preview & Bidirectional SyncTeX

Open the live preview side-by-side with **`Ctrl+Alt+V`** (`Cmd+Alt+V` on macOS).

### Toolbar Controls
- **Recompile / ⚡ Fast Draft / Auto: On/Off**
- **Logs badge:** Shows green `✓`, amber warning count, or red error count; click to toggle the Logs drawer.
- **Page navigation:** Previous/Next page buttons and direct page number input.
- **Zoom:** Fit Width, Fit Page, custom percentage (`75%`–`200%`), and `+` / `−`.
- **Search (`Ctrl+F`):** Highlight and step through text matches inside the PDF.
- **Appearance Theme:** Switch between **Light**, **Dark** (inverted for comfortable dark-mode reading), and **Sepia**.
- **Download PDF:** Save a copy of the compiled PDF anywhere on disk.

Scroll position and zoom level are preserved across recompiles and panel resizes, and a centered loading overlay with a rolling spinner shows live compilation and page rendering progress.

### Bidirectional SyncTeX
- **Code → PDF (Forward Sync):** Place your cursor anywhere in a `.tex` file and press **`Ctrl+Alt+J`** (`Cmd+Alt+J`) or click the editor title bar arrow icon. The PDF scrolls smoothly to the exact location and flashes a green highlight.
- **PDF → Code (Inverse Sync):** **Double-click** (or `Ctrl+Click` / `Cmd+Click`) anywhere in the PDF preview to jump directly to the corresponding `.tex` file and line in VS Code.

---

## 4. Smart Editing, Macros & Defines Index

### Interactive Wizard & Snippet Macros
Type a backslash command in any `.tex` file to access both interactive wizards and ready-to-tab-through snippets:

| Trigger | Action |
| :--- | :--- |
| `\table` | **Open Visual Table Editor** *or* insert **Booktabs Table Snippet** (with placement dropdown) |
| `\tablegrid` | Insert **Bordered Grid Table Snippet** (`\hline` borders & bold headers) |
| `\figure` | **Open Insert Figure Wizard** *or* insert **Single Figure Snippet** (placement & width dropdowns) |
| `\subfigure` | Insert **Side-by-Side Subfigures Snippet** (`subcaption`, two `0.48\textwidth` panels) |
| `\addcite` | Open **Add BibTeX Entry Wizard** |
| `\symbols` | Focus the **Symbol Palette** in the sidebar |

### Project-Wide Defines Index & Color Swatches
VSLaTeX automatically indexes definitions across your entire multi-file project:
- Colors: `\definecolor`, `\providecolor`, `\colorlet` (with `RGB`, `rgb`, `HTML`, `gray`, `cmyk` conversion)
- Commands & macros: `\newcommand`, `\renewcommand`, `\providecommand`, `\newrobustcmd`, `\DeclareRobustCommand`, `\DeclareMathOperator`, `\algnewcommand`, `\def`, `\let`
- Structures: `\newenvironment`, `\newtheorem`, `\newcounter`, `\newlength`, `\tikzstyle`, `\pgfmathdeclarefunction`, `\newacronym`, `\DeclareAcronym`, `\newglossaryentry`

Use them anywhere in your project:
- **`Ctrl+Click` / `F12`**: Jump straight to the definition line.
- **Hover**: View the full declaration, source `file:line`, and an inline **color preview square** for color definitions.
- **`Shift+F12`**: Find all usages across all `.tex` files.
- **Color Autocomplete**: Typing inside `\color{}`, `\textcolor{}`, `\colorbox{}`, `\colorsquare{}`, or `color=`/`fill=`/`draw=` suggests all project-defined colors.

### Live Math Previews & Cross-References
- **Math Hover:** Hover over `$...$`, `$$...$$`, `\[...\]`, `equation`, or `align` blocks to see a locally rendered MathJax SVG preview.
- **References & Citations:** Context-aware autocomplete, hover previews (formatted BibTeX citation or labeled context snippet), Go-to-Definition, and Find All References for `\ref{}`, `\eqref{}`, `\autoref{}`, `\cref{}`, and `\cite{}` variants.
- **Smart Editing:** Auto-closes `\begin{env}` with `\end{env}`, inserts `\item ` on Enter inside lists, and supports `Ctrl+Shift+B` (Bold), `Ctrl+Shift+I` (Italic), `Ctrl+Shift+M` (Inline Math), plus Format Document (`Shift+Alt+F`).

---

## 5. Sidebar Views & Visual Wizards

Click the **VSLaTeX** leaf icon in VS Code's Activity Bar to access:
1. **Document Outline:** Hierarchical multi-file tree of parts, chapters, sections, and subsections across `\input`/`\include`/`\subfile`.
2. **Compiler & Build:** Engine selector, Auto-Compile mode, Fast Draft / Stop-on-Error / `--shell-escape` toggles, Main Document picker, and Project Actions grid (hover any button to see its hotkey).
3. **Symbol Palette:** Searchable grid of Greek letters, operators, relations, logic, sets, arrows, calculus, and delimiters — click to insert at cursor.
4. **Bibliography:** Lists all `.bib` entries in your project; click to open or use the inline quote icon to insert `\cite{key}`.
5. **Local History:** Drive-safe checkpoints and live diff review (see Section 7).
6. **Review Comments:** Open & resolved file-synced review comments (see Section 6).

### Visual Table Editor (`Ctrl+Alt+T`)
Add/remove rows and columns, choose per-column alignment (`l`/`c`/`r`), switch between **Booktabs**, **Full Grid**, and **Minimal** styles, edit cells visually with live LaTeX preview, and insert directly at your cursor.

### Insert Figure Wizard (`Ctrl+Alt+F`)
Pick an existing image from your project or browse/import an image from disk into `figures/`, pick width, caption, and label, and insert a complete `\begin{figure}...\end{figure}` block.

### Word Count (`Ctrl+Alt+W`) & Export ZIP (`Ctrl+Alt+Z`)
- The status bar displays a live LaTeX-aware word count for the active file; click it (or press `Ctrl+Alt+W`) for a full project breakdown (body, headers, captions, inline/display math, characters).
- Run `VSLaTeX: Download Source as ZIP` (`Ctrl+Alt+Z`) to package clean source files (automatically excluding `.out/`, `.git/`, `.vslatex-comments/`, and build artifacts).

---

## 6. Collaborating via Google Drive (Review Comments)

When your LaTeX project lives in a folder synced by **Google Drive for Desktop** (or Dropbox / OneDrive), VSLaTeX lets collaborators leave inline line-anchored review comments directly in VS Code — **with zero login, OAuth, or API keys**:

1. Hover over the gutter of any line in a `.tex` or `.bib` file and click the **`+`** icon to start a comment thread.
2. Reply, edit, delete, or **Resolve / Reopen** threads right inline or from the **Review Comments** sidebar view.
3. Set your display name with **`VSLaTeX: Set Comment Author Name`** (defaults to your OS username).

### How Syncing Works Safely
- Each thread is stored in its own JSON file under `.vslatex-comments/<thread-id>.json` using relative POSIX paths (compatible across Windows, macOS, and Linux).
- Because each thread has a unique file, concurrent comments from collaborators never overwrite each other.
- If Google Drive creates a conflict copy (e.g. `c-123 (1).json`), VSLaTeX automatically merges all messages and removes the duplicate file.
- A live `FileSystemWatcher` reloads incoming synced comments automatically, and text-quote re-anchoring keeps comments attached to the right line even when collaborators edit lines above them.

---

## 7. Drive-Safe Checkpoints & AI Agent Change Review

Putting `.git/` inside a Google Drive folder can corrupt Git objects during async syncing. VSLaTeX solves this with **Drive-Safe Local Checkpoints**:

- **Zero Drive pollution:** All checkpoints are stored in VS Code's local workspace storage (`AppData` / `Application Support`), completely outside your Google Drive folder.
- **Manual Checkpoints (`Ctrl+Alt+S`):** Click **`+`** in the **Local History** sidebar before making big edits or prompting an AI coding agent.
- **Automatic Pre-Edit Checkpoints (enabled by default):** Whenever an AI agent or external tool modifies `.tex`/`.bib` files on disk, VSLaTeX automatically captures a pre-edit checkpoint (`Before external edit (HH:MM:SS)`) from its last-known clean file cache.
- **Review, Accept, or Revert (`Ctrl+Alt+R`):**
  - Every modified (`M`), added (`A`), or deleted (`D`) file since the latest checkpoint appears under **Changes Since Checkpoint** in the Local History sidebar.
  - Click any file for a side-by-side VS Code diff (where you can accept/revert individual hunks), or click **Review Changes Since Checkpoint** (`Ctrl+Alt+R`) for a multi-file diff view.
  - Use inline **Accept (`✓`)** or **Revert (`↺`)** per file, or **Accept All** / **Revert All** in the Local History title bar.

---

## 8. Keyboard Shortcuts Reference

| Command | Windows / Linux | macOS |
| :--- | :--- | :--- |
| Compile LaTeX Project | `Ctrl+Alt+B` | `Cmd+Alt+B` |
| Open Live PDF Preview | `Ctrl+Alt+V` | `Cmd+Alt+V` |
| SyncTeX: Jump to PDF | `Ctrl+Alt+J` | `Cmd+Alt+J` |
| Visual Table Editor | `Ctrl+Alt+T` | `Cmd+Alt+T` |
| Insert Figure Wizard | `Ctrl+Alt+F` | `Cmd+Alt+F` |
| Word Count | `Ctrl+Alt+W` | `Cmd+Alt+W` |
| New Project from Template | `Ctrl+Alt+N` | `Cmd+Alt+N` |
| Clean Auxiliary Files | `Ctrl+Alt+C` | `Cmd+Alt+C` |
| Export Source as ZIP | `Ctrl+Alt+Z` | `Cmd+Alt+Z` |
| Show Compiler Logs & Errors | `Ctrl+Alt+L` | `Cmd+Alt+L` |
| Check TeX Distribution & Tools | `Ctrl+Alt+K` | `Cmd+Alt+K` |
| Create Checkpoint | `Ctrl+Alt+S` | `Cmd+Alt+S` |
| Review Changes Since Checkpoint | `Ctrl+Alt+R` | `Cmd+Alt+R` |
| Toggle Bold (`\textbf`) | `Ctrl+Shift+B` | `Cmd+Shift+B` |
| Toggle Italic (`\textit`) | `Ctrl+Shift+I` | `Cmd+Shift+I` |
| Wrap in Inline Math (`$...$`) | `Ctrl+Shift+M` | `Cmd+Shift+M` |

---

## 9. Settings Reference

| Setting | Default | Description |
| :--- | :--- | :--- |
| `vslatex.compiler.engine` | `"pdflatex"` | Compiler engine (`pdflatex`, `xelatex`, `lualatex`, `latex`, `tectonic`). |
| `vslatex.compiler.useLatexmk` | `true` | Use `latexmk` when available; falls back to built-in multi-pass compiler. |
| `vslatex.compiler.bibEngine` | `"auto"` | Bibliography processor (`auto`, `bibtex`, `biber`). |
| `vslatex.compiler.autoCompile` | `"onSave"` | Auto-compile trigger (`onSave`, `onType`, `off`). |
| `vslatex.compiler.autoCompileDebounceMs` | `1500` | Debounce delay (ms) in `onType` mode. |
| `vslatex.compiler.fastDraftMode` | `false` | Fast `[draft]` single-pass mode. |
| `vslatex.compiler.stopOnFirstError` | `false` | Pass `-halt-on-error` to stop on first TeX error. |
| `vslatex.compiler.shellEscape` | `false` | Enable `--shell-escape` (needed for `minted` / `svg`). |
| `vslatex.compiler.outputDirectory` | `".out"` | Directory for compiled PDF and auxiliary files. |
| `vslatex.compiler.mainFile` | `""` | Explicit main `.tex` file path (empty = auto-detect & lock). |
| `vslatex.compiler.extraArgs` | `[]` | Extra CLI arguments passed to the LaTeX engine. |
| `vslatex.compiler.customTexBinDir` | `""` | Custom directory containing TeX binaries if not on `PATH`. |
| `vslatex.pdf.defaultZoom` | `"page-width"` | Default PDF zoom (`page-width`, `page-fit`, `0.75`–`2.0`). |
| `vslatex.pdf.theme` | `"light"` | PDF viewer theme (`light`, `dark`, `sepia`). |
| `vslatex.pdf.openOnCompile` | `true` | Open PDF preview automatically on first successful compile. |
| `vslatex.lint.enabled` | `true` | Enable built-in real-time LaTeX linting. |
| `vslatex.lint.useChktex` | `true` | Run `chktex` on save if installed. |
| `vslatex.hover.mathPreview` | `true` | Render live MathJax SVG previews on math hover. |
| `vslatex.editor.autoCloseEnvironment` | `true` | Auto-insert matching `\end{...}` after `\begin{...}`. |
| `vslatex.editor.smartItemEnter` | `true` | Auto-insert `\item ` on Enter inside lists. |
| `vslatex.history.autoSnapshotOnCompile` | `false` | Auto-save a checkpoint on every successful compile. |
| `vslatex.history.autoCheckpointOnExternalEdit` | `true` | Auto-save a pre-edit checkpoint when an AI agent or external tool edits `.tex`/`.bib` files. |
| `vslatex.history.maxSnapshots` | `50` | Maximum number of checkpoints to keep per project. |
| `vslatex.comments.enabled` | `true` | Enable file-synced inline review comments (`.vslatex-comments/`). |
| `vslatex.comments.authorName` | `""` | Display name for your comments (empty = OS username). |
| `vslatex.comments.showResolved` | `false` | Show resolved comment threads inline in the editor. |

---

## 10. Troubleshooting & FAQ

### `latexmk` fails on Windows ("The script engine could not be found" / Perl missing)
1. Install **[Strawberry Perl](https://strawberryperl.com/)**.
2. **Completely close and reopen VS Code** (all windows) so it inherits the updated `PATH`.
3. If `latexmk` still cannot find Perl, **restart your PC** so Windows refreshes system environment variables.
4. Or disable `vslatex.compiler.useLatexmk` to use VSLaTeX's built-in multi-pass compiler without Perl.

### SyncTeX jumps to the wrong line or says "No SyncTeX match"
- Make sure your PDF was compiled with VSLaTeX (which passes `-synctex=1` and creates `.out/<main>.synctex.gz`).
- If you edited a `.tex` file heavily without recompiling, recompile (`Ctrl+Alt+B`) to refresh `.synctex.gz`.

### Wrong `.tex` file is being compiled in a multi-file project
- Click **Change** next to **Main Document** in the **Compiler & Build** sidebar (or run `VSLaTeX: Set Main LaTeX Document`) to pin your root `.tex` file permanently in workspace settings.

### Where are my Local History checkpoints stored?
- Inside VS Code's local workspace storage directory (`context.storageUri`), completely outside your project folder and Google Drive.
