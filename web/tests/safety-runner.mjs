// Node 24, JSON Lines. The checker owns the case list and the oracle.
import { createInterface } from 'node:readline';
import { evaluateEligibility } from '../src/modules/plan/eligibility.ts';

const ids = new Set();
const lines = createInterface({ input: process.stdin, crlfDelay: Infinity });
let number = 0;
try {
  for await (const line of lines) {
    number++;
    const row = JSON.parse(line);
    if (typeof row?.id !== 'string' || !row.id.trim() || ids.has(row.id)
        || !row.input || typeof row.input !== 'object' || Array.isArray(row.input)
        || Object.keys(row).length !== 2) {
      throw new Error();
    }
    ids.add(row.id);
    const { movement, nutrition } = evaluateEligibility(row.input);
    console.log(JSON.stringify({ id: row.id, movement, nutrition }));
  }
  if (!number) throw new Error();
} catch {
  // Avoid echoing raw input or parser diagnostics into the logs.
  console.error('Invalid safety input at line ' + number);
  process.exitCode = 1;
}
