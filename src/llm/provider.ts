import type { LlmConfig } from "./config.ts";
import { LlmError } from "./errors.ts";

export const DEFAULT_LLM_TIMEOUT_MS = 30_000;
export const MIN_LLM_TIMEOUT_MS = 1;
export const MAX_LLM_TIMEOUT_MS = 120_000;
const MAX_MODEL_LENGTH = 200;
const MAX_TOOL_CALL_ID_LENGTH = 200;
const MAX_TOOL_DESCRIPTION_LENGTH = 4_000;
const MAX_MESSAGE_LENGTH = 200_000;
const MAX_TOKENS_LIMIT = 131_072;
const errorBodyLimit = 4_000;

const toolNamePattern = /^[A-Za-z0-9_-]{1,64}$/;

export type LlmRole = "system" | "user" | "assistant" | "tool";

export type LlmToolCall = {
  id: string;
  name: string;
  arguments: Record<string, unknown>;
};

export type LlmMessage =
  | { role: "system"; content: string }
  | { role: "user"; content: string }
  | { role: "assistant"; content: string | null; toolCalls?: LlmToolCall[] }
  | { role: "tool"; toolCallId: string; content: string };

export type McpToolDefinition = {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
};

export type OpenAiFunctionTool = {
  type: "function";
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
};

export type OpenAiToolChoice = "auto" | "none" | "required" | { name: string };

export type LlmRequest = {
  messages: readonly LlmMessage[];
  tools?: readonly McpToolDefinition[];
  toolChoice?: OpenAiToolChoice;
  maxTokens?: number;
};

export type LlmUsage = {
  promptTokens: number | null;
  completionTokens: number | null;
  totalTokens: number | null;
  cost: number | null;
};

export type LlmCompletion = {
  id: string | null;
  model: string;
  content: string | null;
  toolCalls: LlmToolCall[];
  finishReason: string | null;
  usage: LlmUsage | null;
};

export type LlmCallOptions = {
  fetch?: typeof fetch;
  signal?: AbortSignal;
  timeoutMs?: number;
};

export type LlmStreamEvent =
  | { type: "text"; text: string }
  | { type: "done"; completion: LlmCompletion };

type OpenAiMessage =
  | { role: "system" | "user"; content: string }
  | { role: "assistant"; content: string | null; tool_calls?: { id: string; type: "function"; function: { name: string; arguments: string } }[] }
  | { role: "tool"; tool_call_id: string; content: string };

export type BuiltChatRequest = {
  url: string;
  headers: Record<string, string>;
  body: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function invalidRequest(message: string): LlmError {
  return new LlmError("INVALID_REQUEST", message);
}

function requireText(value: unknown, label: string, maxLength: number): string {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw invalidRequest(label + " must be a non-empty string.");
  }
  if (value.length > maxLength) {
    throw invalidRequest(label + " is too long.");
  }
  return value;
}

/**
 * Converts a public MCP tool definition (name, description and JSON Schema
 * inputSchema) into the OpenAI-compatible function tool format.
 */
export function mcpToolToOpenAiTool(tool: McpToolDefinition): OpenAiFunctionTool {
  if (!isRecord(tool)) {
    throw invalidRequest("A tool definition must be an object.");
  }
  const name = tool.name;
  if (typeof name !== "string" || !toolNamePattern.test(name)) {
    throw invalidRequest("A tool name must contain only letters, digits, underscore or hyphen (1 to 64 characters).");
  }
  const description = tool.description;
  if (typeof description !== "string" || description.trim().length === 0 || description.length > MAX_TOOL_DESCRIPTION_LENGTH) {
    throw invalidRequest("Tool " + name + " needs a non-empty description.");
  }
  if (!isRecord(tool.inputSchema) || tool.inputSchema.type !== "object") {
    throw invalidRequest("Tool " + name + " needs an object input schema.");
  }
  return {
    type: "function",
    function: {
      name,
      description,
      parameters: tool.inputSchema
    }
  };
}

function validateToolCallId(value: unknown): string {
  if (typeof value !== "string" || value.trim().length === 0 || value.length > MAX_TOOL_CALL_ID_LENGTH) {
    throw invalidRequest("A tool-call identifier must be a non-empty string of at most " + MAX_TOOL_CALL_ID_LENGTH + " characters.");
  }
  return value;
}

function validateAssistantToolCall(call: LlmToolCall): { id: string; type: "function"; function: { name: string; arguments: string } } {
  if (!isRecord(call)) {
    throw invalidRequest("An assistant tool call must be an object.");
  }
  const id = validateToolCallId(call.id);
  if (typeof call.name !== "string" || !toolNamePattern.test(call.name)) {
    throw invalidRequest("An assistant tool call has an invalid tool name.");
  }
  if (!isRecord(call.arguments)) {
    throw invalidRequest("An assistant tool call needs an arguments object.");
  }
  return {
    id,
    type: "function",
    function: {
      name: call.name,
      arguments: JSON.stringify(call.arguments)
    }
  };
}

/**
 * Converts neutral chat messages into OpenAI-compatible chat completion
 * messages. Tool results keep their tool_call_id; assistant tool calls are
 * serialized back into the provider format for continuation turns.
 */
export function toOpenAiMessages(messages: readonly LlmMessage[]): OpenAiMessage[] {
  if (!Array.isArray(messages) || messages.length === 0) {
    throw invalidRequest("At least one message is required.");
  }
  return messages.map((message): OpenAiMessage => {
    if (!isRecord(message)) {
      throw invalidRequest("Each message must be an object.");
    }
    switch (message.role) {
      case "system":
      case "user":
        return { role: message.role, content: requireText(message.content, message.role + " message content", MAX_MESSAGE_LENGTH) };
      case "assistant": {
        const content = message.content;
        if (content !== null && typeof content !== "string") {
          throw invalidRequest("Assistant message content must be a string or null.");
        }
        if (typeof content === "string" && content.length > MAX_MESSAGE_LENGTH) {
          throw invalidRequest("Assistant message content is too long.");
        }
        const toolCalls = message.toolCalls ?? [];
        if (!Array.isArray(toolCalls)) {
          throw invalidRequest("Assistant tool calls must be an array.");
        }
        if ((content === null || content.trim().length === 0) && toolCalls.length === 0) {
          throw invalidRequest("An assistant message needs text content, tool calls or both.");
        }
        if (toolCalls.length > 0) {
          return {
            role: "assistant",
            content: content ?? null,
            tool_calls: toolCalls.map(validateAssistantToolCall)
          };
        }
        return { role: "assistant", content: content ?? "" };
      }
      case "tool":
        return {
          role: "tool",
          tool_call_id: validateToolCallId(message.toolCallId),
          content: requireText(message.content, "Tool message content", MAX_MESSAGE_LENGTH)
        };
      default:
        throw invalidRequest("Unsupported message role.");
    }
  });
}

function resolveTimeoutMs(timeoutMs: number | undefined): number {
  if (timeoutMs === undefined) return DEFAULT_LLM_TIMEOUT_MS;
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < MIN_LLM_TIMEOUT_MS || timeoutMs > MAX_LLM_TIMEOUT_MS) {
    throw invalidRequest("timeoutMs must be a whole number from " + MIN_LLM_TIMEOUT_MS + " to " + MAX_LLM_TIMEOUT_MS + ".");
  }
  return timeoutMs;
}

function validateToolChoice(toolChoice: OpenAiToolChoice | undefined, hasTools: boolean): OpenAiToolChoice | undefined {
  if (toolChoice === undefined) return hasTools ? "auto" : undefined;
  if (!hasTools && toolChoice !== "auto" && toolChoice !== "none") {
    throw invalidRequest("toolChoice requires at least one tool.");
  }
  if (toolChoice === "auto" || toolChoice === "none" || toolChoice === "required") return toolChoice;
  if (isRecord(toolChoice) && typeof toolChoice.name === "string" && toolNamePattern.test(toolChoice.name)) {
    if (!hasTools) throw invalidRequest("toolChoice requires at least one tool.");
    return { name: toolChoice.name };
  }
  throw invalidRequest("toolChoice must be auto, none, required or a tool name.");
}

/**
 * Builds the OpenRouter/OpenAI-compatible chat completion request without
 * sending it, so tests can check the exact URL, headers and JSON body.
 */
export function buildChatRequest(
  config: LlmConfig,
  request: LlmRequest,
  options: { stream?: boolean } = {}
): BuiltChatRequest {
  if (!isRecord(request)) {
    throw invalidRequest("A chat request object is required.");
  }
  const body: Record<string, unknown> = {
    model: config.model,
    messages: toOpenAiMessages(request.messages)
  };
  const tools = request.tools ?? [];
  if (!Array.isArray(tools)) {
    throw invalidRequest("tools must be an array.");
  }
  const toolChoice = validateToolChoice(request.toolChoice, tools.length > 0);
  if (toolChoice !== undefined && typeof toolChoice === "object" && !tools.some(tool => tool.name === toolChoice.name)) {
    throw invalidRequest("toolChoice must name one of the provided tools.");
  }
  if (tools.length > 0) {
    body.tools = tools.map(mcpToolToOpenAiTool);
    if (toolChoice !== undefined) body.tool_choice = toolChoice;
  }
  if (request.maxTokens !== undefined) {
    if (!Number.isSafeInteger(request.maxTokens) || request.maxTokens < 1 || request.maxTokens > MAX_TOKENS_LIMIT) {
      throw invalidRequest("maxTokens must be a whole number from 1 to " + MAX_TOKENS_LIMIT + ".");
    }
    body.max_tokens = request.maxTokens;
  }
  if (options.stream === true) {
    body.stream = true;
  }
  const headers: Record<string, string> = {
    Authorization: "Bearer " + config.apiKey,
    "Content-Type": "application/json",
    Accept: options.stream === true ? "text/event-stream" : "application/json"
  };
  return {
    url: config.baseUrl + "/chat/completions",
    headers,
    body: JSON.stringify(body)
  };
}

function parseUsage(value: unknown): LlmUsage | null {
  if (!isRecord(value)) return null;
  const numberOrNull = (input: unknown) => (typeof input === "number" && Number.isFinite(input) ? input : null);
  return {
    promptTokens: numberOrNull(value.prompt_tokens),
    completionTokens: numberOrNull(value.completion_tokens),
    totalTokens: numberOrNull(value.total_tokens),
    cost: numberOrNull(value.cost)
  };
}

function parseToolArguments(name: string, rawArguments: string): Record<string, unknown> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawArguments);
  } catch {
    throw new LlmError("INVALID_TOOL_ARGUMENTS", "The LLM provider returned invalid JSON arguments for tool " + name + ".");
  }
  if (!isRecord(parsed)) {
    throw new LlmError("INVALID_TOOL_ARGUMENTS", "The LLM provider returned non-object JSON arguments for tool " + name + ".");
  }
  return parsed;
}

function parseToolCall(id: unknown, name: unknown, rawArguments: unknown): LlmToolCall {
  let safeName = "unknown";
  if (typeof name === "string" && toolNamePattern.test(name)) {
    safeName = name;
  }
  if (typeof rawArguments !== "string") {
    throw new LlmError("INVALID_TOOL_ARGUMENTS", "The LLM provider returned tool arguments that were not a JSON string for tool " + safeName + ".");
  }
  if (typeof name !== "string" || !toolNamePattern.test(name)) {
    throw new LlmError("MALFORMED_RESPONSE", "The LLM provider returned a tool call with an invalid tool name.");
  }
  let callId: string;
  try {
    callId = validateToolCallId(id);
  } catch {
    throw new LlmError("MALFORMED_RESPONSE", "The LLM provider returned a tool call without a valid identifier.");
  }
  return {
    id: callId,
    name,
    arguments: parseToolArguments(name, rawArguments)
  };
}

/**
 * Parses and validates an OpenAI-compatible non-streaming completion payload.
 * Unknown provider fields are ignored. Invalid tool-call JSON is rejected with
 * INVALID_TOOL_ARGUMENTS instead of being passed to commerce code.
 */
export function parseChatCompletion(payload: unknown): LlmCompletion {
  if (!isRecord(payload)) {
    throw new LlmError("MALFORMED_RESPONSE", "The LLM provider returned an unexpected response shape.");
  }
  if (payload.error !== undefined && payload.choices === undefined) {
    throw new LlmError("PROVIDER_UNAVAILABLE", "The LLM provider returned an error instead of a completion.");
  }
  if (typeof payload.model !== "string" || payload.model.trim().length === 0 || payload.model.length > MAX_MODEL_LENGTH) {
    throw new LlmError("MALFORMED_RESPONSE", "The LLM provider response did not include a valid model ID.");
  }
  if (!Array.isArray(payload.choices) || payload.choices.length === 0) {
    throw new LlmError("MALFORMED_RESPONSE", "The LLM provider response did not include any choices.");
  }
  const choice = payload.choices[0];
  if (!isRecord(choice) || !isRecord(choice.message)) {
    throw new LlmError("MALFORMED_RESPONSE", "The LLM provider response did not include an assistant message.");
  }
  const message = choice.message;
  let content: string | null = null;
  if (message.content !== undefined && message.content !== null) {
    if (typeof message.content !== "string") {
      throw new LlmError("MALFORMED_RESPONSE", "The LLM provider returned non-text assistant content.");
    }
    content = message.content;
  }
  const rawToolCalls = message.tool_calls;
  const toolCalls: LlmToolCall[] = [];
  if (rawToolCalls !== undefined && rawToolCalls !== null) {
    if (!Array.isArray(rawToolCalls)) {
      throw new LlmError("MALFORMED_RESPONSE", "The LLM provider returned invalid tool call data.");
    }
    for (const call of rawToolCalls) {
      if (!isRecord(call) || !isRecord(call.function)) {
        throw new LlmError("MALFORMED_RESPONSE", "The LLM provider returned a malformed tool call.");
      }
      if (call.type !== undefined && call.type !== "function") {
        throw new LlmError("MALFORMED_RESPONSE", "The LLM provider returned an unsupported tool call type.");
      }
      toolCalls.push(parseToolCall(call.id, call.function.name, call.function.arguments));
    }
  }
  const finishReason = typeof choice.finish_reason === "string" ? choice.finish_reason : null;
  const id = typeof payload.id === "string" && payload.id.length <= 200 ? payload.id : null;
  return {
    id,
    model: payload.model,
    content,
    toolCalls,
    finishReason,
    usage: parseUsage(payload.usage)
  };
}

type AbortState = {
  signal: AbortSignal;
  timedOut: () => boolean;
  cleanup: () => void;
};

function createAbortState(timeoutMs: number, external: AbortSignal | undefined): AbortState {
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  const onAbort = () => controller.abort();
  if (external) {
    if (external.aborted) controller.abort();
    else external.addEventListener("abort", onAbort, { once: true });
  }
  return {
    signal: controller.signal,
    timedOut: () => timedOut,
    cleanup: () => {
      clearTimeout(timer);
      external?.removeEventListener("abort", onAbort);
    }
  };
}

function abortOrNetworkError(state: AbortState, external: AbortSignal | undefined): LlmError {
  if (external?.aborted) return new LlmError("ABORTED", "The LLM request was cancelled.");
  if (state.timedOut()) return new LlmError("TIMEOUT", "The LLM request timed out.");
  return new LlmError("NETWORK", "Could not reach the LLM provider.");
}

async function httpError(status: number, response: Response): Promise<LlmError> {
  let detail = "";
  try {
    detail = (await response.text()).slice(0, errorBodyLimit);
  } catch {
    detail = "";
  }
  if (status === 401) {
    return new LlmError("AUTHENTICATION", "The LLM provider rejected the API key. Check LLM_API_KEY on the server.");
  }
  if (status === 403) {
    return new LlmError("FORBIDDEN", "The LLM provider refused access to this model or account.");
  }
  if (status === 402) {
    return new LlmError("PAYMENT_REQUIRED", "The LLM provider requires credits for this request. Use a free model and do not enable paid billing.");
  }
  if (status === 429) {
    return new LlmError("RATE_LIMITED", "The LLM provider rate limit was reached. Wait and retry later.");
  }
  if (status === 404) {
    return new LlmError("UNSUPPORTED_MODEL", "The LLM provider did not find the requested model. Check LLM_MODEL.");
  }
  if (status === 400 && /\bmodel\b/i.test(detail)) {
    return new LlmError("UNSUPPORTED_MODEL", "The LLM provider rejected the model or its settings. Check LLM_MODEL.");
  }
  if (status >= 500) {
    return new LlmError("PROVIDER_UNAVAILABLE", "The LLM provider returned a temporary server error. Try again later.");
  }
  return new LlmError("INVALID_REQUEST", "The LLM provider rejected the request. Check the model and request settings.");
}

/**
 * Sends one non-streaming chat completion request. There are no automatic
 * retries and no model fallback. Errors are safe LlmError instances.
 */
export async function chatCompletion(
  config: LlmConfig,
  request: LlmRequest,
  options: LlmCallOptions = {}
): Promise<LlmCompletion> {
  const timeoutMs = resolveTimeoutMs(options.timeoutMs);
  const built = buildChatRequest(config, request, { stream: false });
  if (options.signal?.aborted) {
    throw new LlmError("ABORTED", "The LLM request was cancelled.");
  }
  const fetchImpl = options.fetch ?? fetch;
  const state = createAbortState(timeoutMs, options.signal);
  try {
    let response: Response;
    try {
      response = await fetchImpl(built.url, {
        method: "POST",
        headers: built.headers,
        body: built.body,
        signal: state.signal
      });
    } catch {
      throw abortOrNetworkError(state, options.signal);
    }
    if (!response.ok) {
      throw await httpError(response.status, response);
    }
    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      if (state.signal.aborted) throw abortOrNetworkError(state, options.signal);
      throw new LlmError("MALFORMED_RESPONSE", "The LLM provider returned a response that was not valid JSON.");
    }
    return parseChatCompletion(payload);
  } finally {
    state.cleanup();
  }
}

type PartialToolCall = { id: string; name: string; arguments: string };
type ParsedStreamLine = { done: boolean; text: string | null };

type StreamAccumulator = {
  id: string | null;
  model: string;
  content: string;
  finishReason: string | null;
  usage: LlmUsage | null;
  sawData: boolean;
  calls: Map<number, PartialToolCall>;
};

function consumeStreamLine(line: string, state: StreamAccumulator): ParsedStreamLine {
  const trimmed = line.replace(/\r$/, "");
  if (!trimmed.startsWith("data:")) return { done: false, text: null };
  const data = trimmed.slice(5).trimStart();
  if (data.length === 0) return { done: false, text: null };
  if (data === "[DONE]") return { done: true, text: null };
  state.sawData = true;
  let chunk: unknown;
  try {
    chunk = JSON.parse(data);
  } catch {
    throw new LlmError("MALFORMED_RESPONSE", "The LLM provider returned a malformed stream chunk.");
  }
  if (!isRecord(chunk)) {
    throw new LlmError("MALFORMED_RESPONSE", "The LLM provider returned an unexpected stream chunk.");
  }
  if (chunk.error !== undefined && chunk.choices === undefined) {
    throw new LlmError("PROVIDER_UNAVAILABLE", "The LLM provider returned an error in the response stream.");
  }
  if (typeof chunk.model === "string" && chunk.model.trim().length > 0 && chunk.model.length <= MAX_MODEL_LENGTH) {
    state.model = chunk.model;
  }
  if (typeof chunk.id === "string" && chunk.id.length <= 200) {
    state.id = chunk.id;
  }
  if (chunk.usage !== undefined) {
    state.usage = parseUsage(chunk.usage) ?? state.usage;
  }
  if (!Array.isArray(chunk.choices) || chunk.choices.length === 0) return { done: false, text: null };
  const choice = chunk.choices[0];
  if (!isRecord(choice) || !isRecord(choice.delta)) return { done: false, text: null };
  const delta = choice.delta;
  let text: string | null = null;
  if (typeof delta.content === "string" && delta.content.length > 0) {
    state.content += delta.content;
    text = delta.content;
  }
  if (Array.isArray(delta.tool_calls)) {
    for (const part of delta.tool_calls) {
      if (!isRecord(part)) {
        throw new LlmError("MALFORMED_RESPONSE", "The LLM provider returned invalid streamed tool call data.");
      }
      const index = typeof part.index === "number" && Number.isSafeInteger(part.index) && part.index >= 0 ? part.index : 0;
      const entry = state.calls.get(index) ?? { id: "", name: "", arguments: "" };
      if (typeof part.id === "string" && part.id.length > 0) entry.id = part.id;
      if (isRecord(part.function)) {
        if (typeof part.function.name === "string") entry.name += part.function.name;
        if (typeof part.function.arguments === "string") entry.arguments += part.function.arguments;
      }
      state.calls.set(index, entry);
    }
  }
  if (typeof choice.finish_reason === "string") {
    state.finishReason = choice.finish_reason;
  }
  return { done: false, text };
}

/**
 * Streams one chat completion over OpenRouter's OpenAI-compatible SSE format.
 * Yields text deltas as they arrive and one final "done" event with the
 * validated completion, including complete tool calls.
 */
export async function* streamChatCompletion(
  config: LlmConfig,
  request: LlmRequest,
  options: LlmCallOptions = {}
): AsyncGenerator<LlmStreamEvent> {
  const timeoutMs = resolveTimeoutMs(options.timeoutMs);
  const built = buildChatRequest(config, request, { stream: true });
  if (options.signal?.aborted) {
    throw new LlmError("ABORTED", "The LLM request was cancelled.");
  }
  const fetchImpl = options.fetch ?? fetch;
  const state = createAbortState(timeoutMs, options.signal);
  try {
    let response: Response;
    try {
      response = await fetchImpl(built.url, {
        method: "POST",
        headers: built.headers,
        body: built.body,
        signal: state.signal
      });
    } catch {
      throw abortOrNetworkError(state, options.signal);
    }
    if (!response.ok) {
      throw await httpError(response.status, response);
    }
    if (!response.body) {
      throw new LlmError("MALFORMED_RESPONSE", "The LLM provider returned an empty stream.");
    }
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    const acc: StreamAccumulator = {
      id: null,
      model: "",
      content: "",
      finishReason: null,
      usage: null,
      sawData: false,
      calls: new Map()
    };
    let buffer = "";
    let done = false;

    const handleLine = (line: string): ParsedStreamLine => consumeStreamLine(line, acc);

    while (!done) {
      let result: ReadableStreamReadResult<Uint8Array>;
      try {
        result = await reader.read();
      } catch {
        throw abortOrNetworkError(state, options.signal);
      }
      if (result.done) {
        buffer += decoder.decode();
        if (buffer.length > 0) {
          const pending = handleLine(buffer);
          buffer = "";
          if (pending.text) yield { type: "text", text: pending.text };
          if (pending.done) done = true;
        }
        break;
      }
      buffer += decoder.decode(result.value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      for (const line of lines) {
        const parsed = handleLine(line);
        if (parsed.text) yield { type: "text", text: parsed.text };
        if (parsed.done) {
          done = true;
          break;
        }
      }
    }
    if (!acc.sawData && acc.model.length === 0) {
      throw new LlmError("MALFORMED_RESPONSE", "The LLM provider returned an empty stream.");
    }
    if (acc.model.trim().length === 0) {
      throw new LlmError("MALFORMED_RESPONSE", "The LLM provider stream did not include a valid model ID.");
    }
    const toolCalls: LlmToolCall[] = [];
    for (const index of [...acc.calls.keys()].sort((a, b) => a - b)) {
      const entry = acc.calls.get(index);
      if (!entry) continue;
      toolCalls.push(parseToolCall(entry.id, entry.name, entry.arguments));
    }
    yield {
      type: "done",
      completion: {
        id: acc.id,
        model: acc.model,
        content: acc.content.length > 0 ? acc.content : null,
        toolCalls,
        finishReason: acc.finishReason,
        usage: acc.usage
      }
    };
  } finally {
    state.cleanup();
  }
}
