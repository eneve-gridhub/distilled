/**
 * App Store Connect error types.
 *
 * Re-exports the common HTTP errors from core and adds the App Store Connect fallback
 * errors. Note the generated service module additionally defines its own
 * per-status matcher classes (BadRequest/NotFound/...) for the statuses each
 * operation declares -- those share `_tag`s with the core classes here, so
 * `catchTag` works against either.
 */
export {
  BadGateway,
  BadRequest,
  Conflict,
  ConfigError,
  Forbidden,
  GatewayTimeout,
  InternalServerError,
  Locked,
  NotFound,
  ServiceUnavailable,
  TooManyRequests,
  Unauthorized,
  UnprocessableEntity,
  HTTP_STATUS_MAP,
  DEFAULT_ERRORS,
  API_ERRORS,
} from "@distilled.cloud/core/errors";
export type { DefaultErrors } from "@distilled.cloud/core/errors";

import * as Category from "@distilled.cloud/core/category";
import { API_ERRORS, UnknownErrorFields } from "@distilled.cloud/core/errors";
import * as Schema from "@distilled.cloud/core/schema-lite-typed";

/** Unknown App Store Connect error -- returned when nothing else matches the failure. */
export class UnknownAppStoreConnectError
  extends /*@__PURE__*/ Schema.TaggedError<UnknownAppStoreConnectError>()(
    "UnknownAppStoreConnectError",
    UnknownErrorFields,
  ) {}

/** Schema parse error wrapper. */
export class AppStoreConnectParseError
  extends /*@__PURE__*/ Schema.TaggedError<AppStoreConnectParseError>()(
    "AppStoreConnectParseError",
    {
      body: Schema.Unknown,
      cause: Schema.Unknown,
    },
  ).pipe(Category.withParseError) {}

/**
 * Signing the request's JWT failed at run time (the key was imported, and
 * checked, when the credentials layer was built), or timed out.
 */
export class TokenSigningFailed
  extends /*@__PURE__*/ Schema.TaggedError<TokenSigningFailed>()("TokenSigningFailed", {
    message: Schema.String,
  }).pipe(Category.withAuthError) {}

/**
 * The errors declared on the App Store Connect service: any operation can return them,
 * and every generated operation lists them as its `serviceErrors`. Today that
 * is each of core's status classes (401, 403, 404, 429, the 5xx ...).
 */
export const AppStoreConnectServiceErrors = API_ERRORS;
export type AppStoreConnectServiceError = InstanceType<
  (typeof AppStoreConnectServiceErrors)[number]
>;
