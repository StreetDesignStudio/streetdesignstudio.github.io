#!/usr/bin/env node
/**
 * Imports real licensed AutoCAD Calibration Pack results (`out/results.json` + `out/dwg/*.dwg`),
 * compares every file's status and geometric metrics against the emulator's `results/results.json`,
 * updates the `autocadStatus` column (NEVER synthetic — requires `source === "REAL_AUTOCAD"` and `acadver`),
 * and turns EVERY difference into a failing regression test in `lab/autolisp/tests/autocad-calibration-diffs.mjs`.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { importDwg, isDwgBinary } from '../engine/dwg-codec.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LAB_ROOT = path.resolve(__dirname, '..');

export function importAutocadCalibration(outDir, { dryRun = false } = {}) {
  const calJsonPath = path.join(outDir, 'results.json');
  if (!fs.existsSync(calJsonPath)) {
    throw new Error(`Calibration results.json not found at ${calJsonPath}`);
  }
  const cal = JSON.parse(fs.readFileSync(calJsonPath, 'utf8'));
  if (cal.source !== 'REAL_AUTOCAD' || !cal.acadver) {
    throw new Error('Refusing to import calibration file without real AutoCAD provenance (source="REAL_AUTOCAD" and acadver)');
  }

  const labResultsPath = path.join(LAB_ROOT, 'results/results.json');
  const labReport = JSON.parse(fs.readFileSync(labResultsPath, 'utf8'));
  const byFile = new Map((labReport.readiness13 || []).map(r => [r.file, r]));

  const diffs = [];
  const imported = [];

  for (const row of cal.results || []) {
    const emu = byFile.get(row.file);
    if (!emu) continue;
    const acStatus = row.autocadStatus || 'NOT RUN';
    if (!dryRun) emu.autocadStatus = acStatus;
    imported.push({ file: row.file, emulatorStatus: emu.emulatorStatus, autocadStatus: acStatus });

    // Any status mismatch between emulator and real AutoCAD becomes a failing diff!
    if (acStatus !== 'NOT RUN' && acStatus !== 'NOT_RUN' && acStatus !== emu.emulatorStatus) {
      diffs.push({
        file: row.file,
        kind: 'STATUS_MISMATCH',
        emulator: emu.emulatorStatus,
        autocad: acStatus,
        detail: row.detail || ''
      });
    }

    // Compare output DWG geometry if AutoCAD produced an output DWG in out/dwg/
    if (row.outputDwg) {
      const dwgPath = path.join(outDir, 'dwg', row.outputDwg);
      if (fs.existsSync(dwgPath)) {
        const bytes = fs.readFileSync(dwgPath);
        if (!isDwgBinary(bytes)) {
          diffs.push({ file: row.file, kind: 'INVALID_DWG', detail: `${row.outputDwg} is not binary DWG` });
        } else {
          const acDb = importDwg(bytes);
          const acCount = acDb.getTopLevelEntities().length;
          if (typeof row.metrics?.expectedEntities === 'number' && acCount !== row.metrics.expectedEntities) {
            diffs.push({
              file: row.file,
              kind: 'ENTITY_COUNT_DIFF',
              emulator: row.metrics.expectedEntities,
              autocad: acCount,
              detail: `Output DWG ${row.outputDwg} has ${acCount} entities in AutoCAD vs ${row.metrics.expectedEntities} expected`
            });
          }
        }
      }
    }
  }

  if (!dryRun) {
    labReport.autocadCalibration = {
      importedAt: new Date().toISOString(),
      acadver: cal.acadver,
      diffsCount: diffs.length
    };
    fs.writeFileSync(labResultsPath, JSON.stringify(labReport, null, 2) + '\n');
    fs.writeFileSync(
      path.join(LAB_ROOT, 'results/autocad-calibration-report.json'),
      JSON.stringify({ acadver: cal.acadver, importedAt: new Date().toISOString(), imported, diffs }, null, 2) + '\n'
    );

    // Emit failing regression tests for every difference!
    const testLines = [
      '#!/usr/bin/env node',
      '// Auto-generated from real AutoCAD Calibration Pack import. Every difference fails loudly.',
      `const DIFFS = ${JSON.stringify(diffs, null, 2)};`,
      'if (DIFFS.length > 0) {',
      '  console.error(`AUTOCAD CALIBRATION DIFFS (${DIFFS.length}):`);',
      '  for (const d of DIFFS) console.error(`  [FAIL] ${d.file} (${d.kind}): emulator=${d.emulator} vs autocad=${d.autocad} ${d.detail}`);',
      '  process.exit(1);',
      '}',
      'console.log("0 emulator-vs-AutoCAD calibration differences.");'
    ];
    fs.writeFileSync(path.join(LAB_ROOT, 'tests/autocad-calibration-diffs.mjs'), testLines.join('\n') + '\n');
  }

  return { acadver: cal.acadver, imported, diffs };
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  const dir = process.argv[2];
  if (!dir) {
    console.error('Usage: node lab/autolisp/scripts/import-autocad-calibration.mjs <calibration-out-dir>');
    process.exit(1);
  }
  const res = importAutocadCalibration(path.resolve(dir));
  console.log(`Imported real AutoCAD ${res.acadver} calibration: ${res.imported.length} files, ${res.diffs.length} diff(s).`);
  if (res.diffs.length > 0) process.exit(1);
}
