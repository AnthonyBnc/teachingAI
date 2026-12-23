import { App } from "@/components/App";
import { Landing } from "@/components/Landing";

// "/" shows the mode picker; "/?mode=class" (or any lesson link such as "/?plan=pro") opens the
// class teaching app as before.
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  if (Object.keys(params).length === 0) return <Landing />;
  return <App />;
}
