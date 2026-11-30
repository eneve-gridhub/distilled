#!/usr/bin/env node
/**
 * Fetches Apple's App Store Connect API OpenAPI spec to ../specs/.
 *
 * Apple publishes ONE OpenAPI 3 document for the App Store Connect API, but
 * only inside a zip archive linked from
 * https://developer.apple.com/documentation/appstoreconnectapi. There is no
 * git repo and no versioned URL, so the mirror downloads the archive, takes
 * the one `*.json` document out of it (skipping macOS `__MACOSX/` resource
 * forks) and snapshots that.
 *
 * Usage:
 *   node fetch-specs.ts
 *
 * The spec is saved to:
 *   ../specs/openapi.json
 */

const SPEC_ZIP_URL =
  "https://developer.apple.com/sample-code/app-store-connect/app-store-connect-openapi-specification.zip";
const SPECS_DIR = "../specs";
const OUTPUT_PATH = `${SPECS_DIR}/openapi.json`;

import { existsSync, mkdirSync } from "fs";
import { writeFile } from "fs/promises";
import { strFromU8, unzipSync } from "fflate";

// Ensure the specs directory exists
if (!existsSync(SPECS_DIR)) {
  mkdirSync(SPECS_DIR, { recursive: true });
}

async function main() {
  console.log(`Fetching OpenAPI spec archive from ${SPEC_ZIP_URL}...`);

  const response = await fetch(SPEC_ZIP_URL, {
    headers: {
      accept: "application/zip",
      "user-agent": "distilled.cloud-app-store-connect-spec-mirror",
    },
  });

  if (!response.ok) {
    throw new Error(`Failed to fetch spec archive: ${response.status} ${response.statusText}`);
  }

  const archive = new Uint8Array(await response.arrayBuffer());
  const isDocument = (name: string) => name.endsWith(".json") && !name.startsWith("__MACOSX/");
  const entries = Object.entries(unzipSync(archive, { filter: (file) => isDocument(file.name) }));

  if (entries.length !== 1) {
    throw new Error(
      `${SPEC_ZIP_URL} holds ${entries.length} JSON documents (${entries.map(([name]) => name).join(", ")}); expected exactly one`,
    );
  }
  const [name, bytes] = entries[0]!;
  const spec = JSON.parse(strFromU8(bytes)) as Record<string, unknown>;

  // Fail here rather than three steps later in the generator: a gutted
  // archive can still hold valid JSON, but not an OpenAPI document.
  if (typeof spec.openapi !== "string" || spec.paths === undefined) {
    throw new Error(
      `${name} in ${SPEC_ZIP_URL} is JSON without \`openapi\`/\`paths\` — not an OpenAPI document`,
    );
  }

  console.log(`Writing ${name} to ${OUTPUT_PATH}...`);
  // 2-space indent + trailing newline, so a whitespace-only change upstream
  // produces no diff.
  await writeFile(OUTPUT_PATH, JSON.stringify(spec, null, 2) + "\n");

  const info = spec.info as { version?: string } | undefined;
  console.log(
    `Done! OpenAPI ${spec.openapi}, API ${info?.version ?? "?"} — ${Object.keys(spec.paths as object).length} paths`,
  );
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
