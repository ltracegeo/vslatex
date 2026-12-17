import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as zlib from 'zlib';
import { describe, expect, it } from 'vitest';
import { buildBibTeXEntry, formatBibEntryMarkdown, parseBibTeX } from '../src/core/bibParser';
import { buildLatexmkArgs } from '../src/core/compiler';
import { COMMENTS_DIR, CommentStore, reanchorLine } from '../src/core/commentStore';
import { buildColorSwatchDataUri, extractDefinesFromLatex, parseLatexColorToHex } from '../src/core/definesParser';
import { formatLatexSource } from '../src/core/formatter';
import { HistoryManager } from '../src/core/historyManager';
import { lintLatexSource } from '../src/core/linter';
import { parseLatexLog } from '../src/core/logParser';
import { MathRenderer } from '../src/core/mathRenderer';
import { parseSyncTeXContent, SyncTeXEngine } from '../src/core/synctex';
import { countLatexWords } from '../src/core/wordCount';
import { crc32, createProjectZip } from '../src/core/zipExporter';

describe('BibTeX Parser', () => {
  it('parses entries, nested braces, @string macros, and line numbers', () => {
    const bib = `
% Comment line
@string{jcp = "Journal of Computational Publishing"}

@article{vaswani2017,
  author = {Vaswani, Ashish and Shazeer, Noam},
  title = {{Attention} Is All You Need},
  journal = jcp,
  year = {2017},
  pages = "1--15"
}

@book{knuth1984,
  author = "Knuth, Donald E.",
  title = {The {\\TeX}book},
  publisher = {Addison-Wesley},
  year = 1984
}
`;
    const entries = parseBibTeX(bib, 'references.bib');
    expect(entries).toHaveLength(2);
    expect(entries[0].key).toBe('vaswani2017');
    expect(entries[0].type).toBe('article');
    expect(entries[0].fields.journal).toBe('Journal of Computational Publishing');
    expect(entries[0].fields.title).toBe('Attention Is All You Need');
    expect(entries[0].fields.pages).toBe('1–15');
    expect(entries[1].key).toBe('knuth1984');
    expect(entries[1].fields.year).toBe('1984');

    const md = formatBibEntryMarkdown(entries[0]);
    expect(md).toContain('**Attention Is All You Need**');
    expect(md).toContain('2017');
  });

  it('builds well-formatted BibTeX entries', () => {
    const built = buildBibTeXEntry('article', 'doe2026', {
      author: 'Doe, Jane',
      title: 'Test Paper',
      year: '2026',
    });
    expect(built).toContain('@article{doe2026,');
    expect(built).toContain('author = {Doe, Jane}');
  });
});

describe('LaTeX Log Parser', () => {
  it('parses file:line errors, classic ! errors, warnings, and badboxes', () => {
    const log = `
(./main.tex
(./sections/intro.tex
./sections/intro.tex:14: Undefined control sequence.
l.14 \\fooBar
)
! Missing $ inserted.
<inserted text>
                $
l.42 x_1 + y_2

LaTeX Warning: Reference \`fig:missing' on page 2 undefined on input line 55.
Overfull \\hbox (12.4pt too wide) in paragraph at lines 60--62
)
`;
    const parsed = parseLatexLog(log, '/proj', '/proj/main.tex');
    expect(parsed.errors.length).toBe(2);
    expect(parsed.errors[0].line).toBe(14);
    expect(parsed.errors[0].message).toContain('Undefined control sequence');
    expect(parsed.errors[1].line).toBe(42);
    expect(parsed.errors[1].message).toContain('Missing $ inserted');

    expect(parsed.warnings.length).toBe(1);
    expect(parsed.warnings[0].line).toBe(55);
    expect(parsed.warnings[0].category).toBe('reference');

    expect(parsed.info.length).toBe(1);
    expect(parsed.info[0].category).toBe('badbox');
    expect(parsed.info[0].line).toBe(60);
  });

  it('parses Windows drive-letter paths, latexmk errors, and fatal TeX errors', () => {
    const log = `
h:/repos/paper/main.tex:12: Undefined control sequence.
C:\\Users\\dev\\paper\\chap1.tex:27: LaTeX Error: Environment foo undefined.
Runaway argument?
{unclosed brace
l.33 \\textbf{oops
latexmk: The script engine could not be found.
Latexmk: Errors, so I did not complete making targets
`;
    const parsed = parseLatexLog(log, 'h:/repos/paper', 'h:/repos/paper/main.tex');
    expect(parsed.errors.length).toBeGreaterThanOrEqual(5);
    expect(parsed.errors[0].line).toBe(12);
    expect(parsed.errors[0].message).toBe('Undefined control sequence.');
    expect(parsed.errors[1].line).toBe(27);
    expect(parsed.errors[1].message).toContain('Environment foo undefined');
    expect(parsed.errors.some((e) => e.message.includes('Runaway argument') && e.line === 33)).toBe(true);
    expect(parsed.errors.some((e) => e.message.includes('script engine could not be found'))).toBe(true);
    expect(parsed.errors.some((e) => e.message.includes('did not complete making targets'))).toBe(true);
  });

  it('classifies Latexmk Missing input file log notices as warnings, not errors', () => {
    const log = `
Latexmk: Missing input file 'figs/geoslicer/authentication/authentication_process.png' message in .log file:
  LaTeX Warning: File \`figs/geoslicer/authentication/authentication_process.png' not found on input line 76.
`;
    const parsed = parseLatexLog(log, 'h:/repos/amabili2026', 'h:/repos/amabili2026/main.tex');
    expect(parsed.errors).toHaveLength(0);
    expect(parsed.warnings).toHaveLength(1);
    expect(parsed.warnings[0].line).toBe(76);
    expect(parsed.warnings[0].message).toContain('Missing input file');
  });

  it('builds latexmk args with normalized -outdir and -auxdir for .out', () => {
    const args = buildLatexmkArgs('pdflatex', 'H:\\proj\\.out', false, false, [], 'H:\\proj\\main.tex');
    expect(args).toContain('-outdir=H:/proj/.out');
    expect(args).toContain('-auxdir=H:/proj/.out');
    expect(args[args.length - 1]).toBe('main.tex');
  });
});

describe('SyncTeX Engine', () => {
  it('performs forward and inverse search on gzipped .synctex.gz data', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vslatex-sync-'));
    const texFile = path.join(tmpDir, 'main.tex');
    const pdfFile = path.join(tmpDir, 'main.pdf');
    const syncContent = [
      'SyncTeX Version:1',
      `Input:1:${texFile}`,
      'Unit:1',
      'Magnification:1000',
      'X Offset:0',
      'Y Offset:0',
      '{1',
      // Enclosing page-sized vbox pointing 30 lines below (line 55)
      '[1,55:4718592,45875200:32768000,45875200,0',
      'h1,10:4718592,6578176:19660800,655360,0',
      'h1,25:4718592,13156352:19660800,655360,0',
      ']',
      '}1',
    ].join('\n');

    fs.writeFileSync(pdfFile, '%PDF-1.4\n');
    fs.writeFileSync(path.join(tmpDir, 'main.synctex.gz'), zlib.gzipSync(Buffer.from(syncContent)));

    const engine = new SyncTeXEngine();
    const fwd = engine.forwardSearch(pdfFile, texFile, 25);
    expect(fwd).not.toBeNull();
    expect(fwd!.page).toBe(1);
    expect(Math.round(fwd!.x)).toBe(72);
    expect(Math.round(fwd!.y)).toBe(200);

    // Clicking on line 25 must hit line 25 (leaf h-node), NOT enclosing vbox line 55
    const inv = engine.inverseSearch(pdfFile, 1, 80, 198);
    expect(inv).not.toBeNull();
    expect(inv!.line).toBe(25);
    expect(path.normalize(inv!.file)).toBe(path.normalize(texFile));

    const parsedDirect = parseSyncTeXContent(syncContent, tmpDir);
    expect(parsedDirect.nodes.length).toBe(3);

    fs.rmSync(tmpDir, { recursive: true, force: true });
  });
});

describe('LaTeX Static Linter', () => {
  it('detects unmatched environments, undefined refs/cites, duplicate labels, and quotes', () => {
    const tex = `
\\begin{document}
\\section{Intro}
\\label{sec:dup}
See \\ref{sec:missing} and \\cite{unknown2026}.
He said "hello" to everyone.
\\begin{itemize}
  \\item First
\\end{enumerate}
\\begin{verbatim}
\\begin{unclosedInsideVerbatim}
\\end{verbatim}
\\end{document}
`;
    const issues = lintLatexSource(
      tex,
      new Set(['sec:dup']),
      new Set(['known2026']),
      new Set(['sec:dup'])
    );
    const codes = issues.map((i) => i.code);
    expect(codes).toContain('duplicate-label');
    expect(codes).toContain('undefined-ref');
    expect(codes).toContain('undefined-cite');
    expect(codes).toContain('straight-quotes');
    expect(codes).toContain('mismatched-env');
    expect(issues.some((i) => i.message.includes('unclosedInsideVerbatim'))).toBe(false);
  });
});

describe('LaTeX Formatter', () => {
  it('indents nested environments while keeping document flush and verbatim untouched', () => {
    const messy = `\\begin{document}
\\begin{figure}
\\centering
\\begin{tabular}{cc}
a & b \\\\
\\end{tabular}
\\end{figure}
\\begin{verbatim}
    keep   exact   spacing
\\end{verbatim}
\\end{document}`;
    const formatted = formatLatexSource(messy, '  ');
    expect(formatted).toContain('  \\centering');
    expect(formatted).toContain('    a & b \\\\');
    expect(formatted).toContain('    keep   exact   spacing');
    expect(formatted.startsWith('\\begin{document}')).toBe(true);
  });
});

describe('LaTeX Word Counter', () => {
  it('counts body, header, caption words and math expressions accurately', () => {
    const tex = `
\\documentclass{article}
\\usepackage{amsmath}
% Ignored preamble and comment words
\\begin{document}
\\section{My First Section}
Hello world with $x^2 + y^2 = z^2$ inline math and \\textbf{bold words}.
\\begin{equation}
  E = mc^2
\\end{equation}
\\caption{Sample figure caption}
\\end{document}
`;
    const res = countLatexWords(tex);
    expect(res.headerWords).toBe(3); // My First Section
    expect(res.captionWords).toBe(3); // Sample figure caption
    expect(res.inlineMathCount).toBe(1);
    expect(res.displayMathCount).toBe(1);
    expect(res.textWords).toBe(8); // Hello world with inline math and bold words
    expect(res.totalWords).toBe(14);
  });
});

describe('MathJax SVG Renderer', () => {
  it('renders inline and display TeX to standalone SVG data URIs', () => {
    const renderer = new MathRenderer();
    const uri = renderer.renderToDataUri('\\frac{1}{\\sqrt{2\\pi}} e^{-x^2/2}', true, true);
    expect(uri).not.toBeNull();
    expect(uri!.startsWith('data:image/svg+xml;base64,')).toBe(true);
    const decoded = Buffer.from(uri!.split(',')[1], 'base64').toString('utf8');
    expect(decoded).toContain('<svg');
    expect(decoded).toContain('#e6edf3');
  });
});

describe('History Manager & ZIP Exporter', () => {
  it('saves, lists, restores, deletes snapshots and exports project ZIP', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vslatex-hist-'));
    const mainFile = path.join(tmpDir, 'main.tex');
    fs.writeFileSync(mainFile, 'Version 1', 'utf8');

    const hm = new HistoryManager();
    const snap = hm.saveSnapshot(tmpDir, 'v1', [mainFile], 10);
    expect(hm.listSnapshots(tmpDir)).toHaveLength(1);

    fs.writeFileSync(mainFile, 'Version 2', 'utf8');
    expect(fs.readFileSync(mainFile, 'utf8')).toBe('Version 2');

    hm.restoreSnapshot(tmpDir, snap.id);
    expect(fs.readFileSync(mainFile, 'utf8')).toBe('Version 1');

    const zipPath = path.join(tmpDir, 'export.zip');
    const count = createProjectZip(tmpDir, zipPath);
    expect(count).toBe(1);
    const zipBuf = fs.readFileSync(zipPath);
    expect(zipBuf.readUInt32LE(0)).toBe(0x04034b50); // PKZIP magic
    expect(crc32(Buffer.from('123456789'))).toBe(0xcbf43926); // Standard CRC32 check vector

    hm.deleteSnapshot(tmpDir, snap.id);
    expect(hm.listSnapshots(tmpDir)).toHaveLength(0);

    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('stores checkpoints outside project dir, captures pre-edit overrides, and supports per-file diff/accept/revert', () => {
    const projectDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vslatex-drive-proj-'));
    const storageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vslatex-appdata-'));
    const f1 = path.join(projectDir, 'main.tex');
    const f2 = path.join(projectDir, 'chap1.tex');
    fs.writeFileSync(f1, 'Agent already edited main.tex', 'utf8');
    fs.writeFileSync(f2, 'Original chap1', 'utf8');

    const hm = new HistoryManager(storageDir);
    // Simulate auto-checkpoint capturing pre-edit content of f1 from cache
    const overrides = new Map<string, string>([[path.resolve(f1), 'Original main.tex']]);
    const snap = hm.saveSnapshot(projectDir, 'Before external edit', [f1, f2], 20, {
      auto: true,
      contentOverrides: overrides,
    });

    // Ensure ZERO .vslatex-history folder was created inside the Google Drive project folder
    expect(fs.existsSync(path.join(projectDir, '.vslatex-history'))).toBe(false);
    expect(hm.getHistoryRoot(projectDir).startsWith(storageDir)).toBe(true);

    // Modify f2 and add f3
    fs.writeFileSync(f2, 'Agent edited chap1', 'utf8');
    const f3 = path.join(projectDir, 'new.tex');
    fs.writeFileSync(f3, 'Added file', 'utf8');

    const changes = hm.getChangedFiles(projectDir, snap.id, [f1, f2, f3]);
    expect(changes.map((c) => `${c.relPath}:${c.status}`)).toEqual([
      'chap1.tex:modified',
      'main.tex:modified',
      'new.tex:added',
    ]);

    // Accept chap1.tex -> disappears from pending changes
    hm.acceptFile(projectDir, snap.id, 'chap1.tex');
    expect(hm.getChangedFiles(projectDir, snap.id, [f1, f2, f3]).map((c) => c.relPath)).toEqual([
      'main.tex',
      'new.tex',
    ]);

    // Revert main.tex -> restored to pre-edit override content
    hm.revertFile(projectDir, snap.id, 'main.tex');
    expect(fs.readFileSync(f1, 'utf8')).toBe('Original main.tex');

    // Revert newly added file -> removed
    hm.revertFile(projectDir, snap.id, 'new.tex');
    expect(fs.existsSync(f3)).toBe(false);
    expect(hm.getChangedFiles(projectDir, snap.id, [f1, f2])).toHaveLength(0);

    fs.rmSync(projectDir, { recursive: true, force: true });
    fs.rmSync(storageDir, { recursive: true, force: true });
  });
});

describe('File-Synced CommentStore & Line Re-Anchoring', () => {
  it('creates, replies, edits, resolves, merges Google Drive conflict copies, and deletes threads', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vslatex-comments-'));
    const texFile = path.join(tmpDir, 'sections', 'intro.tex');
    fs.mkdirSync(path.dirname(texFile), { recursive: true });
    const lines = ['\\section{Intro}', 'First paragraph.', 'Second paragraph.'];
    fs.writeFileSync(texFile, lines.join('\n'), 'utf8');

    const store = new CommentStore();
    const created = store.createThread(tmpDir, texFile, 1, lines, 'Alice', 'Clarify this sentence');
    expect(created.file).toBe('sections/intro.tex');
    expect(created.line).toBe(1);
    expect(created.quote).toBe('First paragraph.');

    const replied = store.addReply(tmpDir, created.id, 'Bob', 'Good point, updating now.');
    expect(replied!.messages).toHaveLength(2);

    // Simulate a Google Drive conflict copy with an additional reply from Carol
    const conflictCopy = {
      ...replied!,
      updatedAt: replied!.updatedAt + 500,
      messages: [
        replied!.messages[0],
        { id: 'm-carol-1', author: 'Carol', body: 'Also check citation.', createdAt: replied!.updatedAt + 500 },
      ],
    };
    const conflictPath = path.join(tmpDir, COMMENTS_DIR, `${created.id} (1).json`);
    fs.writeFileSync(conflictPath, JSON.stringify(conflictCopy), 'utf8');

    // listThreads automatically merges conflict copies and cleans them up
    const mergedList = store.listThreads(tmpDir);
    expect(mergedList).toHaveLength(1);
    expect(mergedList[0].messages.map((m) => m.author)).toEqual(['Alice', 'Bob', 'Carol']);
    expect(fs.existsSync(conflictPath)).toBe(false);

    // Edit & resolve
    const edited = store.editMessage(tmpDir, created.id, created.messages[0].id, 'Clarify sentence (edited)');
    expect(edited!.messages[0].body).toBe('Clarify sentence (edited)');

    const resolved = store.setResolved(tmpDir, created.id, true);
    expect(resolved!.resolved).toBe(true);

    // Delete single message then delete thread
    store.deleteMessage(tmpDir, created.id, 'm-carol-1');
    expect(store.getThread(tmpDir, created.id)!.messages).toHaveLength(2);

    store.deleteThread(tmpDir, created.id);
    expect(store.listThreads(tmpDir)).toHaveLength(0);

    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('re-anchors comment lines accurately when text shifts or duplicates exist', () => {
    const lines = [
      '% New header line 1',
      '% New header line 2',
      '\\section{A}',
      'Repeated line',
      'Context A',
      '\\section{B}',
      'Repeated line',
      'Context B',
    ];

    // Shifted down from line 4 to line 6, disambiguated by beforeLine/afterLine
    const anchored = reanchorLine(
      { line: 4, quote: 'Repeated line', beforeLine: '\\section{B}', afterLine: 'Context B' },
      lines
    );
    expect(anchored).toBe(6);

    // Exact match at original line
    const exact = reanchorLine({ line: 2, quote: '\\section{A}' }, lines);
    expect(exact).toBe(2);
  });
});

describe('LaTeX Defines Indexer & Color Swatches', () => {
  it('indexes colors, macros, TikZ styles, PGF functions, environments, theorems, counters, and lengths', () => {
    const tex = `
\\definecolor{ph4breakout}{RGB}{0, 255, 0}
\\definecolor{ltracecolor}{RGB}{0,127,112}
\\definecolor{accentHex}{HTML}{1E90FF}
\\colorlet{softblue}{blue!40!white}
\\newrobustcmd*{\\colorsquare}[1]{\\tikz{\\filldraw[draw=#1,fill=#1] (0,0) rectangle (0.2cm,0.2cm);}}
\\tikzstyle{abstractbox} = [draw=black, fill=white, rectangle]
\\pgfmathdeclarefunction{gauss}{2}{\\pgfmathparse{1/(#2*sqrt(2*pi))}}
\\newtheorem{lemma}{Lemma}
\\newcounter{mycnt}
\\newlength{\\mylen}
\\newenvironment{mybox}{}{}
`;
    const defs = extractDefinesFromLatex(tex, '/proj/main.tex');
    const byName = new Map(defs.map((d) => [d.name, d]));

    const ph4 = byName.get('ph4breakout');
    expect(ph4).toBeDefined();
    expect(ph4!.kind).toBe('color');
    expect(ph4!.colorHex).toBe('#00ff00');
    expect(ph4!.line).toBe(1);
    expect(ph4!.declaration).toBe('\\definecolor{ph4breakout}{RGB}{0, 255, 0}');

    expect(byName.get('ltracecolor')?.colorHex).toBe('#007f70');
    expect(byName.get('accentHex')?.colorHex).toBe('#1e90ff');
    expect(byName.get('softblue')?.kind).toBe('color');
    expect(byName.get('\\colorsquare')?.kind).toBe('command');
    expect(byName.get('abstractbox')?.kind).toBe('tikzstyle');
    expect(byName.get('gauss')?.kind).toBe('function');
    expect(byName.get('lemma')?.kind).toBe('theorem');
    expect(byName.get('mycnt')?.kind).toBe('counter');
    expect(byName.get('\\mylen')?.kind).toBe('length');
    expect(byName.get('mybox')?.kind).toBe('environment');

    expect(parseLatexColorToHex('rgb', '1, 0.5, 0')).toBe('#ff8000');
    expect(parseLatexColorToHex('gray', '0.5')).toBe('#808080');
    const swatch = buildColorSwatchDataUri('#00ff00');
    expect(swatch.startsWith('data:image/svg+xml;base64,')).toBe(true);
  });
});

describe('Extension Manifest Integrity', () => {
  it('registers all contributed commands and includes all referenced assets', () => {
    const root = path.resolve(__dirname, '..');
    const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
    const extSrc = fs.readFileSync(path.join(root, 'src', 'extension.ts'), 'utf8');

    for (const c of pkg.contributes.commands) {
      expect(extSrc).toContain(`'${c.command}'`);
    }

    const assetPaths: string[] = [
      pkg.main,
      pkg.icon,
      ...pkg.contributes.viewsContainers.activitybar.map((v: { icon: string }) => v.icon),
      ...pkg.contributes.languages.map((l: { configuration: string }) => l.configuration),
      ...pkg.contributes.grammars.map((g: { path: string }) => g.path),
      ...pkg.contributes.snippets.map((s: { path: string }) => s.path),
      'media/pdfjs/pdf.min.mjs',
      'media/pdfjs/pdf.worker.min.mjs',
    ];

    for (const rel of assetPaths) {
      const full = path.join(root, rel);
      expect(fs.existsSync(full), `Missing asset: ${rel}`).toBe(true);
      if (rel.endsWith('.json')) {
        expect(() => JSON.parse(fs.readFileSync(full, 'utf8'))).not.toThrow();
      }
    }
  });
});

