import Image from "next/image";

export function Brand() {
  return (
    <span className="flex items-center gap-2 text-[17px] leading-[26px] font-semibold tracking-[-0.015em]">
      <Image src="/logo.png" alt="" aria-hidden="true" width={24} height={24} className="size-6 shrink-0 rounded-full" priority />
      Ascendence
    </span>
  );
}
