import type { ProviderProfile } from '@/shared/types';
import { buildMessages } from './prompts';
import {
  isLocalBaseUrl,
  ProviderError,
  type ProviderStreamCallbacks,
  type TestConnectionResult,
  type TranslateParams,
  type TranslationProvider,
} from './types';

function mapHttpError(status: number, bodyText: string): ProviderError {
  let detail = bodyText.slice(0, 240);
  try {
    const parsed = JSON.parse(bodyText) as { error?: { message?: string }; message?: string };
    detail = parsed?.error?.message ?? parsed?.message ?? detail;
  } catch {
    // keep text snippet
  }

  if (status === 401 || status === 403) {
    return new ProviderError('AUTH_ERROR', `API Key 无效或无权限 (${status}): ${detail}`);
  }
  if (status === 429) {
    return new ProviderError('RATE_LIMIT', `请求频率受限 (${status}): ${detail}`);
  }
  return new ProviderError('PROVIDER_ERROR', `服务端返回错误 (${status}): ${detail}`);
}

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

export class OpenAICompatibleProvider implements TranslationProvider {
  private endpoint(baseUrl: string): string {
    const clean = baseUrl.replace(/\/+$/, '');
    return clean.endsWith('/chat/completions') ? clean : `${clean}/chat/completions`;
  }

  async translateStream(
    profile: ProviderProfile,
    params: TranslateParams,
    callbacks: ProviderStreamCallbacks,
    signal: AbortSignal,
  ): Promise<string> {
    if (!profile.apiKey.trim() && !isLocalBaseUrl(profile.baseUrl)) {
      throw new ProviderError('NO_API_KEY', '请先在扩展设置中配置 API Key');
    }

    const { system, user } = buildMessages(params);
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (profile.apiKey.trim()) {
      headers.Authorization = `Bearer ${profile.apiKey.trim()}`;
    }

    let response: Response;
    try {
      response = await fetch(this.endpoint(profile.baseUrl), {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model: profile.model.trim(),
          stream: true,
          temperature: 0.2,
          messages: [
            { role: 'system', content: system },
            { role: 'user', content: user },
          ],
        }),
        signal,
      });
    } catch (err) {
      if (signal.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
        throw new ProviderError('ABORTED', 'Request aborted');
      }
      throw new ProviderError(
        'NETWORK_ERROR',
        `网络请求失败，请检查 Base URL 或网络连通性: ${(err as Error).message}`,
      );
    }

    if (!response.ok) {
      const text = await response.text().catch(() => '');
      throw mapHttpError(response.status, text);
    }

    const contentType = (response.headers.get('content-type') || '').toLowerCase();
    if (contentType.includes('application/json')) {
      let json: {
        choices?: Array<{ message?: { content?: string }; text?: string }>;
      };
      try {
        json = (await response.json()) as typeof json;
      } catch (err) {
        throw new ProviderError('PROVIDER_ERROR', `解析响应 JSON 失败: ${(err as Error).message}`);
      }
      const text = json.choices?.[0]?.message?.content ?? json.choices?.[0]?.text ?? '';
      if (!text.trim()) {
        throw new ProviderError('PROVIDER_ERROR', '模型返回内容为空，请检查模型名称或 API 配置');
      }
      callbacks.onDelta(text, text);
      return text;
    }

    if (!response.body) {
      throw new ProviderError('PROVIDER_ERROR', '响应流为空');
    }

    let fullText = '';
    try {
      await consumeSseStream(
        response.body,
        (payload) => {
          try {
            const json = JSON.parse(payload) as {
              choices?: Array<{ delta?: { content?: string }; message?: { content?: string } }>;
            };
            const delta =
              json.choices?.[0]?.delta?.content ?? json.choices?.[0]?.message?.content ?? '';
            if (delta) {
              fullText += delta;
              callbacks.onDelta(delta, fullText);
            }
          } catch {
            // ignore non-JSON SSE control events
          }
        },
        signal,
      );
    } catch (err) {
      if (err instanceof ProviderError) throw err;
      if (signal.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
        throw new ProviderError('ABORTED', 'Request aborted');
      }
      throw new ProviderError('NETWORK_ERROR', `读取流式响应失败: ${(err as Error).message}`);
    }

    if (!fullText.trim()) {
      throw new ProviderError('PROVIDER_ERROR', '模型返回内容为空，请检查模型名称或 API 配置');
    }

    return fullText;
  }

  async testConnection(
    profile: ProviderProfile,
    signal: AbortSignal,
  ): Promise<TestConnectionResult> {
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
