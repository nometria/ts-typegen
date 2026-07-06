# ts-typegen

Generate TypeScript types (and optional Zod schemas) from a JSON Schema or a raw JSON sample.

Pure ESM, **zero dependencies**, runs anywhere Node 18+ runs. Everything happens locally — nothing is uploaded. A lightweight alternative to quicktype when all you need is JSON Schema / JSON sample → TypeScript.

## Features

- **JSON Schema or JSON sample** — pass a schema and it's used directly; pass plain JSON and a schema is inferred.
- **Correct optionality** — honours `required[]`; inferred samples treat `null` fields as optional.
- **Enum unions** — `enum` becomes a TypeScript literal union.
- **Nested objects** — lifted into their own named interfaces by default, or inlined with `lift: false`.
- **JSDoc** — schema `description` becomes a `/** ... */` doc comment.
- **Optional Zod** — emit a matching `z.object(...)` schema module with `emitZod: true`.

## Install

```sh
npm install ts-typegen
```

Or run the CLI without installing:

```sh
npx ts-typegen schema.json --zod
```

## CLI usage

```sh
ts-typegen <schema.json> [--zod] [--name Root]
cat schema.json | ts-typegen [--zod] [--name Root]
```

Options:

| Flag | Description |
|------|-------------|
| `--zod` | Also emit a matching Zod schema module. |
| `--name <Name>` | Root type/interface name (default: `Root`). |
| `--no-lift` | Inline nested objects instead of lifting to named interfaces. |
| `-h`, `--help` | Show help. |

Reads from the file argument, or from **stdin** when no file is given.

## Library usage

```js
import { generate, generateFromSchema, inferSchema, zodFor } from "ts-typegen";

// From a JSON Schema or a raw JSON sample (auto-detected):
const { ts, zod, fromSample } = generate(input, { name: "User", emitZod: true });

// From a JSON Schema specifically:
const { ts } = generateFromSchema(schema, { name: "User", lift: true });
```

### Options

- `name` — root type/interface name (PascalCased). Default `"Root"`.
- `lift` — lift nested objects into named interfaces (default `true`); set `false` to inline.
- `emitZod` — also produce a Zod schema module (default `false`).

Returns `{ ts, zod, interfaceCount }` (and `fromSample` from `generate`).

## Sample

Input:

```json
{
  "type": "object",
  "properties": {
    "id":    { "type": "string", "description": "Unique row id" },
    "role":  { "enum": ["admin", "member", "viewer"] },
    "profile": {
      "type": "object",
      "properties": { "name": { "type": "string", "description": "Display name" } },
      "required": ["name"]
    },
    "tags": { "type": "array", "items": { "type": "string" } }
  },
  "required": ["id"]
}
```

Output (`--name User`):

```ts
export interface UserProfile {
  /** Display name */
  name: string;
}

export interface User {
  /** Unique row id */
  id: string;
  role?: "admin" | "member" | "viewer";
  profile?: UserProfile;
  tags?: string[];
}
```

With `--zod`, a matching module is appended:

```ts
import { z } from "zod";

export const UserSchema = z.object({
  id: z.string(),
  role: z.enum(["admin", "member", "viewer"]).optional(),
  profile: z.object({
    name: z.string(),
  }).optional(),
  tags: z.array(z.string()).optional(),
});

export type User = z.infer<typeof UserSchema>;
```

## Toolkit

`ts-typegen` is part of a small toolkit of focused, dependency-free developer utilities extracted from [nometria](https://github.com/nometria). Each does one thing well and ships as pure ESM.

## License

MIT
