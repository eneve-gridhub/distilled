import type { ErrorOf } from "@distilled.cloud/core/protocol";
import { restProtocol, unknownErrorProps } from "@distilled.cloud/core/protocol-rest";
/**
 * BitriseProtocol -- hand-written.
 *
 * Bitrise speaks plain token-authenticated JSON REST (no response envelope),
 * so the whole protocol is one `restProtocol` call from
 * `core/protocol-rest`:
 *
 *   request:  credentials -> `Authorization: <token>` (no `Bearer ` prefix)
 *             + base URL (default https://api.bitrise.io/v0.1), resolved
 *             from the calling fiber on every request
 *
 *   response: 2xx JSON is the payload (a `text/plain` body such as
 *             `bitrise.yml` comes back as text); non-2xx `{ message }`
 *             bodies map to the operation's typed error classes by status,
 *             then the shared HTTP-status classes, then
 *             {@link UnknownBitriseError}.
 */
import * as Effect from "effect/Effect";
import type * as HttpClient from "effect/http/HttpClient";
import * as Redacted from "effect/Redacted";
import { Credentials } from "./credentials.ts";
import { BitriseParseError, type BitriseServiceError, UnknownBitriseError } from "./errors.ts";

/**
 * What every generated Bitrise operation fails with besides its own errors:
 * the errors declared on the service, and the errors declared on the
 * protocol (its type carries them).
 */
export type BitriseOpError = BitriseServiceError | ErrorOf<typeof BitriseProtocol>;

/** Context (requirements) shared by every generated Bitrise operation. */
export type BitriseOpContext = Credentials | HttpClient.HttpClient;

export const BitriseProtocol = /*@__PURE__*/ restProtocol({
  // The Credentials service holds an effect -- resolving it here (per
  // request, on the calling fiber) picks up context-provided credentials.
  credentials: /*@__PURE__*/ Effect.flatten(Credentials),
  baseUrl: (creds) => creds.apiBaseUrl,
  headers: (creds) => ({
    Authorization: Redacted.value(creds.apiKey),
  }),
  // Bitrise's error body is `{ message: string }` -- the factory's default
  // lenient envelope covers it.
  unknownError: (info) => new UnknownBitriseError(unknownErrorProps(info)),
  parseError: ({ body, cause }) => new BitriseParseError({ body, cause }),
});
