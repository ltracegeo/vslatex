import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { getConfig } from '../config';
import {
  CommentMessage,
  CommentStore,
  CommentThreadData,
  getDefaultAuthor,
  reanchorLine,
} from '../core/commentStore';

export class VSLaTeXComment implements vscode.Comment {
  public mode: vscode.CommentMode = vscode.CommentMode.Preview;
  public body: string | vscode.MarkdownString;
  public author: vscode.CommentAuthorInformation;
  public timestamp?: Date;
  public contextValue: string;
  public savedBody: string;

  constructor(
    public readonly messageId: string,
    public readonly threadId: string,
    msg: CommentMessage,
    public parent: vscode.CommentThread
  ) {
    this.savedBody = msg.body;
    this.body = new vscode.MarkdownString(msg.body);
    this.author = { name: msg.author };
    this.timestamp = new Date(msg.updatedAt ?? msg.createdAt);
    this.contextValue = 'vslatexComment';
  }
}

/**
 * Manages VS Code's native CommentController backed by `.vslatex-comments/*.json`
 * files so review comments sync seamlessly through local Google Drive for Desktop
 * (or any other file-sync folder) with zero login or API calls.
 */
export class LatexCommentsController implements vscode.Disposable {
  private controller: vscode.CommentController;
  private store = new CommentStore();
  private activeThreads = new Map<string, { vsThread: vscode.CommentThread; data: CommentThreadData }>();
  private watcher: vscode.FileSystemWatcher | null = null;
  private reloadTimer: NodeJS.Timeout | undefined;
  private disposables: vscode.Disposable[] = [];
  private _onDidChange = new vscode.EventEmitter<void>();
  public readonly onDidChange = this._onDidChange.event;

  constructor(private getProjectRoot: () => string | null) {
    this.controller = vscode.comments.createCommentController(
      'vslatex-comments',
      'VSLaTeX Review Comments'
    );

    this.controller.commentingRangeProvider = {
      provideCommentingRanges: (document: vscode.TextDocument) => {
        if (!getConfig().commentsEnabled) return [];
        if (document.languageId !== 'latex' && document.languageId !== 'bibtex') return [];
        if (document.uri.scheme !== 'file') return [];
        return [new vscode.Range(0, 0, Math.max(0, document.lineCount - 1), 0)];
      },
    };

    this.controller.options = {
      prompt: 'Add a review comment (synced via .vslatex-comments/)...',
      placeHolder: 'Write a comment for collaborators...',
    };

    // Watch .vslatex-comments/*.json for incoming Google Drive syncs
    this.watcher = vscode.workspace.createFileSystemWatcher('**/.vslatex-comments/**/*.json');
    const scheduleReload = () => {
      clearTimeout(this.reloadTimer);
      this.reloadTimer = setTimeout(() => this.reloadAll(), 350);
    };
    this.disposables.push(
      this.watcher,
      this.watcher.onDidCreate(scheduleReload),
      this.watcher.onDidChange(scheduleReload),
      this.watcher.onDidDelete(scheduleReload),
      vscode.workspace.onDidOpenTextDocument((doc) => {
        if (doc.languageId === 'latex' || doc.languageId === 'bibtex') {
          this.reanchorDocumentThreads(doc, false);
        }
      }),
      vscode.workspace.onDidSaveTextDocument((doc) => {
        if (doc.languageId === 'latex' || doc.languageId === 'bibtex') {
          this.reanchorDocumentThreads(doc, true);
        }
      })
    );
  }

  public getStore(): CommentStore {
    return this.store;
  }

  public getAllThreads(): CommentThreadData[] {
    const root = this.getProjectRoot();
    if (!root) return [];
    return this.store.listThreads(root);
  }

  public getAuthorName(): string {
    const configured = getConfig().commentsAuthorName.trim();
    return configured || getDefaultAuthor();
  }

  public reloadAll(): void {
    const root = this.getProjectRoot();
    if (!root || !getConfig().commentsEnabled) {
      this.clearAllVsThreads();
      this._onDidChange.fire();
      return;
    }

    const cfg = getConfig();
    const threads = this.store.listThreads(root);
    const seenIds = new Set<string>();

    for (const data of threads) {
      if (data.resolved && !cfg.commentsShowResolved) {
        const existing = this.activeThreads.get(data.id);
        if (existing) {
          existing.vsThread.dispose();
          this.activeThreads.delete(data.id);
        }
        continue;
      }

      seenIds.add(data.id);
      const absFile = this.store.toAbsoluteFile(root, data.file);
      if (!fs.existsSync(absFile)) continue;

      const lines = this.readFileLines(absFile);
      const anchoredLine = lines ? reanchorLine(data, lines) : Math.max(0, data.line);
      const range = new vscode.Range(anchoredLine, 0, anchoredLine, 0);

      const existing = this.activeThreads.get(data.id);
      if (existing) {
        existing.data = data;
        existing.vsThread.range = range;
        this.syncVsThreadFields(existing.vsThread, data);
      } else {
        const uri = vscode.Uri.file(absFile);
        const vsThread = this.controller.createCommentThread(uri, range, []);
        this.syncVsThreadFields(vsThread, data);
        vsThread.collapsibleState = data.resolved
          ? vscode.CommentThreadCollapsibleState.Collapsed
          : vscode.CommentThreadCollapsibleState.Collapsed;
        this.activeThreads.set(data.id, { vsThread, data });
      }
    }

    // Remove threads deleted on disk (e.g. deleted by a collaborator)
    for (const [id, entry] of this.activeThreads.entries()) {
      if (!seenIds.has(id)) {
        entry.vsThread.dispose();
        this.activeThreads.delete(id);
      }
    }

    this._onDidChange.fire();
  }

  public async replyToThread(reply: vscode.CommentReply): Promise<void> {
    const root = this.getProjectRoot();
    if (!root) {
      vscode.window.showWarningMessage('Open a workspace folder to save VSLaTeX comments.');
      return;
    }

    const body = reply.text.trim();
    if (!body) return;

    const author = this.getAuthorName();
    const existingEntry = this.findEntryByVsThread(reply.thread);

    if (existingEntry) {
      const updated = this.store.addReply(root, existingEntry.data.id, author, body);
      if (updated) {
        existingEntry.data = updated;
        this.syncVsThreadFields(existingEntry.vsThread, updated);
      }
    } else {
      // Brand new thread started from gutter `+`
      const absFile = reply.thread.uri.fsPath;
      const line = reply.thread.range?.start.line ?? 0;
      const lines = this.readFileLines(absFile) ?? [];
      const created = this.store.createThread(root, absFile, line, lines, author, body);
      this.syncVsThreadFields(reply.thread, created);
      reply.thread.collapsibleState = vscode.CommentThreadCollapsibleState.Expanded;
      this.activeThreads.set(created.id, { vsThread: reply.thread, data: created });
    }

    this._onDidChange.fire();
  }

  public startEditComment(comment: VSLaTeXComment): void {
    comment.body = comment.savedBody;
    comment.mode = vscode.CommentMode.Editing;
    comment.parent.comments = [...comment.parent.comments];
  }

  public cancelEditComment(comment: VSLaTeXComment): void {
    comment.body = new vscode.MarkdownString(comment.savedBody);
    comment.mode = vscode.CommentMode.Preview;
    comment.parent.comments = [...comment.parent.comments];
  }

  public saveEditedComment(comment: VSLaTeXComment): void {
    const root = this.getProjectRoot();
    if (!root) return;
    const text = typeof comment.body === 'string' ? comment.body.trim() : comment.body.value.trim();
    if (!text) return;

    const updated = this.store.editMessage(root, comment.threadId, comment.messageId, text);
    const entry = this.activeThreads.get(comment.threadId);
    if (updated && entry) {
      entry.data = updated;
      this.syncVsThreadFields(entry.vsThread, updated);
    }
    this._onDidChange.fire();
  }

  public deleteComment(comment: VSLaTeXComment): void {
    const root = this.getProjectRoot();
    if (!root) return;

    const updated = this.store.deleteMessage(root, comment.threadId, comment.messageId);
    const entry = this.activeThreads.get(comment.threadId);
    if (!updated) {
      entry?.vsThread.dispose();
      this.activeThreads.delete(comment.threadId);
    } else if (entry) {
      entry.data = updated;
      this.syncVsThreadFields(entry.vsThread, updated);
    }
    this._onDidChange.fire();
  }

  public setThreadResolved(target: vscode.CommentThread | string, resolved: boolean): void {
    const root = this.getProjectRoot();
    if (!root) return;

    const threadId =
      typeof target === 'string'
        ? target
        : this.findEntryByVsThread(target)?.data.id;
    if (!threadId) return;

    const updated = this.store.setResolved(root, threadId, resolved);
    if (!updated) return;

    const entry = this.activeThreads.get(threadId);
    if (entry) {
      if (resolved && !getConfig().commentsShowResolved) {
        entry.vsThread.dispose();
        this.activeThreads.delete(threadId);
      } else {
        entry.data = updated;
        this.syncVsThreadFields(entry.vsThread, updated);
        entry.vsThread.collapsibleState = resolved
          ? vscode.CommentThreadCollapsibleState.Collapsed
          : vscode.CommentThreadCollapsibleState.Expanded;
      }
    } else if (!resolved) {
      this.reloadAll();
    }
    this._onDidChange.fire();
  }

  public deleteThread(target: vscode.CommentThread | string): void {
    const root = this.getProjectRoot();
    if (!root) return;

    const threadId =
      typeof target === 'string'
        ? target
        : this.findEntryByVsThread(target)?.data.id;
    if (!threadId) return;

    this.store.deleteThread(root, threadId);
    const entry = this.activeThreads.get(threadId);
    if (entry) {
      entry.vsThread.dispose();
      this.activeThreads.delete(threadId);
    }
    this._onDidChange.fire();
  }

  public async revealThread(threadId: string): Promise<void> {
    const root = this.getProjectRoot();
    if (!root) return;

    const data = this.store.getThread(root, threadId);
    if (!data) return;

    const absFile = this.store.toAbsoluteFile(root, data.file);
    if (!fs.existsSync(absFile)) {
      vscode.window.showWarningMessage(`File not found: ${data.file}`);
      return;
    }

    const doc = await vscode.workspace.openTextDocument(absFile);
    const editor = await vscode.window.showTextDocument(doc, vscode.ViewColumn.One);
    const lines = doc.getText().replace(/\r\n/g, '\n').split('\n');
    const line = reanchorLine(data, lines);
    const pos = new vscode.Position(line, 0);
    editor.selection = new vscode.Selection(pos, pos);
    editor.revealRange(new vscode.Range(pos, pos), vscode.TextEditorRevealType.InCenter);

    let entry = this.activeThreads.get(threadId);
    if (!entry) {
      const vsThread = this.controller.createCommentThread(doc.uri, new vscode.Range(line, 0, line, 0), []);
      this.syncVsThreadFields(vsThread, data);
      entry = { vsThread, data };
      this.activeThreads.set(threadId, entry);
    }
    entry.vsThread.collapsibleState = vscode.CommentThreadCollapsibleState.Expanded;
  }

  private reanchorDocumentThreads(doc: vscode.TextDocument, persist: boolean): void {
    const root = this.getProjectRoot();
    if (!root || doc.uri.scheme !== 'file') return;

    const relFile = this.store.toRelativeFile(root, doc.uri.fsPath);
    const lines = doc.getText().replace(/\r\n/g, '\n').split('\n');

    for (const entry of this.activeThreads.values()) {
      if (entry.data.file !== relFile) continue;
      const newLine = reanchorLine(entry.data, lines);
      entry.vsThread.range = new vscode.Range(newLine, 0, newLine, 0);
      if (persist && newLine !== entry.data.line) {
        const updated = this.store.updateAnchor(root, entry.data.id, newLine, lines);
        if (updated) entry.data = updated;
      }
    }
  }

  private syncVsThreadFields(vsThread: vscode.CommentThread, data: CommentThreadData): void {
    vsThread.canReply = !data.resolved;
    vsThread.label = data.resolved ? 'Resolved' : 'Open';
    vsThread.contextValue = data.resolved ? 'vslatexThreadResolved' : 'vslatexThreadOpen';
    vsThread.state = data.resolved
      ? vscode.CommentThreadState.Resolved
      : vscode.CommentThreadState.Unresolved;
    vsThread.comments = data.messages.map((m) => new VSLaTeXComment(m.id, data.id, m, vsThread));
  }

  private findEntryByVsThread(
    vsThread: vscode.CommentThread
  ): { vsThread: vscode.CommentThread; data: CommentThreadData } | undefined {
    for (const entry of this.activeThreads.values()) {
      if (entry.vsThread === vsThread) return entry;
    }
    return undefined;
  }

  private readFileLines(absFile: string): string[] | null {
    const openDoc = vscode.workspace.textDocuments.find(
      (d) => d.uri.scheme === 'file' && path.resolve(d.uri.fsPath) === path.resolve(absFile)
    );
    if (openDoc) {
      return openDoc.getText().replace(/\r\n/g, '\n').split('\n');
    }
    try {
      return fs.readFileSync(absFile, 'utf8').replace(/\r\n/g, '\n').split('\n');
    } catch {
      return null;
    }
  }

  private clearAllVsThreads(): void {
    for (const entry of this.activeThreads.values()) {
      entry.vsThread.dispose();
    }
    this.activeThreads.clear();
  }

  public dispose(): void {
    clearTimeout(this.reloadTimer);
    this.clearAllVsThreads();
    this.controller.dispose();
    while (this.disposables.length) {
      this.disposables.pop()?.dispose();
    }
  }
}
