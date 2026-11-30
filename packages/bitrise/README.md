# @distilled.cloud/bitrise

Effect-native Bitrise SDK, generated from the [Bitrise API Swagger description](https://api-docs.bitrise.io/docs/swagger.json).

## Installation

```bash
npm install @distilled.cloud/bitrise effect
```

## Quick start

```ts
import { Effect, Layer } from "effect";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import * as Bitrise from "@distilled.cloud/bitrise";

const program = Effect.gen(function* () {
  const triggered = yield* Bitrise.triggerBuild({
    app_slug: "your-app-slug",
    build_params: { branch: "main", workflow_id: "primary" },
    hook_info: { type: "bitrise" },
  });
  const build = yield* Bitrise.getBuild({
    app_slug: "your-app-slug",
    build_slug: triggered.build_slug!,
  });
  return build.data;
});

const Live = Layer.mergeAll(FetchHttpClient.layer, Bitrise.CredentialsFromEnv);

program.pipe(Effect.provide(Live), Effect.runPromise);
```

## Auth

`BITRISE_TOKEN` (a personal access or workspace API token), sent as the raw
`Authorization` header value — Bitrise takes no `Bearer ` prefix. Optional
`BITRISE_API_BASE_URL` (default `https://api.bitrise.io/v0.1`).
`Bitrise.fromApiKey({ apiKey: Redacted.make(token) })` supplies the token
explicitly.

## Pagination

Lists take `next` and `limit`; pass the response's `paging.next` as the next
request's `next` until it is absent.
