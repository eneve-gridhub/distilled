import { ConfigError } from "@distilled.cloud/core/errors";
/**
 * Bitrise credentials -- hand-written.
 *
 * The `Credentials` service holds an *effect* that resolves the current
 * credentials on every request (the protocol resolves it per request on the
 * calling fiber). Auth is a Bitrise personal access (or workspace API) token
 * sent as the raw value of the `Authorization` header -- Bitrise takes no
 * `Bearer ` prefix.
 *
 * A layer here reads and checks its configuration when it is built: a
 * missing `BITRISE_TOKEN` is a `ConfigError` at setup, and no call fails for
 * it (`AGENTS.md` rule 18).
 */
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Redacted from "effect/Redacted";

export const DEFAULT_API_BASE_URL = "https://api.bitrise.io/v0.1";

export interface Config {
  readonly apiKey: Redacted.Redacted<string>;
  readonly apiBaseUrl: string;
}

export class Credentials
  extends /*@__PURE__*/ Context.Service<Credentials, Effect.Effect<Config>>()(
    "BitriseCredentials",
  ) {}

/** Layer from a redacted API token and optional base URL. */
export const fromApiKey = (config: {
  readonly apiKey: Redacted.Redacted<string>;
  readonly apiBaseUrl?: string;
}): Layer.Layer<Credentials> =>
  Layer.succeed(
    Credentials,
    Effect.succeed({
      apiKey: config.apiKey,
      apiBaseUrl: config.apiBaseUrl ?? DEFAULT_API_BASE_URL,
    }),
  );

/**
 * Reads BITRISE_TOKEN (required) and BITRISE_API_BASE_URL (optional), once:
 * when the layer is built. A missing token fails the layer with
 * `ConfigError`.
 */
export const CredentialsFromEnv: Layer.Layer<Credentials, ConfigError> = /*@__PURE__*/ Layer.effect(
  Credentials,
  /*@__PURE__*/ Effect.gen(function* () {
    const apiKey = process.env.BITRISE_TOKEN;

    if (!apiKey) {
      return yield* new ConfigError({
        message: "BITRISE_TOKEN environment variable is required",
      });
    }

    // The service holds an effect; this one can no longer fail.
    return Effect.succeed({
      apiKey: Redacted.make(apiKey),
      apiBaseUrl: process.env.BITRISE_API_BASE_URL ?? DEFAULT_API_BASE_URL,
    });
  }),
);
