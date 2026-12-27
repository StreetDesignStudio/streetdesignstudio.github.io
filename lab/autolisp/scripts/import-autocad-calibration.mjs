#!/usr/bin/env node
/**
 * Imports real licensed AutoCAD Calibration Pack results (`out/results.json` + `out/dwg/*.dwg`),
 * REFUSES any row lacking concrete measured values, expected comparisons, loaded source, or
 * invoked command, updates the `autocadStatus` column (NEVER synthetic — requires
 * `source === "REAL_AUTOCAD"` and `acadver`), and turns EVERY difference into a failing
 * regression test in `lab/autolisp/tests/autocad-calibration-diffs.mjs`.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { importDwg, isDwgBinary } from '../engine/dwg-codec.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LAB_ROOT = path.resolve(__dirname, '..');

const PLACEHOLDER_RX = /\b(check ready|reload ready|suite ready|placeholder|stub|mock)\b/i;

export function validateCalibrationRow(row) {
  if (!row || typeof row !== 'object' || !row.file) {
    throw new Error('Calibration row missing required "file" field');
  }
  const rawStatus = String(row.autocadStatus || 'NOT_RUN').toUpperCase();
  if (rawStatus === 'NOT_RUN' || rawStatus === 'NOT RUN') {
    return { status: 'NOT RUN', measuredKeys: 0 };
  }
  if (rawStatus !== 'PASS' && rawStatus !== 'FAIL') {
    throw new Error(`Refusing calibration row ${row.file}: invalid autocadStatus "${row.autocadStatus}"`);
  }
  if (row.sourceLoaded !== true) {
    throw new Error(`Refusing calibration row ${row.file}: sourceLoaded must be true when status is ${rawStatus}`);
  }
  if (!row.commandInvoked || typeof row.commandInvoked !== 'string' || !row.commandInvoked.trim()) {
    throw new Error(`Refusing calibration row ${row.file}: missing commandInvoked`);
  }
  if (PLACEHOLDER_RX.test(String(row.detail || ''))) {
    throw new Error(`Refusing calibration row ${row.file}: placeholder detail "${row.detail}"`);
  }
  const measured = row.measured;
  if (!measured || typeof measured !== 'object' || Array.isArray(measured) || Object.keys(measured).length === 0) {
    throw new Error(`Refusing calibration row ${row.file}: status is ${rawStatus} with no measured values`);
  }
  const hasRealVal = Object.values(measured).some(v => typeof v === 'number' || typeof v === 'boolean' || (typeof v === 'string' && v.length > 0));
  if (!hasRealVal) {
    throw new Error(`Refusing calibration row ${row.file}: measured object contains no concrete values`);
  }
  const expected = row.expected;
  if (!expected || typeof expected !== 'object' || Array.isArray(expected) || Object.keys(expected).length === 0) {
    throw new Error(`Refusing calibration row ${row.file}: missing expected comparison values`);
  }
  if (typeof row.checksTotal !== 'number' || row.checksTotal < 1 || typeof row.checksPassed !== 'number' || row.checksPassed < 0 || row.checksPassed > row.checksTotal) {
    throw new Error(`Refusing calibration row ${row.file}: invalid checksPassed/checksTotal (${row.checksPassed}/${row.checksTotal})`);
  }
  if (rawStatus === 'PASS' && row.checksPassed !== row.checksTotal) {
    throw new Error(`Refusing calibration row ${row.file}: claimed PASS with only ${row.checksPassed}/${row.checksTotal} checks passed`);
  }
  if (rawStatus === 'FAIL' && row.checksPassed === row.checksTotal) {
    throw new Error(`Refusing calibration row ${row.file}: claimed FAIL despite ${row.checksPassed}/${row.checksTotal} checks passed`);
  }
  return { status: rawStatus, measuredKeys: Object.keys(measured).length };
}

export function importAutocadCalibration(outDir, { dryRun = false } = {}) {
  const calJsonPath = path.join(outDir, 'results.json');
  if (!fs.existsSync(calJsonPath)) {
    throw new Error(`Calibration results.json not found at ${calJsonPath}`);
  }
  const cal = JSON.parse(fs.readFileSync(calJsonPath, 'utf8'));
  if (cal.source !== 'REAL_AUTOCAD' || !cal.acadver) {
    throw new Error('Refusing to import calibration file without real AutoCAD provenance (source="REAL_AUTOCAD" and acadver)');
  }
  if (!Array.isArray(cal.results) || cal.results.length === 0) {
    throw new Error('Refusing to import calibration file with empty results array');
  }

  const labResultsPath = path.join(LAB_ROOT, 'results/results.json');
  const labReport = JSON.parse(fs.readFileSync(labResultsPath, 'utf8'));
  const byFile = new Map((labReport.readiness13 || []).map(r => [r.file, r]));

  const diffs = [];
  const imported = [];

  for (const row of cal.results) {
    const validated = validateCalibrationRow(row);
    const emu = byFile.get(row.file);
    if (!emu) continue;
    const acStatus = validated.status;
    if (!dryRun) emu.autocadStatus = acStatus;
    imported.push({
      file: row.file,
      commandInvoked: row.commandInvoked || '',
      emulatorStatus: emu.emulatorStatus,
      autocadStatus: acStatus,
      checksPassed: row.checksPassed ?? 0,
      checksTotal: row.checksTotal ?? 0,
      measuredKeys: validated.measuredKeys
    });

    // Any status mismatch between emulator and real AutoCAD becomes a failing diff!
    if (acStatus !== 'NOT RUN' && acStatus !== emu.emulatorStatus) {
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
          if (typeof row.measured?.expectedEntities === 'number' && acCount !== row.measured.expectedEntities) {
            diffs.push({
              file: row.file,
              kind: 'ENTITY_COUNT_DIFF',
              emulator: row.measured.expectedEntities,
              autocad: acCount,
              detail: `Output DWG ${row.outputDwg} has ${acCount} entities in AutoCAD vs ${row.measured.expectedEntities} expected`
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
