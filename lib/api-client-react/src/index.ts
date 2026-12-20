export * from "./generated/api";
export * from "./generated/api.schemas";
export {
  setAuthFailureHandler,
  setAuthTokenGetter,
  setBaseUrl,
  setServerContactHandler,
} from "./custom-fetch";
export type { AuthTokenGetter } from "./custom-fetch";
