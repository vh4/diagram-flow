import type { Metadata } from "next";
import { PrdWorkspace } from "@/components/prd/workspace/prd-workspace";

export const metadata: Metadata = {
  title: "PRD Workspace",
};

export default async function PrdProjectPage({
  params,
}: {
  params: Promise<{ projectId: string }>;
}) {
  const { projectId } = await params;
  return <PrdWorkspace projectId={projectId} />;
}
