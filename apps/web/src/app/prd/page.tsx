import type { Metadata } from "next";
import PrdLibraryView from "@/components/prd/library/prd-library-view";

export const metadata: Metadata = {
  title: "PRD & Technical Docs",
};

export default function PrdLibraryPage() {
  return <PrdLibraryView />;
}
