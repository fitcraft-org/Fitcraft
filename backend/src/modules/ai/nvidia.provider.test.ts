import { describe, expect, it } from 'vitest';

import { createNvidiaProvider, extractJson } from './nvidia.provider';
import type { ChatEvent } from './provider';

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
const stream = (chunks: unknown[]) =>
  new Response(chunks.map((c) => `data: ${JSON.stringify(c)}\n\n`).join('') + 'data: [DONE]\n\n', { status: 200, headers: { 'Content-Type': 'text/event-stream' } });

describe('NVIDIA provider', () => {
  it('reads JSON from a reply even inside a code fence', () => {
    expect(extractJson('Here you go:\n```json\n{"a":1}\n```')).toEqual({ a: 1 });
    expect(() => extractJson('no json here')).toThrow();
  });

  it('sends the photo as an image and returns validated items with usage', async () => {
    const sent: { url: string; body: Record<string, unknown> }[] = [];
    const provider = createNvidiaProvider({
      apiKey: 'nvapi-test',
      baseUrl: 'https://example.test/v1/',
      model: 'nvidia/nemotron-test',
      fetch: (async (url: string, init: RequestInit) => {
        sent.push({ url, body: JSON.parse(String(init.body)) });
        return json({
          choices: [{ message: { content: '{"notFood":false,"items":[{"name":"Dal tadka","localName":"Toor dal","preparation":"tempered","estQuantity":1,"estUnit":"katori","estGrams":150,"confidence":"high"}],"clarifyingQuestions":[]}' } }],
          usage: { prompt_tokens: 900, completion_tokens: 80 },
        });
      }) as typeof fetch,
    });
    const r = await provider.recognizeFood({ image: { base64: 'AAAA', mediaType: 'image/jpeg' }, dietPref: 'vegetarian' });
    expect(sent[0]!.url).toBe('https://example.test/v1/chat/completions');
    expect(sent[0]!.body.model).toBe('nvidia/nemotron-test');
    const user = (sent[0]!.body.messages as { role: string; content: { type: string; image_url?: { url: string } }[] }[])[1]!;
    expect(user.content.some((p) => p.type === 'image_url' && p.image_url!.url === 'data:image/jpeg;base64,AAAA')).toBe(true);
    expect(r.result.items[0]).toMatchObject({ name: 'Dal tadka', estGrams: 150, confidence: 'high' });
    expect(r.usage).toEqual({ model: 'nvidia/nemotron-test', inputTokens: 900, outputTokens: 80 });
  });

  it('asks again once when the reply is not JSON, then gives up', async () => {
    let calls = 0;
    const provider = createNvidiaProvider({
      apiKey: 'k',
      baseUrl: 'https://example.test/v1',
      model: 'm',
      fetch: (async () => {
        calls++;
        return json({ choices: [{ message: { content: 'I think it is rice.' } }] });
      }) as unknown as typeof fetch,
    });
    await expect(provider.recognizeFood({ text: 'rice' })).rejects.toThrow(/not valid JSON/);
    expect(calls).toBe(2);
  });

  it('streams text, runs a tool call, then streams the answer', async () => {
    const replies = [
      stream([
        { choices: [{ delta: { tool_calls: [{ index: 0, id: 'c1', function: { name: 'get_day', arguments: '{"date":' } }] } }] },
        { choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: '"2026-10-29"}' } }] } }] },
        { choices: [], usage: { prompt_tokens: 100, completion_tokens: 10 } },
      ]),
      stream([{ choices: [{ delta: { content: 'You moved ' } }] }, { choices: [{ delta: { content: '33 minutes.' } }] }, { choices: [], usage: { prompt_tokens: 150, completion_tokens: 8 } }]),
    ];
    const bodies: Record<string, unknown>[] = [];
    const provider = createNvidiaProvider({
      apiKey: 'k',
      baseUrl: 'https://example.test/v1',
      model: 'm',
      fetch: (async (_u: string, init: RequestInit) => {
        bodies.push(JSON.parse(String(init.body)));
        return replies.shift()!;
      }) as typeof fetch,
    });
    const ran: unknown[] = [];
    const events: ChatEvent[] = [];
    for await (const e of provider.chat({
      system: 'sys',
      history: [{ role: 'user', content: 'How was my day?' }],
      tools: [{ name: 'get_day', description: 'Read a day', inputSchema: { type: 'object' } }],
      runTool: async (_name, input) => {
        ran.push(input);
        return { movingMinutes: 33 };
      },
    })) {
      events.push(e);
    }
    expect(ran).toEqual([{ date: '2026-10-29' }]);
    expect(events.filter((e) => e.type === 'text').map((e) => (e as { text: string }).text).join('')).toBe('You moved 33 minutes.');
    const done = events.at(-1)!;
    expect(done).toMatchObject({ type: 'done', usage: { inputTokens: 250, outputTokens: 18 }, content: { role: 'assistant', content: 'You moved 33 minutes.' } });
    // The second request carries the tool result back to the model.
    const second = bodies[1]!.messages as { role: string; tool_call_id?: string; content: unknown }[];
    expect(second.at(-1)).toMatchObject({ role: 'tool', tool_call_id: 'c1', content: '{"movingMinutes":33}' });
    expect(bodies[0]!.chat_template_kwargs).toEqual({ enable_thinking: false });
  });

  it('completes a short text without tools or streaming', async () => {
    const bodies: Record<string, unknown>[] = [];
    const provider = createNvidiaProvider({
      apiKey: 'k',
      baseUrl: 'https://example.test/v1',
      model: 'm',
      fetch: (async (_u: string, init: RequestInit) => {
        bodies.push(JSON.parse(String(init.body)));
        return json({ choices: [{ message: { content: '  A steady week.  ' } }], usage: { prompt_tokens: 60, completion_tokens: 9 } });
      }) as typeof fetch,
    });
    const r = await provider.complete({ system: 'sys', prompt: 'facts', maxTokens: 200 });
    expect(r).toEqual({ text: 'A steady week.', usage: { model: 'm', inputTokens: 60, outputTokens: 9 } });
    expect(bodies[0]).toMatchObject({ max_tokens: 200, messages: [{ role: 'system', content: 'sys' }, { role: 'user', content: 'facts' }] });
    expect(bodies[0]!.tools).toBeUndefined();
    expect(bodies[0]!.stream).toBeUndefined();
  });

  it('rejects an empty completion', async () => {
    const provider = createNvidiaProvider({
      apiKey: 'k',
      baseUrl: 'https://example.test/v1',
      model: 'm',
      fetch: (async () => json({ choices: [{ message: { content: '' } }] })) as unknown as typeof fetch,
    });
    await expect(provider.complete({ system: 's', prompt: 'p', maxTokens: 50 })).rejects.toThrow(/Empty reply/);
  });
});
