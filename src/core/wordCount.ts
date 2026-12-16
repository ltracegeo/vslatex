import * as fs from 'fs';
import { stripLatexComment } from './projectIndex';

export interface WordCountResult {
  totalWords: number;
  textWords: number;
  headerWords: number;
  captionWords: number;
  inlineMathCount: number;
  displayMathCount: number;
  characters: number;
  filesCounted: number;
}

/**
 * Pure TypeScript LaTeX-aware word counter.
 * Strips preamble, comments, and LaTeX markup while accurately counting
 * body words, section headers, captions, and math expressions.
 */
export function countLatexWords(source: string): Omit<WordCountResult, 'filesCounted'> {
  // Extract document body if \begin{document} exists
  let body = source;
  const beginDoc = body.indexOf('\\begin{document}');
  if (beginDoc !== -1) {
    body = body.slice(beginDoc + '\\begin{document}'.length);
  }
  const endDoc = body.indexOf('\\end{document}');
  if (endDoc !== -1) {
    body = body.slice(0, endDoc);
  }

  // Strip comments line by line
  body = body
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map(stripLatexComment)
    .join('\n');

  // Count display math blocks and remove them from word count
  let displayMathCount = 0;
  body = body.replace(
    /\$\$[\s\S]*?\$\$|\\\[[\s\S]*?\\\]|\\begin\{(equation|align|gather|multline|flalign|eqnarray)\*?\}[\s\S]*?\\end\{\1\*?\}/g,
    () => {
      displayMathCount++;
      return ' ';
    }
  );

  // Count inline math and remove from word count
  let inlineMathCount = 0;
  body = body.replace(/(?<!\\)\$(?!\$)[^$\n]+?(?<!\\)\$|\\\([\s\S]*?\\\)/g, () => {
    inlineMathCount++;
    return ' ';
  });

  // Extract & count headers
  let headerWords = 0;
  body = body.replace(
    /\\(?:part|chapter|section|subsection|subsubsection|paragraph|subparagraph|title)\*?(?:\[[^\]]*\])?\{([^}]*)\}/g,
    (_, inner: string) => {
      headerWords += countPlainWords(inner);
      return ' ';
    }
  );

  // Extract & count captions
  let captionWords = 0;
  body = body.replace(/\\caption\*?(?:\[[^\]]*\])?\{([^}]*)\}/g, (_, inner: string) => {
    captionWords += countPlainWords(inner);
    return ' ';
  });

  // Remove non-text commands with their arguments
  body = body.replace(
    /\\(?:label|ref|eqref|pageref|autoref|cref|Cref|cite|citep|citet|autocite|parencite|textcite|bibliography|bibliographystyle|addbibresource|usepackage|documentclass|includegraphics|input|include|subfile|begin|end|hspace|vspace|setlength|newcommand|renewcommand)\*?(?:\[[^\]]*\]){0,2}\{[^}]*\}/g,
    ' '
  );

  // Unwrap formatting commands keeping their text argument
  body = body.replace(/\\(?:textbf|textit|emph|underline|texttt|textsc|textrm|textsf|text|mbox|footnote)\{([^}]*)\}/g, ' $1 ');

  // Remove remaining commands
  body = body.replace(/\\[a-zA-Z@]+\*?(?:\[[^\]]*\])?/g, ' ');
  body = body.replace(/[{}~\\]/g, ' ');

  const textWords = countPlainWords(body);
  const characters = body.replace(/\s+/g, ' ').trim().length;

  return {
    totalWords: textWords + headerWords + captionWords,
    textWords,
    headerWords,
    captionWords,
    inlineMathCount,
    displayMathCount,
    characters,
  };
}

export function countProjectWords(files: string[]): WordCountResult {
  const agg: WordCountResult = {
    totalWords: 0,
    textWords: 0,
    headerWords: 0,
    captionWords: 0,
    inlineMathCount: 0,
    displayMathCount: 0,
    characters: 0,
    filesCounted: 0,
  };

  for (const f of files) {
    try {
      const content = fs.readFileSync(f, 'utf8');
      const r = countLatexWords(content);
      agg.totalWords += r.totalWords;
      agg.textWords += r.textWords;
      agg.headerWords += r.headerWords;
      agg.captionWords += r.captionWords;
      agg.inlineMathCount += r.inlineMathCount;
      agg.displayMathCount += r.displayMathCount;
      agg.characters += r.characters;
      agg.filesCounted++;
    } catch {
      // ignore unreadable files
    }
  }
  return agg;
}

function countPlainWords(text: string): number {
  const cleaned = text.replace(/\\[a-zA-Z]+/g, ' ').replace(/[^a-zA-Z0-9\u00C0-\u024F'-]+/g, ' ').trim();
  if (!cleaned) return 0;
  return cleaned.split(/\s+/).filter((w) => /[a-zA-Z0-9\u00C0-\u024F]/.test(w)).length;
}
