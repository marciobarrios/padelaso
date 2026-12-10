import SharedLinkImage from "../../compartido/[tipo]/opengraph-image";

export { alt, contentType, size } from "../../compartido/[tipo]/opengraph-image";

/** The shared Wrapped link's preview: only says it's a Wrapped, like the other shared cards. */
export default function Image() {
  return SharedLinkImage({ params: Promise.resolve({ tipo: "wrapped" }) });
}
