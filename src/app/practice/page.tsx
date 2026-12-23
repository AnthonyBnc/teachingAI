import type { Metadata } from "next";
import { PracticeApp } from "@/components/practice/PracticeApp";

export const metadata: Metadata = { title: "Luyện tập · AI Virtual Teacher" };

export default function Page() {
  return <PracticeApp />;
}
