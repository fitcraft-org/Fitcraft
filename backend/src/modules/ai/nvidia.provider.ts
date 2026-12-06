import { z } from 'zod';
import { LEFTOVERS_PROMPT, leftoversSchema, leftoversUserText, MEAL_PROMPT, mealRecognitionSchema, mealUserText } from './meal-prompt';
import type { AiProvider, ChatEvent, ChatTurnRequest, CompletionRequest, FoodRecognitionResult, Usage } from './provider';

/**
 * NVIDIA API Catalog (build.nvidia.com) adapter. The endpoint is
 * OpenAI-compatible; the default model is Nemotron 3.5 Super VL, which reads
 * images and calls tools. Thinking is switched off: the companion needs short,
 * direct answers and FitCraft never shows model reasoning.
 */
export interface NvidiaConfig {
  apiKey: string;
  baseUrl: string;
  model: string;
  /** Injected in tests. */
  fetch?: typeof fetch;
}

const foodItemSchema = z.object({
  name: z.string().min(1).max(80),
  localName: z.string().max(80).nullable().catch(null),
  preparation: z.string().max(80).nullable().catch(null),
  estQuantity: z.coerce.number().positive().max(100),
  estUnit: z.string().min(1).max(30),
  estGrams: z.coerce.number().positive().max(3000),
  confidence: z.enum(['low', 'medium', 'high']).catch('low'),
});
const foodResultSchema = z.object({
  notFood: z.boolean().catch(false),
  items: z.array(foodItemSchema).max(12).catch([]),
  clarifyingQuestions: z.array(z.string().max(200)).max(4).catch([]),
});

const FOOD_PROMPT = `You identify foods for a calorie-tracking app used mostly in India.
Look at the meal (photo and/or description) and list each distinct food on the plate.
Reply with ONLY a JSON object, no prose, in exactly this shape:
{"notFood": boolean, "items": [{"name": string, "localName": string|null, "preparation": string|null, "estQuantity": number, "estUnit": string, "estGrams": number, "confidence": "low"|"medium"|"high"}], "clarifyingQuestions": string[]}
Rules:
- name: a plain English food name a food database would contain (e.g. "Dal tadka", "Plain rice", "Roti").
- localName: the Indian name if there is one (e.g. "Toor dal", "Chapati"), else null.
- estUnit: a household measure (katori, piece, roti, cup, tbsp, glass, plate, g) and estQuantity in that unit.
- estGrams: your best estimate of the edible weight in grams.
- confidence: how sure you are of both the food and the portion.
- If the image is not food, set notFood true and items [].
- Ask up to 2 short clarifyingQuestions only when they would change the estimate (e.g. oil or ghee, sugar in tea).
- Never give medical advice.`;

/** The first JSON object in a reply, tolerating code fences or a stray sentence. */
export function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1]! : text;
  const start = body.indexOf('{');
  const end = body.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('No JSON object in model reply');
  return JSON.parse(body.slice(start, end + 1));
}

interface OpenAiMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: unknown;
  tool_calls?: { id: string; type: 'function'; function: { name: string; arguments: string } }[];
  tool_call_id?: string;
}

/** Stored history may be any shape a past provider produced; keep only what this API accepts. */
function toMessages(history: unknown[]): OpenAiMessage[] {
  const out: OpenAiMessage[] = [];
  for (const h of history) {
    if (!h || typeof h !== 'object') continue;
    const m = h as { role?: string; content?: unknown };
    if (m.role !== 'user' && m.role !== 'assistant') continue;
    const text = typeof m.content === 'string' ? m.content : Array.isArray(m.content) ? m.content.map((b: { text?: string }) => b?.text ?? '').join('') : '';
    if (text) out.push({ role: m.role, content: text });
  }
  return out;
}

export function createNvidiaProvider(cfg: NvidiaConfig): AiProvider {
  const doFetch = cfg.fetch ?? fetch;
  const base = cfg.baseUrl.replace(/\/$/, '');

  async function post(body: Record<string, unknown>, timeoutMs = 90_000) {
    const res = await doFetch(`${base}/chat/completions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${cfg.apiKey}`, 'Content-Type': 'application/json', Accept: body.stream ? 'text/event-stream' : 'application/json' },
      body: JSON.stringify({ model: cfg.model, chat_template_kwargs: { enable_thinking: false }, ...body }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      throw new Error(`NVIDIA API ${res.status}: ${detail.slice(0, 300)}`);
    }
    return res;
  }

  /**
   * One JSON answer: system prompt + user content (text and images), parsed
   * with a schema; asked twice at most when the reply isn't valid JSON.
   * Low temperature: portions should not change from run to run.
   */
  async function jsonAnswer<T>(system: string, text: string, images: { base64: string; mediaType: string }[], schema: z.ZodType<T>, maxTokens: number) {
    const content = images.length
      ? [{ type: 'text', text }, ...images.map((i) => ({ type: 'image_url', image_url: { url: `data:${i.mediaType};base64,${i.base64}` } }))]
      : text;
    const usage: Usage = { model: cfg.model, inputTokens: 0, outputTokens: 0 };
    let lastError: unknown;
    for (let attempt = 0; attempt < 2; attempt++) {
      const res = await post({
        messages: [
          { role: 'system', content: system },
          { role: 'user', content },
        ],
        temperature: 0.2,
        top_p: 0.9,
        max_tokens: maxTokens,
      });
      const json = (await res.json()) as { choices?: { message?: { content?: string } }[]; usage?: { prompt_tokens?: number; completion_tokens?: number } };
      usage.inputTokens += json.usage?.prompt_tokens ?? 0;
      usage.outputTokens += json.usage?.completion_tokens ?? 0;
      try {
        return { result: schema.parse(extractJson(json.choices?.[0]?.message?.content ?? '')), usage };
      } catch (e) {
        lastError = e;
      }
    }
    throw new Error(`Model reply was not valid JSON: ${(lastError as Error)?.message}`);
  }

  return {
    id: 'nvidia',

    async recognizeMeal(input) {
      const text = mealUserText({ text: input.text, note: input.note, dietPref: input.dietPref, angles: input.images.map((i) => i.angle) });
      return jsonAnswer(MEAL_PROMPT, text, input.images, mealRecognitionSchema, 2500);
    },

    async compareLeftovers(input) {
      return jsonAnswer(LEFTOVERS_PROMPT, leftoversUserText(input.items), [input.image], leftoversSchema, 600);
    },

    async recognizeFood(input) {
      const content: unknown[] = [];
      const hint = [input.text ? `Description: ${input.text}` : null, input.dietPref ? `The member's diet preference: ${input.dietPref}.` : null].filter(Boolean).join('\n');
      content.push({ type: 'text', text: hint || 'Identify the foods in this meal.' });
      if (input.image) content.push({ type: 'image_url', image_url: { url: `data:${input.image.mediaType};base64,${input.image.base64}` } });

      const usage: Usage = { model: cfg.model, inputTokens: 0, outputTokens: 0 };
      let lastError: unknown;
      for (let attempt = 0; attempt < 2; attempt++) {
        const res = await post({
          messages: [
            { role: 'system', content: FOOD_PROMPT },
            { role: 'user', content: input.image ? content : (content[0] as { text: string }).text },
          ],
          temperature: 0.6,
          top_p: 0.95,
          max_tokens: 1200,
        });
        const json = (await res.json()) as { choices?: { message?: { content?: string } }[]; usage?: { prompt_tokens?: number; completion_tokens?: number } };
        usage.inputTokens += json.usage?.prompt_tokens ?? 0;
        usage.outputTokens += json.usage?.completion_tokens ?? 0;
        try {
          const result: FoodRecognitionResult = foodResultSchema.parse(extractJson(json.choices?.[0]?.message?.content ?? ''));
          return { result, usage };
        } catch (e) {
          lastError = e;
        }
      }
      throw new Error(`Food recognition reply was not valid JSON: ${(lastError as Error)?.message}`);
    },

    async complete(req: CompletionRequest) {
      const res = await post(
        {
          messages: [
            { role: 'system', content: req.system },
            { role: 'user', content: req.prompt },
          ],
          temperature: 0.6,
          top_p: 0.95,
          max_tokens: req.maxTokens,
        },
        req.timeoutMs,
      );
      const json = (await res.json()) as { choices?: { message?: { content?: string | null } }[]; usage?: { prompt_tokens?: number; completion_tokens?: number } };
      const text = (json.choices?.[0]?.message?.content ?? '').trim();
      if (!text) throw new Error('Empty reply from the model');
      return { text, usage: { model: cfg.model, inputTokens: json.usage?.prompt_tokens ?? 0, outputTokens: json.usage?.completion_tokens ?? 0 } };
    },

    async *chat(req: ChatTurnRequest): AsyncIterable<ChatEvent> {
      const messages: OpenAiMessage[] = [{ role: 'system', content: req.system }, ...toMessages(req.history)];
      const tools = req.tools.map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.inputSchema } }));
      const usage: Usage = { model: cfg.model, inputTokens: 0, outputTokens: 0 };
      // Everything shown to the member across rounds, saved as one reply.
      let full = '';

      // A few rounds of tool use at most, then the answer.
      for (let round = 0; round < 5; round++) {
        const res = await post({ messages, tools, tool_choice: 'auto', stream: true, stream_options: { include_usage: true }, temperature: 0.7, top_p: 0.95, max_tokens: 1500 });
        let text = '';
        const calls: { id: string; name: string; args: string }[] = [];
        for await (const chunk of sse(res)) {
          const c = chunk as {
            choices?: { delta?: { content?: string | null; tool_calls?: { index: number; id?: string; function?: { name?: string; arguments?: string } }[] } }[];
            usage?: { prompt_tokens?: number; completion_tokens?: number } | null;
          };
          if (c.usage) {
            usage.inputTokens += c.usage.prompt_tokens ?? 0;
            usage.outputTokens += c.usage.completion_tokens ?? 0;
          }
          const delta = c.choices?.[0]?.delta;
          if (delta?.content) {
            // A sentence before a tool call ("Let me check…") gets its own paragraph.
            const piece = !text && full ? `

${delta.content}` : delta.content;
            text += delta.content;
            full += piece;
            yield { type: 'text', text: piece };
          }
          for (const tc of delta?.tool_calls ?? []) {
            const slot = (calls[tc.index] ??= { id: '', name: '', args: '' });
            if (tc.id) slot.id = tc.id;
            if (tc.function?.name) slot.name += tc.function.name;
            if (tc.function?.arguments) slot.args += tc.function.arguments;
          }
        }
        const real = calls.filter((c) => c && c.name);
        if (!real.length) {
          yield { type: 'done', usage, content: { role: 'assistant', content: full } };
          return;
        }
        messages.push({
          role: 'assistant',
          content: text || null,
          tool_calls: real.map((c, i) => ({ id: c.id || `call_${round}_${i}`, type: 'function', function: { name: c.name, arguments: c.args || '{}' } })),
        });
        for (const [i, c] of real.entries()) {
          let input: unknown = {};
          try {
            input = c.args ? JSON.parse(c.args) : {};
          } catch {
            input = {};
          }
          const id = c.id || `call_${round}_${i}`;
          yield { type: 'tool_call', id, name: c.name, input };
          let output: unknown;
          try {
            output = await req.runTool(c.name, input);
          } catch (e) {
            output = { error: (e as Error).message };
          }
          messages.push({ role: 'tool', tool_call_id: id, content: JSON.stringify(output ?? null) });
        }
      }
      yield { type: 'done', usage, content: { role: 'assistant', content: 'Sorry, I could not finish that. Please try asking in a simpler way.' } };
    },
  };
}

/** Server-sent events from a fetch response, as parsed JSON objects. */
async function* sse(res: Response): AsyncIterable<unknown> {
  if (!res.body) return;
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    let nl: number;
    while ((nl = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (!line.startsWith('data:')) continue;
      const data = line.slice(5).trim();
      if (data === '[DONE]') return;
      try {
        yield JSON.parse(data);
      } catch {
        // Ignore keep-alive or partial lines.
      }
    }
  }
}
