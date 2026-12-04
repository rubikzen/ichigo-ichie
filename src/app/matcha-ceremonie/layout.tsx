import type { ReactNode } from "react";
import { MatchaExploreNav } from "@/components/MatchaExploreNav";

export default function DiscoveryLayout({ children }: { children: ReactNode }) {
  return <><MatchaExploreNav activeHref="/matcha-ceremonie" />{children}</>;
}
