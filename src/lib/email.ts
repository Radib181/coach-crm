import "server-only";

export type OutgoingEmail = { to: string; subject: string; html: string; text: string; headers?: Record<string, string> };
export type SendResult = { provider: string; id: string | null; ok: boolean; error?: string };

/**
 * Email provider adapter. With RESEND_API_KEY + EMAIL_FROM set it sends via
 * Resend's REST API; otherwise it logs to the server console ("dev" provider)
 * so the app works with no accounts. Swap or add SES here later.
 */
export async function sendEmail(msg: OutgoingEmail): Promise<SendResult> {
  const key = process.env.RESEND_API_KEY;
  const from = process.env.EMAIL_FROM;
  if (!key || !from) {
    console.log(`[email:dev] to=${msg.to} subject="${msg.subject}"`);
    return { provider: "dev", id: null, ok: true };
  }
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from, to: [msg.to], subject: msg.subject, html: msg.html, text: msg.text, headers: msg.headers }),
    });
    const body = (await res.json().catch(() => ({}))) as { id?: string; message?: string };
    if (!res.ok) return { provider: "resend", id: null, ok: false, error: body.message ?? `HTTP ${res.status}` };
    return { provider: "resend", id: body.id ?? null, ok: true };
  } catch (e) {
    return { provider: "resend", id: null, ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}
