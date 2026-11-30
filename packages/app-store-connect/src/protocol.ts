import type { ErrorOf } from "@distilled.cloud/core/protocol";
import { restProtocol, unknownErrorProps } from "@distilled.cloud/core/protocol-rest";
/**
 * AppStoreConnectProtocol -- hand-written.
 *
 * App Store Connect speaks JSON:API over bearer-authenticated REST, so the
 * whole protocol is one `restProtocol` call from `core/protocol-rest`:
 *
 *   request:  credentials -> `Authorization: Bearer <jwt>` (an ES256 token
 *             the credentials sign and cache) + base URL (default
 *             https://api.appstoreconnect.apple.com), resolved from the
 *             calling fiber on every request
 *
 *   response: 2xx JSON is the payload; non-2xx
 *             `{ errors: [{ status, code, title, detail }] }` bodies map to
 *             the operation's typed error classes by status, then the shared
 *             HTTP-status classes, then {@link UnknownAppStoreConnectError}.
 */
import * as Effect from "effect/Effect";
import type * as HttpClient from "effect/http/HttpClient";
import * as Redacted from "effect/Redacted";
import { Credentials } from "./credentials.ts";
import {
  AppStoreConnectParseError,
  type AppStoreConnectServiceError,
  UnknownAppStoreConnectError,
} from "./errors.ts";

/**
 * What every generated App Store Connect operation fails with besides its own
 * errors: the errors declared on the service, and the errors declared on the
 * protocol (its type carries them, with what resolving the credentials fails
 * with).
 */
export type AppStoreConnectOpError =
  | AppStoreConnectServiceError
  | ErrorOf<typeof AppStoreConnectProtocol>;

/** Context (requirements) shared by every generated App Store Connect operation. */
export type AppStoreConnectOpContext = Credentials | HttpClient.HttpClient;

/** The first entry of a JSON:API `errors` array: its `code`, and `detail` or `title`. */
const errorEnvelope = (body: unknown) => {
  if (body === null || typeof body !== "object") return undefined;
  const errors = (body as { errors?: unknown }).errors;
  const first: unknown = Array.isArray(errors) ? errors[0] : undefined;
  if (first === null || typeof first !== "object") return undefined;
  const rec = first as Record<string, unknown>;
  const code = typeof rec.code === "string" ? rec.code : undefined;
  const message =
    typeof rec.detail === "string"
      ? rec.detail
      : typeof rec.title === "string"
        ? rec.title
        : undefined;
  if (code === undefined && message === undefined) return undefined;
  return { code, message };
};

export const AppStoreConnectProtocol = /*@__PURE__*/ restProtocol({
  // The Credentials service holds an effect -- resolving it here (per
  // request, on the calling fiber) picks up context-provided credentials and
  // the cached token.
  credentials: /*@__PURE__*/ Effect.flatten(Credentials),
  baseUrl: (creds) => creds.apiBaseUrl,
  headers: (creds) => ({
    Authorization: `Bearer ${Redacted.value(creds.token)}`,
  }),
  errorEnvelope,
  unknownError: (info) => new UnknownAppStoreConnectError(unknownErrorProps(info)),
  parseError: ({ body, cause }) => new AppStoreConnectParseError({ body, cause }),
});
