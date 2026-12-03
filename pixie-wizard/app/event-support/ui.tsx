import Link from "next/link";
import type { ReactNode } from "react";
import { Checkbox, Empty, TextField } from "@/components/querencia/Primitives";
import { IconArrowRight } from "../_components/icons";
import { eventHref, type EventSection } from "./sections";

export const hidden = (name: string, value: string) => <input type="hidden" name={name} value={value} />;

export function Field({ type = "text", autoComplete = type === "password" ? "new-password" : "off", ...props }: {
  name: string;
  label: string;
  defaultValue?: string;
  description?: string;
  type?: string;
  autoComplete?: string;
}) {
  return <TextField {...props} type={type} autoComplete={autoComplete} required />;
}

export function Consent({ name, label, defaultChecked }: { name: string; label: string; defaultChecked?: boolean }) {
  return <Checkbox name={name} label={label} value="yes" defaultChecked={defaultChecked} />;
}

export function ViewLink({ to, children, primary }: { to: EventSection; children: ReactNode; primary?: boolean }) {
  return <Link href={eventHref(to)} prefetch={false} className={primary ? "event-primary-link" : "event-text-link"}>
    {children}<IconArrowRight size={16} />
  </Link>;
}

export function NoEvent({ owner, title, description }: { owner: boolean; title: string; description: string }) {
  return <div className="event-no-event">
    <Empty title={title} description={description} />
    {owner && <ViewLink to="settings">Go to setup</ViewLink>}
  </div>;
}
