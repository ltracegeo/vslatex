import * as path from 'path';
import * as vscode from 'vscode';
import { CommentThreadData } from '../core/commentStore';
import { LatexCommentsController } from './commentsController';

export class CommentGroupTreeItem extends vscode.TreeItem {
  constructor(
    public readonly group: 'open' | 'resolved',
    count: number
  ) {
    super(
      group === 'open' ? `Open (${count})` : `Resolved (${count})`,
      count > 0
        ? vscode.TreeItemCollapsibleState.Expanded
        : vscode.TreeItemCollapsibleState.Collapsed
    );
    this.contextValue = 'commentGroup';
    this.iconPath = new vscode.ThemeIcon(group === 'open' ? 'comment-discussion' : 'check');
  }
}

export class CommentThreadTreeItem extends vscode.TreeItem {
  constructor(public readonly thread: CommentThreadData) {
    const first = thread.messages[0];
    const preview = (first?.body || '(empty)').replace(/\s+/g, ' ').slice(0, 60);
    super(preview, vscode.TreeItemCollapsibleState.None);

    const replies = thread.messages.length - 1;
    const replySuffix = replies > 0 ? ` (+${replies})` : '';
    this.description = `${path.basename(thread.file)}:${thread.line + 1} · ${first?.author || 'Author'}${replySuffix}`;
    this.tooltip = `${thread.file}:${thread.line + 1}\n${thread.messages
      .map((m) => `${m.author}: ${m.body}`)
      .join('\n')}`;
    this.contextValue = thread.resolved ? 'commentThreadResolved' : 'commentThreadOpen';
    this.iconPath = new vscode.ThemeIcon(thread.resolved ? 'pass' : 'comment');
    this.command = {
      command: 'vslatex.comments.reveal',
      title: 'Jump to Comment',
      arguments: [thread.id],
    };
  }
}

type CommentTreeNode = CommentGroupTreeItem | CommentThreadTreeItem;

export class CommentsTreeProvider implements vscode.TreeDataProvider<CommentTreeNode> {
  private _onDidChangeTreeData = new vscode.EventEmitter<CommentTreeNode | undefined | void>();
  public readonly onDidChangeTreeData = this._onDidChangeTreeData.event;

  constructor(private commentsController: LatexCommentsController) {
    this.commentsController.onDidChange(() => this.refresh());
  }

  public refresh(): void {
    this._onDidChangeTreeData.fire();
  }

  public getTreeItem(element: CommentTreeNode): vscode.TreeItem {
    return element;
  }

  public getChildren(element?: CommentTreeNode): CommentTreeNode[] {
    const all = this.commentsController.getAllThreads();
    if (!element) {
      const openCount = all.filter((t) => !t.resolved).length;
      const resolvedCount = all.filter((t) => t.resolved).length;
      if (openCount === 0 && resolvedCount === 0) return [];
      return [
        new CommentGroupTreeItem('open', openCount),
        new CommentGroupTreeItem('resolved', resolvedCount),
      ];
    }

    if (element instanceof CommentGroupTreeItem) {
      const filtered = all.filter((t) => (element.group === 'resolved' ? t.resolved : !t.resolved));
      return filtered.map((t) => new CommentThreadTreeItem(t));
    }

    return [];
  }
}
