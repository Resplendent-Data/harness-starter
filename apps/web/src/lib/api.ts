import { queryOptions } from "@tanstack/react-query"

export type User = {
  id: string
  username: string
  is_admin: boolean
  is_active: boolean
  created_at: string
}

export type Conversation = {
  id: string
  title: string
  created_at: string
  updated_at: string
}

export type Message = {
  id: string
  conversation_id: string
  role: "user" | "assistant"
  content: string
  position: number
  created_at: string
}

export type StreamEvent =
  | { type: "start"; user_message: Message }
  | { type: "token"; content: string }
  | { type: "done"; message: Message }
  | { type: "error"; message: string }

export class ApiError extends Error {
  status: number

  constructor(status: number, message: string) {
    super(message)
    this.name = "ApiError"
    this.status = status
  }
}

async function responseError(response: Response): Promise<ApiError> {
  let message = `Request failed (${response.status})`
  try {
    const body = (await response.json()) as { detail?: string }
    if (body.detail) message = body.detail
  } catch {
    // Keep the status-based fallback when an upstream returns non-JSON.
  }
  return new ApiError(response.status, message)
}

export async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    credentials: "same-origin",
    ...init,
    headers: {
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...init?.headers,
    },
  })
  if (!response.ok) throw await responseError(response)
  if (response.status === 204) return undefined as T
  return (await response.json()) as T
}

export const meQueryOptions = queryOptions({
  queryKey: ["me"],
  queryFn: () => apiFetch<User>("/api/auth/me"),
  retry: false,
  staleTime: 30_000,
})

export const conversationsQueryOptions = queryOptions({
  queryKey: ["conversations"],
  queryFn: () => apiFetch<Conversation[]>("/api/conversations"),
})

export function messagesQueryOptions(conversationId: string | undefined) {
  return queryOptions({
    queryKey: ["messages", conversationId],
    queryFn: () => apiFetch<Message[]>(`/api/conversations/${conversationId}/messages`),
    enabled: Boolean(conversationId),
  })
}

export async function streamChat(
  conversationId: string,
  content: string,
  onEvent: (event: StreamEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  const response = await fetch(`/api/conversations/${conversationId}/messages`, {
    method: "POST",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ content }),
    signal,
  })
  if (!response.ok) throw await responseError(response)
  if (!response.body) throw new ApiError(500, "This browser did not provide a response stream.")

  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ""

  while (true) {
    const { done, value } = await reader.read()
    buffer += decoder.decode(value, { stream: !done })
    const lines = buffer.split("\n")
    buffer = lines.pop() ?? ""
    for (const line of lines) {
      if (!line.trim()) continue
      const event = JSON.parse(line) as StreamEvent
      onEvent(event)
      if (event.type === "error") throw new ApiError(502, event.message)
    }
    if (done) break
  }

  if (buffer.trim()) {
    const event = JSON.parse(buffer) as StreamEvent
    onEvent(event)
    if (event.type === "error") throw new ApiError(502, event.message)
  }
}
