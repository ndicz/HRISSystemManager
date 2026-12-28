// `npm run test:lihat`: sets LIHAT=1 the same way on Windows and elsewhere
import { spawnSync } from "node:child_process";
process.exit(spawnSync("npx playwright test", { shell: true, stdio: "inherit", env: { ...process.env, LIHAT: "1" } }).status ?? 1);
