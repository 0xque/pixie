"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { administer } from "@/lib/event-support/admin";
import { actor, signIn, signOut } from "@/lib/event-support/auth";
import { eventSupportEnabled } from "@/lib/event-support/config";

export type ActionResult = {
  message?: string;
  error?: boolean;
  preview?: { question?: string; text?: string; citation?: string; handoff?: string; outcome: string; cache: boolean; latencyMs: number };
};

export async function login(_previous: ActionResult, form: FormData): Promise<ActionResult> {
  if (!eventSupportEnabled()) return { error: true, message: "Event support is unavailable." };
  if (!await signIn(String(form.get("operator") ?? ""), String(form.get("token") ?? ""), String(form.get("team") ?? ""))) {
    return { error: true, message: "Sign-in failed." };
  }
  redirect("/event-support");
}

export async function logout() {
  await signOut();
  redirect("/event-support");
}

export async function submit(_previous: ActionResult, form: FormData): Promise<ActionResult> {
  const operator = await actor();
  if (!eventSupportEnabled() || !operator) return { error: true, message: "Sign in first." };
  try {
    const result = await administer(operator, form);
    revalidatePath("/event-support");
    return result;
  } catch (error) {
    const database = error as { code?: string };
    if (database.code || !(error instanceof Error)) {
      return { error: true, message: "Changes could not be saved. Check that the event exists and the values are unique." };
    }
    return { error: true, message: error.message };
  }
}
