import { useMutation, useQuery } from "@tanstack/react-query"
import { createFileRoute, Link, Outlet, redirect, useRouter } from "@tanstack/react-router"
import { Bot, LogOut, MessageSquare, Users } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { ApiError, apiFetch, meQueryOptions } from "@/lib/api"
import { cn } from "@/lib/utils"

export const Route = createFileRoute("/_authenticated")({
  beforeLoad: async ({ context }) => {
    try {
      const user = await context.queryClient.ensureQueryData(meQueryOptions)
      return { user }
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) throw redirect({ to: "/login" })
      throw error
    }
  },
  component: AuthenticatedLayout,
})

function NavLink({ to, children }: { to: "/" | "/admin/users"; children: React.ReactNode }) {
  return (
    <Link
      to={to}
      className="inline-flex h-8 items-center gap-2 rounded-md px-3 text-sm text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
      activeProps={{ className: "bg-accent text-foreground" }}
      activeOptions={{ exact: to === "/" }}
    >
      {children}
    </Link>
  )
}

function AuthenticatedLayout() {
  const router = useRouter()
  const { queryClient } = Route.useRouteContext()
  const { data: user } = useQuery(meQueryOptions)
  const logout = useMutation({
    mutationFn: () => apiFetch<void>("/api/auth/logout", { method: "POST" }),
    onSettled: async () => {
      queryClient.clear()
      await router.navigate({ to: "/login" })
    },
  })

  return (
    <div className="flex h-dvh min-h-[36rem] flex-col bg-background">
      <header className="flex h-14 shrink-0 items-center border-b px-3 sm:px-5">
        <Link to="/" className="mr-3 flex items-center gap-2 font-semibold tracking-tight sm:mr-6">
          <span className="grid size-8 place-items-center rounded-lg bg-primary text-primary-foreground">
            <Bot className="size-4" />
          </span>
          <span className="hidden sm:inline">Harness</span>
        </Link>
        <nav className="flex items-center gap-1">
          <NavLink to="/">
            <MessageSquare /> Chat
          </NavLink>
          {user?.is_admin ? (
            <NavLink to="/admin/users">
              <Users /> Users
            </NavLink>
          ) : null}
        </nav>
        <div className="ml-auto flex items-center gap-2">
          <Badge className={cn("hidden sm:inline-flex", user?.is_admin && "bg-muted")}>
            {user?.username}
            {user?.is_admin ? " · Admin" : ""}
          </Badge>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Sign out"
            title="Sign out"
            onClick={() => logout.mutate()}
            disabled={logout.isPending}
          >
            <LogOut />
          </Button>
        </div>
      </header>
      <main className="min-h-0 flex-1">
        <Outlet />
      </main>
    </div>
  )
}
