# @distilled.cloud/app-store-connect

Effect-native App Store Connect SDK, generated from Apple's [App Store Connect API OpenAPI specification](https://developer.apple.com/sample-code/app-store-connect/app-store-connect-openapi-specification.zip).

## Installation

```bash
npm install @distilled.cloud/app-store-connect effect
```

## Quick start

```ts
import { Effect, Layer } from "effect";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import * as AppStoreConnect from "@distilled.cloud/app-store-connect";

const program = Effect.gen(function* () {
  // The app's latest builds, newest first.
  const builds = yield* AppStoreConnect.listBuilds({
    filter_app_: ["1234567890"],
    sort: ["-uploadedDate"],
    limit: 5,
  });
  // Ask for the app's ongoing analytics reports.
  const request = yield* AppStoreConnect.createAnalyticsReportRequest({
    data: {
      type: "analyticsReportRequests",
      attributes: { accessType: "ONGOING" },
      relationships: { app: { data: { type: "apps", id: "1234567890" } } },
    },
  });
  return { builds: builds.data.map((build) => build.attributes?.version), request: request.data.id };
});

const Live = Layer.mergeAll(FetchHttpClient.layer, AppStoreConnect.CredentialsFromEnv);

program.pipe(Effect.provide(Live), Effect.runPromise);
```

## Auth

App Store Connect takes a short-lived ES256 JWT signed with a team API key
(Users and Access → Integrations), sent as `Authorization: Bearer`. The
credentials layer signs it (WebCrypto), caches it, and signs a new one two
minutes before its 20-minute lifetime ends.

`CredentialsFromEnv` reads, when the layer is built:

- `APP_STORE_CONNECT_ISSUER_ID`
- `APP_STORE_CONNECT_KEY_ID`
- `APP_STORE_CONNECT_PRIVATE_KEY` — the PEM text of the `AuthKey_<keyID>.p8` file
- `APP_STORE_CONNECT_API_BASE_URL` (optional, default `https://api.appstoreconnect.apple.com`)

Or pass the key explicitly:

```ts
AppStoreConnect.fromApiKey({
  issuerID: "57246542-96fe-1a63-e053-0824d011072a",
  keyID: "2X9R4HXF34",
  privateKey: Redacted.make(p8Pem),
});
```

A missing variable, or a key that is not a PKCS #8 P-256 PEM, fails the layer
with `ConfigError`.

## Naming

Apple's JSON:API operation ids map to verbNoun names: `builds_getCollection` →
`listBuilds`, `builds_getInstance` → `getBuild`, `apps_builds_getToManyRelated`
→ `listBuildsForApp`, `apps_builds_getToManyRelationship` →
`listBuildIdsForApp`, `betaGroups_betaTesters_createToManyRelationship` →
`addBetaTestersToBetaGroup`. Bracketed query parameters become members with
`_` for the brackets (`filter[app]` → `filter_app_`, `fields[builds]` →
`fields_builds_`); list values are sent comma-separated.
