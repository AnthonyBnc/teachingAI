import type { Metadata } from "next";
import { LibraryApp } from "@/components/library/LibraryApp";

export const metadata: Metadata = { title: "Kho học liệu · FelixAI" };

export default function Page() {
  return <LibraryApp />;
}
