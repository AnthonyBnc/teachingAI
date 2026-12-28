import type { Metadata } from "next";
import { PracticeApp } from "@/components/practice/PracticeApp";

export const metadata: Metadata = { title: "Luyện tập · AI Virtual Teacher" };

export default async function Page({ searchParams }: { searchParams: Promise<{ plan?: string; set?: string }> }) {
  const { plan, set } = await searchParams;
  return <PracticeApp initialPlan={plan === "plus" ? "plus" : "standard"} setId={set && /^[\w-]{1,40}$/.test(set) ? set : undefined} />;
}
