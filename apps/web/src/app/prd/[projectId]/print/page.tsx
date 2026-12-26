import type { Metadata } from "next";
import { PrdPrintView } from "@/components/prd/print/prd-print-view";

export const metadata: Metadata = {
  title: "Print PRD",
};

export default async function PrdPrintPage({
  params,
  searchParams,
}: {
  params: Promise<{ projectId: string }>;
  searchParams: Promise<{ autoprint?: string | string[] }>;
}) {
  const { projectId } = await params;
  const query = await searchParams;
  const rawAutoprint = query.autoprint;
  const autoprint = Array.isArray(rawAutoprint)
    ? rawAutoprint[0] === "1"
    : rawAutoprint === "1";
  return <PrdPrintView projectId={projectId} autoprint={autoprint} />;
}
