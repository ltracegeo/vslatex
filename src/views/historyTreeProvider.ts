import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { ChangedFileEntry, HistoryManager, SnapshotMeta } from '../core/historyManager';

export class HistoryGroupTreeItem extends vscode.TreeItem {
  constructor(
    public readonly group: 'changes' | 'snapshots',
    label: string,
    expanded: boolean,
    icon: string
  ) {
    super(
      label,
      expanded
        ? vscode.TreeItemCollapsibleState.Expanded
        : vscode.TreeItemCollapsibleState.Collapsed
    );
    this.contextValue = group === 'changes' ? 'checkpointChangesGroup' : 'snapshotsGroup';
    this.iconPath = new vscode.ThemeIcon(icon);
  }
}

export class ChangedFileTreeItem extends vscode.TreeItem {
  constructor(
    public readonly change: ChangedFileEntry,
    public readonly snapshot: SnapshotMeta,
    public readonly projectRoot: string
  ) {
    super(path.basename(change.relPath), vscode.TreeItemCollapsibleState.None);
    const badge = change.status === 'modified' ? 'M' : change.status === 'added' ? 'A' : 'D';
    const dir = path.dirname(change.relPath);
    this.description = `${badge}${dir !== '.' ? ` · ${dir}` : ''}`;
    this.tooltip = `${change.relPath} (${change.status} since "${snapshot.label}")\nClick to open side-by-side diff`;
    this.contextValue = 'changedFile';
    this.iconPath = new vscode.ThemeIcon(
      change.status === 'modified'
        ? 'diff-modified'
        : change.status === 'added'
          ? 'diff-added'
          : 'diff-removed'
    );
    this.command = {
      command: 'vslatex.diffChangedFile',
      title: 'Review File Diff',
      arguments: [this],
    };
  }
}

export class SnapshotTreeItem extends vscode.TreeItem {
  constructor(
    public readonly snapshot: SnapshotMeta,
    public readonly projectRoot: string
  ) {
    super(snapshot.label, vscode.TreeItemCollapsibleState.None);
    this.contextValue = 'snapshot';
    const d = new Date(snapshot.timestamp);
    this.description = `${d.toLocaleDateString()} ${d.toLocaleTimeString()} (${snapshot.files.length} files)`;
    this.tooltip = `Checkpoint: ${snapshot.label}\nSaved: ${d.toLocaleString()}\nFiles: ${snapshot.files.join(', ')}`;
    this.iconPath = new vscode.ThemeIcon(snapshot.auto ? 'sparkle' : 'history');
  }
}

type HistoryTreeNode = HistoryGroupTreeItem | ChangedFileTreeItem | SnapshotTreeItem;

export class HistoryTreeProvider implements vscode.TreeDataProvider<HistoryTreeNode> {
  private _onDidChangeTreeData = new vscode.EventEmitter<HistoryTreeNode | undefined | void>();
  public readonly onDidChangeTreeData = this._onDidChangeTreeData.event;

  constructor(
    private historyManager: HistoryManager,
    private getProjectRoot: () => string | null,
    private getTrackedFiles: () => string[]
  ) {}

  public refresh(): void {
    this._onDidChangeTreeData.fire();
  }

  public getTreeItem(element: HistoryTreeNode): vscode.TreeItem {
    return element;
  }

  public getChildren(element?: HistoryTreeNode): HistoryTreeNode[] {
    const root = this.getProjectRoot();
    if (!root) return [];

    const snapshots = this.historyManager.listSnapshots(root);
    const latest = snapshots[0] ?? null;

    if (!element) {
      if (snapshots.length === 0) return [];
      const changes = latest
        ? this.historyManager.getChangedFiles(root, latest.id, this.getTrackedFiles())
        : [];
      const items: HistoryTreeNode[] = [];
      if (changes.length > 0) {
        items.push(
          new HistoryGroupTreeItem(
            'changes',
            `Changes Since Checkpoint (${changes.length})`,
            true,
            'git-compare'
          )
        );
      }
      items.push(
        new HistoryGroupTreeItem(
          'snapshots',
          `Checkpoints (${snapshots.length})`,
          true,
          'history'
        )
      );
      return items;
    }

    if (element instanceof HistoryGroupTreeItem) {
      if (element.group === 'changes' && latest) {
        const changes = this.historyManager.getChangedFiles(root, latest.id, this.getTrackedFiles());
        return changes.map((c) => new ChangedFileTreeItem(c, latest, root));
      }
      if (element.group === 'snapshots') {
        return snapshots.map((s) => new SnapshotTreeItem(s, root));
      }
    }

    return [];
  }
}

export async function openChangedFileDiff(item: ChangedFileTreeItem): Promise<void> {
  const { change, snapshot } = item;
  const title = `${path.basename(change.relPath)} (${snapshot.label} ↔ Current)`;

  if (change.status === 'added') {
    const doc = await vscode.workspace.openTextDocument(change.absPath);
    await vscode.window.showTextDocument(doc);
    return;
  }

  if (change.status === 'deleted') {
    const doc = await vscode.workspace.openTextDocument(change.snapshotPath);
    await vscode.window.showTextDocument(doc);
    return;
  }

  await vscode.commands.executeCommand(
    'vscode.diff',
    vscode.Uri.file(change.snapshotPath),
    vscode.Uri.file(change.absPath),
    title
  );
}

export async function openMultiFileCheckpointReview(
  historyManager: HistoryManager,
  projectRoot: string,
  trackedFiles: string[]
): Promise<void> {
  const latest = historyManager.getLatestSnapshot(projectRoot);
  if (!latest) {
    vscode.window.showInformationMessage(
      'VSLaTeX: No checkpoint saved yet. Click "Create Checkpoint" before editing or prompting an agent.'
    );
    return;
  }

  const changes = historyManager.getChangedFiles(projectRoot, latest.id, trackedFiles);
  if (changes.length === 0) {
    vscode.window.showInformationMessage(
      `VSLaTeX: No changes since checkpoint "${latest.label}".`
    );
    return;
  }

  const diffPairs: Array<[vscode.Uri, vscode.Uri, vscode.Uri]> = [];
  for (const ch of changes) {
    if (ch.status === 'modified' && fs.existsSync(ch.snapshotPath) && fs.existsSync(ch.absPath)) {
      const curUri = vscode.Uri.file(ch.absPath);
      diffPairs.push([curUri, vscode.Uri.file(ch.snapshotPath), curUri]);
    }
  }

  if (diffPairs.length === 1) {
    await vscode.commands.executeCommand(
      'vscode.diff',
      diffPairs[0][1],
      diffPairs[0][2],
      `${path.basename(changes[0].relPath)} (${latest.label} ↔ Current)`
    );
    return;
  }

  if (diffPairs.length > 1) {
    try {
      await vscode.commands.executeCommand(
        'vscode.changes',
        `Changes Since "${latest.label}" (${diffPairs.length} files)`,
        diffPairs
      );
      return;
    } catch {
      // Fallback for older VS Code builds without vscode.changes
    }
  }

  // Fallback QuickPick if vscode.changes is unavailable or only added/deleted files exist
  const picked = await vscode.window.showQuickPick(
    changes.map((c) => ({
      label: `[${c.status.toUpperCase()}] ${c.relPath}`,
      change: c,
    })),
    { placeHolder: `Select a changed file since "${latest.label}" to review` }
  );
  if (picked) {
    await openChangedFileDiff(new ChangedFileTreeItem(picked.change, latest, projectRoot));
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
