import Image from "next/image";

/** The surrounding status or message supplies the accessible name. */
export function Ball({ size = 68, mono = false }: { size?: number; mono?: boolean }) {
  if (mono) {
    return (
      <span
        aria-hidden="true"
        className="brand-ball mx-auto block bg-current"
        style={{ width: size, height: size, mask: "url(/brand/ball-mono.svg) center / contain no-repeat" }}
      />
    );
  }
  return (
    <Image
      alt=""
      src={size <= 32 ? "/brand/ball-small.svg" : "/brand/ball.svg"}
      width={size}
      height={size}
      unoptimized
      loading="eager"
      className="brand-ball mx-auto"
    />
  );
}
