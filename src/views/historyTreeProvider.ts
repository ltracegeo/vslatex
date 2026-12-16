import * as path from 'path';
import * as vscode from 'vscode';
import { HistoryManager, SnapshotMeta } from '../core/historyManager';

export class SnapshotTreeItem extends vscode.TreeItem {
  constructor(
    public readonly snapshot: SnapshotMeta,
    public readonly projectRoot: string
  ) {
    super(snapshot.label, vscode.TreeItemCollapsibleState.None);
    this.contextValue = 'snapshot';
    const d = new Date(snapshot.timestamp);
    this.description = `${d.toLocaleDateString()} ${d.toLocaleTimeString()} (${snapshot.files.length} files)`;
    this.tooltip = `Snapshot: ${snapshot.label}\nSaved: ${d.toLocaleString()}\nFiles: ${snapshot.files.join(', ')}`;
    this.iconPath = new vscode.ThemeIcon('history');
  }
}

export class HistoryTreeProvider implements vscode.TreeDataProvider<SnapshotTreeItem> {
  private _onDidChangeTreeData = new vscode.EventEmitter<SnapshotTreeItem | undefined | void>();
  public readonly onDidChangeTreeData = this._onDidChangeTreeData.event;

  constructor(
    private historyManager: HistoryManager,
    private getProjectRoot: () => string | null
  ) {}

  public refresh(): void {
    this._onDidChangeTreeData.fire();
  }

  public getTreeItem(element: SnapshotTreeItem): vscode.TreeItem {
    return element;
  }

  public getChildren(): SnapshotTreeItem[] {
    const root = this.getProjectRoot();
    if (!root) return [];
    return this.historyManager
      .listSnapshots(root)
      .map((s) => new SnapshotTreeItem(s, root));
  }
}

export async function compareSnapshotWithCurrent(
  historyManager: HistoryManager,
  item: SnapshotTreeItem
): Promise<void> {
  if (item.snapshot.files.length === 0) return;

  let targetRel = item.snapshot.files[0];
  if (item.snapshot.files.length > 1) {
    const picked = await vscode.window.showQuickPick(item.snapshot.files, {
      placeHolder: 'Select file to diff against current version',
    });
    if (!picked) return;
    targetRel = picked;
  }

  const snapUri = vscode.Uri.file(
    historyManager.getSnapshotFilePath(item.projectRoot, item.snapshot.id, targetRel)
  );
  const currentUri = vscode.Uri.file(path.join(item.projectRoot, targetRel));

  await vscode.commands.executeCommand(
    'vscode.diff',
    snapUri,
    currentUri,
    `${path.basename(targetRel)} (${item.snapshot.label} ↔ Current)`
  );
}
