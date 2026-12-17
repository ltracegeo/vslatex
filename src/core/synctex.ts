import * as fs from 'fs';
import * as path from 'path';
import * as zlib from 'zlib';

export interface SyncTeXForwardResult {
  page: number; // 1-based page number
  x: number;    // PDF points from left
  y: number;    // PDF points from top
  width: number;
  height: number;
}

export interface SyncTeXInverseResult {
  file: string;
  line: number; // 1-based line number
  column: number;
}

type SyncNodeKind = 'leaf' | 'hbox' | 'vbox';

interface SyncNode {
  kind: SyncNodeKind;
  inputTag: number;
  line: number;
  column: number;
  page: number;
  h: number; // in SyncTeX units
  v: number; // in SyncTeX units (baseline)
  w: number;
  ht: number; // height above baseline
  d: number;  // depth below baseline
}

// 1 PDF big point (bp) = 1/72 in = (72.27 / 72) TeX pt = 65781.76 scaled points (sp)
const SP_PER_BP = (65536 * 72.27) / 72;

interface SyncTeXData {
  unit: number;
  magnification: number;
  xOffset: number;
  yOffset: number;
  inputs: Map<number, string>;
  nodes: SyncNode[];
}

/**
 * Pure TypeScript SyncTeX (.synctex.gz / .synctex) parser supporting both
 * forward search (TeX file + line -> PDF page + x,y) and
 * inverse search (PDF page + x,y -> TeX file + line).
 * Works 100% cross-platform without requiring the `synctex` CLI binary.
 */
export class SyncTeXEngine {
  private cache = new Map<string, { mtimeMs: number; data: SyncTeXData }>();

  public findSyncTeXFile(pdfPath: string): string | null {
    const base = pdfPath.replace(/\.pdf$/i, '');
    const gz = `${base}.synctex.gz`;
    if (fs.existsSync(gz)) return gz;
    const plain = `${base}.synctex`;
    if (fs.existsSync(plain)) return plain;
    return null;
  }

  public loadSyncTeX(pdfPath: string): SyncTeXData | null {
    const syncPath = this.findSyncTeXFile(pdfPath);
    if (!syncPath) return null;

    const stat = fs.statSync(syncPath);
    const cached = this.cache.get(syncPath);
    if (cached && cached.mtimeMs === stat.mtimeMs) {
      return cached.data;
    }

    const rawBuf = fs.readFileSync(syncPath);
    const text = syncPath.endsWith('.gz')
      ? zlib.gunzipSync(rawBuf).toString('utf8')
      : rawBuf.toString('utf8');

    const data = parseSyncTeXContent(text, path.dirname(pdfPath));
    this.cache.set(syncPath, { mtimeMs: stat.mtimeMs, data });
    return data;
  }

  public forwardSearch(
    pdfPath: string,
    texFile: string,
    line: number
  ): SyncTeXForwardResult | null {
    const data = this.loadSyncTeX(pdfPath);
    if (!data || data.nodes.length === 0) return null;

    const targetNorm = normalizeFilePath(texFile);
    const matchingTags = new Set<number>();
    for (const [tag, filePath] of data.inputs.entries()) {
      if (
        normalizeFilePath(filePath) === targetNorm ||
        path.basename(filePath).toLowerCase() === path.basename(texFile).toLowerCase()
      ) {
        matchingTags.add(tag);
      }
    }

    if (matchingTags.size === 0) return null;

    let bestNode: SyncNode | null = null;
    let bestDist = Number.MAX_SAFE_INTEGER;
    let bestKindRank = 99;

    for (const node of data.nodes) {
      if (!matchingTags.has(node.inputTag)) continue;
      const dist = Math.abs(node.line - line);
      const kindRank = node.kind === 'hbox' ? 0 : node.kind === 'leaf' ? 1 : 2;
      if (dist < bestDist || (dist === bestDist && kindRank < bestKindRank)) {
        bestDist = dist;
        bestKindRank = kindRank;
        bestNode = node;
        if (dist === 0 && kindRank === 0) break;
      }
    }

    if (!bestNode) return null;

    const scale = (data.unit * (data.magnification / 1000)) / SP_PER_BP;
    const x = bestNode.h * scale + data.xOffset * scale;
    const y = bestNode.v * scale + data.yOffset * scale;
    const width = Math.max(20, bestNode.w * scale);
    const height = Math.max(12, (bestNode.ht + bestNode.d) * scale);

    return {
      page: bestNode.page,
      x,
      y,
      width,
      height,
    };
  }

  public inverseSearch(
    pdfPath: string,
    page: number,
    xPt: number,
    yPt: number
  ): SyncTeXInverseResult | null {
    const data = this.loadSyncTeX(pdfPath);
    if (!data || data.nodes.length === 0) return null;

    const scale = (data.unit * (data.magnification / 1000)) / SP_PER_BP;
    if (scale === 0) return null;

    // Pass 1: Search leaf & hbox nodes (exact text lines/words), preferring .tex files.
    // Pass 2: Fallback to vbox nodes only if no leaf/hbox exists on the page.
    const findBest = (allowVbox: boolean, texOnly: boolean): SyncNode | null => {
      let bestNode: SyncNode | null = null;
      let bestDistSq = Number.MAX_SAFE_INTEGER;
      let bestArea = Number.MAX_SAFE_INTEGER;
      let bestKindRank = 99;

      for (const node of data.nodes) {
        if (node.page !== page) continue;
        if (!allowVbox && node.kind === 'vbox') continue;

        const file = data.inputs.get(node.inputTag);
        if (!file) continue;
        if (texOnly && !/\.tex$/i.test(file)) continue;

        const nx = node.h * scale + data.xOffset * scale;
        const ny = node.v * scale + data.yOffset * scale;
        const nw = Math.max(0, node.w * scale);
        const nht = Math.max(8, node.ht * scale);
        const nd = Math.max(2, node.d * scale);

        // Horizontal box spans [nx, nx + nw], vertical box spans [ny - nht, ny + nd]
        const dx = xPt < nx ? nx - xPt : xPt > nx + nw ? xPt - (nx + nw) : 0;
        const top = ny - nht;
        const bottom = ny + nd;
        const dy = yPt < top ? top - yPt : yPt > bottom ? yPt - bottom : 0;

        // Weight vertical distance more heavily so clicks stay on the clicked line
        const distSq = dx * dx + dy * dy * 16;
        const area = Math.max(1, nw) * (nht + nd);
        const kindRank = node.kind === 'leaf' ? 0 : node.kind === 'hbox' ? 1 : 2;

        const isBetter =
          distSq < bestDistSq - 0.01 ||
          (Math.abs(distSq - bestDistSq) <= 0.01 &&
            (kindRank < bestKindRank || (kindRank === bestKindRank && area < bestArea)));

        if (isBetter) {
          bestDistSq = distSq;
          bestArea = area;
          bestKindRank = kindRank;
          bestNode = node;
        }
      }
      return bestNode;
    };

    const bestNode =
      findBest(false, true) ||
      findBest(false, false) ||
      findBest(true, true) ||
      findBest(true, false);

    if (!bestNode) return null;
    const file = data.inputs.get(bestNode.inputTag);
    if (!file) return null;

    return {
      file,
      line: bestNode.line,
      column: bestNode.column,
    };
  }

  public clearCache(): void {
    this.cache.clear();
  }
}

export function parseSyncTeXContent(text: string, baseDir: string): SyncTeXData {
  let unit = 1;
  let magnification = 1000;
  let xOffset = 0;
  let yOffset = 0;
  const inputs = new Map<number, string>();
  const nodes: SyncNode[] = [];

  let currentPage = 0;
  const lines = text.split(/\r?\n/);

  for (const rawLine of lines) {
    if (!rawLine) continue;

    if (rawLine.startsWith('Input:')) {
      const m = rawLine.match(/^Input:(\d+):(.+)$/);
      if (m) {
        const tag = parseInt(m[1], 10);
        const rawPath = m[2].trim();
        let resolved = path.isAbsolute(rawPath)
          ? path.normalize(rawPath)
          : path.resolve(baseDir, rawPath);
        // When PDF is built into a subfolder like .out/, relative paths in SyncTeX
        // are relative to the main .tex directory (parent of .out)
        if (!path.isAbsolute(rawPath) && !fs.existsSync(resolved)) {
          const parentCandidate = path.resolve(path.dirname(baseDir), rawPath);
          if (fs.existsSync(parentCandidate)) {
            resolved = parentCandidate;
          }
        }
        inputs.set(tag, resolved);
      }
      continue;
    }

    if (rawLine.startsWith('Unit:')) {
      unit = parseFloat(rawLine.slice(5)) || 1;
      continue;
    }
    if (rawLine.startsWith('Magnification:')) {
      magnification = parseFloat(rawLine.slice(14)) || 1000;
      continue;
    }
    if (rawLine.startsWith('X Offset:')) {
      xOffset = parseFloat(rawLine.slice(9)) || 0;
      continue;
    }
    if (rawLine.startsWith('Y Offset:')) {
      yOffset = parseFloat(rawLine.slice(9)) || 0;
      continue;
    }

    if (rawLine.startsWith('{')) {
      const pageNum = parseInt(rawLine.slice(1), 10);
      if (!Number.isNaN(pageNum)) currentPage = pageNum;
      continue;
    }

    if (rawLine.startsWith('}')) {
      continue;
    }

    if (currentPage <= 0) continue;

    // Box / hbox / vbox / current / kern / glue / math records:
    // Examples:
    // h1,12:4736286,7438336:30736384,455111,0
    // x1,12:4736286,7438336
    // (1,12:4736286,7438336:30736384,455111,0
    const ch = rawLine[0];
    if (ch === 'h' || ch === 'v' || ch === 'x' || ch === 'k' || ch === 'g' || ch === '$' || ch === '(' || ch === '[') {
      const m = rawLine.slice(1).match(/^(\d+),(\d+)(?:,(\d+))?:(-?\d+),(-?\d+)(?::(-?\d+),(-?\d+),(-?\d+))?/);
      if (m) {
        const inputTag = parseInt(m[1], 10);
        const lineNum = parseInt(m[2], 10);
        const colNum = m[3] ? parseInt(m[3], 10) : 0;
        const h = parseInt(m[4], 10);
        const v = parseInt(m[5], 10);
        const w = m[6] ? parseInt(m[6], 10) : 0;
        const ht = m[7] ? parseInt(m[7], 10) : 655360;
        const d = m[8] ? parseInt(m[8], 10) : 0;

        if (lineNum > 0) {
          const kind: SyncNodeKind =
            ch === '[' || ch === 'v' ? 'vbox' : ch === '(' ? 'hbox' : 'leaf';
          nodes.push({
            kind,
            inputTag,
            line: lineNum,
            column: colNum,
            page: currentPage,
            h,
            v,
            w,
            ht,
            d,
          });
        }
      }
    }
  }

  return { unit, magnification, xOffset, yOffset, inputs, nodes };
}

function normalizeFilePath(p: string): string {
  return path.normalize(p).replace(/\\/g, '/').toLowerCase();
}
