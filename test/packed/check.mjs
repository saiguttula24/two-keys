// Installs the packed package into an empty project, compiles against its types in strict mode, and runs it.
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '../..');
const project = mkdtempSync(join(tmpdir(), 'two-keys-packed-'));
const inProject = (command, ...args) => execFileSync(command, args, { cwd: project, stdio: ['ignore', 'inherit', 'inherit'] });

try {
  const [{ filename }] = JSON.parse(execFileSync('npm', ['pack', '--json', '--pack-destination', project], { cwd: root, encoding: 'utf8' }));
  writeFileSync(join(project, 'package.json'), '{ "private": true, "type": "module" }');
  inProject('npm', 'install', '--no-audit', '--no-fund', `./${filename}`, 'typescript@5.9', '@types/node@22');
  for (const [name, types] of [['browser', []], ['node', ['node']]]) {
    copyFileSync(join(import.meta.dirname, `${name}.ts`), join(project, `${name}.ts`));
    for (const [module, moduleResolution] of [['nodenext', 'nodenext'], ['esnext', 'bundler']]) {
      const compilerOptions = { strict: true, exactOptionalPropertyTypes: true, skipLibCheck: false, target: 'es2022', lib: ['es2022', 'dom'], types, module, moduleResolution };
      writeFileSync(join(project, 'tsconfig.json'), JSON.stringify({ compilerOptions, files: [`${name}.ts`] }));
      inProject('npx', 'tsc');
    }
    inProject('node', `${name}.js`);
  }
  console.log(`${filename} works in an empty project.`);
} finally {
  rmSync(project, { recursive: true });
}
