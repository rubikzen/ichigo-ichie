import type { ReactNode } from "react";

// The route owns its main landmark, independent of browser pathname.
export default function PublicRouteLayout({ children }: { children: ReactNode }) {
  return <main>{children}</main>;
}
