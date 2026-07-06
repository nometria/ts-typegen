import { test } from "node:test";
import assert from "node:assert/strict";
import {
  generate,
  generateFromSchema,
  inferSchema,
  looksLikeSchema,
  zodFor,
  pascal,
  propKey,
} from "./index.js";

const SAMPLE_SCHEMA = {
  type: "object",
  properties: {
    id: { type: "string", description: "Unique row id" },
    email: { type: "string" },
    role: { enum: ["admin", "member", "viewer"] },
    profile: {
      type: "object",
      properties: {
        name: { type: "string", description: "Display name" },
        avatar: { type: "string" },
      },
      required: ["name"],
    },
    tags: { type: "array", items: { type: "string" } },
  },
  required: ["id", "email"],
};

test("generates TS interfaces with lifted nested objects", () => {
  const { ts, interfaceCount } = generateFromSchema(SAMPLE_SCHEMA, {
    name: "Root",
    lift: true,
  });
  // Root interface + one lifted nested interface (profile).
  assert.equal(interfaceCount, 2);
  assert.match(ts, /export interface Root \{/);
  assert.match(ts, /export interface RootProfile \{/);
  // Nested interface emitted before the root that references it.
  assert.ok(ts.indexOf("interface RootProfile") < ts.indexOf("interface Root {"));
});

test("optionality honours required[]", () => {
  const { ts } = generateFromSchema(SAMPLE_SCHEMA, { name: "Root" });
  assert.match(ts, /\bid: string;/); // required, no ?
  assert.match(ts, /\bemail: string;/); // required, no ?
  assert.match(ts, /\brole\?: /); // not required
  assert.match(ts, /\bprofile\?: RootProfile;/); // not required, references lifted iface
  assert.match(ts, /\btags\?: string\[\];/);
});

test("enum becomes a literal union", () => {
  const { ts } = generateFromSchema(SAMPLE_SCHEMA, { name: "Root" });
  assert.match(ts, /role\?: "admin" \| "member" \| "viewer";/);
});

test("description becomes JSDoc", () => {
  const { ts } = generateFromSchema(SAMPLE_SCHEMA, { name: "Root" });
  assert.match(ts, /\/\*\* Unique row id \*\//);
  assert.match(ts, /\/\*\* Display name \*\//);
});

test("lift:false inlines nested objects", () => {
  const { ts, interfaceCount } = generateFromSchema(SAMPLE_SCHEMA, {
    name: "Root",
    lift: false,
  });
  assert.equal(interfaceCount, 1);
  assert.doesNotMatch(ts, /interface RootProfile/);
  // Inlined object literal for profile.
  assert.match(ts, /profile\?: \{/);
});

test("emitZod produces a matching Zod module", () => {
  const { zod } = generateFromSchema(SAMPLE_SCHEMA, { name: "Root", emitZod: true });
  assert.ok(zod);
  assert.match(zod, /import \{ z \} from "zod";/);
  assert.match(zod, /export const RootSchema = z\.object\(\{/);
  assert.match(zod, /id: z\.string\(\),/);
  assert.match(zod, /role: z\.enum\(\["admin", "member", "viewer"\]\)\.optional\(\),/);
  assert.match(zod, /tags: z\.array\(z\.string\(\)\)\.optional\(\),/);
  assert.match(zod, /export type Root = z\.infer<typeof RootSchema>;/);
});

test("no zod emitted by default", () => {
  const { zod } = generateFromSchema(SAMPLE_SCHEMA, { name: "Root" });
  assert.equal(zod, null);
});

test("inferSchema treats null fields as optional", () => {
  const schema = inferSchema({ a: "x", b: 3, c: null, d: true });
  assert.deepEqual(new Set(schema.required), new Set(["a", "b", "d"]));
  assert.equal(schema.properties.b.type, "integer");
  assert.deepEqual(schema.properties.c.type, ["null"]);
});

test("generate auto-detects a raw JSON sample", () => {
  const { ts, fromSample } = generate({ name: "Ada", age: 36 }, { name: "Person" });
  assert.equal(fromSample, true);
  assert.match(ts, /name: string;/);
  assert.match(ts, /age: number;/);
});

test("generate auto-detects a JSON Schema", () => {
  const { fromSample } = generate(SAMPLE_SCHEMA, { name: "Root" });
  assert.equal(fromSample, false);
});

test("non-object root becomes a type alias", () => {
  const { ts } = generateFromSchema({ type: "array", items: { type: "string" } }, {
    name: "List",
  });
  assert.match(ts, /export type List = string\[\];/);
});

test("helpers: pascal / propKey / looksLikeSchema", () => {
  assert.equal(pascal("user profile"), "UserProfile");
  assert.equal(pascal("123 abc"), "T123Abc"); // leading-digit guard prefixes T
  assert.equal(propKey("valid_key"), "valid_key");
  assert.equal(propKey("has-dash"), '"has-dash"');
  assert.equal(looksLikeSchema({ type: "object" }), true);
  assert.equal(looksLikeSchema({ foo: 1 }), false);
});

test("zodFor handles nullable and mixed enums", () => {
  assert.equal(zodFor({ type: ["string", "null"] }), "z.string()");
  const expr = zodFor({
    type: "object",
    properties: { x: { type: ["number", "null"] } },
  });
  assert.match(expr, /x: z\.number\(\)\.nullable\(\)\.optional\(\)/);
  assert.equal(zodFor({ enum: [1, 2, 3] }), "z.union([z.literal(1), z.literal(2), z.literal(3)])");
});
