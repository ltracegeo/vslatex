import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { ProjectIndex } from '../core/projectIndex';

/**
 * Interactive Insert Figure wizard:
 * Pick an existing workspace image OR import a new image into figures/,
 * choose width, caption, label, and insert a clean \begin{figure} block.
 */
export async function runFigureWizard(projectIndex: ProjectIndex): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    vscode.window.showWarningMessage('Open a LaTeX file first to insert a figure.');
    return;
  }

  const baseDir = projectIndex.getMainFile()
    ? path.dirname(projectIndex.getMainFile()!)
    : path.dirname(editor.document.uri.fsPath);

  const existingImages = projectIndex.getImageFiles().map((img) => ({
    label: `$(file-media) ${path.relative(baseDir, img).replace(/\\/g, '/')}`,
    path: img,
  }));

  const pick = await vscode.window.showQuickPick(
    [
      { label: '$(cloud-upload) Browse & Import Image from Computer...', path: '__browse__' },
      ...existingImages,
    ],
    { placeHolder: 'Select an image for your figure' }
  );
  if (!pick) return;

  let imageRelPath = '';

  if (pick.path === '__browse__') {
    const chosen = await vscode.window.showOpenDialog({
      canSelectMany: false,
      filters: { Images: ['png', 'jpg', 'jpeg', 'pdf', 'svg', 'eps'] },
    });
    if (!chosen || chosen.length === 0) return;

    const srcFile = chosen[0].fsPath;
    const figuresDir = path.join(baseDir, 'figures');
    fs.mkdirSync(figuresDir, { recursive: true });
    const destFile = path.join(figuresDir, path.basename(srcFile));
    if (path.resolve(srcFile) !== path.resolve(destFile)) {
      fs.copyFileSync(srcFile, destFile);
    }
    imageRelPath = path.relative(baseDir, destFile).replace(/\\/g, '/');
    await projectIndex.rebuild();
  } else {
    imageRelPath = path.relative(baseDir, pick.path).replace(/\\/g, '/');
  }

  const width = await vscode.window.showQuickPick(
    ['0.8\\textwidth', '0.6\\textwidth', '1.0\\textwidth', '0.5\\textwidth', '0.9\\linewidth'],
    { placeHolder: 'Choose figure width' }
  );
  if (!width) return;

  const caption = (await vscode.window.showInputBox({
    prompt: 'Figure caption',
    value: 'Figure caption',
  })) ?? 'Figure caption';

  const defaultLabel = 'fig:' + path.basename(imageRelPath, path.extname(imageRelPath)).replace(/[^a-zA-Z0-9_-]/g, '_');
  const label = (await vscode.window.showInputBox({
    prompt: 'Figure label',
    value: defaultLabel,
  })) ?? defaultLabel;

  const snippet = [
    '\\begin{figure}[htbp]',
    '  \\centering',
    `  \\includegraphics[width=${width}]{${imageRelPath}}`,
    `  \\caption{${caption}}`,
    `  \\label{${label}}`,
    '\\end{figure}',
    '',
  ].join('\n');

  await editor.edit((eb) => {
    eb.replace(editor.selection, snippet);
  });
}
