import * as EffectConfig from "@distilled.cloud/core/config";
import { ConfigError } from "@distilled.cloud/core/errors";
import { refreshing } from "@distilled.cloud/core/token-cache";
/**
 * App Store Connect credentials -- hand-written.
 *
 * App Store Connect authenticates every request with a short-lived JWT the
 * caller signs itself with a team API key
 * (https://developer.apple.com/documentation/appstoreconnectapi/generating-tokens-for-api-requests):
 *
 *   header  { alg: "ES256", kid: <key ID>, typ: "JWT" }
 *   claims  { iss: <issuer ID>, iat, exp (at most 20 minutes later),
 *             aud: "appstoreconnect-v1" }
 *
 * sent as `Authorization: Bearer <jwt>`. The `Credentials` service holds an
 * *effect* the protocol resolves per request: it returns a cached token and
 * signs a new one shortly before the cached one expires, with concurrent
 * calls sharing one signature (core `refreshing`, AGENTS.md rule 16).
 * Signing uses WebCrypto, so it runs in Node, Bun, workers and browsers.
 *
 * The private key is imported once, when the layer is built: a key that is
 * not a PKCS #8 P-256 PEM fails the layer with `ConfigError`, and no call
 * fails for it (AGENTS.md rule 18).
 */
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Base64 from "effect/encoding/Base64";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Redacted from "effect/Redacted";
import * as Result from "effect/Result";
import { TokenSigningFailed } from "./errors.ts";

export const DEFAULT_API_BASE_URL = "https://api.appstoreconnect.apple.com";

/** What every request is sent with. */
export interface Config {
  /** The signed JWT, sent as `Authorization: Bearer <token>`. */
  readonly token: Redacted.Redacted<string>;
  readonly apiBaseUrl: string;
}

export class Credentials
  extends /*@__PURE__*/ Context.Service<Credentials, Effect.Effect<Config, TokenSigningFailed>>()(
    "AppStoreConnectCredentials",
  ) {}

/** A team API key from App Store Connect → Users and Access → Integrations. */
export interface ApiKeyConfig {
  /** The issuer ID shown above the team's keys (a UUID). */
  readonly issuerID: string;
  /** The key's ID (`kid`), e.g. `2X9R4HXF34`. */
  readonly keyID: string;
  /**
   * The contents of the downloaded `AuthKey_<keyID>.p8` file: a PKCS #8 PEM
   * (`-----BEGIN PRIVATE KEY-----`) holding a P-256 key.
   */
  readonly privateKey: Redacted.Redacted<string>;
  /** Defaults to {@link DEFAULT_API_BASE_URL}. */
  readonly apiBaseUrl?: string;
}

// =============================================================================
// JWT
// =============================================================================

/** Apple refuses a token that lives longer than 20 minutes. */
const TOKEN_LIFETIME_SECONDS = 20 * 60;
/** Sign a new token this long before the cached one expires. */
const REFRESH_WINDOW_MS = 2 * 60 * 1000;
const AUDIENCE = "appstoreconnect-v1";

const encoder = /*@__PURE__*/ new TextEncoder();

const base64url = (bytes: Uint8Array): string => {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};

const ECDSA_P256 = { name: "ECDSA", namedCurve: "P-256" } as const;

/** The DER bytes of a PKCS #8 PEM, or `undefined` when `pem` is not one. */
const pkcs8Der = (pem: string): Uint8Array<ArrayBuffer> | undefined => {
  const match = /-----BEGIN PRIVATE KEY-----([\s\S]+?)-----END PRIVATE KEY-----/.exec(pem);
  if (!match) return undefined;
  const decoded = Base64.decode(match[1]!.replace(/\s+/g, ""));
  return Result.isSuccess(decoded) ? Uint8Array.from(decoded.success) : undefined;
};

/**
 * Import the private key for signing. Fails with `ConfigError` for a key that
 * is not a PKCS #8 P-256 PEM; the message never quotes the key.
 */
const importSigningKey = (config: ApiKeyConfig): Effect.Effect<CryptoKey, ConfigError> => {
  const der = pkcs8Der(Redacted.value(config.privateKey));
  if (der === undefined) {
    return Effect.fail(
      new ConfigError({
        message: `The private key of App Store Connect API key ${config.keyID} is not a PKCS #8 PEM (-----BEGIN PRIVATE KEY-----)`,
      }),
    );
  }
  return Effect.tryPromise({
    try: () => crypto.subtle.importKey("pkcs8", der, ECDSA_P256, false, ["sign"]),
    // The cause can quote key material, so it is not attached.
    catch: () =>
      new ConfigError({
        message: `The private key of App Store Connect API key ${config.keyID} is not a P-256 (ES256) key`,
      }),
  });
};

/** A signed token and when it stops working, in epoch milliseconds. */
interface Minted {
  readonly token: Redacted.Redacted<string>;
  readonly expiresAt: number;
}

/** Sign an ES256 JWT for `config`, valid for 20 minutes from now. */
const signToken = (
  config: ApiKeyConfig,
  key: CryptoKey,
): Effect.Effect<Minted, TokenSigningFailed> =>
  Effect.suspend(() => {
    const issuedAt = Math.floor(Date.now() / 1000);
    const expiresAt = issuedAt + TOKEN_LIFETIME_SECONDS;
    const header = base64url(
      encoder.encode(JSON.stringify({ alg: "ES256", kid: config.keyID, typ: "JWT" })),
    );
    const claims = base64url(
      encoder.encode(
        JSON.stringify({ iss: config.issuerID, iat: issuedAt, exp: expiresAt, aud: AUDIENCE }),
      ),
    );
    const signingInput = `${header}.${claims}`;
    return Effect.tryPromise({
      // WebCrypto's ECDSA signature is already the raw r||s (IEEE P1363) form
      // JWS wants, so it needs no DER conversion.
      try: () =>
        crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, encoder.encode(signingInput)),
      catch: () =>
        new TokenSigningFailed({
          message: `Could not sign a JWT with App Store Connect API key ${config.keyID}`,
        }),
    }).pipe(
      Effect.map((signature): Minted => ({
        token: Redacted.make(`${signingInput}.${base64url(new Uint8Array(signature))}`),
        expiresAt: expiresAt * 1000,
      })),
    );
  });

/**
 * The effect the `Credentials` service holds for `config`: the private key
 * imported once (a bad key fails here, with `ConfigError`), and a token cache
 * created once, in this closure.
 */
const apiKeyCredentials = (
  config: ApiKeyConfig,
): Effect.Effect<Effect.Effect<Config, TokenSigningFailed>, ConfigError> =>
  Effect.map(importSigningKey(config), (key) => {
    const apiBaseUrl = config.apiBaseUrl ?? DEFAULT_API_BASE_URL;
    const token = refreshing(
      signToken(config, key),
      (minted) => minted.expiresAt - REFRESH_WINDOW_MS,
      {
        onTimeout: (timeoutMs) =>
          new TokenSigningFailed({
            message: `Signing an App Store Connect token timed out after ${timeoutMs / 1000} s`,
          }),
      },
    );
    return Effect.map(token, (minted) => ({ token: minted.token, apiBaseUrl }));
  });

/**
 * Layer from a team API key. Tokens are signed on demand and reused until two
 * minutes before they expire, per layer value: provide the same layer to every
 * run to reuse its token. A private key that cannot sign ES256 fails the layer
 * with `ConfigError`.
 */
export const fromApiKey = (config: ApiKeyConfig): Layer.Layer<Credentials, ConfigError> =>
  Layer.effect(Credentials, apiKeyCredentials(config));

const envConfig = /*@__PURE__*/ EffectConfig.all({
  issuerID: /*@__PURE__*/ EffectConfig.option(
    /*@__PURE__*/ EffectConfig.String("APP_STORE_CONNECT_ISSUER_ID"),
  ),
  keyID: /*@__PURE__*/ EffectConfig.option(
    /*@__PURE__*/ EffectConfig.String("APP_STORE_CONNECT_KEY_ID"),
  ),
  privateKey: /*@__PURE__*/ EffectConfig.option(
    /*@__PURE__*/ EffectConfig.Redacted("APP_STORE_CONNECT_PRIVATE_KEY"),
  ),
  apiBaseUrl: /*@__PURE__*/ EffectConfig.String("APP_STORE_CONNECT_API_BASE_URL").pipe(
    /*@__PURE__*/ EffectConfig.withDefault(DEFAULT_API_BASE_URL),
  ),
});

/**
 * Reads App Store Connect credentials from environment variables, once, when
 * the layer is built:
 *
 * - `APP_STORE_CONNECT_ISSUER_ID` (required)
 * - `APP_STORE_CONNECT_KEY_ID` (required)
 * - `APP_STORE_CONNECT_PRIVATE_KEY` (required) -- the `.p8` file's PEM text
 * - `APP_STORE_CONNECT_API_BASE_URL` (optional)
 *
 * A missing variable or a key that cannot sign ES256 fails the layer with
 * `ConfigError`.
 */
export const CredentialsFromEnv: Layer.Layer<Credentials, ConfigError> = /*@__PURE__*/ (() => {
  // One token cache for the process: the environment names one key.
  let fromEnv: Effect.Effect<Config, TokenSigningFailed> | undefined;
  return Layer.effect(
    Credentials,
    Effect.gen(function* () {
      const env = yield* envConfig.pipe(
        Effect.mapError(
          (cause) => new ConfigError({ message: `cannot read the environment: ${cause.message}` }),
        ),
      );
      if (
        Option.isNone(env.issuerID) ||
        Option.isNone(env.keyID) ||
        Option.isNone(env.privateKey)
      ) {
        return yield* new ConfigError({
          message:
            "APP_STORE_CONNECT_ISSUER_ID, APP_STORE_CONNECT_KEY_ID and APP_STORE_CONNECT_PRIVATE_KEY environment variables are required",
        });
      }
      if (fromEnv === undefined) {
        const made = yield* apiKeyCredentials({
          issuerID: env.issuerID.value,
          keyID: env.keyID.value,
          privateKey: env.privateKey.value,
          apiBaseUrl: env.apiBaseUrl,
        });
        // A concurrent first build may have made one already; keep one.
        fromEnv ??= made;
      }
      return fromEnv;
    }),
  );
})();
