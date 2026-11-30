#!/usr/bin/env -S node --conditions=bun
/**
 * convert — turn Apple's App Store Connect API OpenAPI spec into a Smithy 2.0
 * JSON model.
 *
 * Input:  specs/spec-mirror-app-store-connect/specs/openapi.json  (spec
 *         submodule — the OpenAPI document Apple ships inside its spec zip)
 *         patches/*.patch.json  (RFC-6902 patches to the Smithy model)
 * Output: .generated-specs/app_store_connect.json
 *
 * The spec's paths carry their version prefix (`/v1/...`, `/v2/...`), so the
 * base URL is the bare host (`https://api.appstoreconnect.apple.com`).
 *
 * Operation names: every Apple operationId follows one JSON:API convention,
 * `<resources>_<action>` or `<resources>_<relationship>_<action>`
 * (`builds_getCollection`, `apps_builds_getToManyRelated`). The generic
 * verbNoun heuristic cannot read it (`getAppsBuildToManyRelated`), so
 * {@link operationName} maps the convention's fixed action vocabulary to
 * verbNoun names (`listBuilds`, `listBuildsForApp`). It names no operation; an
 * id outside the convention keeps the default naming, and two operations
 * mapping to one name fail the convert.
 *
 * The OpenAPI→Smithy converter lives in
 * `@distilled.cloud/dev/codegen/openapi`; this script is App Store Connect's
 * pipeline config. `scripts/generate.ts` compiles the model into
 * src/services.
 */
import * as fs from "node:fs";
import * as path from "node:path";
import { readModel, writeModel } from "@distilled.cloud/dev/codegen/models";
import { runOpenApiConvert } from "@distilled.cloud/dev/codegen/openapi-cli";
import { finalizeConvert } from "@distilled.cloud/dev/codegen/patches";
import { resolveSpecPath } from "@distilled.cloud/dev/codegen/spec-path";

const root = path.resolve(import.meta.dirname, "..");
const SPEC_PATH = "specs/spec-mirror-app-store-connect/specs/openapi.json";
const MODEL = "app_store_connect";
const outDir = path.join(root, ".generated-specs");
const patchesDir = path.join(root, "patches");

const pascal = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * `apps` → `app`, `appCategories` → `appCategory`, `appPricePointsV3` →
 * `appPricePointV3`. A name with no plural ending (`betaRecruitmentCriteria`,
 * `appAssetLibraryRefData`) stays as it is.
 */
const singular = (plural: string): string => {
  const [, stem = plural, version = ""] = /^(.*?)(V\d+)?$/.exec(plural) ?? [];
  const one = stem.endsWith("ies")
    ? stem.replace(/ies$/, "y")
    : /(sses|shes|ches|xes)$/.test(stem)
      ? stem.replace(/es$/, "")
      : /[^s]s$/.test(stem)
        ? stem.slice(0, -1)
        : stem;
  return one + version;
};

/** Apple's action suffix → the verbNoun name, from the resource and relationship. */
const ACTIONS: Record<string, (resources: string, related: string) => string> = {
  getCollection: (r) => `list${pascal(r)}`,
  getInstance: (r) => `get${pascal(singular(r))}`,
  createInstance: (r) => `create${pascal(singular(r))}`,
  updateInstance: (r) => `update${pascal(singular(r))}`,
  deleteInstance: (r) => `delete${pascal(singular(r))}`,
  // A relationship names the related resource first, then its owner, so it
  // never collides with a resource's own operations (`apps_assetLibrary_…`
  // vs `appAssetLibraries_…`).
  // `apps_builds_getToManyRelated` → `listBuildsForApp`
  getToManyRelated: (r, x) => `list${pascal(x)}For${pascal(singular(r))}`,
  // the linkages only: `apps_builds_getToManyRelationship` → `listBuildIdsForApp`
  getToManyRelationship: (r, x) => `list${pascal(singular(x))}IdsFor${pascal(singular(r))}`,
  // `builds_app_getToOneRelated` → `getAppForBuild`
  getToOneRelated: (r, x) => `get${pascal(x)}For${pascal(singular(r))}`,
  getToOneRelationship: (r, x) => `get${pascal(x)}IdFor${pascal(singular(r))}`,
  updateToOneRelationship: (r, x) => `update${pascal(x)}For${pascal(singular(r))}`,
  createToManyRelationship: (r, x) => `add${pascal(x)}To${pascal(singular(r))}`,
  deleteToManyRelationship: (r, x) => `remove${pascal(x)}From${pascal(singular(r))}`,
  replaceToManyRelationship: (r, x) => `replace${pascal(x)}For${pascal(singular(r))}`,
  // `apps_perfPowerMetrics_getMetrics` → `getPerfPowerMetricsForApp`
  getMetrics: (r, x) => `get${pascal(x)}For${pascal(singular(r))}`,
};

const assigned = new Map<string, string>();

const operationName = (operationId: string, ctx: { path: string; method: string }) => {
  const parts = operationId.split("_");
  const action = ACTIONS[parts.at(-1)!];
  if (action === undefined || parts.length < 2 || parts.length > 3) return undefined;
  const name = action(parts[0]!, parts.length === 3 ? parts[1]! : "");
  const route = `${ctx.method.toUpperCase()} ${ctx.path}`;
  const taken = assigned.get(name);
  if (taken !== undefined && taken !== route) {
    throw new Error(`${route} (${operationId}) and ${taken} would both be named ${name}`);
  }
  assigned.set(name, route);
  return name;
};

/** Generate maps it to `T.CommaDelimited()`. */
const COMMA_DELIMITED_TRAIT = "com.apple.appstoreconnect#commaDelimited";

/**
 * Query lists the spec sends as ONE comma-separated value (`style: form,
 * explode: false`: `?filter[app]=1,2`, `?fields[builds]=version,uploadedDate`),
 * which is how every App Store Connect list parameter is declared. The Smithy
 * model has no such serialization, so stamp a trait on the member.
 */
const stampCommaDelimited = (model: Record<string, any>, spec: Record<string, any>) => {
  const shapes: Record<string, any> = model.shapes;
  const resolve = (node: Record<string, any>) =>
    node.$ref ? spec.components?.parameters?.[node.$ref.split("/").at(-1)] : node;
  for (const shape of Object.values<any>(shapes)) {
    if (shape.type !== "operation") continue;
    const http = shape.traits?.["smithy.api#http"];
    if (!http) continue;
    const pathItem = spec.paths?.[http.uri];
    const specOp = pathItem?.[String(http.method).toLowerCase()];
    if (!specOp) throw new Error(`${http.method} ${http.uri}: not in the spec`);
    for (const param of [...(pathItem.parameters ?? []), ...(specOp.parameters ?? [])].map(
      resolve,
    )) {
      if (param?.in !== "query" || param.explode !== false || param.schema?.type !== "array") {
        continue;
      }
      const member = Object.values<any>(shapes[shape.input?.target]?.members ?? {}).find(
        (m) => m.traits?.["smithy.api#httpQuery"] === param.name,
      );
      if (member === undefined) {
        throw new Error(`${http.method} ${http.uri}: no input member for query ${param.name}`);
      }
      member.traits[COMMA_DELIMITED_TRAIT] = {};
    }
  }
};

await runOpenApiConvert({
  root,
  specs: [{ name: MODEL, specPath: SPEC_PATH }],
  patchesDir: "patches",
  options: {
    namespace: "com.apple.appstoreconnect",
    serviceName: "AppStoreConnect",
    skipDeprecated: true,
    operationNames: operationName,
  },
  // Finalized below, once the comma-delimited lists are stamped.
  finalize: false,
});

const modelPath = path.join(outDir, `${MODEL}.json`);
const model = readModel(modelPath);
stampCommaDelimited(model, JSON.parse(fs.readFileSync(resolveSpecPath(root, SPEC_PATH), "utf8")));
writeModel(modelPath, model);

await finalizeConvert({
  root,
  outDir,
  patchesDir,
  // A single model: its patches sit at the root of patches/, when there are any.
  patchesFor: () => (fs.existsSync(patchesDir) ? "" : undefined),
  // The converter computed the names; finalize only applies them.
  operationNaming: "as-is",
  include: (resource) => resource === MODEL,
});
