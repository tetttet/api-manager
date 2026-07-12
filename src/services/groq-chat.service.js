const { env } = require("../config/env");

const groqChatCompletionsUrl =
  "https://api.groq.com/openai/v1/chat/completions";
const defaultTemperature = 0.35;

class GroqChatError extends Error {
  constructor(statusCode, message) {
    super(message);
    this.statusCode = statusCode;
  }
}

function isRecord(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function parseJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function getGroqApiKey() {
  const apiKey = env.groq.apiKey?.trim();

  if (!apiKey) {
    throw new GroqChatError(500, "GROQ_API_KEY is required.");
  }

  return apiKey;
}

function getGroqModel() {
  const model = env.groq.model?.trim();

  if (!model) {
    throw new GroqChatError(500, "GROQ_MODEL is required.");
  }

  return model;
}

function getGroqErrorMessage(payload) {
  if (isRecord(payload?.error) && typeof payload.error.message === "string") {
    return payload.error.message;
  }

  return "Groq chat completion failed.";
}

function getCompletionText(payload) {
  const choice = Array.isArray(payload?.choices) ? payload.choices[0] : null;
  const content = choice?.message?.content;

  if (typeof content === "string") {
    return content.trim();
  }

  if (Array.isArray(content)) {
    return content
      .map((part) => (typeof part?.text === "string" ? part.text : ""))
      .join("")
      .trim();
  }

  return "";
}

function getUsage(payload) {
  if (!isRecord(payload?.usage)) {
    return null;
  }

  return {
    promptTokens:
      typeof payload.usage.prompt_tokens === "number"
        ? payload.usage.prompt_tokens
        : null,
    completionTokens:
      typeof payload.usage.completion_tokens === "number"
        ? payload.usage.completion_tokens
        : null,
    totalTokens:
      typeof payload.usage.total_tokens === "number"
        ? payload.usage.total_tokens
        : null,
  };
}

function normalizePositiveInteger(value, fallback) {
  return Number.isInteger(value) && value > 0 ? value : fallback;
}

async function generateGroqChatCompletion(
  messages,
  {
    timeoutMs = env.ai.responseTimeoutMs,
    temperature = defaultTemperature,
    maxCompletionTokens = env.ai.maxCompletionTokens,
  } = {},
) {
  if (!Array.isArray(messages) || messages.length === 0) {
    throw new GroqChatError(500, "Groq messages are required.");
  }

  const model = getGroqModel();
  const completionTokenLimit = normalizePositiveInteger(
    maxCompletionTokens,
    env.ai.maxCompletionTokens,
  );
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  let response;

  try {
    response = await fetch(groqChatCompletionsUrl, {
      method: "POST",
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${getGroqApiKey()}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model,
        messages,
        temperature,
        max_completion_tokens: completionTokenLimit,
      }),
      signal: controller.signal,
    });
  } catch (error) {
    if (error?.name === "AbortError") {
      throw new GroqChatError(504, "Groq chat completion timed out.");
    }

    throw new GroqChatError(502, "Unable to reach Groq API.");
  } finally {
    clearTimeout(timeout);
  }

  const payload = parseJson(await response.text());

  if (!response.ok || !isRecord(payload)) {
    throw new GroqChatError(response.status || 502, getGroqErrorMessage(payload));
  }

  const text = getCompletionText(payload);

  if (!text) {
    throw new GroqChatError(502, "Groq returned an empty reply.");
  }

  return {
    id: typeof payload.id === "string" ? payload.id : null,
    model: typeof payload.model === "string" ? payload.model : model,
    text,
    usage: getUsage(payload),
  };
}

module.exports = {
  GroqChatError,
  generateGroqChatCompletion,
};
