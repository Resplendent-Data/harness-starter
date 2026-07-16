import type { HTMLAttributes } from "react"

import { cn } from "@/lib/utils"

function Badge({ className, ...props }: HTMLAttributes<HTMLSpanElement>) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium text-foreground",
        className,
      )}
      {...props}
    />
  )
}

export { Badge }
