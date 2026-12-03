import { cookies } from "next/headers";
import { digest, safeEqual, sha } from "./crypto";
import { localFixtures } from "./config";

export type Role = "owner" | "helper" | "contributor";
type Account = { id: string; team: string; role: Role; tokenHash: string };
export type Actor = Omit<Account, "tokenHash">;
const COOKIE = "pixie_event_session";

function accounts(): Account[] {
  const data: unknown = JSON.parse(process.env.PIXIE_EVENT_OPERATORS || "[]");
  if (!Array.isArray(data)) return [];
  return data.filter((item) => item && /^[a-z0-9_-]{2,40}$/.test(item.id) &&
    /^T[A-Z0-9]{2,31}$/.test(item.team) && ["owner", "helper", "contributor"].includes(item.role) &&
    /^[a-f0-9]{64}$/.test(item.tokenHash));
}

export function operator(id: string, token: string, team: string) {
  if (!/^[a-f0-9]{64}$/.test(token)) return undefined;
  return accounts().find((account) => account.id === id && account.team === team && safeEqual(account.tokenHash, sha(token)));
}

function signature(body: string, account: Account) {
  return digest("operator-session", body + ":" + account.tokenHash + ":" + account.role);
}

export async function signIn(id: string, token: string, team: string) {
  const account = operator(id, token, team);
  if (!account) return false;
  const exp = Date.now() + 8 * 3600000;
  const body = Buffer.from(JSON.stringify({ id: account.id, team: account.team, exp })).toString("base64url");
  (await cookies()).set(COOKIE, body + "." + signature(body, account), {
    httpOnly: true, secure: !localFixtures(), sameSite: "strict", maxAge: 28800, path: "/",
  });
  return true;
}

export async function signOut() {
  (await cookies()).delete(COOKIE);
}

export async function actor(): Promise<Actor | null> {
  const cookie = (await cookies()).get(COOKIE)?.value;
  if (!cookie || cookie.length > 400) return null;
  const [body, sig, extra] = cookie.split(".");
  if (!body || !sig || extra) return null;
  try {
    const session = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
    const account = accounts().find((row) => row.id === session.id && row.team === session.team);
    if (!account || session.exp < Date.now() || !safeEqual(sig, signature(body, account))) return null;
    return { id: account.id, team: account.team, role: account.role };
  } catch {
    return null;
  }
}
