#!/usr/bin/env node
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.resolve(__dirname, '../public/snapshots');

async function main() {
  await fs.mkdir(outDir, { recursive: true });
  const [gdRes, mktRes] = await Promise.all([
    fetch('https://oreandorbit.com/api/game-data?rules=1'),
    fetch('https://oreandorbit.com/api/v1/market'),
  ]);
  if (!gdRes.ok) throw new Error(`game-data HTTP ${gdRes.status}`);
  if (!mktRes.ok) throw new Error(`market HTTP ${mktRes.status}`);

  const [gameData, market] = await Promise.all([gdRes.json(), mktRes.json()]);
  await Promise.all([
    fs.writeFile(path.join(outDir, 'game-data.json'), JSON.stringify(gameData, null, 2)),
    fs.writeFile(path.join(outDir, 'market.json'), JSON.stringify(market, null, 2)),
  ]);
  console.log(
    `Refreshed snapshots (${gameData.materials.length} materials, ${gameData.recipes.length} recipes, tick ${market?.meta?.tick ?? 'n/a'}).`
  );
}

main().catch((err) => {
  console.error('Failed to refresh snapshots:', err);
  process.exit(1);
});
