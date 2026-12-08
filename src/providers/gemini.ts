import type { ProviderProfile } from '@/shared/types';
import { consumeSseStream } from './openai-compatible';
import { buildMessages } from './prompts';
import {
  ProviderError,
  type ProviderStreamCallbacks,
  type TestConnectionResult,
  type TranslateParams,
  type TranslationProvider,
} from './types';

function mapGeminiError(status: number, bodyText: string): ProviderError {
  let detail = bodyText.slice(0, 240);
  try {
    const parsed = JSON.parse(bodyText) as { error?: { message?: string } };
    detail = parsed?.error?.message ?? detail;
  } catch {
    // keep raw snippet
  }
  if (status === 400 && /api key/i.test(detail)) {
    return new ProviderError('AUTH_ERROR', `Gemini API Key 无效: ${detail}`);
  }
  if (status === 401 || status === 403) {
    return new ProviderError('AUTH_ERROR', `Gemini 鉴权失败 (${status}): ${detail}`);
  }
  if (status === 429) {
    return new ProviderError('RATE_LIMIT', `Gemini 配额或频率受限 (${status}): ${detail}`);
  }
  return new ProviderError('PROVIDER_ERROR', `Gemini 接口错误 (${status}): ${detail}`);
}

export class GeminiProvider implements TranslationProvider {
  private endpoint(baseUrl: string, model: string, apiKey: string): string {
    const cleanBase = baseUrl.replace(/\/+$/, '');
    const cleanModel = model.replace(/^models\//, '');
    return `${cleanBase}/models/${encodeURIComponent(cleanModel)}:streamGenerateContent?alt=sse&key=${encodeURIComponent(apiKey.trim())}`;
  }

  async translateStream(
    profile: ProviderProfile,
    params: TranslateParams,
    callbacks: ProviderStreamCallbacks,
    signal: AbortSignal,
  ): Promise<string> {
    if (!profile.apiKey.trim()) {
      throw new ProviderError('NO_API_KEY', '请先配置 Gemini API Key');
    }

    const { system, user } = buildMessages(params);
    let response: Response;
    try {
      response = await fetch(this.endpoint(profile.baseUrl, profile.model, profile.apiKey), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: {
            parts: [{ text: system }],
          },
          contents: [
            {
              role: 'user',
              parts: [{ text: user }],
            },
          ],
          generationConfig: {
            temperature: 0.2,
          },
        }),
        signal,
      });
    } catch (err) {
      if (signal.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
        throw new ProviderError('ABORTED', 'Request aborted');
      }
      throw new ProviderError('NETWORK_ERROR', `网络请求失败: ${(err as Error).message}`);
    }

    if (!response.ok) {
      const text = await response.text().catch(() => '');
      throw mapGeminiError(response.status, text);
    }

    const extractPartsText = (
      candidates?: Array<{
        content?: { parts?: Array<{ text?: string; thought?: boolean }> };
      }>,
    ): string => {
      const parts = candidates?.[0]?.content?.parts ?? [];
      return parts
        .filter((p) => p.thought !== true)
        .map((p) => p.text ?? '')
        .join('');
    };

    const contentType = (response.headers.get('content-type') || '').toLowerCase();
    if (contentType.includes('application/json')) {
      let json: unknown;
      try {
        json = await response.json();
      } catch (err) {
        throw new ProviderError('PROVIDER_ERROR', `解析 Gemini JSON 失败: ${(err as Error).message}`);
      }
      const list = Array.isArray(json) ? json : [json];
      const text = list
        .map((item) =>
          extractPartsText(
            (item as { candidates?: Array<{ content?: { parts?: Array<{ text?: string; thought?: boolean }> } }> })
              .candidates,
          ),
        )
        .join('');
      if (!text.trim()) {
        throw new ProviderError('PROVIDER_ERROR', 'Gemini 返回内容为空，请检查模型配置');
      }
      callbacks.onDelta(text, text);
      return text;
    }

    if (!response.body) {
      throw new ProviderError('PROVIDER_ERROR', 'Gemini 响应流为空');
    }

    let fullText = '';
    try {
      await consumeSseStream(
        response.body,
        (payload) => {
          try {
            const json = JSON.parse(payload) as {
              candidates?: Array<{
                content?: { parts?: Array<{ text?: string; thought?: boolean }> };
              }>;
            };
            const chunkText = extractPartsText(json.candidates);
            if (chunkText) {
              fullText += chunkText;
              callbacks.onDelta(chunkText, fullText);
            }
          } catch {
            // ignore non-JSON chunks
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
      throw new ProviderError('PROVIDER_ERROR', 'Gemini 返回内容为空，请检查模型配置');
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
