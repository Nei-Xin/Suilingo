import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildMessages,
  GeminiProvider,
  OpenAICompatibleProvider,
  ProviderError,
} from '@/providers';

function makeSseResponse(chunks: string[], status = 200): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(encoder.encode(chunk));
      }
      controller.close();
    },
  });
  return new Response(stream, {
    status,
    headers: { 'Content-Type': 'text/event-stream' },
  });
}

describe('BYOK Translation Providers', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('streams OpenAI-compatible SSE chunks and returns full text', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      makeSseResponse([
        'data: {"choices":[{"delta":{"content":"Hello"}}]}\n\n',
        'data: {"choices":[{"delta":{"content":" world"}}]}\n\n',
        'data: [DONE]\n\n',
      ]),
    );

    const provider = new OpenAICompatibleProvider();
    const deltas: string[] = [];
    const result = await provider.translateStream(
      {
        type: 'openai-compatible',
        baseUrl: 'https://api.openai.com/v1',
        apiKey: 'sk-test',
        model: 'gpt-4o-mini',
      },
      { mode: 'compose', text: '你好世界', targetLang: 'en', tone: 'natural' },
      { onDelta: (d) => deltas.push(d) },
      new AbortController().signal,
    );

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(deltas).toEqual(['Hello', ' world']);
    expect(result).toBe('Hello world');
  });

  it('maps OpenAI 401 to AUTH_ERROR and missing key to NO_API_KEY', async () => {
    const provider = new OpenAICompatibleProvider();
    await expect(
      provider.translateStream(
        {
          type: 'openai-compatible',
          baseUrl: 'https://api.openai.com/v1',
          apiKey: '',
          model: 'gpt-4o-mini',
        },
        { mode: 'reading', text: 'Hi', targetLang: 'zh-CN' },
        { onDelta: () => {} },
        new AbortController().signal,
      ),
    ).rejects.toMatchObject({ code: 'NO_API_KEY' });

    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ error: { message: 'Invalid API key' } }), { status: 401 }),
    );
    await expect(
      provider.translateStream(
        {
          type: 'openai-compatible',
          baseUrl: 'https://api.openai.com/v1',
          apiKey: 'sk-bad',
          model: 'gpt-4o-mini',
        },
        { mode: 'reading', text: 'Hi', targetLang: 'zh-CN' },
        { onDelta: () => {} },
        new AbortController().signal,
      ),
    ).rejects.toBeInstanceOf(ProviderError);
  });

  it('streams Gemini SSE chunks accurately', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      makeSseResponse([
        'data: {"candidates":[{"content":{"parts":[{"text":"Good "}]}}]}\n\n',
        'data: {"candidates":[{"content":{"parts":[{"text":"morning"}]}}]}\n\n',
      ]),
    );

    const provider = new GeminiProvider();
    const deltas: string[] = [];
    const result = await provider.translateStream(
      {
        type: 'gemini',
        baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
        apiKey: 'gm-test',
        model: 'gemini-2.5-flash',
      },
      { mode: 'reading', text: '早上好', targetLang: 'en' },
      { onDelta: (d) => deltas.push(d) },
      new AbortController().signal,
    );

    expect(deltas).toEqual(['Good ', 'morning']);
    expect(result).toBe('Good morning');
  });

  it('handles non-streaming OpenAI application/json responses gracefully', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({ choices: [{ message: { content: 'Hello there!' } }] }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    const provider = new OpenAICompatibleProvider();
    const deltas: string[] = [];
    const result = await provider.translateStream(
      {
        type: 'openai-compatible',
        baseUrl: 'https://api.openai.com/v1',
        apiKey: 'sk-test',
        model: 'gpt-4o-mini',
      },
      { mode: 'compose', text: '你好呀', targetLang: 'en' },
      { onDelta: (d) => deltas.push(d) },
      new AbortController().signal,
    );

    expect(deltas).toEqual(['Hello there!']);
    expect(result).toBe('Hello there!');
  });

  it('filters Gemini thinking parts and rejects empty outputs', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      makeSseResponse([
        'data: {"candidates":[{"content":{"parts":[{"text":"internal thought","thought":true}]}}]}\n\n',
        'data: {"candidates":[{"content":{"parts":[{"text":"Hello"}]}}]}\n\n',
      ]),
    );

    const provider = new GeminiProvider();
    const result = await provider.translateStream(
      {
        type: 'gemini',
        baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
        apiKey: 'gm-test',
        model: 'gemini-2.5-flash',
      },
      { mode: 'compose', text: '你好', targetLang: 'en' },
      { onDelta: () => {} },
      new AbortController().signal,
    );
    expect(result).toBe('Hello');

    vi.spyOn(globalThis, 'fetch').mockResolvedValue(makeSseResponse(['data: [DONE]\n\n']));
    await expect(
      provider.translateStream(
        {
          type: 'gemini',
          baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
          apiKey: 'gm-test',
          model: 'gemini-2.5-flash',
        },
        { mode: 'compose', text: '你好', targetLang: 'en' },
        { onDelta: () => {} },
        new AbortController().signal,
      ),
    ).rejects.toBeInstanceOf(ProviderError);
  });

  it('uses default compose tone when empty and injects user-specified custom tone', () => {
    const def = buildMessages({ mode: 'compose', text: '你好', targetLang: 'en', tone: '' });
    expect(def.system).toContain('Use natural, idiomatic phrasing');

    const custom = buildMessages({
      mode: 'compose',
      text: '你好',
      targetLang: 'en',
      tone: '简洁礼貌的商务邮件风格',
    });
    expect(custom.system).toContain('Follow this user-specified tone and style: 简洁礼貌的商务邮件风格');
  });
});
