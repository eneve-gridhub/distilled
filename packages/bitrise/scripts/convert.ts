#!/usr/bin/env -S node --conditions=bun
/**
 * convert — turn the Bitrise Swagger 2.0 spec into a Smithy 2.0 JSON model.
 *
 * Input:  specs/spec-mirror-bitrise/specs/swagger.json  (spec submodule)
 *         patches/*.patch.json  (RFC-6902 patches to the Smithy model)
 * Output: .generated-specs/bitrise.json
 *
 * Bitrise publishes one Swagger 2.0 document (`basePath: /v0.1`); the
 * converter reads Swagger 2.0 natively. Paths stay relative to the base path,
 * which the credentials' `apiBaseUrl` carries
 * (`https://api.bitrise.io/v0.1`).
 *
 * The OpenAPI→Smithy converter lives in
 * `@distilled.cloud/dev/codegen/openapi`; this script is Bitrise's pipeline
 * config. `scripts/generate.ts` compiles the model into src/services.
 */
import * as path from "node:path";
import { runOpenApiConvert } from "@distilled.cloud/dev/codegen/openapi-cli";

await runOpenApiConvert({
  root: path.resolve(import.meta.dirname, ".."),
  specs: [
    {
      name: "bitrise",
      specPath: "specs/spec-mirror-bitrise/specs/swagger.json",
    },
  ],
  patchesDir: "patches",
  options: {
    namespace: "com.bitrise.api",
    serviceName: "Bitrise",
    skipDeprecated: true,
  },
});
