import { useMutation } from "@tanstack/react-query"
import { createFileRoute, redirect, useNavigate } from "@tanstack/react-router"
import { Bot, LoaderCircle, LockKeyhole } from "lucide-react"
import { type FormEvent, useState } from "react"

import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { ApiError, apiFetch, meQueryOptions, type User } from "@/lib/api"

export const Route = createFileRoute("/login")({
  beforeLoad: async ({ context }) => {
    try {
      await context.queryClient.fetchQuery(meQueryOptions)
      throw redirect({ to: "/" })
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) return
      throw error
    }
  },
  component: LoginPage,
})

function LoginPage() {
  const navigate = useNavigate()
  const { queryClient } = Route.useRouteContext()
  const [username, setUsername] = useState("admin")
  const [password, setPassword] = useState("changeme")
  const [error, setError] = useState("")

  const login = useMutation({
    mutationFn: () =>
      apiFetch<User>("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ username, password }),
      }),
    onSuccess: async (user) => {
      queryClient.setQueryData(meQueryOptions.queryKey, user)
      await navigate({ to: "/" })
    },
    onError: (loginError) => {
      setError(loginError instanceof Error ? loginError.message : "Unable to sign in")
    },
  })

  function submit(event: FormEvent) {
    event.preventDefault()
    setError("")
    login.mutate()
  }

  return (
    <main className="relative grid min-h-screen place-items-center overflow-hidden bg-muted/30 p-6">
      <div className="absolute inset-0 -z-0 bg-[radial-gradient(circle_at_top,white_0%,transparent_55%)]" />
      <div className="relative z-10 w-full max-w-sm">
        <div className="mb-6 flex flex-col items-center text-center">
          <div className="mb-4 grid size-11 place-items-center rounded-xl bg-primary text-primary-foreground shadow-sm">
            <Bot className="size-5" />
          </div>
          <h1 className="text-2xl font-semibold tracking-tight">Custom AI Harness</h1>
          <p className="mt-1 text-sm text-muted-foreground">Sign in to open your workspace.</p>
        </div>
        <Card>
          <CardHeader>
            <CardTitle>Welcome back</CardTitle>
            <CardDescription>Use the seeded account for the first local run.</CardDescription>
          </CardHeader>
          <CardContent>
            <form className="space-y-4" onSubmit={submit}>
              <div className="space-y-2">
                <Label htmlFor="username">Username</Label>
                <Input
                  id="username"
                  autoComplete="username"
                  value={username}
                  onChange={(event) => setUsername(event.target.value)}
                  required
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="password">Password</Label>
                <Input
                  id="password"
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  required
                />
              </div>
              {error ? (
                <p role="alert" className="text-sm text-destructive">
                  {error}
                </p>
              ) : null}
              <Button type="submit" className="w-full" disabled={login.isPending}>
                {login.isPending ? <LoaderCircle className="animate-spin" /> : <LockKeyhole />}
                Sign in
              </Button>
            </form>
          </CardContent>
        </Card>
        <p className="mt-4 text-center text-xs text-muted-foreground">
          Demo credentials are prefilled. Change them before real deployment.
        </p>
      </div>
    </main>
  )
}
