/**
 * Bitrise pagination -- hand-written.
 *
 * Bitrise lists page with a `next` anchor and a `limit`: pass the response's
 * `paging.next` as the next request's `next` until it is absent. The spec
 * stamps no pagination trait, so no generated operation paginates itself;
 * core's {@link paginateCursor} is re-exported for callers that want to drive
 * it.
 */
export { paginateCursor } from "@distilled.cloud/core/pagination";
