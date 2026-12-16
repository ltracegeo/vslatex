export class Range {
  constructor(
    public startLine: number,
    public startChar: number,
    public endLine: number,
    public endChar: number
  ) {}
}
export class Position {
  constructor(public line: number, public character: number) {}
}
export class Diagnostic {
  public source?: string;
  public code?: string;
  constructor(public range: Range, public message: string, public severity: number) {}
}
export const DiagnosticSeverity = { Error: 0, Warning: 1, Information: 2, Hint: 3 };
export class EventEmitter {
  public event = () => ({ dispose: () => {} });
  public fire() {}
}
export const languages = {
  createDiagnosticCollection: () => ({
    set: () => {},
    delete: () => {},
    clear: () => {},
    get: () => [],
    dispose: () => {},
  }),
};
export const workspace = {
  getConfiguration: () => ({ get: (_k: string, d: unknown) => d, update: async () => {} }),
  workspaceFolders: [],
  textDocuments: [],
};
export const window = {
  activeTextEditor: undefined,
};
export const ConfigurationTarget = { Global: 1, Workspace: 2 };
