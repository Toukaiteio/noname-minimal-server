#!/usr/bin/env node
import { execSync } from "child_process";
import { readFileSync, writeFileSync, copyFileSync, existsSync } from "fs";
import { join } from "path";
import minimist from "minimist";
import { fileURLToPath } from "url";

const argv = minimist(process.argv.slice(2));
const target = argv._[0];
const supported = ["win32", "macos", "linux"];

if (!target || !supported.includes(target)) {
  console.error(`Usage: tsx build.ts <${supported.join("|")}>`);
  process.exit(1);
}

const seaConfig = {
  main: join(import.meta.dirname, "dist", "index.js"),
  output: join(import.meta.dirname, "noname-room-server"),
};

const ext = target === "win32" ? ".exe" : "";

const denoMap: Record<string, string> = {
  win32: "x86_64-pc-windows-msvc",
  macos: "aarch64-apple-darwin",
  linux: "x86_64-unknown-linux-gnu",
};

console.log(`[1/3] Building with tsup...`);
execSync("npx tsup", { stdio: "inherit", cwd: import.meta.dirname });

console.log(`[2/3] Compiling for ${target}...`);

const seaJsonPath = join(import.meta.dirname, "sea-config.json");
writeFileSync(seaJsonPath, JSON.stringify(seaConfig, null, 2));

execSync(
  [
    `deno compile`,
    `--target ${denoMap[target]}`,
    `--allow-net`,
    `--allow-env`,
    `--allow-read`,
    `-o ${seaConfig.output}${ext}`,
    seaConfig.main,
  ].join(" "),
  { stdio: "inherit", cwd: import.meta.dirname }
);

console.log(`[3/3] Done: ${seaConfig.output}${ext}`);
