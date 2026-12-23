import type { Metadata } from "next";
import { StudioApp } from "@/components/studio/StudioApp";

export const metadata: Metadata = { title: "Cô giáo 3D · FelixAI" };

export default function Page() {
  return <StudioApp />;
}
