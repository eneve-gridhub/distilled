#!/usr/bin/env node
/**
 * Fetches the Bitrise REST API Swagger 2.0 description to ../specs/.
 *
 * Bitrise publishes ONE Swagger 2.0 document — the same file its API
 * reference (https://api-docs.bitrise.io) renders. There is no git repo and no
 * versioned URL, so the mirror simply snapshots it.
 *
 * Usage:
 *   node fetch-specs.ts
 *
 * The spec is saved to:
 *   ../specs/swagger.json
 */

const SWAGGER_SPEC_URL = "https://api-docs.bitrise.io/docs/swagger.json";
const SPECS_DIR = "../specs";
const OUTPUT_PATH = `${SPECS_DIR}/swagger.json`;

import { existsSync, mkdirSync } from "fs";
import { writeFile } from "fs/promises";

// Ensure the specs directory exists
if (!existsSync(SPECS_DIR)) {
  mkdirSync(SPECS_DIR, { recursive: true });
}

async function main() {
  console.log(`Fetching Swagger spec from ${SWAGGER_SPEC_URL}...`);

  const response = await fetch(SWAGGER_SPEC_URL, {
    headers: {
      accept: "application/json",
      "user-agent": "distilled.cloud-bitrise-spec-mirror",
    },
  });

  if (!response.ok) {
    throw new Error(`Failed to fetch Swagger spec: ${response.status} ${response.statusText}`);
  }

  const spec = (await response.json()) as Record<string, unknown>;

  // Fail here rather than three steps later in the generator: a login page or
  // a gutted response is still valid JSON, but it is not a Swagger document.
  if (spec.swagger !== "2.0" || spec.paths === undefined) {
    throw new Error(
      `${SWAGGER_SPEC_URL} returned JSON without \`swagger: "2.0"\`/\`paths\` — not a Swagger document`,
    );
  }

  console.log(`Writing spec to ${OUTPUT_PATH}...`);
  // 2-space indent + trailing newline, so a whitespace-only change upstream
  // produces no diff.
  await writeFile(OUTPUT_PATH, JSON.stringify(spec, null, 2) + "\n");

  console.log(`Done! Swagger ${spec.swagger} — ${Object.keys(spec.paths as object).length} paths`);
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
