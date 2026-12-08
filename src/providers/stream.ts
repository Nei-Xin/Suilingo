import type { ProviderProfile } from '@/shared/types';
import { ProviderError, type TranslateParams, type ProviderStreamCallbacks, type TranslationProvider } from './types';

export async function consumeSseStream(
  body: ReadableStream<Uint8Array>,
  onEventData: (data: string) => void,
  signal: AbortSignal,
): Promise<void> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  try {
    while (true) {
      if (signal.aborted) {
        throw new ProviderError('ABORTED', 'Request aborted');
      }
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? '';

      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line || line.startsWith(':')) continue;
        if (line.startsWith('data:')) {
          const payload = line.slice(5).trim();
          if (payload === '[DONE]') return;
          if (payload) onEventData(payload);
        }
      }
    }

    const tail = buffer + decoder.decode();
    for (const rawLine of tail.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (line.startsWith('data:')) {
        const payload = line.slice(5).trim();
        if (payload && payload !== '[DONE]') onEventData(payload);
      }
    }
  } finally {
    reader.releaseLock();
  }
}

export abstract class StreamingProvider implements TranslationProvider {
  abstract translateStream(profile: ProviderProfile, params: TranslateParams,
    callbacks: ProviderStreamCallbacks, signal: AbortSignal): Promise<string>;

  async testConnection(
    profile: ProviderProfile,
    signal: AbortSignal,
  ) {
    const start = performance.now();
    const sample = await this.translateStream(
      profile,
      { mode: 'reading', text: '你好', targetLang: 'en' },
      { onDelta: () => {} },
      signal,
    );
    return {
      latencyMs: Math.round(performance.now() - start),
      sample: sample.trim(),
    };
  }
}

interface ResponseFormat {
  emptyText: string;
  emptyStream: string;
  jsonError: string;
  networkError: string;
  httpError: (status: number, body: string) => ProviderError;
  text: (json: unknown, streaming: boolean) => string;
}

function networkFailure(err: unknown, signal: AbortSignal, message: string): ProviderError {
  if (err instanceof ProviderError) return err;
  if (signal.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
    return new ProviderError('ABORTED', 'Request aborted');
  }
  return new ProviderError('NETWORK_ERROR', `${message}: ${(err as Error).message}`);
}

export async function requestTranslation(url: string, body: object, headers: Record<string, string>,
  format: ResponseFormat, callbacks: ProviderStreamCallbacks, signal: AbortSignal): Promise<string> {
  let response: Response;
  try {
    response = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body), signal });
  } catch (err) {
    throw networkFailure(err, signal, format.networkError);
  }
  if (!response.ok) throw format.httpError(response.status, await response.text().catch(() => ''));

  if (response.headers.get('content-type')?.toLowerCase().includes('application/json')) {
    let json: unknown;
    try {
      json = await response.json();
    } catch (err) {
      throw new ProviderError('PROVIDER_ERROR', `${format.jsonError}: ${(err as Error).message}`);
    }
    const text = format.text(json, false);
    if (!text.trim()) throw new ProviderError('PROVIDER_ERROR', format.emptyText);
    callbacks.onDelta(text, text);
    return text;
  }

  if (!response.body) throw new ProviderError('PROVIDER_ERROR', format.emptyStream);
  let fullText = '';
  try {
    await consumeSseStream(response.body, (payload) => {
      try {
        const delta = format.text(JSON.parse(payload), true);
        if (delta) {
          fullText += delta;
          callbacks.onDelta(delta, fullText);
        }
      } catch {
        // SSE also permits non-JSON control events.
      }
    }, signal);
  } catch (err) {
    throw networkFailure(err, signal, '读取流式响应失败');
  }
  if (!fullText.trim()) throw new ProviderError('PROVIDER_ERROR', format.emptyText);
  return fullText;
}
