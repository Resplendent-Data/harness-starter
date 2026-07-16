import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { createFileRoute, useNavigate } from "@tanstack/react-router"
import {
  Bot,
  ChevronDown,
  LoaderCircle,
  MessageSquarePlus,
  Send,
  Sparkles,
  Trash2,
  UserRound,
} from "lucide-react"
import { type FormEvent, useEffect, useRef, useState } from "react"

import { Markdown } from "@/components/markdown"
import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"
import {
  ApiError,
  apiFetch,
  type Conversation,
  conversationsQueryOptions,
  type Message,
  messagesQueryOptions,
  streamChat,
} from "@/lib/api"
import { cn } from "@/lib/utils"

type ChatSearch = { conversation?: string }
type PendingReply = { conversationId: string; userContent: string; assistantContent: string }

export const Route = createFileRoute("/_authenticated/")({
  validateSearch: (search: Record<string, unknown>): ChatSearch => ({
    conversation: typeof search.conversation === "string" ? search.conversation : undefined,
  }),
  component: ChatPage,
})

function ConversationList({
  conversations,
  selectedId,
  onSelect,
  onDelete,
}: {
  conversations: Conversation[]
  selectedId?: string
  onSelect: (id: string) => void
  onDelete: (id: string) => void
}) {
  if (!conversations.length) {
    return <p className="px-3 py-6 text-center text-xs text-muted-foreground">No conversations yet</p>
  }
  return (
    <div className="space-y-1">
      {conversations.map((conversation) => (
        <div
          key={conversation.id}
          className={cn(
            "group flex items-center rounded-md pr-1 transition-colors hover:bg-accent",
            selectedId === conversation.id && "bg-accent",
          )}
        >
          <button
            className="min-w-0 flex-1 px-3 py-2.5 text-left"
            onClick={() => onSelect(conversation.id)}
          >
            <span className="block truncate text-sm font-medium">{conversation.title}</span>
            <span className="mt-0.5 block text-xs text-muted-foreground">
              {new Date(conversation.updated_at).toLocaleDateString(undefined, {
                month: "short",
                day: "numeric",
              })}
            </span>
          </button>
          <Button
            variant="ghost"
            size="icon"
            className="size-7 opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
            aria-label={`Delete ${conversation.title}`}
            onClick={() => onDelete(conversation.id)}
          >
            <Trash2 className="size-3.5" />
          </Button>
        </div>
      ))}
    </div>
  )
}

function MessageBubble({ message, streaming = false }: { message: Message; streaming?: boolean }) {
  const isUser = message.role === "user"
  return (
    <article className={cn("flex gap-3", isUser && "justify-end")}>
      {!isUser ? (
        <div className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-lg bg-primary text-primary-foreground">
          <Bot className="size-3.5" />
        </div>
      ) : null}
      <div
        className={cn(
          "max-w-[85%] rounded-2xl px-4 py-2.5 text-sm leading-6 sm:max-w-[75%]",
          isUser ? "rounded-br-md bg-primary text-primary-foreground" : "rounded-bl-md bg-muted",
          streaming && "streaming-cursor",
        )}
      >
        {isUser ? (
          <p className="whitespace-pre-wrap break-words">{message.content}</p>
        ) : (
          <Markdown>{message.content}</Markdown>
        )}
      </div>
      {isUser ? (
        <div className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-lg border bg-background">
          <UserRound className="size-3.5" />
        </div>
      ) : null}
    </article>
  )
}

function ChatPage() {
  const navigate = useNavigate({ from: Route.fullPath })
  const queryClient = useQueryClient()
  const { conversation: selectedId } = Route.useSearch()
  const conversations = useQuery(conversationsQueryOptions)
  const messages = useQuery(messagesQueryOptions(selectedId))
  const [draft, setDraft] = useState("")
  const [pending, setPending] = useState<PendingReply | null>(null)
  const [error, setError] = useState("")
  const messageEnd = useRef<HTMLDivElement>(null)

  const deleteConversation = useMutation({
    mutationFn: (id: string) => apiFetch<void>(`/api/conversations/${id}`, { method: "DELETE" }),
    onSuccess: async (_, id) => {
      if (selectedId === id) await navigate({ search: {}, replace: true })
      await queryClient.invalidateQueries({ queryKey: conversationsQueryOptions.queryKey })
    },
  })

  useEffect(() => {
    messageEnd.current?.scrollIntoView({ behavior: pending ? "smooth" : "auto" })
  }, [messages.data, pending])

  async function sendMessage(content: string) {
    const cleanContent = content.trim()
    if (!cleanContent || pending) return
    setDraft("")
    setError("")

    let conversationId = selectedId
    try {
      if (!conversationId) {
        const conversation = await apiFetch<Conversation>("/api/conversations", {
          method: "POST",
          body: JSON.stringify({ title: "New conversation" }),
        })
        conversationId = conversation.id
        queryClient.setQueryData<Conversation[]>(conversationsQueryOptions.queryKey, (current = []) => [
          conversation,
          ...current,
        ])
        await navigate({ search: { conversation: conversationId }, replace: true })
      }

      setPending({ conversationId, userContent: cleanContent, assistantContent: "" })
      await streamChat(conversationId, cleanContent, (event) => {
        if (event.type === "token") {
          setPending((current) =>
            current ? { ...current, assistantContent: current.assistantContent + event.content } : null,
          )
        }
      })
      await Promise.all([
        queryClient.refetchQueries({ queryKey: ["messages", conversationId] }),
        queryClient.refetchQueries({ queryKey: conversationsQueryOptions.queryKey }),
      ])
    } catch (sendError) {
      setError(sendError instanceof Error ? sendError.message : "Unable to send the message")
      if (conversationId) {
        await queryClient.refetchQueries({ queryKey: ["messages", conversationId] })
        await queryClient.refetchQueries({ queryKey: conversationsQueryOptions.queryKey })
      }
    } finally {
      setPending(null)
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    void sendMessage(draft)
  }

  function onComposerKeyDown(event: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault()
      void sendMessage(draft)
    }
  }

  const visiblePending = pending?.conversationId === selectedId ? pending : null
  const optimisticMessages: Message[] = visiblePending
    ? [
        {
          id: "pending-user",
          conversation_id: visiblePending.conversationId,
          role: "user",
          content: visiblePending.userContent,
          position: Number.MAX_SAFE_INTEGER - 1,
          created_at: new Date().toISOString(),
        },
        {
          id: "pending-assistant",
          conversation_id: visiblePending.conversationId,
          role: "assistant",
          content: visiblePending.assistantContent,
          position: Number.MAX_SAFE_INTEGER,
          created_at: new Date().toISOString(),
        },
      ]
    : []
  const allMessages = [...(messages.data ?? []), ...optimisticMessages]

  return (
    <div className="flex h-full min-h-0 flex-col md:flex-row">
      <aside className="hidden w-72 shrink-0 flex-col border-r bg-muted/25 md:flex">
        <div className="p-3">
          <Button
            variant="outline"
            className="w-full justify-start bg-background"
            onClick={() => navigate({ search: {} })}
          >
            <MessageSquarePlus /> New conversation
          </Button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
          <ConversationList
            conversations={conversations.data ?? []}
            selectedId={selectedId}
            onSelect={(id) => navigate({ search: { conversation: id } })}
            onDelete={(id) => deleteConversation.mutate(id)}
          />
        </div>
      </aside>

      <div className="flex items-center gap-2 border-b p-2 md:hidden">
        <div className="relative min-w-0 flex-1">
          <select
            aria-label="Conversation"
            value={selectedId ?? ""}
            onChange={(event) =>
              navigate({ search: event.target.value ? { conversation: event.target.value } : {} })
            }
            className="h-9 w-full appearance-none rounded-md border bg-background pl-3 pr-9 text-sm outline-none focus:ring-2 focus:ring-ring/30"
          >
            <option value="">New conversation</option>
            {(conversations.data ?? []).map((conversation) => (
              <option key={conversation.id} value={conversation.id}>
                {conversation.title}
              </option>
            ))}
          </select>
          <ChevronDown className="pointer-events-none absolute right-3 top-2.5 size-4 text-muted-foreground" />
        </div>
        <Button variant="outline" size="icon" onClick={() => navigate({ search: {} })}>
          <MessageSquarePlus />
          <span className="sr-only">New conversation</span>
        </Button>
      </div>

      <section className="flex min-h-0 min-w-0 flex-1 flex-col">
        <div className="min-h-0 flex-1 overflow-y-auto">
          {allMessages.length ? (
            <div className="mx-auto w-full max-w-3xl space-y-6 px-4 py-8 sm:px-6">
              {allMessages.map((message) => (
                <MessageBubble
                  key={message.id}
                  message={message}
                  streaming={message.id === "pending-assistant"}
                />
              ))}
              <div ref={messageEnd} />
            </div>
          ) : messages.isLoading && selectedId ? (
            <div className="grid h-full place-items-center">
              <LoaderCircle className="size-5 animate-spin text-muted-foreground" />
            </div>
          ) : (
            <div className="mx-auto flex h-full max-w-2xl flex-col items-center justify-center px-6 py-10 text-center">
              <div className="grid size-12 place-items-center rounded-2xl bg-primary text-primary-foreground shadow-sm">
                <Sparkles className="size-5" />
              </div>
              <h1 className="mt-5 text-2xl font-semibold tracking-tight">What can I help with?</h1>
              <p className="mt-2 max-w-md text-sm leading-6 text-muted-foreground">
                This starter is intentionally tool-free. Customize the system prompt, then add the
                domain capabilities your customer needs.
              </p>
              <div className="mt-7 grid w-full gap-2 sm:grid-cols-2">
                {[
                  "Explain what this AI harness can do",
                  "Help me plan a domain-specific assistant",
                ].map((prompt) => (
                  <button
                    key={prompt}
                    className="rounded-lg border bg-card p-3 text-left text-sm transition-colors hover:bg-accent"
                    onClick={() => setDraft(prompt)}
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="shrink-0 border-t bg-background/95 px-3 py-3 backdrop-blur sm:px-6 sm:py-4">
          <form className="mx-auto max-w-3xl" onSubmit={submit}>
            <div className="relative rounded-xl border bg-background shadow-sm focus-within:ring-2 focus-within:ring-ring/25">
              <Textarea
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                onKeyDown={onComposerKeyDown}
                placeholder="Message the assistant…"
                aria-label="Message"
                className="min-h-12 max-h-40 resize-none border-0 py-3 pl-4 pr-14 shadow-none focus-visible:ring-0"
                disabled={Boolean(pending)}
              />
              <Button
                type="submit"
                size="icon"
                className="absolute bottom-1.5 right-1.5 size-9 rounded-lg"
                disabled={!draft.trim() || Boolean(pending)}
                aria-label="Send message"
              >
                {pending ? <LoaderCircle className="animate-spin" /> : <Send />}
              </Button>
            </div>
            <div className="mt-1.5 flex min-h-4 items-center justify-between px-1">
              {error ? (
                <p role="alert" className="text-xs text-destructive">
                  {error}
                </p>
              ) : (
                <span />
              )}
              <p className="text-[11px] text-muted-foreground">Enter to send · Shift+Enter for a line break</p>
            </div>
          </form>
        </div>
      </section>
    </div>
  )
}
