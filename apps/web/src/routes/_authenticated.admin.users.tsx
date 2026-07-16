import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { createFileRoute, redirect } from "@tanstack/react-router"
import { KeyRound, LoaderCircle, ShieldCheck, UserPlus, UsersRound } from "lucide-react"
import { type FormEvent, useState } from "react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { apiFetch, type User } from "@/lib/api"

export const Route = createFileRoute("/_authenticated/admin/users")({
  beforeLoad: ({ context }) => {
    if (!context.user.is_admin) throw redirect({ to: "/" })
  },
  component: UsersPage,
})

function UsersPage() {
  const queryClient = useQueryClient()
  const users = useQuery({
    queryKey: ["users"],
    queryFn: () => apiFetch<User[]>("/api/users"),
  })
  const [username, setUsername] = useState("")
  const [password, setPassword] = useState("")
  const [isAdmin, setIsAdmin] = useState(false)
  const [resetUser, setResetUser] = useState<User | null>(null)
  const [resetPassword, setResetPassword] = useState("")
  const [notice, setNotice] = useState("")
  const [error, setError] = useState("")

  const createUser = useMutation({
    mutationFn: () =>
      apiFetch<User>("/api/users", {
        method: "POST",
        body: JSON.stringify({ username, password, is_admin: isAdmin }),
      }),
    onSuccess: async (user) => {
      setUsername("")
      setPassword("")
      setIsAdmin(false)
      setError("")
      setNotice(`Created ${user.username}.`)
      await queryClient.invalidateQueries({ queryKey: ["users"] })
    },
    onError: (mutationError) => {
      setNotice("")
      setError(mutationError instanceof Error ? mutationError.message : "Unable to create user")
    },
  })

  const reset = useMutation({
    mutationFn: () =>
      apiFetch<User>(`/api/users/${resetUser?.id}/password`, {
        method: "PUT",
        body: JSON.stringify({ password: resetPassword }),
      }),
    onSuccess: (user) => {
      setResetUser(null)
      setResetPassword("")
      setError("")
      setNotice(`Reset ${user.username}'s password and signed out their active sessions.`)
    },
    onError: (mutationError) => {
      setNotice("")
      setError(mutationError instanceof Error ? mutationError.message : "Unable to reset password")
    },
  })

  function submitCreate(event: FormEvent) {
    event.preventDefault()
    setNotice("")
    setError("")
    createUser.mutate()
  }

  function submitReset(event: FormEvent) {
    event.preventDefault()
    setNotice("")
    setError("")
    reset.mutate()
  }

  return (
    <div className="h-full overflow-y-auto bg-muted/20">
      <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:py-10">
        <div className="mb-7 flex items-start gap-3">
          <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary text-primary-foreground">
            <UsersRound className="size-5" />
          </div>
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">User setup</h1>
            <p className="mt-1 text-sm text-muted-foreground">
              Add local accounts and reset credentials. Chat history remains private to each user.
            </p>
          </div>
        </div>

        {(notice || error) && (
          <div
            role={error ? "alert" : "status"}
            className={`mb-5 rounded-lg border px-4 py-3 text-sm ${
              error ? "border-destructive/30 bg-destructive/5 text-destructive" : "bg-card"
            }`}
          >
            {error || notice}
          </div>
        )}

        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
          <Card className="overflow-hidden">
            <CardHeader>
              <CardTitle>Accounts</CardTitle>
              <CardDescription>{users.data?.length ?? 0} configured users</CardDescription>
            </CardHeader>
            <CardContent className="px-0 pb-0">
              {users.isLoading ? (
                <div className="grid h-32 place-items-center">
                  <LoaderCircle className="animate-spin text-muted-foreground" />
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="border-y bg-muted/40 text-left text-xs text-muted-foreground">
                      <tr>
                        <th className="px-6 py-2.5 font-medium">User</th>
                        <th className="px-4 py-2.5 font-medium">Role</th>
                        <th className="px-6 py-2.5 text-right font-medium">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {(users.data ?? []).map((user) => (
                        <tr key={user.id}>
                          <td className="px-6 py-4">
                            <div className="font-medium">{user.username}</div>
                            <div className="mt-0.5 text-xs text-muted-foreground">
                              Added {new Date(user.created_at).toLocaleDateString()}
                            </div>
                          </td>
                          <td className="px-4 py-4">
                            {user.is_admin ? (
                              <Badge className="gap-1 bg-muted">
                                <ShieldCheck className="size-3" /> Admin
                              </Badge>
                            ) : (
                              <Badge>User</Badge>
                            )}
                          </td>
                          <td className="px-6 py-4 text-right">
                            <Button variant="ghost" size="sm" onClick={() => setResetUser(user)}>
                              <KeyRound /> Reset password
                            </Button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>

          <div className="space-y-6">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <UserPlus className="size-4" /> Add a user
                </CardTitle>
                <CardDescription>Create credentials for a technical user.</CardDescription>
              </CardHeader>
              <CardContent>
                <form className="space-y-4" onSubmit={submitCreate}>
                  <div className="space-y-2">
                    <Label htmlFor="new-username">Username</Label>
                    <Input
                      id="new-username"
                      value={username}
                      onChange={(event) => setUsername(event.target.value)}
                      placeholder="jane.doe"
                      minLength={3}
                      pattern="[a-zA-Z0-9_.-]+"
                      required
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="new-password">Temporary password</Label>
                    <Input
                      id="new-password"
                      type="password"
                      value={password}
                      onChange={(event) => setPassword(event.target.value)}
                      minLength={8}
                      required
                    />
                  </div>
                  <label className="flex cursor-pointer items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={isAdmin}
                      onChange={(event) => setIsAdmin(event.target.checked)}
                      className="size-4 rounded border-input accent-primary"
                    />
                    Administrator access
                  </label>
                  <Button type="submit" className="w-full" disabled={createUser.isPending}>
                    {createUser.isPending ? <LoaderCircle className="animate-spin" /> : <UserPlus />}
                    Create user
                  </Button>
                </form>
              </CardContent>
            </Card>

            {resetUser ? (
              <Card>
                <CardHeader>
                  <CardTitle>Reset {resetUser.username}</CardTitle>
                  <CardDescription>This also signs the user out on every device.</CardDescription>
                </CardHeader>
                <CardContent>
                  <form className="space-y-4" onSubmit={submitReset}>
                    <div className="space-y-2">
                      <Label htmlFor="reset-password">New password</Label>
                      <Input
                        id="reset-password"
                        type="password"
                        value={resetPassword}
                        onChange={(event) => setResetPassword(event.target.value)}
                        minLength={8}
                        autoFocus
                        required
                      />
                    </div>
                    <div className="flex gap-2">
                      <Button type="submit" className="flex-1" disabled={reset.isPending}>
                        {reset.isPending ? <LoaderCircle className="animate-spin" /> : <KeyRound />}
                        Reset
                      </Button>
                      <Button variant="outline" onClick={() => setResetUser(null)}>
                        Cancel
                      </Button>
                    </div>
                  </form>
                </CardContent>
              </Card>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  )
}
