import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const require = createRequire(import.meta.url);
const appRoot = path.resolve(import.meta.dirname, '..');
const faceApiPkgPath = require.resolve('@vladmandic/face-api/package.json');
const sourceDir = path.join(path.dirname(faceApiPkgPath), 'model');
const targetDir = path.join(appRoot, 'public', 'models');

const prefixes = [
  'tiny_face_detector_model',
  'face_landmark_68_model',
  'face_recognition_model',
];

if (!fs.existsSync(sourceDir)) {
  console.error(`[copy-models] Source model directory not found: ${sourceDir}`);
  process.exit(1);
}

fs.mkdirSync(targetDir, { recursive: true });

const allFiles = fs.readdirSync(sourceDir);
const matchedFiles = allFiles.filter((file) =>
  prefixes.some((prefix) => file.startsWith(prefix)),
);

if (matchedFiles.length === 0) {
  console.error('[copy-models] No matching face-api model files found.');
  process.exit(1);
}

for (const file of matchedFiles) {
  fs.copyFileSync(path.join(sourceDir, file), path.join(targetDir, file));
}

console.log(`[copy-models] Copied ${matchedFiles.length} model files to public/models/:`);
for (const file of matchedFiles) {
  console.log(`  - ${file}`);
}
