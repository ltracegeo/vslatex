import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';

export interface SnapshotMeta {
  id: string;
  label: string;
  timestamp: number;
  files: string[];
  auto?: boolean;
}

export type FileChangeStatus = 'modified' | 'added' | 'deleted';

export interface ChangedFileEntry {
  relPath: string;
  absPath: string;
  snapshotPath: string;
  status: FileChangeStatus;
}

const LEGACY_HISTORY_DIR = '.vslatex-history';
const MANIFEST_FILE = 'manifest.json';

/**
 * Drive-safe Local History & Checkpoint Manager.
 *
 * When `storageBaseDir` is provided (e.g. VS Code's `context.storageUri.fsPath`
 * in local AppData), all snapshots are stored completely outside the project
 * folder so Google Drive / Dropbox / OneDrive never sync or corrupt them.
 */
export class HistoryManager {
  constructor(private storageBaseDir?: string) {}

  public setStorageBaseDir(dir: string | undefined): void {
    this.storageBaseDir = dir;
  }

  public getHistoryRoot(projectRoot: string): string {
    if (this.storageBaseDir) {
      const hash = crypto
        .createHash('sha1')
        .update(path.resolve(projectRoot).toLowerCase())
        .digest('hex')
        .slice(0, 12);
      return path.join(this.storageBaseDir, 'checkpoints', hash);
    }
    return path.join(projectRoot, LEGACY_HISTORY_DIR);
  }

  private getManifestPath(projectRoot: string): string {
    return path.join(this.getHistoryRoot(projectRoot), MANIFEST_FILE);
  }

  public listSnapshots(projectRoot: string): SnapshotMeta[] {
    const manifestPath = this.getManifestPath(projectRoot);
    if (!fs.existsSync(manifestPath)) return [];
    try {
      const data = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as SnapshotMeta[];
      return Array.isArray(data) ? data.sort((a, b) => b.timestamp - a.timestamp) : [];
    } catch {
      return [];
    }
  }

  public getLatestSnapshot(projectRoot: string): SnapshotMeta | null {
    const all = this.listSnapshots(projectRoot);
    return all.length > 0 ? all[0] : null;
  }

  /**
   * Saves a checkpoint from disk files, optionally overriding specific files
   * with pre-edit in-memory content (used for auto-checkpointing right before
   * an external AI agent edit).
   */
  public saveSnapshot(
    projectRoot: string,
    label: string,
    sourceFiles: string[],
    maxSnapshots = 50,
    options?: {
      auto?: boolean;
      contentOverrides?: Map<string, string>;
    }
  ): SnapshotMeta {
    const historyRoot = this.getHistoryRoot(projectRoot);
    fs.mkdirSync(historyRoot, { recursive: true });

    const timestamp = Date.now();
    const id = `snap-${timestamp}-${Math.random().toString(36).slice(2, 6)}`;
    const snapDir = path.join(historyRoot, id);
    fs.mkdirSync(snapDir, { recursive: true });

    const savedRelFiles: string[] = [];
    const seenRel = new Set<string>();
    const overrides = options?.contentOverrides;

    for (const absFile of sourceFiles) {
      const resolved = path.resolve(absFile);
      const rel = path.relative(projectRoot, resolved);
      if (rel.startsWith('..') || path.isAbsolute(rel)) continue;
      const normRel = rel.replace(/\\/g, '/');
      if (seenRel.has(normRel)) continue;

      const dest = path.join(snapDir, rel);
      if (overrides && overrides.has(resolved)) {
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.writeFileSync(dest, overrides.get(resolved)!, 'utf8');
        savedRelFiles.push(normRel);
        seenRel.add(normRel);
      } else if (fs.existsSync(resolved)) {
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.copyFileSync(resolved, dest);
        savedRelFiles.push(normRel);
        seenRel.add(normRel);
      }
    }

    const meta: SnapshotMeta = {
      id,
      label: label.trim() || new Date(timestamp).toLocaleString(),
      timestamp,
      files: savedRelFiles,
      auto: options?.auto,
    };

    const existing = this.listSnapshots(projectRoot);
    existing.unshift(meta);

    while (existing.length > maxSnapshots) {
      const removed = existing.pop();
      if (removed) {
        this.deleteSnapshotDir(projectRoot, removed.id);
      }
    }

    fs.writeFileSync(this.getManifestPath(projectRoot), JSON.stringify(existing, null, 2), 'utf8');
    return meta;
  }

  public getSnapshotFilePath(projectRoot: string, snapshotId: string, relFile: string): string {
    return path.join(this.getHistoryRoot(projectRoot), snapshotId, relFile.split('/').join(path.sep));
  }

  /**
   * Computes all modified, added, or deleted files between a checkpoint and the
   * current workspace files.
   */
  public getChangedFiles(
    projectRoot: string,
    snapshotId: string,
    currentFiles: string[]
  ): ChangedFileEntry[] {
    const meta = this.listSnapshots(projectRoot).find((s) => s.id === snapshotId);
    if (!meta) return [];

    const changes: ChangedFileEntry[] = [];
    const snapRelSet = new Set(meta.files);

    // Check files recorded in the snapshot (modified or deleted)
    for (const rel of meta.files) {
      const snapPath = this.getSnapshotFilePath(projectRoot, snapshotId, rel);
      const absPath = path.join(projectRoot, rel.split('/').join(path.sep));

      if (!fs.existsSync(absPath)) {
        changes.push({ relPath: rel, absPath, snapshotPath: snapPath, status: 'deleted' });
        continue;
      }
      if (!fs.existsSync(snapPath)) continue;

      try {
        const snapBuf = fs.readFileSync(snapPath);
        const curBuf = fs.readFileSync(absPath);
        if (!snapBuf.equals(curBuf)) {
          changes.push({ relPath: rel, absPath, snapshotPath: snapPath, status: 'modified' });
        }
      } catch {
        // ignore unreadable files
      }
    }

    // Check newly added files not present in the snapshot
    for (const absFile of currentFiles) {
      const resolved = path.resolve(absFile);
      if (!fs.existsSync(resolved)) continue;
      const rel = path.relative(projectRoot, resolved);
      if (rel.startsWith('..') || path.isAbsolute(rel)) continue;
      const normRel = rel.replace(/\\/g, '/');
      if (!snapRelSet.has(normRel)) {
        changes.push({
          relPath: normRel,
          absPath: resolved,
          snapshotPath: this.getSnapshotFilePath(projectRoot, snapshotId, normRel),
          status: 'added',
        });
      }
    }

    return changes.sort((a, b) => a.relPath.localeCompare(b.relPath));
  }

  /**
   * Reverts a single file back to its state in the given checkpoint.
   */
  public revertFile(projectRoot: string, snapshotId: string, relFile: string): boolean {
    const snapPath = this.getSnapshotFilePath(projectRoot, snapshotId, relFile);
    const absPath = path.join(projectRoot, relFile.split('/').join(path.sep));
    if (fs.existsSync(snapPath)) {
      fs.mkdirSync(path.dirname(absPath), { recursive: true });
      fs.copyFileSync(snapPath, absPath);
      return true;
    }
    // If file was added after checkpoint, reverting removes it
    if (fs.existsSync(absPath)) {
      fs.unlinkSync(absPath);
      return true;
    }
    return false;
  }

  /**
   * Accepts a single file's current changes by updating its copy inside the checkpoint.
   */
  public acceptFile(projectRoot: string, snapshotId: string, relFile: string): boolean {
    const snapshots = this.listSnapshots(projectRoot);
    const meta = snapshots.find((s) => s.id === snapshotId);
    if (!meta) return false;

    const normRel = relFile.replace(/\\/g, '/');
    const snapPath = this.getSnapshotFilePath(projectRoot, snapshotId, normRel);
    const absPath = path.join(projectRoot, normRel.split('/').join(path.sep));

    if (fs.existsSync(absPath)) {
      fs.mkdirSync(path.dirname(snapPath), { recursive: true });
      fs.copyFileSync(absPath, snapPath);
      if (!meta.files.includes(normRel)) {
        meta.files.push(normRel);
        fs.writeFileSync(this.getManifestPath(projectRoot), JSON.stringify(snapshots, null, 2), 'utf8');
      }
      return true;
    } else {
      // File was deleted and user accepted the deletion
      if (fs.existsSync(snapPath)) fs.unlinkSync(snapPath);
      meta.files = meta.files.filter((f) => f !== normRel);
      fs.writeFileSync(this.getManifestPath(projectRoot), JSON.stringify(snapshots, null, 2), 'utf8');
      return true;
    }
  }

  public restoreSnapshot(projectRoot: string, snapshotId: string): string[] {
    const snapshots = this.listSnapshots(projectRoot);
    const meta = snapshots.find((s) => s.id === snapshotId);
    if (!meta) return [];

    const restored: string[] = [];
    for (const rel of meta.files) {
      const src = this.getSnapshotFilePath(projectRoot, snapshotId, rel);
      const dst = path.join(projectRoot, rel.split('/').join(path.sep));
      if (fs.existsSync(src)) {
        fs.mkdirSync(path.dirname(dst), { recursive: true });
        fs.copyFileSync(src, dst);
        restored.push(rel);
      }
    }
    return restored;
  }

  public deleteSnapshot(projectRoot: string, snapshotId: string): void {
    const remaining = this.listSnapshots(projectRoot).filter((s) => s.id !== snapshotId);
    this.deleteSnapshotDir(projectRoot, snapshotId);
    const manifestPath = this.getManifestPath(projectRoot);
    if (fs.existsSync(path.dirname(manifestPath))) {
      fs.writeFileSync(manifestPath, JSON.stringify(remaining, null, 2), 'utf8');
    }
  }

  private deleteSnapshotDir(projectRoot: string, snapshotId: string): void {
    const snapDir = path.join(this.getHistoryRoot(projectRoot), snapshotId);
    if (fs.existsSync(snapDir)) {
      fs.rmSync(snapDir, { recursive: true, force: true });
    }
  }
}
