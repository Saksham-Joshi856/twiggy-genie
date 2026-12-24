export type LlmErrorCode =
  | "CONFIG_MISSING"
  | "CONFIG_INVALID"
  | "UNSUPPORTED_PROVIDER"
  | "INVALID_REQUEST"
  | "AUTHENTICATION"
  | "FORBIDDEN"
  | "PAYMENT_REQUIRED"
  | "UNSUPPORTED_MODEL"
  | "RATE_LIMITED"
  | "PROVIDER_UNAVAILABLE"
  | "NETWORK"
  | "TIMEOUT"
  | "ABORTED"
  | "MALFORMED_RESPONSE"
  | "INVALID_TOOL_ARGUMENTS";

/**
 * Safe LLM provider error. Messages never include the API key, request body,
 * provider response text or other private data.
 */
export class LlmError extends Error {
  readonly code: LlmErrorCode;

  constructor(code: LlmErrorCode, message: string) {
    super(message);
    this.name = "LlmError";
    this.code = code;
  }
}
