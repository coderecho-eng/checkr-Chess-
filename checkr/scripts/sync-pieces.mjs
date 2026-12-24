import { copyFile, mkdir, readdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sourceDirectory = path.join(root, 'tasarim');
const outputDirectory = path.join(root, 'client', 'public', 'pieces');
const cssFile = path.join(root, 'client', 'src', 'generated-pieces.css');
const pieceNames = { P: 'pawn', N: 'knight', B: 'bishop', R: 'rook', Q: 'queen', K: 'king' };
const colors = { w: 'white', b: 'black' };
const assets = (await readdir(sourceDirectory, { withFileTypes: true }))
  .filter((entry) => entry.isFile() && /^[wb][PNBRQK]\.(webp|png|svg|jpe?g)$/i.test(entry.name))
  .map((entry) => entry.name);
const rules = [];
const matches = new Set();

if (assets.length !== 12) {
  throw new Error(`Expected 12 named chess piece images in ${sourceDirectory}; found ${assets.length}.`);
}

await mkdir(outputDirectory, { recursive: true });
for (const asset of assets.sort((a, b) => a.localeCompare(b))) {
  const match = /^([wb])([PNBRQK])\.(webp|png|svg|jpe?g)$/i.exec(asset);
  if (!match) continue;
  const [, colorCode, pieceCode] = match;
  const identity = `${colorCode.toLowerCase()}${pieceCode.toUpperCase()}`;
  if (matches.has(identity)) throw new Error(`Duplicate piece image for ${identity} in ${sourceDirectory}.`);
  matches.add(identity);
  await copyFile(path.join(sourceDirectory, asset), path.join(outputDirectory, asset));
  const piece = pieceNames[pieceCode.toUpperCase()];
  const color = colors[colorCode.toLowerCase()];
  rules.push(`.cg-wrap piece.${piece}.${color}, .promotion-piece.${color}.${piece} { background-image: url('/pieces/${asset}'); }`);
}

if (matches.size !== 12) throw new Error(`Expected one image for every chess piece; found ${matches.size}.`);
await writeFile(cssFile, `${rules.join('\n')}\n`, 'utf8');
console.log(`Synchronized ${matches.size} custom chess piece images.`);
