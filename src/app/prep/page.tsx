import type { Metadata } from "next";
import { PrepApp } from "@/components/prep/PrepApp";

export const metadata: Metadata = { title: "Soạn bài · FelixAI" };

export default function Page() {
  return <PrepApp />;
}
