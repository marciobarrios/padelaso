import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { SAMPLE_GROUP_COOKIE } from "@/lib/active-group-cookie";

/**
 * Opens the sample group on Inicio (MAR-833), from the welcome screen or after
 * signing in. The cookie lasts until they leave it or close the browser.
 */
export async function GET() {
  (await cookies()).set(SAMPLE_GROUP_COOKIE, "1", { path: "/", sameSite: "lax" });
  redirect("/");
}
