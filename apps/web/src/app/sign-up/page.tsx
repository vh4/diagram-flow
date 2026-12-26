import { Suspense } from "react";
import type { Metadata } from "next";
import SignUpView from "@/components/auth/signup-view";

export const metadata: Metadata = {
  title: "Create account",
};

export default function SignUpPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-white" />}>
      <SignUpView />
    </Suspense>
  );
}
