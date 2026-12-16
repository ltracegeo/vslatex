import * as vscode from 'vscode';
import { getConfig } from '../config';

/**
 * Smart LaTeX editing helpers:
 * - Auto-close \begin{env} with matching \end{env}
 * - Smart \item insertion on Enter inside itemize/enumerate
 * - Toggle Bold (\textbf), Italic (\textit), Underline, Code, Inline Math ($...$)
 * - Surround selection with any LaTeX command or environment
 */
export function registerSmartEditListeners(context: vscode.ExtensionContext): void {
  context.subscriptions.push(
    vscode.workspace.onDidChangeTextDocument(async (event) => {
      const editor = vscode.window.activeTextEditor;
      if (!editor || editor.document !== event.document || event.document.languageId !== 'latex') {
        return;
      }
      if (event.contentChanges.length !== 1) return;
      const change = event.contentChanges[0];
      const cfg = getConfig();

      // 1. Auto-close \begin{env} when typing `}`
      if (cfg.autoCloseEnvironment && change.text === '}') {
        const pos = change.range.start.translate(0, 1);
        const lineText = event.document.lineAt(pos.line).text;
        const prefix = lineText.slice(0, pos.character);
        const match = prefix.match(/\\begin\{([a-zA-Z0-9_*]+)\}$/);
        if (match) {
          const envName = match[1];
          // Check if \end{envName} already follows shortly
          const restOfDoc = event.document.getText(
            new vscode.Range(pos, new vscode.Position(Math.min(event.document.lineCount - 1, pos.line + 5), 0))
          );
          if (!restOfDoc.includes(`\\end{${envName}}`)) {
            const indent = lineText.match(/^(\s*)/)?.[1] ?? '';
            const snippet = new vscode.SnippetString(`\n${indent}\t$0\n${indent}\\end{${envName}}`);
            await editor.insertSnippet(snippet, pos);
          }
        }
      }

      // 2. Smart \item on Enter inside itemize / enumerate
      if (cfg.smartItemEnter && /^\r?\n\s*$/.test(change.text)) {
        const prevLineIdx = change.range.start.line;
        const prevLine = event.document.lineAt(prevLineIdx).text;
        if (/^\s*\\item(?:\[[^\]]*\])?\s+\S/.test(prevLine)) {
          const newLineIdx = prevLineIdx + 1;
          if (newLineIdx < event.document.lineCount) {
            const newPos = new vscode.Position(newLineIdx, event.document.lineAt(newLineIdx).text.length);
            await editor.edit((eb) => {
              eb.insert(newPos, '\\item ');
            }, { undoStopBefore: false, undoStopAfter: true });
          }
        }
      }
    })
  );
}

export async function wrapSelectionWithCommand(command: string): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) return;

  await editor.edit((eb) => {
    for (const sel of editor.selections) {
      const selected = editor.document.getText(sel);
      const wrapPattern = new RegExp(`^\\\\${command}\\{([\\s\\S]*)\\}$`);
      const unwrapMatch = selected.match(wrapPattern);
      if (unwrapMatch) {
        eb.replace(sel, unwrapMatch[1]);
      } else {
        eb.replace(sel, `\\${command}{${selected}}`);
      }
    }
  });

  // If selection was empty, place cursor inside braces
  if (editor.selections.length === 1 && editor.selection.isEmpty) {
    const pos = editor.selection.active.translate(0, -1);
    editor.selection = new vscode.Selection(pos, pos);
  }
}

export async function wrapSelectionWithMath(): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) return;

  await editor.edit((eb) => {
    for (const sel of editor.selections) {
      const selected = editor.document.getText(sel);
      if (selected.startsWith('$') && selected.endsWith('$') && selected.length >= 2) {
        eb.replace(sel, selected.slice(1, -1));
      } else {
        eb.replace(sel, `$${selected}$`);
      }
    }
  });

  if (editor.selections.length === 1 && editor.selection.isEmpty) {
    const pos = editor.selection.active.translate(0, -1);
    editor.selection = new vscode.Selection(pos, pos);
  }
}

export async function promptAndWrapEnvironment(): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) return;

  const env = await vscode.window.showQuickPick(
    [
      'equation', 'align', 'itemize', 'enumerate', 'figure', 'table',
      'center', 'quote', 'abstract', 'theorem', 'proof', 'minipage', 'verbatim', 'frame',
    ],
    {
      placeHolder: 'Choose or type a LaTeX environment name',
      canPickMany: false,
    }
  );
  if (!env) return;

  const sel = editor.selection;
  const selected = editor.document.getText(sel);
  const indent = editor.document.lineAt(sel.start.line).text.match(/^(\s*)/)?.[1] ?? '';

  if (selected) {
    const indentedBody = selected
      .split(/\r?\n/)
      .map((l) => `${indent}  ${l}`)
      .join('\n');
    await editor.edit((eb) => {
      eb.replace(sel, `\\begin{${env}}\n${indentedBody}\n${indent}\\end{${env}}`);
    });
  } else {
    await editor.insertSnippet(
      new vscode.SnippetString(`\\begin{${env}}\n\t$0\n\\end{${env}}`)
    );
  }
}

export async function promptAndSurroundCommand(): Promise<void> {
  const cmd = await vscode.window.showInputBox({
    prompt: 'Enter LaTeX command name (without leading backslash)',
    placeHolder: 'e.g. textbf, emph, textcolor{red}, underline',
  });
  if (!cmd) return;
  await wrapSelectionWithCommand(cmd.replace(/^\\/, ''));
}
