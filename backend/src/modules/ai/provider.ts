import { env } from '../../config/env';
import type { LeftoversResult, MealRecognition } from './meal-prompt';
import { createNvidiaProvider } from './nvidia.provider';

/**
 * Provider-neutral AI contract. The model vendor is a deployment decision
 * (AI_PROVIDER); everything else — quotas, tools, consent, confirmation of
 * writes and nutrient maths — lives in FitCraft code and does not change.
 */

export interface FoodRecognitionItem {
  name: string;
  localName: string | null;
  preparation: string | null;
  estQuantity: number;
  estUnit: string;
  estGrams: number;
  confidence: 'low' | 'medium' | 'high';
}

export interface FoodRecognitionResult {
  notFood: boolean;
  items: FoodRecognitionItem[];
  clarifyingQuestions: string[];
}

export interface Usage {
  model: string;
  inputTokens: number;
  outputTokens: number;
}

/** A tool the companion may call. Schemas are JSON Schema, accepted by every major provider. */
export interface ToolSpec {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

export type ChatEvent =
  | { type: 'text'; text: string }
  | { type: 'tool_call'; id: string; name: string; input: unknown }
  | { type: 'done'; usage: Usage; content: unknown };

export interface ChatTurnRequest {
  system: string;
  /** Provider-native history, appended exactly as the provider returned it. */
  history: unknown[];
  tools: ToolSpec[];
  /** Executes a tool call and returns its JSON-serialisable result. */
  runTool: (name: string, input: unknown) => Promise<unknown>;
}

/** A single short reply with no tools, e.g. a weekly summary written from facts. */
export interface CompletionRequest {
  system: string;
  prompt: string;
  maxTokens: number;
  /** Give up after this many milliseconds; providers use their own default otherwise. */
  timeoutMs?: number;
}

export type ImageMediaType = 'image/jpeg' | 'image/png' | 'image/webp';

export interface AiProvider {
  readonly id: string;
  recognizeFood(input: {
    text?: string;
    image?: { base64: string; mediaType: ImageMediaType };
    dietPref?: string | null;
  }): Promise<{ result: FoodRecognitionResult; usage: Usage }>;
  /**
   * Precise meal photos (v2): candidate names, kind, what each food sits in,
   * counts, volumes and the photo's problems. Never nutrients. Optional so
   * older adapters keep working; without it `/ai/food/photo` answers 503.
   */
  recognizeMeal?(input: {
    images: { base64: string; mediaType: ImageMediaType; angle: 'top' | 'side' }[];
    /** A description instead of (or as well as) photos; used by the eval harness. */
    text?: string;
    note?: string;
    dietPref?: string | null;
  }): Promise<{ result: MealRecognition; usage: Usage }>;
  /** Fraction left of each served food, from a photo of the plate after eating. */
  compareLeftovers?(input: {
    image: { base64: string; mediaType: ImageMediaType };
    items: { name: string; grams: number }[];
  }): Promise<{ result: LeftoversResult; usage: Usage }>;
  /** Runs one member turn, including any tool calls, streaming text as it arrives. */
  chat(req: ChatTurnRequest): AsyncIterable<ChatEvent>;
  /** One plain-text reply, no tools and no streaming. */
  complete(req: CompletionRequest): Promise<{ text: string; usage: Usage }>;
}

export const AI_PROVIDER = Symbol('AI_PROVIDER');

/**
 * Resolves the configured provider. Returns null (AI disabled) until a provider
 * has been chosen and its adapter added here.
 */
export function createProvider(id: string | undefined): AiProvider | null {
  if (!id) return null;
  if (id === 'nvidia') {
    const e = env();
    if (!e.NVIDIA_API_KEY) {
      console.warn('AI_PROVIDER is "nvidia" but NVIDIA_API_KEY is not set; AI features stay disabled.');
      return null;
    }
    return createNvidiaProvider({ apiKey: e.NVIDIA_API_KEY, baseUrl: e.NVIDIA_BASE_URL, model: e.NVIDIA_MODEL });
  }
  console.warn(`AI_PROVIDER "${id}" has no adapter; AI features stay disabled.`);
  return null;
}
