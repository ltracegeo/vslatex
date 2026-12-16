import * as path from 'path';
import * as vscode from 'vscode';
import { ProjectIndex, SectionInfo } from '../core/projectIndex';

export class OutlineTreeItem extends vscode.TreeItem {
  constructor(public readonly section: SectionInfo) {
    super(
      section.title,
      section.children.length > 0
        ? vscode.TreeItemCollapsibleState.Expanded
        : vscode.TreeItemCollapsibleState.None
    );

    this.description = `${path.basename(section.file)}:${section.line + 1}`;
    this.tooltip = `\\${section.command}{${section.title}}\n${section.file}:${section.line + 1}`;
    this.iconPath = new vscode.ThemeIcon(
      section.level <= 1
        ? 'book'
        : section.level === 2
          ? 'symbol-namespace'
          : section.level === 3
            ? 'symbol-method'
            : 'symbol-field'
    );
    this.command = {
      command: 'vscode.open',
      title: 'Jump to Section',
      arguments: [
        vscode.Uri.file(section.file),
        {
          selection: new vscode.Range(section.line, 0, section.line, 0),
        } as vscode.TextDocumentShowOptions,
      ],
    };
  }
}

export class OutlineTreeProvider implements vscode.TreeDataProvider<OutlineTreeItem> {
  private _onDidChangeTreeData = new vscode.EventEmitter<OutlineTreeItem | undefined | void>();
  public readonly onDidChangeTreeData = this._onDidChangeTreeData.event;

  constructor(private projectIndex: ProjectIndex) {
    this.projectIndex.onDidUpdate(() => this.refresh());
  }

  public refresh(): void {
    this._onDidChangeTreeData.fire();
  }

  public getTreeItem(element: OutlineTreeItem): vscode.TreeItem {
    return element;
  }

  public getChildren(element?: OutlineTreeItem): OutlineTreeItem[] {
    if (!element) {
      return this.projectIndex.getOutline().map((s) => new OutlineTreeItem(s));
    }
    return element.section.children.map((s) => new OutlineTreeItem(s));
  }
}
