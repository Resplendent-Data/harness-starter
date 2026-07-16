import { createRootRouteWithContext, Outlet } from "@tanstack/react-router"
import { Bot, RotateCcw } from "lucide-react"

import { Button } from "@/components/ui/button"
import type { RouterContext } from "@/router"

function RootError({ error, reset }: { error: Error; reset: () => void }) {
  return (
    <main className="grid min-h-screen place-items-center p-6">
      <div className="max-w-md space-y-4 text-center">
        <div className="mx-auto grid size-11 place-items-center rounded-xl bg-muted">
          <Bot className="size-5" />
        </div>
        <h1 className="text-xl font-semibold">Something went wrong</h1>
        <p className="text-sm text-muted-foreground">{error.message}</p>
        <Button onClick={reset}>
          <RotateCcw /> Try again
        </Button>
      </div>
    </main>
  )
}

export const Route = createRootRouteWithContext<RouterContext>()({
  component: Outlet,
  errorComponent: RootError,
  notFoundComponent: () => (
    <main className="grid min-h-screen place-items-center p-6 text-center">
      <div>
        <p className="text-sm font-medium text-muted-foreground">404</p>
        <h1 className="mt-2 text-2xl font-semibold">Page not found</h1>
        <a className="mt-4 inline-block text-sm underline underline-offset-4" href="/">
          Return to chat
        </a>
      </div>
    </main>
  ),
})
