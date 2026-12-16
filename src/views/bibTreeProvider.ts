import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { BibEntry, buildBibTeXEntry } from '../core/bibParser';
import { ProjectIndex } from '../core/projectIndex';

export class BibTreeItem extends vscode.TreeItem {
  constructor(public readonly entry: BibEntry) {
    super(entry.key, vscode.TreeItemCollapsibleState.None);
    this.contextValue = 'bibEntry';
    const year = entry.fields.year ? ` (${entry.fields.year})` : '';
    const title = entry.fields.title || '(Untitled)';
    this.description = `${year ? year + ' ' : ''}${title.slice(0, 48)}`;
    this.tooltip = `@${entry.type}{${entry.key}}\n${title}\n${entry.fields.author || ''}`;
    this.iconPath = new vscode.ThemeIcon('book');
    if (entry.file) {
      this.command = {
        command: 'vscode.open',
        title: 'Open BibTeX Entry',
        arguments: [
          vscode.Uri.file(entry.file),
          {
            selection: new vscode.Range(entry.line, 0, entry.line, 0),
          } as vscode.TextDocumentShowOptions,
        ],
      };
    }
  }
}

export class BibTreeProvider implements vscode.TreeDataProvider<BibTreeItem> {
  private _onDidChangeTreeData = new vscode.EventEmitter<BibTreeItem | undefined | void>();
  public readonly onDidChangeTreeData = this._onDidChangeTreeData.event;

  constructor(private projectIndex: ProjectIndex) {
    this.projectIndex.onDidUpdate(() => this.refresh());
  }

  public refresh(): void {
    this._onDidChangeTreeData.fire();
  }

  public getTreeItem(element: BibTreeItem): vscode.TreeItem {
    return element;
  }

  public getChildren(): BibTreeItem[] {
    return this.projectIndex
      .getBibEntries()
      .sort((a, b) => a.key.localeCompare(b.key))
      .map((e) => new BibTreeItem(e));
  }
}

export async function runAddCitationWizard(projectIndex: ProjectIndex): Promise<void> {
  const mode = await vscode.window.showQuickPick(
    [
      { label: '$(edit) Create Entry via Form', id: 'form' },
      { label: '$(clippy) Paste Raw BibTeX', id: 'raw' },
    ],
    { placeHolder: 'How would you like to add a bibliography entry?' }
  );
  if (!mode) return;

  let bibText = '';

  if (mode.id === 'raw') {
    const pasted = await vscode.window.showInputBox({
      prompt: 'Paste BibTeX entry (e.g. @article{smith2025, author={...}, ...})',
      placeHolder: '@article{key, author={...}, title={...}, year={2026}}',
    });
    if (!pasted?.trim()) return;
    bibText = pasted.trim() + '\n';
  } else {
    const typePick = await vscode.window.showQuickPick(
      ['article', 'inproceedings', 'book', 'misc', 'phdthesis', 'techreport'],
      { placeHolder: 'Select BibTeX entry type' }
    );
    if (!typePick) return;

    const key = await vscode.window.showInputBox({
      prompt: 'Citation key (used in \\cite{key})',
      placeHolder: 'e.g. vaswani2017attention',
    });
    if (!key?.trim()) return;

    const author = (await vscode.window.showInputBox({
      prompt: 'Author(s) (separated by "and")',
      placeHolder: 'e.g. Smith, Jane and Doe, John',
    })) || '';

    const title = (await vscode.window.showInputBox({
      prompt: 'Title',
      placeHolder: 'Title of the paper or book',
    })) || '';

    const venueLabel =
      typePick === 'article'
        ? 'Journal'
        : typePick === 'inproceedings'
          ? 'Booktitle (Conference)'
          : 'Publisher / Venue';
    const venueField =
      typePick === 'article'
        ? 'journal'
        : typePick === 'inproceedings'
          ? 'booktitle'
          : 'publisher';
    const venue = (await vscode.window.showInputBox({ prompt: venueLabel })) || '';

    const year = (await vscode.window.showInputBox({
      prompt: 'Year',
      value: String(new Date().getFullYear()),
    })) || '';

    bibText = buildBibTeXEntry(typePick, key, {
      author,
      title,
      [venueField]: venue,
      year,
    });
  }

  // Determine target .bib file
  let targetBib = projectIndex.getBibFiles()[0];
  if (!targetBib) {
    const main = projectIndex.getMainFile();
    const baseDir = main
      ? path.dirname(main)
      : vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
    if (!baseDir) {
      vscode.window.showErrorMessage('No workspace or LaTeX file open to save references.bib.');
      return;
    }
    targetBib = path.join(baseDir, 'references.bib');
  }

  const prefix = fs.existsSync(targetBib) && fs.readFileSync(targetBib, 'utf8').trim().length > 0 ? '\n' : '';
  fs.appendFileSync(targetBib, prefix + bibText, 'utf8');
  await projectIndex.rebuild();
  vscode.window.showInformationMessage(`Added citation to ${path.basename(targetBib)}.`);
}
