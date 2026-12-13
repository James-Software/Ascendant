import * as Tooltip from "@radix-ui/react-tooltip";

export function IconButton({ label, children, ...props }: { label: string } & React.ComponentProps<"button">) {
  return (
    <Tooltip.Root>
      <Tooltip.Trigger asChild>
        <button type="button" className="shell-icon" aria-label={label} {...props}>{children}</button>
      </Tooltip.Trigger>
      <Tooltip.Portal>
        <Tooltip.Content className="shell-tip" sideOffset={4} collisionPadding={8}>{label}</Tooltip.Content>
      </Tooltip.Portal>
    </Tooltip.Root>
  );
}
