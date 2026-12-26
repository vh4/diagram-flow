import type { ReactNode } from "react";
import { AntdProvider } from "@/components/providers/antd-provider";

export default function WorkspaceLayout({ children }: { children: ReactNode }) {
  return <AntdProvider>{children}</AntdProvider>;
}
