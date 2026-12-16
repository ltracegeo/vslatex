import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

export interface CommentMessage {
  id: string;
  author: string;
  body: string;
  createdAt: number;
  updatedAt?: number;
}

export interface CommentThreadData {
  id: string;
  /** Workspace-relative POSIX path (e.g. "sections/intro.tex") */
  file: string;
  /** 0-based line number */
  line: number;
  /** Trimmed text of the anchored line for drift-resilient re-anchoring */
  quote: string;
  /** Optional neighboring lines for disambiguating duplicate quotes */
  beforeLine?: string;
  afterLine?: string;
  resolved: boolean;
  createdAt: number;
  updatedAt: number;
  messages: CommentMessage[];
}

export const COMMENTS_DIR = '.vslatex-comments';

/**
 * Pure TypeScript conflict-safe file-backed comment store designed for
 * local folder syncing (Google Drive for Desktop, Dropbox, OneDrive, Git).
 *
 * Each thread lives in its own `.vslatex-comments/<thread-id>.json` file so
 * concurrent comments from different collaborators never overwrite each other.
 * If Google Drive ever creates a conflict copy (e.g. `c-123 (1).json`),
 * duplicate thread IDs are automatically merged by message ID and timestamp.
 */
export class CommentStore {
  public getCommentsDir(projectRoot: string): string {
    return path.join(projectRoot, COMMENTS_DIR);
  }

  public toRelativeFile(projectRoot: string, absFile: string): string {
    return path.relative(projectRoot, absFile).replace(/\\/g, '/');
  }

  public toAbsoluteFile(projectRoot: string, relFile: string): string {
    return path.resolve(projectRoot, relFile.split('/').join(path.sep));
  }

  public listThreads(projectRoot: string): CommentThreadData[] {
    const dir = this.getCommentsDir(projectRoot);
    if (!fs.existsSync(dir)) return [];

    const byId = new Map<string, CommentThreadData>();
    const conflictFiles: string[] = [];

    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return [];
    }

    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.endsWith('.json')) continue;
      const fullPath = path.join(dir, entry.name);
      try {
        const parsed = JSON.parse(fs.readFileSync(fullPath, 'utf8')) as CommentThreadData;
        if (!parsed || typeof parsed.id !== 'string' || !Array.isArray(parsed.messages)) continue;

        const canonicalName = `${parsed.id}.json`;
        const isConflictCopy = entry.name !== canonicalName;

        const existing = byId.get(parsed.id);
        if (!existing) {
          byId.set(parsed.id, parsed);
        } else {
          byId.set(parsed.id, mergeThreads(existing, parsed));
        }

        if (isConflictCopy) {
          conflictFiles.push(fullPath);
        }
      } catch {
        // Ignore partially-synced or invalid JSON files
      }
    }

    // If Google Drive created conflict copies, write merged canonical file & remove copies
    if (conflictFiles.length > 0) {
      for (const thread of byId.values()) {
        this.saveThread(projectRoot, thread);
      }
      for (const cf of conflictFiles) {
        try {
          fs.unlinkSync(cf);
        } catch {
          // ignore if locked by Drive sync
        }
      }
    }

    return Array.from(byId.values()).sort((a, b) => a.createdAt - b.createdAt);
  }

  public getThread(projectRoot: string, threadId: string): CommentThreadData | null {
    return this.listThreads(projectRoot).find((t) => t.id === threadId) ?? null;
  }

  public saveThread(projectRoot: string, thread: CommentThreadData): void {
    const dir = this.getCommentsDir(projectRoot);
    fs.mkdirSync(dir, { recursive: true });
    const targetPath = path.join(dir, `${thread.id}.json`);
    const tmpPath = `${targetPath}.tmp`;
    const payload = JSON.stringify(thread, null, 2) + '\n';
    fs.writeFileSync(tmpPath, payload, 'utf8');
    fs.renameSync(tmpPath, targetPath);
  }

  public createThread(
    projectRoot: string,
    absFile: string,
    line: number,
    lines: string[],
    author: string,
    body: string
  ): CommentThreadData {
    const now = Date.now();
    const id = generateId('c', now);
    const quote = (lines[line] ?? '').trim();
    const beforeLine = line > 0 ? (lines[line - 1] ?? '').trim() : undefined;
    const afterLine = line + 1 < lines.length ? (lines[line + 1] ?? '').trim() : undefined;

    const thread: CommentThreadData = {
      id,
      file: this.toRelativeFile(projectRoot, absFile),
      line,
      quote,
      beforeLine,
      afterLine,
      resolved: false,
      createdAt: now,
      updatedAt: now,
      messages: [
        {
          id: generateId('m', now),
          author: author || getDefaultAuthor(),
          body,
          createdAt: now,
        },
      ],
    };

    this.saveThread(projectRoot, thread);
    return thread;
  }

  public addReply(
    projectRoot: string,
    threadId: string,
    author: string,
    body: string
  ): CommentThreadData | null {
    const thread = this.getThread(projectRoot, threadId);
    if (!thread) return null;
    const now = Date.now();
    thread.messages.push({
      id: generateId('m', now),
      author: author || getDefaultAuthor(),
      body,
      createdAt: now,
    });
    thread.updatedAt = now;
    this.saveThread(projectRoot, thread);
    return thread;
  }

  public editMessage(
    projectRoot: string,
    threadId: string,
    messageId: string,
    newBody: string
  ): CommentThreadData | null {
    const thread = this.getThread(projectRoot, threadId);
    if (!thread) return null;
    const msg = thread.messages.find((m) => m.id === messageId);
    if (!msg) return null;
    const now = Date.now();
    msg.body = newBody;
    msg.updatedAt = now;
    thread.updatedAt = now;
    this.saveThread(projectRoot, thread);
    return thread;
  }

  public deleteMessage(
    projectRoot: string,
    threadId: string,
    messageId: string
  ): CommentThreadData | null {
    const thread = this.getThread(projectRoot, threadId);
    if (!thread) return null;
    thread.messages = thread.messages.filter((m) => m.id !== messageId);
    if (thread.messages.length === 0) {
      this.deleteThread(projectRoot, threadId);
      return null;
    }
    thread.updatedAt = Date.now();
    this.saveThread(projectRoot, thread);
    return thread;
  }

  public setResolved(
    projectRoot: string,
    threadId: string,
    resolved: boolean
  ): CommentThreadData | null {
    const thread = this.getThread(projectRoot, threadId);
    if (!thread) return null;
    thread.resolved = resolved;
    thread.updatedAt = Date.now();
    this.saveThread(projectRoot, thread);
    return thread;
  }

  public updateAnchor(
    projectRoot: string,
    threadId: string,
    newLine: number,
    lines: string[]
  ): CommentThreadData | null {
    const thread = this.getThread(projectRoot, threadId);
    if (!thread) return null;
    const newQuote = (lines[newLine] ?? '').trim();
    const newBefore = newLine > 0 ? (lines[newLine - 1] ?? '').trim() : undefined;
    const newAfter = newLine + 1 < lines.length ? (lines[newLine + 1] ?? '').trim() : undefined;

    if (thread.line === newLine && thread.quote === newQuote) {
      return thread;
    }

    thread.line = newLine;
    if (newQuote) thread.quote = newQuote;
    thread.beforeLine = newBefore;
    thread.afterLine = newAfter;
    thread.updatedAt = Date.now();
    this.saveThread(projectRoot, thread);
    return thread;
  }

  public deleteThread(projectRoot: string, threadId: string): void {
    const dir = this.getCommentsDir(projectRoot);
    const targetPath = path.join(dir, `${threadId}.json`);
    if (fs.existsSync(targetPath)) {
      fs.unlinkSync(targetPath);
    }
  }
}

/**
 * Merges two copies of the same thread (e.g. from a Google Drive conflict copy)
 * without losing any replies or edits.
 */
export function mergeThreads(a: CommentThreadData, b: CommentThreadData): CommentThreadData {
  const newer = b.updatedAt >= a.updatedAt ? b : a;
  const msgMap = new Map<string, CommentMessage>();
  for (const m of [...a.messages, ...b.messages]) {
    const prev = msgMap.get(m.id);
    if (!prev || (m.updatedAt ?? m.createdAt) >= (prev.updatedAt ?? prev.createdAt)) {
      msgMap.set(m.id, m);
    }
  }
  const messages = Array.from(msgMap.values()).sort((x, y) => x.createdAt - y.createdAt);
  return {
    ...newer,
    createdAt: Math.min(a.createdAt, b.createdAt),
    updatedAt: Math.max(a.updatedAt, b.updatedAt),
    messages,
  };
}

/**
 * Drift-resilient line re-anchoring:
 * Given a thread's saved line + quote + optional before/after context, finds the
 * best matching 0-based line index in the current document lines.
 */
export function reanchorLine(thread: Pick<CommentThreadData, 'line' | 'quote' | 'beforeLine' | 'afterLine'>, lines: string[]): number {
  if (lines.length === 0) return 0;
  const clamped = Math.max(0, Math.min(lines.length - 1, thread.line));
  const quote = (thread.quote || '').trim();
  if (!quote) return clamped;

  // Fast path: line hasn't moved
  if ((lines[clamped] ?? '').trim() === quote) {
    return clamped;
  }

  // Find all lines matching the quote
  const candidates: number[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].trim() === quote) {
      candidates.push(i);
    }
  }

  if (candidates.length === 0) {
    return clamped;
  }
  if (candidates.length === 1) {
    return candidates[0];
  }

  // Score candidates by neighboring context match + proximity to original line
  let bestLine = candidates[0];
  let bestScore = Number.NEGATIVE_INFINITY;
  for (const idx of candidates) {
    let score = 0;
    if (thread.beforeLine !== undefined && idx > 0 && lines[idx - 1].trim() === thread.beforeLine) {
      score += 100;
    }
    if (thread.afterLine !== undefined && idx + 1 < lines.length && lines[idx + 1].trim() === thread.afterLine) {
      score += 100;
    }
    score -= Math.abs(idx - thread.line) * 0.5;
    if (score > bestScore) {
      bestScore = score;
      bestLine = idx;
    }
  }
  return bestLine;
}

export function getDefaultAuthor(): string {
  try {
    return os.userInfo().username || 'Author';
  } catch {
    return 'Author';
  }
}

function generateId(prefix: string, now: number): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}-${now}-${rand}`;
}
