import { Badge } from "@/components/ui/badge";

/** Marks Owners as a beta feature (sidebar row and page header). */
export function BetaBadge({ className }: { className?: string }) {
  return (
    <Badge variant="outline" size="sm" className={className}>
      Beta
    </Badge>
  );
}
