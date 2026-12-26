// En Windows, la terminal de VS Code abre la ruta con la unidad en minúscula (c:\) y Vitest acaba
// cargándose dos veces ("Vitest failed to find the runner"). Se lanza desde la ruta normalizada.
import { spawnSync } from 'node:child_process';

const cwd = process.cwd().replace(/^[a-z]:/, (drive) => drive.toUpperCase());
const { status } = spawnSync(
  process.execPath,
  ['node_modules/vitest/vitest.mjs', 'run', ...process.argv.slice(2)],
  { cwd, stdio: 'inherit' }
);
process.exit(status ?? 1);
