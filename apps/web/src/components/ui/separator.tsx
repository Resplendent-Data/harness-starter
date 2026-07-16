import type { HTMLAttributes } from "react"

import { cn } from "@/lib/utils"

function Separator({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div role="separator" className={cn("shrink-0 bg-border h-px w-full", className)} {...props} />
}

export { Separator }
