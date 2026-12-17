import * as cp from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { CompilerEngine, getConfig } from '../config';
import { ParsedLog, parseLatexLog } from './logParser';

export interface CompileResult {
  success: boolean;
  cancelled: boolean;
  pdfPath: string | null;
  logPath: string | null;
  mainFile: string;
  durationMs: number;
  engine: CompilerEngine;
  parsedLog: ParsedLog;
  missingTool?: string;
}

export interface ToolStatus {
  name: string;
  available: boolean;
  path: string | null;
}

export const AUX_EXTENSIONS = [
  '.aux',
  '.log',
  '.toc',
  '.lof',
  '.lot',
  '.bbl',
  '.blg',
  '.bcf',
  '.run.xml',
  '.fls',
  '.fdb_latexmk',
  '.out',
  '.nav',
  '.snm',
  '.vrb',
  '.idx',
  '.ilg',
  '.ind',
  '.glo',
  '.gls',
  '.glg',
  '.acn',
  '.acr',
  '.alg',
  '.synctex.gz',
  '.synctex',
  '.dvi',
  '.ps',
  '.xdv',
  '.thm',
  '.spl',
];

/**
 * Multi-engine LaTeX compiler:
 * - pdfLaTeX, XeLaTeX, LuaLaTeX, LaTeX (dvipdfmx), Tectonic
 * - latexmk orchestration OR built-in intelligent multi-pass + BibTeX/Biber
 * - Fast [draft] mode
 * - Stop on first error
 * - Custom output directory & TeX bin directory
 * - Full cancellation support & real-time log output
 */
export class LatexCompiler {
  private currentProc: cp.ChildProcess | null = null;
  private isCompilingFlag = false;
  private activeRunId = 0;
  private outputChannel: vscode.OutputChannel;
  private _onDidChangeState = new vscode.EventEmitter<{ compiling: boolean }>();
  public readonly onDidChangeState = this._onDidChangeState.event;

  constructor(outputChannel: vscode.OutputChannel) {
    this.outputChannel = outputChannel;
  }

  public isCompiling(): boolean {
    return this.isCompilingFlag;
  }

  public stop(): void {
    if (this.currentProc) {
      this.currentProc.kill();
      this.currentProc = null;
    }
  }

  public resolveBinary(tool: string): string {
    const cfg = getConfig();
    const isWin = process.platform === 'win32';
    const exe = isWin && !tool.endsWith('.exe') ? `${tool}.exe` : tool;

    if (cfg.customTexBinDir) {
      const candidate = path.join(cfg.customTexBinDir, exe);
      if (fs.existsSync(candidate)) return candidate;
    }

    // Check common MiKTeX / TeX Live install paths on Windows & macOS
    const commonDirs =
      process.platform === 'win32'
        ? [
            path.join(process.env.LOCALAPPDATA || '', 'Programs', 'MiKTeX', 'miktex', 'bin', 'x64'),
            'C:\\Program Files\\MiKTeX\\miktex\\bin\\x64',
            'C:\\texlive\\2026\\bin\\windows',
            'C:\\texlive\\2025\\bin\\windows',
            'C:\\texlive\\2024\\bin\\windows',
            'C:\\texlive\\2023\\bin\\windows',
          ]
        : process.platform === 'darwin'
          ? ['/Library/TeX/texbin', '/usr/local/texlive/2026/bin/universal-darwin', '/usr/local/texlive/2025/bin/universal-darwin', '/opt/homebrew/bin']
          : ['/usr/bin', '/usr/local/bin', '/usr/local/texlive/2026/bin/x86_64-linux', '/usr/local/texlive/2025/bin/x86_64-linux'];

    for (const dir of commonDirs) {
      if (!dir) continue;
      const candidate = path.join(dir, exe);
      if (fs.existsSync(candidate)) return candidate;
    }

    return tool;
  }

  public async checkToolAvailable(tool: string): Promise<ToolStatus> {
    const bin = this.resolveBinary(tool);
    if (path.isAbsolute(bin) && fs.existsSync(bin)) {
      return { name: tool, available: true, path: bin };
    }
    return new Promise((resolve) => {
      const cmd = process.platform === 'win32' ? 'where' : 'which';
      cp.execFile(cmd, [tool], (err, stdout) => {
        if (!err && stdout.trim()) {
          resolve({ name: tool, available: true, path: stdout.trim().split(/\r?\n/)[0] });
        } else {
          resolve({ name: tool, available: false, path: null });
        }
      });
    });
  }

  public async checkAllTools(): Promise<ToolStatus[]> {
    const tools = ['pdflatex', 'xelatex', 'lualatex', 'latex', 'latexmk', 'tectonic', 'bibtex', 'biber', 'chktex', 'texcount'];
    return Promise.all(tools.map((t) => this.checkToolAvailable(t)));
  }

  public getOutputPaths(mainFile: string): { outDir: string; pdfPath: string; logPath: string; auxPath: string; bcfPath: string } {
    const cfg = getConfig();
    const mainDir = path.dirname(mainFile);
    const baseName = path.basename(mainFile, path.extname(mainFile));
    const outDir = cfg.outputDirectory
      ? path.isAbsolute(cfg.outputDirectory)
        ? cfg.outputDirectory
        : path.resolve(mainDir, cfg.outputDirectory)
      : mainDir;

    return {
      outDir,
      pdfPath: path.join(outDir, `${baseName}.pdf`),
      logPath: path.join(outDir, `${baseName}.log`),
      auxPath: path.join(outDir, `${baseName}.aux`),
      bcfPath: path.join(outDir, `${baseName}.bcf`),
    };
  }

  public async compile(mainFile: string, options?: { fastDraft?: boolean }): Promise<CompileResult> {
    if (this.isCompilingFlag) {
      this.stop();
    }

    const runId = ++this.activeRunId;
    const startTime = Date.now();
    const cfg = getConfig();
    const engine = cfg.engine;
    const fastDraft = options?.fastDraft ?? cfg.fastDraftMode;
    const mainDir = path.dirname(mainFile);
    const baseName = path.basename(mainFile, path.extname(mainFile));
    const { outDir, pdfPath, logPath, auxPath, bcfPath } = this.getOutputPaths(mainFile);

    fs.mkdirSync(outDir, { recursive: true });

    this.isCompilingFlag = true;
    this._onDidChangeState.fire({ compiling: true });
    this.outputChannel.appendLine(`\n[VSLaTeX] Compiling ${path.basename(mainFile)} with ${engine}${fastDraft ? ' (Fast Draft)' : ''}...`);

    let combinedOutput = '';
    let cancelled = false;
    let exitCode = 1;

    try {
      // Check primary tool availability
      const engineStatus = await this.checkToolAvailable(engine);
      const latexmkStatus = cfg.useLatexmk && engine !== 'tectonic' && !fastDraft
        ? await this.checkToolAvailable('latexmk')
        : { available: false, name: 'latexmk', path: null };

      if (!engineStatus.available && !latexmkStatus.available) {
        const missingMsg = `LaTeX compiler "${engine}" was not found on your PATH. Install TeX Live, MiKTeX, or Tectonic, or configure "vslatex.compiler.customTexBinDir".`;
        this.outputChannel.appendLine(`[VSLaTeX] ERROR: ${missingMsg}`);
        const parsedLog = parseLatexLog(`! ${missingMsg}`, mainDir, mainFile);
        return {
          success: false,
          cancelled: false,
          pdfPath: fs.existsSync(pdfPath) ? pdfPath : null,
          logPath: null,
          mainFile,
          durationMs: Date.now() - startTime,
          engine,
          parsedLog,
          missingTool: engine,
        };
      }

      if (engine === 'tectonic') {
        const args = ['--synctex', '--keep-logs', '--outdir', outDir, ...cfg.extraArgs, mainFile];
        const res = await this.spawnStep(this.resolveBinary('tectonic'), args, mainDir);
        combinedOutput += res.output;
        exitCode = res.code;
        cancelled = res.cancelled;
      } else if (latexmkStatus.available && cfg.useLatexmk && !fastDraft) {
        const args = buildLatexmkArgs(engine, outDir, cfg.stopOnFirstError, cfg.shellEscape, cfg.extraArgs, mainFile);
        const res = await this.spawnStep(this.resolveBinary('latexmk'), args, mainDir);
        combinedOutput += res.output;
        exitCode = res.code;
        cancelled = res.cancelled;
      } else {
        // Built-in intelligent multi-pass compilation (engine -> bibtex/biber -> engine -> engine)
        const engineBin = this.resolveBinary(engine);
        const engineArgs = buildDirectEngineArgs(
          engine,
          outDir,
          fastDraft,
          cfg.stopOnFirstError,
          cfg.shellEscape,
          cfg.extraArgs,
          mainFile
        );

        // Pass 1
        const pass1 = await this.spawnStep(engineBin, engineArgs, mainDir);
        combinedOutput += pass1.output;
        exitCode = pass1.code;
        cancelled = pass1.cancelled;

        if (!cancelled && !fastDraft && (exitCode === 0 || !cfg.stopOnFirstError)) {
          // Check if bibliography run is needed
          const bibTool = detectBibTool(cfg.bibEngine, mainFile, auxPath, bcfPath);
          if (bibTool) {
            const bibStatus = await this.checkToolAvailable(bibTool);
            if (bibStatus.available) {
              this.outputChannel.appendLine(`[VSLaTeX] Running ${bibTool}...`);
              const bibTarget = path.join(outDir, baseName);
              const bibArgs = bibTool === 'biber' ? ['--output-directory', outDir, baseName] : [bibTarget];
              const bibRes = await this.spawnStep(this.resolveBinary(bibTool), bibArgs, mainDir);
              combinedOutput += '\n' + bibRes.output;
              cancelled = bibRes.cancelled;
            }
          }

          // Pass 2 & Pass 3 if cross-references or citations need resolving
          if (!cancelled) {
            const logText1 = fs.existsSync(logPath) ? fs.readFileSync(logPath, 'utf8') : combinedOutput;
            const needsRerun =
              bibTool !== null ||
              /Rerun to get (?:cross-references|outlines|citations) right|Label\(s\) may have changed|Table widths have changed/i.test(logText1);

            if (needsRerun) {
              this.outputChannel.appendLine(`[VSLaTeX] Running Pass 2 for references/bibliography...`);
              const pass2 = await this.spawnStep(engineBin, engineArgs, mainDir);
              combinedOutput = pass2.output;
              exitCode = pass2.code;
              cancelled = pass2.cancelled;

              if (!cancelled) {
                const logText2 = fs.existsSync(logPath) ? fs.readFileSync(logPath, 'utf8') : combinedOutput;
                if (/Rerun to get|Label\(s\) may have changed/i.test(logText2)) {
                  this.outputChannel.appendLine(`[VSLaTeX] Running Pass 3 to stabilize references...`);
                  const pass3 = await this.spawnStep(engineBin, engineArgs, mainDir);
                  combinedOutput = pass3.output;
                  exitCode = pass3.code;
                  cancelled = pass3.cancelled;
                }
              }
            }
          }

          // If classic `latex` engine was used, convert DVI -> PDF with dvipdfmx
          if (!cancelled && engine === 'latex') {
            const dviPath = path.join(outDir, `${baseName}.dvi`);
            if (fs.existsSync(dviPath)) {
              const dviStatus = await this.checkToolAvailable('dvipdfmx');
              if (dviStatus.available) {
                const dviRes = await this.spawnStep(
                  this.resolveBinary('dvipdfmx'),
                  ['-o', pdfPath, dviPath],
                  mainDir
                );
                combinedOutput += '\n' + dviRes.output;
                if (dviRes.code !== 0) exitCode = dviRes.code;
              }
            }
          }
        }
      }

      // Parse the .log file (richer than stdout) merged with stdout
      const fullLog = fs.existsSync(logPath)
        ? fs.readFileSync(logPath, 'utf8') + '\n' + combinedOutput
        : combinedOutput;
      const parsedLog = parseLatexLog(fullLog, mainDir, mainFile);
      const pdfExists = fs.existsSync(pdfPath);
      const success = !cancelled && exitCode === 0 && pdfExists;

      // Guarantee that a failed build always surfaces an actionable error in the Logs panel
      if (!success && !cancelled && parsedLog.errors.length === 0) {
        const tailLines = combinedOutput
          .replace(/\r\n/g, '\n')
          .split('\n')
          .map((l) => l.trimEnd())
          .filter((l) => l.trim().length > 0)
          .slice(-12);
        const fallbackDetail = tailLines.join('\n') || `Compiler exited with code ${exitCode}.`;
        const fallbackMsg =
          tailLines[tailLines.length - 1] ||
          `Compilation failed (exit code ${exitCode}). See Raw Log for details.`;
        const fallbackIssue = {
          severity: 'error' as const,
          file: path.resolve(mainFile),
          line: 0,
          message: fallbackMsg,
          detail: fallbackDetail,
          category: 'latex' as const,
        };
        parsedLog.issues.unshift(fallbackIssue);
        parsedLog.errors.unshift(fallbackIssue);
      }

      this.outputChannel.appendLine(
        `[VSLaTeX] ${cancelled ? 'Cancelled' : success ? 'Compiled successfully' : 'Compilation finished with errors'} in ${Date.now() - startTime}ms (${parsedLog.errors.length} errors, ${parsedLog.warnings.length} warnings).`
      );

      return {
        success,
        cancelled,
        pdfPath: pdfExists ? pdfPath : null,
        logPath: fs.existsSync(logPath) ? logPath : null,
        mainFile,
        durationMs: Date.now() - startTime,
        engine,
        parsedLog,
      };
    } finally {
      if (this.activeRunId === runId) {
        this.isCompilingFlag = false;
        this.currentProc = null;
        this._onDidChangeState.fire({ compiling: false });
      }
    }
  }

  public cleanAuxFiles(mainFile: string): string[] {
    const { outDir } = this.getOutputPaths(mainFile);
    const baseName = path.basename(mainFile, path.extname(mainFile));
    const removed: string[] = [];

    for (const ext of AUX_EXTENSIONS) {
      const target = path.join(outDir, `${baseName}${ext}`);
      if (fs.existsSync(target)) {
        try {
          fs.unlinkSync(target);
          removed.push(path.basename(target));
        } catch {
          // ignore locked files
        }
      }
    }
    return removed;
  }

  private spawnStep(
    command: string,
    args: string[],
    cwd: string
  ): Promise<{ code: number; output: string; cancelled: boolean }> {
    return new Promise((resolve) => {
      let output = '';
      let cancelled = false;
      const proc = cp.spawn(command, args, { cwd, windowsHide: true });
      this.currentProc = proc;

      proc.stdout.on('data', (chunk: Buffer) => {
        const text = chunk.toString('utf8');
        output += text;
        this.outputChannel.append(text);
      });

      proc.stderr.on('data', (chunk: Buffer) => {
        const text = chunk.toString('utf8');
        output += text;
        this.outputChannel.append(text);
      });

      proc.on('error', (err) => {
        output += `\n! Failed to execute ${command}: ${err.message}\n`;
        resolve({ code: 1, output, cancelled });
      });

      proc.on('close', (code, signal) => {
        if (signal === 'SIGTERM' || signal === 'SIGKILL') {
          cancelled = true;
        }
        resolve({ code: code ?? 1, output, cancelled });
      });
    });
  }
}

export function buildLatexmkArgs(
  engine: CompilerEngine,
  outDir: string,
  stopOnFirstError: boolean,
  shellEscape: boolean,
  extraArgs: string[],
  mainFile: string
): string[] {
  // Use forward slashes for latexmk/Perl compatibility on Windows & cross-platform basename
  const normOutDir = outDir.replace(/\\/g, '/');
  const targetFile = path.posix.basename(mainFile.replace(/\\/g, '/'));
  const args = [
    '-synctex=1',
    '-file-line-error',
    '-interaction=nonstopmode',
    `-outdir=${normOutDir}`,
    `-auxdir=${normOutDir}`,
  ];
  if (stopOnFirstError) args.push('-halt-on-error');
  if (shellEscape) args.push('-shell-escape');

  switch (engine) {
    case 'xelatex':
      args.push('-xelatex');
      break;
    case 'lualatex':
      args.push('-lualatex');
      break;
    case 'latex':
      args.push('-pdfdvi');
      break;
    case 'pdflatex':
    default:
      args.push('-pdf');
      break;
  }

  args.push(...extraArgs, targetFile);
  return args;
}

export function buildDirectEngineArgs(
  engine: CompilerEngine,
  outDir: string,
  fastDraft: boolean,
  stopOnFirstError: boolean,
  shellEscape: boolean,
  extraArgs: string[],
  mainFile: string
): string[] {
  const args = [
    '-synctex=1',
    '-file-line-error',
    '-interaction=nonstopmode',
    `-output-directory=${outDir}`,
  ];
  if (stopOnFirstError) args.push('-halt-on-error');
  if (shellEscape) args.push('-shell-escape');
  if (fastDraft && engine === 'pdflatex') {
    args.push('-draftmode');
  }
  args.push(...extraArgs, mainFile);
  return args;
}

export function detectBibTool(
  configured: 'auto' | 'bibtex' | 'biber',
  mainFile: string,
  auxPath: string,
  bcfPath: string
): 'bibtex' | 'biber' | null {
  if (configured === 'biber') return 'biber';
  if (configured === 'bibtex') return 'bibtex';

  // Auto-detect: if .bcf exists -> biber (biblatex)
  if (fs.existsSync(bcfPath)) return 'biber';

  // Check .aux for \bibdata
  if (fs.existsSync(auxPath)) {
    try {
      const aux = fs.readFileSync(auxPath, 'utf8');
      if (/\\bibdata\{/.test(aux)) return 'bibtex';
    } catch {
      // ignore
    }
  }

  // Fallback check in mainFile
  try {
    const tex = fs.readFileSync(mainFile, 'utf8');
    if (/\\usepackage(?:\[[^\]]*\])?\{biblatex\}/.test(tex)) return 'biber';
    if (/\\bibliography\{/.test(tex)) return 'bibtex';
  } catch {
    // ignore
  }
  return null;
}
