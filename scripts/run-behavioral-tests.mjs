import { readdirSync } from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";

const tests = readdirSync("tests", { withFileTypes: true })
  .filter((entry) => entry.isFile() && entry.name.endsWith(".test.mjs"))
  .map((entry) => path.join("tests", entry.name))
  .sort();

if (!tests.length) throw new Error("behavioral gate found no test files");
const result = spawnSync(process.execPath, ["--test", ...tests], { stdio: "inherit" });
if (result.error) throw result.error;
process.exit(result.status ?? 1);
