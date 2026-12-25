export async function apiRequest<T>(
  path: string,
  options: RequestInit & { token?: string | null } = {}
): Promise<T> {
  const { token, headers, ...rest } = options;
  const finalHeaders: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((headers as Record<string, string>) ?? {}),
  };
  if (token) {
    finalHeaders.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(path, {
    ...rest,
    headers: finalHeaders,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const errMsg = (data as { error?: string; reason?: string }).error || (data as { reason?: string }).reason || `Request failed (${res.status})`;
    const err = new Error(errMsg) as Error & { status?: number; payload?: unknown };
    err.status = res.status;
    err.payload = data;
    throw err;
  }
  return data as T;
}

export interface GenieSseHandlers {
  onTextDelta?: (delta: string) => void;
  onToolStart?: (data: { id: string; tool: string; args: Record<string, unknown> }) => void;
  onToolResult?: (data: Record<string, unknown>) => void;
  onCartUpdate?: (data: Record<string, unknown>) => void;
  onPreviewReady?: (data: Record<string, unknown>) => void;
  onOrderPlaced?: (data: Record<string, unknown>) => void;
  onDone?: (data: Record<string, unknown>) => void;
  onError?: (message: string) => void;
}

export async function streamGenieChat(
  token: string,
  message: string,
  handlers: GenieSseHandlers,
  signal?: AbortSignal
): Promise<void> {
  const res = await fetch('/api/genie/chat', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ message }),
    signal,
  });

  if (!res.ok || !res.body) {
    const errData = await res.json().catch(() => ({}));
    handlers.onError?.((errData as { error?: string }).error || `Chat failed (${res.status})`);
    return;
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  const dispatchBlock = (block: string) => {
    const lines = block.split('\n');
    let eventName = 'message';
    let dataRaw = '';
    for (const line of lines) {
      if (line.startsWith('event:')) eventName = line.slice(6).trim();
      else if (line.startsWith('data:')) dataRaw += line.slice(5).trim();
    }
    if (!dataRaw) return;
    let payload: Record<string, unknown>;
    try {
      payload = JSON.parse(dataRaw);
    } catch {
      return;
    }

    switch (eventName) {
      case 'text_delta':
        handlers.onTextDelta?.(String(payload.delta ?? ''));
        break;
      case 'tool_start':
        handlers.onToolStart?.(payload as { id: string; tool: string; args: Record<string, unknown> });
        break;
      case 'tool_result':
        handlers.onToolResult?.(payload);
        break;
      case 'cart_update':
        handlers.onCartUpdate?.(payload);
        break;
      case 'preview_ready':
        handlers.onPreviewReady?.(payload);
        break;
      case 'order_placed':
        handlers.onOrderPlaced?.(payload);
        break;
      case 'done':
        handlers.onDone?.(payload);
        break;
      case 'error':
        handlers.onError?.(String(payload.error ?? 'Unknown error'));
        break;
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const parts = buffer.split('\n\n');
    buffer = parts.pop() ?? '';
    for (const part of parts) {
      if (part.trim()) dispatchBlock(part);
    }
  }
  if (buffer.trim()) dispatchBlock(buffer);
}
