#!/usr/bin/env node
// ts-typegen CLI — generate TypeScript types (and optional Zod) from a JSON
// Schema or JSON sample.
//
// Usage:
//   ts-typegen schema.json [--zod] [--name Root]
//   cat schema.json | ts-typegen [--zod] [--name Root]
//   ts-typegen --help

import { readFileSync } from "node:fs";
import { generate } from "./index.js";

function readStdin() {
  try {
    return readFileSync(0, "utf8");
  } catch {
    return "";
  }
}

function usage() {
  return `ts-typegen — generate TypeScript types (and optional Zod) from a JSON Schema or JSON sample.

Usage:
  ts-typegen <schema.json> [--zod] [--name Root]
  ts-typegen [--zod] [--name Root] < schema.json

Options:
  --zod            Also emit a matching Zod schema module.
  --name <Name>    Root type/interface name (default: Root).
  --no-lift        Inline nested objects instead of lifting to named interfaces.
  -h, --help       Show this help.

Reads from a file argument, or from stdin when no file is given.`;
}

function main(argv) {
  const args = argv.slice(2);
  let file = null;
  let emitZod = false;
  let lift = true;
  let name = "Root";

  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "-h" || a === "--help") {
      process.stdout.write(usage() + "\n");
      return 0;
    } else if (a === "--zod") {
      emitZod = true;
    } else if (a === "--no-lift") {
      lift = false;
    } else if (a === "--name") {
      name = args[++i];
      if (name === undefined) {
        process.stderr.write("error: --name requires a value\n");
        return 2;
      }
    } else if (a.startsWith("--name=")) {
      name = a.slice("--name=".length);
    } else if (a.startsWith("-")) {
      process.stderr.write(`error: unknown option: ${a}\n`);
      return 2;
    } else {
      file = a;
    }
  }

  const raw = (file ? readFileSync(file, "utf8") : readStdin()).trim();
  if (!raw) {
    process.stderr.write(usage() + "\n");
    return 2;
  }

  let value;
  try {
    value = JSON.parse(raw);
  } catch (e) {
    process.stderr.write(`error: invalid JSON: ${e instanceof Error ? e.message : String(e)}\n`);
    return 1;
  }

  let result;
  try {
    result = generate(value, { name, lift, emitZod });
  } catch (e) {
    process.stderr.write(`error: ${e instanceof Error ? e.message : String(e)}\n`);
    return 1;
  }

  const out = result.zod ? `${result.ts}\n\n${result.zod}` : result.ts;
  process.stdout.write(out + "\n");
  return 0;
}

process.exit(main(process.argv));
