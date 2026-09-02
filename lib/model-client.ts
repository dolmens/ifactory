type ModelUseCase = "report" | "agent" | "decision";

type ChatPayload = {
  model?: string;
  stream?: boolean;
  messages: unknown[];
  tools?: unknown[];
  tool_choice?: unknown;
  [key: string]: unknown;
};

const DEFAULT_DEEPSEEK_MODEL = "deepseek-v4-pro";
const DEFAULT_BAILIAN_MODEL = "qwen-plus";

export function hasModelService(useCase: ModelUseCase = "report") {
  const config = modelConfig(useCase);
  return Boolean(config.apiKey);
}

export function modelName(useCase: ModelUseCase = "report") {
  return modelConfig(useCase).model;
}

export async function chatCompletion(payload: ChatPayload, useCase: ModelUseCase = "report", timeoutMs = 30_000) {
  const config = modelConfig(useCase);
  if (!config.apiKey) {
    throw new Error(`${config.provider} API Key 未配置`);
  }
  const response = await fetch(`${config.baseUrl.replace(/\/$/, "")}/chat/completions`, {
    method: "POST",
    signal: AbortSignal.timeout(timeoutMs),
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${config.apiKey}`
    },
    body: JSON.stringify({ ...payload, model: payload.model ?? config.model })
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(`${config.label} 请求失败：${response.status}${detail ? ` ${detail.slice(0, 180)}` : ""}`);
  }
  return response;
}

export async function chatCompletionJson(payload: ChatPayload, useCase: ModelUseCase = "report", timeoutMs = 30_000) {
  const response = await chatCompletion({ ...payload, stream: false }, useCase, timeoutMs);
  return response.json();
}

function modelConfig(useCase: ModelUseCase) {
  const explicitProvider = (process.env.AI_PROVIDER || process.env.MODEL_PROVIDER || "").toLowerCase();
  const provider = explicitProvider || inferProvider();
  if (provider === "bailian" || provider === "aliyun" || provider === "dashscope") {
    return {
      provider: "bailian",
      label: "阿里云百炼",
      apiKey: process.env.BAILIAN_API_KEY || process.env.ALIYUN_BAILIAN_API_KEY || process.env.DASHSCOPE_API_KEY || process.env.AI_API_KEY || "",
      baseUrl: process.env.BAILIAN_BASE_URL || process.env.DASHSCOPE_BASE_URL || process.env.AI_BASE_URL || "https://dashscope.aliyuncs.com/compatible-mode/v1",
      model: useCaseModel(useCase, "BAILIAN") || useCaseModel(useCase, "DASHSCOPE") || process.env.BAILIAN_MODEL || process.env.DASHSCOPE_MODEL || process.env.AI_MODEL || DEFAULT_BAILIAN_MODEL
    };
  }
  if (provider === "custom") {
    return {
      provider: "custom",
      label: "自定义模型服务",
      apiKey: process.env.AI_API_KEY || "",
      baseUrl: process.env.AI_BASE_URL || "",
      model: useCaseModel(useCase, "AI") || process.env.AI_MODEL || ""
    };
  }
  return {
    provider: "deepseek",
    label: "DeepSeek",
    apiKey: process.env.DEEPSEEK_API_KEY || process.env.AI_API_KEY || "",
    baseUrl: process.env.DEEPSEEK_BASE_URL || process.env.AI_BASE_URL || "https://api.deepseek.com",
    model: useCaseModel(useCase, "DEEPSEEK") || useCaseModel(useCase, "AI") || process.env.DEEPSEEK_MODEL || process.env.AI_MODEL || DEFAULT_DEEPSEEK_MODEL
  };
}

function inferProvider() {
  if (process.env.BAILIAN_API_KEY || process.env.ALIYUN_BAILIAN_API_KEY || process.env.DASHSCOPE_API_KEY) {
    return "bailian";
  }
  if (process.env.DEEPSEEK_API_KEY) {
    return "deepseek";
  }
  return "deepseek";
}

function useCaseModel(useCase: ModelUseCase, prefix: string) {
  const suffix = useCase === "agent" ? "AGENT_MODEL" : useCase === "decision" ? "DECISION_MODEL" : "REPORT_MODEL";
  return process.env[`${prefix}_${suffix}`];
}
