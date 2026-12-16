import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';

export interface ProjectTemplate {
  id: string;
  name: string;
  description: string;
  files: Record<string, string>;
}

export const PROJECT_TEMPLATES: ProjectTemplate[] = [
  {
    id: 'article',
    name: 'Academic Article',
    description: 'Clean academic paper with abstract, sections, math, table, and BibTeX references.',
    files: {
      'main.tex': `\\documentclass[11pt,a4paper]{article}
\\usepackage[utf8]{inputenc}
\\usepackage[T1]{fontenc}
\\usepackage[margin=1in]{geometry}
\\usepackage{amsmath,amssymb,amsthm}
\\usepackage{graphicx}
\\usepackage{booktabs}
\\usepackage{hyperref}

\\title{Your Academic Paper Title}
\\author{Author Name \\\\ \\small Department, Institution \\\\ \\small \\texttt{author@example.edu}}
\\date{\\today}

\\begin{document}
\\maketitle

\\begin{abstract}
Write a concise summary of your research problem, methodology, and key findings here.
\\end{abstract}

\\section{Introduction}
\\label{sec:intro}
Introduce the background and motivation of your work~\\cite{example2026}.

\\section{Methodology}
\\label{sec:method}
Consider the objective function defined in Equation~\\eqref{eq:loss}:
\\begin{equation}
  \\mathcal{L}(\\theta) = \\frac{1}{N} \\sum_{i=1}^{N} \\left( y_i - f_\\theta(x_i) \\right)^2
  \\label{eq:loss}
\\end{equation}

\\section{Results}
\\label{sec:results}
Table~\\ref{tab:summary} summarizes our experimental results.

\\begin{table}[htbp]
  \\centering
  \\caption{Comparison of methods.}
  \\label{tab:summary}
  \\begin{tabular}{lcc}
    \\toprule
    \\textbf{Method} & \\textbf{Score (\\%)} & \\textbf{Runtime (ms)} \\\\
    \\midrule
    Baseline & 84.2 & 14.1 \\\\
    Proposed & 92.6 & 10.3 \\\\
    \\bottomrule
  \\end{tabular}
\\end{table}

\\section{Conclusion}
Summarize your conclusions and outline directions for future work.

\\bibliographystyle{plain}
\\bibliography{references}
\\end{document}
`,
      'references.bib': `@article{example2026,
  author  = {Doe, Jane and Smith, John},
  title   = {A Foundational Study in Modern Typesetting},
  journal = {Journal of Computational Publishing},
  year    = {2026},
  volume  = {12},
  number  = {3},
  pages   = {45--62}
}
`,
    },
  },
  {
    id: 'ieee',
    name: 'IEEE Conference Paper',
    description: 'Two-column IEEEtran conference template with bibliography.',
    files: {
      'main.tex': `\\documentclass[conference]{IEEEtran}
\\usepackage{cite}
\\usepackage{amsmath,amssymb,amsfonts}
\\usepackage{graphicx}
\\usepackage{booktabs}
\\usepackage{hyperref}

\\begin{document}
\\title{Conference Paper Title}

\\author{\\IEEEauthorblockN{First Author}
\\IEEEauthorblockA{\\textit{Department Name} \\\\
\\textit{University Name}\\\\
City, Country \\\\
email@university.edu}}

\\maketitle

\\begin{abstract}
This document is a ready-to-use IEEE two-column conference paper template.
\\end{abstract}

\\begin{IEEEkeywords}
LaTeX, IEEE, Conference Paper, Typesetting
\\end{IEEEkeywords}

\\section{Introduction}
Write your introduction here~\\cite{ieeeSample}.

\\section{Proposed Approach}
Describe your system architecture and mathematical formulation.

\\section{Evaluation}
Present experiments, ablations, and analysis.

\\section{Conclusion}
Conclude with key takeaways and future directions.

\\bibliographystyle{IEEEtran}
\\bibliography{references}
\\end{document}
`,
      'references.bib': `@inproceedings{ieeeSample,
  author    = {Turing, Alan},
  title     = {Computing Machinery and Intelligence},
  booktitle = {Proceedings of Mind},
  year      = {1950},
  pages     = {433--460}
}
`,
    },
  },
  {
    id: 'beamer',
    name: 'Beamer Presentation',
    description: 'Clean slide deck using Beamer with title slide, outline, columns, and math.',
    files: {
      'main.tex': `\\documentclass{beamer}
\\usetheme{Madrid}
\\usecolortheme{default}
\\usepackage{amsmath,amssymb}
\\usepackage{booktabs}

\\title[Short Title]{Presentation Title}
\\subtitle{Subtitle of the Talk}
\\author{Presenter Name}
\\institute{Institution Name}
\\date{\\today}

\\begin{document}

\\frame{\\titlepage}

\\begin{frame}{Outline}
  \\tableofcontents
\\end{frame}

\\section{Introduction}
\\begin{frame}{Motivation}
  \\begin{itemize}
    \\item First key point of the presentation.
    \\item Second key point with \\textbf{bold emphasis}.
    \\item Third point with inline math $E = mc^2$.
  \\end{itemize}
\\end{frame}

\\section{Key Results}
\\begin{frame}{Main Theorem}
  \\begin{block}{Key Formula}
    \\[
      \\int_{-\\infty}^{\\infty} e^{-x^2} \\, dx = \\sqrt{\\pi}
    \\]
  \\end{block}
\\end{frame}

\\section{Conclusion}
\\begin{frame}{Summary \\& Questions}
  \\centering
  \\Large Thank you for your attention!
\\end{frame}

\\end{document}
`,
    },
  },
  {
    id: 'cv',
    name: 'Modern Academic / Tech CV',
    description: 'Single-page professional resume/CV with clean section dividers.',
    files: {
      'main.tex': `\\documentclass[10pt,a4paper]{article}
\\usepackage[margin=0.65in]{geometry}
\\usepackage{enumitem}
\\usepackage{hyperref}
\\usepackage{titlesec}

\\pagestyle{empty}
\\titleformat{\\section}{\\large\\bfseries\\uppercase}{}{0em}{}[\\titlerule]
\\titlespacing{\\section}{0pt}{10pt}{5pt}

\\begin{document}

\\begin{center}
  {\\LARGE \\textbf{Your Name}} \\\\[4pt]
  City, Country \\quad|\\quad \\href{mailto:you@example.com}{you@example.com} \\quad|\\quad \\href{https://github.com/yourhandle}{github.com/yourhandle}
\\end{center}

\\section{Education}
\\textbf{University Name} \\hfill \\textit{2022 -- 2026} \\\\
B.S. in Computer Science (GPA: 3.9/4.0)

\\section{Experience}
\\textbf{Software Engineer} --- Company Name \\hfill \\textit{2024 -- Present}
\\begin{itemize}[leftmargin=1.4em, itemsep=2pt]
  \\item Designed and shipped distributed backend services handling 10k+ requests/sec.
  \\item Reduced p99 latency by 35\\% through query optimization and caching.
\\end{itemize}

\\section{Skills}
\\textbf{Languages:} TypeScript, Python, C++, LaTeX, SQL \\\\
\\textbf{Tools:} Git, Docker, Linux, VS Code

\\end{document}
`,
    },
  },
  {
    id: 'thesis',
    name: 'Multi-File Thesis / Book',
    description: 'Structured book/thesis project with separate chapter files via \\include.',
    files: {
      'main.tex': `\\documentclass[12pt,a4paper,oneside]{book}
\\usepackage[utf8]{inputenc}
\\usepackage[margin=1.1in]{geometry}
\\usepackage{amsmath,amssymb}
\\usepackage{graphicx}
\\usepackage{hyperref}

\\title{Title of the Thesis}
\\author{Candidate Name}
\\date{\\today}

\\begin{document}
\\frontmatter
\\maketitle
\\tableofcontents

\\mainmatter
\\include{chapters/chapter1}
\\include{chapters/chapter2}

\\backmatter
\\bibliographystyle{plain}
\\bibliography{references}
\\end{document}
`,
      'chapters/chapter1.tex': `%! TeX root = ../main.tex
\\chapter{Introduction}
\\label{ch:intro}
This is the opening chapter of your thesis.
`,
      'chapters/chapter2.tex': `%! TeX root = ../main.tex
\\chapter{Literature Review}
\\label{ch:lit}
Discuss related work and build upon Chapter~\\ref{ch:intro}.
`,
      'references.bib': `@book{knuth1984texbook,
  author    = {Knuth, Donald E.},
  title     = {The {\\TeX}book},
  publisher = {Addison-Wesley},
  year      = {1984}
}
`,
    },
  },
  {
    id: 'homework',
    name: 'Homework / Problem Set',
    description: 'Clean assignment template with numbered problems and proof blocks.',
    files: {
      'main.tex': `\\documentclass[11pt]{article}
\\usepackage[margin=1in]{geometry}
\\usepackage{amsmath,amssymb,amsthm}
\\usepackage{fancyhdr}

\\pagestyle{fancy}
\\lhead{Course Name --- Problem Set 1}
\\rhead{Student Name}

\\newtheorem*{problem}{Problem}

\\begin{document}
\\section*{Problem Set 1}

\\begin{problem}[1]
Prove that $\\sqrt{2}$ is irrational.
\\end{problem}

\\begin{proof}
Suppose for the sake of contradiction that $\\sqrt{2} = p/q$ with $\\gcd(p,q)=1$.
Then $p^2 = 2q^2$, so $p$ is even, contradicting $\\gcd(p,q)=1$.
\\end{proof}

\\end{document}
`,
    },
  },
];

export async function runNewFromTemplateWizard(): Promise<string | null> {
  const pick = await vscode.window.showQuickPick(
    PROJECT_TEMPLATES.map((t) => ({
      label: `$(file-code) ${t.name}`,
      description: t.description,
      template: t,
    })),
    { placeHolder: 'Select a LaTeX project template' }
  );
  if (!pick) return null;

  let targetDir = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
  if (!targetDir) {
    const chosen = await vscode.window.showOpenDialog({
      canSelectFiles: false,
      canSelectFolders: true,
      canSelectMany: false,
      openLabel: 'Select Destination Folder',
    });
    if (!chosen || chosen.length === 0) return null;
    targetDir = chosen[0].fsPath;
  }

  // If main.tex already exists in targetDir, ask whether to create a subfolder
  if (fs.existsSync(path.join(targetDir, 'main.tex'))) {
    const subName = await vscode.window.showInputBox({
      prompt: 'main.tex already exists here. Enter a new subfolder name:',
      value: `latex-${pick.template.id}`,
    });
    if (!subName?.trim()) return null;
    targetDir = path.join(targetDir, subName.trim());
  }

  for (const [relPath, content] of Object.entries(pick.template.files)) {
    const fullPath = path.join(targetDir, relPath);
    fs.mkdirSync(path.dirname(fullPath), { recursive: true });
    fs.writeFileSync(fullPath, content, 'utf8');
  }

  const mainTex = path.join(targetDir, 'main.tex');
  const doc = await vscode.workspace.openTextDocument(mainTex);
  await vscode.window.showTextDocument(doc);
  vscode.window.showInformationMessage(`Created "${pick.template.name}" template in ${targetDir}`);
  return mainTex;
}
