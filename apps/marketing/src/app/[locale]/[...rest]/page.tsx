import { notFound } from "next/navigation";

// Unknown paths 404 inside the [locale] layout, so the page keeps its
// language, fonts and styles.
export default function CatchAll() {
  notFound();
}
