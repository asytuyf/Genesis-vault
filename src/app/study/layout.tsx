import type { Metadata } from "next";
import { pwaMetadata } from "@/lib/pwa";

export const metadata: Metadata = {
  title: "FOCUS_LAB",
  ...pwaMetadata("study"),
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
