// ts-typegen — generate TypeScript interfaces/types (and optional Zod schemas)
// from a JSON Schema or a raw JSON sample.
//
// Pure ESM, zero dependencies. Everything runs locally; nothing is uploaded.
//
// The JSON-Schema → type mapping mirrors a Postgres schema generator:
//   • string → string, integer/number → number, boolean → boolean,
//     array/object → nested/[]  (analog of pg_type_from_json_schema).
//   • object property iteration honours `required[]` for optionality,
//     emits enum literal unions, and turns `description` into JSDoc.
//   • Nested objects can be "lifted" into their own named interfaces, or
//     inlined, depending on the `lift` option.

/**
 * @typedef {Object} JsonSchema
 * @property {string|string[]} [type]
 * @property {Record<string, JsonSchema>} [properties]
 * @property {string[]} [required]
 * @property {unknown[]} [enum]
 * @property {JsonSchema} [items]
 * @property {string} [description]
 * @property {string} [format]
 * @property {string} [title]
 */

// ── identifier / literal helpers ─────────────────────────────────────────────

/** PascalCase a raw key/name (safe for use as a TS type name). */
export function pascal(name) {
  const cleaned = String(name).replace(/[^a-zA-Z0-9]+/g, " ").trim();
  if (!cleaned) return "Value";
  const parts = cleaned.split(/\s+/).map((p) => p.charAt(0).toUpperCase() + p.slice(1));
  const out = parts.join("");
  return /^[0-9]/.test(out) ? `T${out}` : out;
}

/** A property key is emitted bare if it is a safe TS identifier, else quoted. */
export function propKey(key) {
  return /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(key) ? key : JSON.stringify(key);
}

function normType(t) {
  if (Array.isArray(t)) return t.find((x) => x !== "null");
  return t;
}

function isNullable(t) {
  return Array.isArray(t) && t.includes("null");
}

function literal(v) {
  if (typeof v === "string") return JSON.stringify(v);
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  if (v === null) return "null";
  return JSON.stringify(v);
}

function uniqueName(base, seen) {
  let name = base;
  let i = 2;
  while (seen.has(name)) name = `${base}${i++}`;
  seen.add(name);
  return name;
}

// ── JSON Schema → TS type ────────────────────────────────────────────────────
// `collector` receives lifted named interfaces (lift path). When lift is false,
// nested objects are inlined instead.
function tsTypeFromJsonSchema(schema, hintName, ctx) {
  if (!schema || typeof schema !== "object") return "unknown";

  // enum → literal union
  if (Array.isArray(schema.enum) && schema.enum.length) {
    const union = schema.enum.map(literal).join(" | ");
    return union || "unknown";
  }

  const t = normType(schema.type);

  if (t === "string") return "string";
  if (t === "integer" || t === "number") return "number";
  if (t === "boolean") return "boolean";
  if (t === "null") return "null";

  if (t === "array" || schema.items) {
    const el = schema.items
      ? tsTypeFromJsonSchema(schema.items, `${hintName}Item`, { ...ctx, depth: ctx.depth + 1 })
      : "unknown";
    return el.includes("|") && !el.startsWith("(") ? `(${el})[]` : `${el}[]`;
  }

  if (t === "object" || schema.properties) {
    if (!schema.properties || !Object.keys(schema.properties).length) {
      return "Record<string, unknown>";
    }
    if (ctx.lift) {
      // Lift into a named interface and reference it.
      const typeName = uniqueName(pascal(schema.title || hintName), ctx.seen);
      const body = walkObject(schema, typeName, ctx);
      ctx.collector.push({ name: typeName, body });
      return typeName;
    }
    // Inline the object.
    return inlineObject(schema, hintName, ctx);
  }

  return "unknown";
}

// Render an object's fields (shared by interface bodies and inline objects).
function renderFields(schema, ownerName, ctx, indent, jsdoc) {
  const props = schema.properties || {};
  const required = new Set(schema.required || []);
  const lines = [];
  for (const [key, prop] of Object.entries(props)) {
    const optional = !required.has(key);
    const nullable = isNullable(prop.type);
    let type = tsTypeFromJsonSchema(prop, `${ownerName}${pascal(key)}`, {
      ...ctx,
      depth: ctx.depth + 1,
    });
    if (nullable && !type.split("|").map((s) => s.trim()).includes("null")) {
      type = `${type} | null`;
    }
    if (jsdoc && prop.description) {
      const desc = String(prop.description).replace(/\*\//g, "*\\/");
      lines.push(`${indent}/** ${desc} */`);
    }
    lines.push(`${indent}${propKey(key)}${optional ? "?" : ""}: ${type};`);
  }
  return lines;
}

function walkObject(schema, name, ctx) {
  const lines = renderFields(schema, name, ctx, "  ", true);
  return `export interface ${name} {\n${lines.join("\n")}\n}`;
}

function inlineObject(schema, hintName, ctx) {
  const indent = "  ".repeat(ctx.depth + 1);
  const close = "  ".repeat(ctx.depth);
  const lines = renderFields(schema, hintName, ctx, indent, false);
  return `{\n${lines.join("\n")}\n${close}}`;
}

// ── raw JSON sample → JSON Schema (infers shape, marks null → optional) ───────
/**
 * Infer a JSON Schema from a plain JSON value.
 * @param {unknown} value
 * @returns {JsonSchema}
 */
export function inferSchema(value) {
  if (value === null) return { type: ["null"] };
  if (Array.isArray(value)) {
    const first = value.find((v) => v !== undefined);
    return { type: "array", items: first === undefined ? {} : inferSchema(first) };
  }
  const t = typeof value;
  if (t === "string") return { type: "string" };
  if (t === "boolean") return { type: "boolean" };
  if (t === "number") return { type: Number.isInteger(value) ? "integer" : "number" };
  if (t === "object") {
    const obj = value;
    const properties = {};
    const required = [];
    for (const [k, v] of Object.entries(obj)) {
      properties[k] = inferSchema(v);
      // A field present and non-null is required; null → optional.
      if (v !== null) required.push(k);
    }
    return { type: "object", properties, required };
  }
  return {};
}

/** A value "looks like" a JSON Schema if it has the shape keywords. */
export function looksLikeSchema(v) {
  if (!v || typeof v !== "object" || Array.isArray(v)) return false;
  const o = v;
  return "type" in o || "properties" in o || "enum" in o || "$schema" in o || "items" in o;
}

// ── Zod emitter — matches z.object / .optional() / z.enum / nesting ───────────
/**
 * Emit a Zod expression for a schema (without imports/exports).
 * @param {JsonSchema} schema
 * @param {{ depth: number }} [ctx]
 * @returns {string}
 */
export function zodFor(schema, ctx = { depth: 0 }) {
  if (!schema || typeof schema !== "object") return "z.unknown()";
  if (Array.isArray(schema.enum) && schema.enum.length) {
    const allStrings = schema.enum.every((e) => typeof e === "string");
    if (allStrings) {
      return `z.enum([${schema.enum.map((e) => JSON.stringify(e)).join(", ")}])`;
    }
    return `z.union([${schema.enum.map((e) => `z.literal(${literal(e)})`).join(", ")}])`;
  }
  const t = normType(schema.type);
  if (t === "string") return "z.string()";
  if (t === "integer") return "z.number().int()";
  if (t === "number") return "z.number()";
  if (t === "boolean") return "z.boolean()";
  if (t === "null") return "z.null()";
  if (t === "array" || schema.items) {
    return `z.array(${schema.items ? zodFor(schema.items, { depth: ctx.depth + 1 }) : "z.unknown()"})`;
  }
  if (t === "object" || schema.properties) {
    const props = schema.properties || {};
    if (!Object.keys(props).length) return "z.record(z.string(), z.unknown())";
    const required = new Set(schema.required || []);
    const indent = "  ".repeat(ctx.depth + 1);
    const close = "  ".repeat(ctx.depth);
    const fields = Object.entries(props).map(([key, prop]) => {
      let expr = zodFor(prop, { depth: ctx.depth + 1 });
      if (isNullable(prop.type)) expr += ".nullable()";
      if (!required.has(key)) expr += ".optional()";
      return `${indent}${propKey(key)}: ${expr},`;
    });
    return `z.object({\n${fields.join("\n")}\n${close}})`;
  }
  return "z.unknown()";
}

/**
 * @typedef {Object} GenerateOptions
 * @property {string} [name="Root"]  Root type/interface name (PascalCased).
 * @property {boolean} [lift=true]   Lift nested objects into their own named
 *                                   interfaces; when false they are inlined.
 * @property {boolean} [emitZod=false] Also produce a matching Zod schema module.
 */

/**
 * @typedef {Object} GenerateResult
 * @property {string} ts              The generated TypeScript source.
 * @property {string|null} zod        The generated Zod module, or null.
 * @property {number} interfaceCount  Number of named interfaces/types emitted.
 */

/**
 * Generate TypeScript (and optionally Zod) from a JSON Schema.
 * @param {JsonSchema} schema
 * @param {GenerateOptions} [options]
 * @returns {GenerateResult}
 */
export function generateFromSchema(schema, options = {}) {
  const rootName = pascal(options.name || "Root");
  const lift = options.lift !== false;
  const emitZod = Boolean(options.emitZod);

  const collector = [];
  const seen = new Set([rootName]);
  const ctx = { lift, collector, seen, depth: 0 };

  let ts;
  const rootType = normType(schema.type);
  if (rootType === "object" || schema.properties) {
    const root = walkObject(schema, rootName, ctx);
    // Nested named interfaces first, root last (readable top-down: deps then root).
    const parts = [...collector.map((c) => c.body), root];
    ts = parts.join("\n\n");
  } else {
    // Non-object root (array / primitive / enum) → a type alias.
    const type = tsTypeFromJsonSchema(schema, rootName, ctx);
    const parts = [...collector.map((c) => c.body), `export type ${rootName} = ${type};`];
    ts = parts.join("\n\n");
  }

  let zod = null;
  if (emitZod) {
    zod = `import { z } from "zod";\n\nexport const ${rootName}Schema = ${zodFor(schema, { depth: 0 })};\n\nexport type ${rootName} = z.infer<typeof ${rootName}Schema>;`;
  }

  return { ts, zod, interfaceCount: collector.length + 1 };
}

/**
 * Generate TypeScript (and optionally Zod) from either a JSON Schema or a raw
 * JSON sample. If `input` looks like a JSON Schema it is used directly;
 * otherwise a schema is inferred from the sample value.
 * @param {unknown} input  A JSON Schema object or a plain JSON sample value.
 * @param {GenerateOptions} [options]
 * @returns {GenerateResult & { fromSample: boolean }}
 */
export function generate(input, options = {}) {
  const isSchema = looksLikeSchema(input);
  const schema = isSchema ? input : inferSchema(input);
  const result = generateFromSchema(schema, options);
  return { ...result, fromSample: !isSchema };
}

export default generate;
