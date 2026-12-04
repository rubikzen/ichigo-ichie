import type { ReactNode } from "react";
import { MatchaExploreNav } from "@/components/MatchaExploreNav";

// The route owns its main landmark, independent of browser pathname.
export default function PublicRouteLayout({ children }: { children: ReactNode }) {
  return <><MatchaExploreNav activeHref="/guides" /><main>{children}</main></>;
}
