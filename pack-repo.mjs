import fs from 'node:fs';
import path from 'node:path';

const OUTPUT_FILE = 'full-codebase.txt';

// Folders to skip completely
const IGNORE_DIRS = new Set([
  '.git',
  '.github',
  'node_modules',
  'dist',
  'build',
  '.next',
  '.vite',
  'assets', // media/icons inside src/assets
]);

// Specific files to skip (secrets, lockfiles, generated output)
const IGNORE_FILES = new Set([
  'package-lock.json',
  'yarn.lock',
  'pnpm-lock.yaml',
  '.env',
  '.env.local',
  '.DS_Store',
  OUTPUT_FILE,
  'pack-repo.mjs',
]);

// Only include actual source & config text extensions
const ALLOWED_EXTS = new Set([
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.css',
  '.html',
  '.json',
  '.md',
]);

function walk(dir, fileList = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);

    if (entry.isDirectory()) {
      if (!IGNORE_DIRS.has(entry.name)) {
        walk(fullPath, fileList);
      }
    } else if (entry.isFile()) {
      if (IGNORE_FILES.has(entry.name)) continue;
      if (entry.name.startsWith('.env')) continue; // extra safety for secrets

      const ext = path.extname(entry.name).toLowerCase();
      if (ALLOWED_EXTS.has(ext)) {
        fileList.push(fullPath);
      }
    }
  }
  return fileList;
}

const files = walk('.').sort((a, b) => a.localeCompare(b));
const chunks = [];
let totalLines = 0;

for (const filePath of files) {
  const normalizedPath = filePath.split(path.sep).join('/');
  const content = fs.readFileSync(filePath, 'utf8');
  totalLines += content.split('\n').length;

  chunks.push(`-- ${normalizedPath}\n${content.trimEnd()}`);
}

fs.writeFileSync(OUTPUT_FILE, chunks.join('\n\n\n') + '\n', 'utf8');
console.log(`Packed ${files.length} files (${totalLines.toLocaleString()} lines) into ${OUTPUT_FILE}`);
