import * as fs from 'fs';
import * as path from 'path';

export interface SnapshotMeta {
  id: string;
  label: string;
  timestamp: number;
  files: string[];
}

const HISTORY_DIR = '.vslatex-history';
const MANIFEST_FILE = 'manifest.json';

/**
 * Local History / Version Snapshots manager.
 * Stores project snapshots in `.vslatex-history/` with named labels,
 * allowing users to diff against current files and restore any version.
 */
export class HistoryManager {
  private getHistoryRoot(projectRoot: string): string {
    return path.join(projectRoot, HISTORY_DIR);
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

  public saveSnapshot(
    projectRoot: string,
    label: string,
    sourceFiles: string[],
    maxSnapshots = 50
  ): SnapshotMeta {
    const historyRoot = this.getHistoryRoot(projectRoot);
    fs.mkdirSync(historyRoot, { recursive: true });

    const timestamp = Date.now();
    const id = `snap-${timestamp}`;
    const snapDir = path.join(historyRoot, id);
    fs.mkdirSync(snapDir, { recursive: true });

    const savedRelFiles: string[] = [];
    for (const absFile of sourceFiles) {
      if (!fs.existsSync(absFile)) continue;
      const rel = path.relative(projectRoot, absFile);
      if (rel.startsWith('..') || path.isAbsolute(rel)) continue;
      const dest = path.join(snapDir, rel);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.copyFileSync(absFile, dest);
      savedRelFiles.push(rel.replace(/\\/g, '/'));
    }

    const meta: SnapshotMeta = {
      id,
      label: label.trim() || new Date(timestamp).toLocaleString(),
      timestamp,
      files: savedRelFiles,
    };

    const existing = this.listSnapshots(projectRoot);
    existing.unshift(meta);

    // Prune oldest snapshots beyond maxSnapshots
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
    return path.join(this.getHistoryRoot(projectRoot), snapshotId, relFile);
  }

  public restoreSnapshot(projectRoot: string, snapshotId: string): string[] {
    const snapshots = this.listSnapshots(projectRoot);
    const meta = snapshots.find((s) => s.id === snapshotId);
    if (!meta) return [];

    const restored: string[] = [];
    for (const rel of meta.files) {
      const src = this.getSnapshotFilePath(projectRoot, snapshotId, rel);
      const dst = path.join(projectRoot, rel);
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
