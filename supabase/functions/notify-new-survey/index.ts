// Emails every opted-in student when a teacher approves a survey.
// Only the admin account can call it, and each survey is emailed once.
import { createClient } from "npm:@supabase/supabase-js@2";

const ADMIN = "2028aagaskar@franklinjc.org";
const SITE = "https://atharvaagaskar.github.io/surveyhub/";
const FROM = "Franklin Survey Hub <no-reply@regenai.health>";
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const closes = (d: string) => { const [, m, day] = d.split("-").map(Number); return `Closes ${MONTHS[m - 1]} ${day}`; };
const gradeText = (g: number[]) => { const a = [...g].sort((x, y) => x - y); return a.length === 4 ? "All grades" : (a.length === 1 ? "Grade " : "Grades ") + a.join(", "); };

// Same box as the website, without the Take survey button, then one big button.
const emailHtml = (s: any) => `<!doctype html><html><body style="margin:0;padding:0;background:#ffffff;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#ffffff;"><tr><td align="center" style="padding:24px 16px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;font-family:Arial,Helvetica,sans-serif;color:#1a1a1a;">
<tr><td style="padding-bottom:16px;font-size:22px;font-weight:bold;color:#11314D;">New survey on the Survey Hub</td></tr>
<tr><td style="border:1px solid #1a1a1a;padding:16px;">
  <div style="font-size:18px;font-weight:bold;line-height:1.25;">${esc(s.title)}</div>
  <div style="font-size:14px;color:#555555;padding-top:4px;">by ${esc(s.author_name)}</div>
  <div style="font-size:16px;line-height:1.5;padding-top:8px;">${esc(s.description)}</div>
  <div style="font-size:14px;color:#333333;padding-top:12px;">${esc(gradeText(s.grades))} &nbsp;|&nbsp; ${esc(closes(s.close_date))}</div>
  ${s.class_name || s.completion_time ? `<div style="font-size:14px;color:#333333;padding-top:4px;">${esc([s.class_name, s.completion_time].filter(Boolean).join("  |  "))}</div>` : ""}
  <div style="padding-top:12px;"><span style="display:inline-block;font-size:14px;color:#333333;border:1px solid #999999;padding:1px 8px;">${esc(s.tag)}</span></div>
</td></tr>
<tr><td style="padding-top:16px;"><a href="${SITE}" style="display:block;background:#11314D;color:#ffffff;text-decoration:none;text-align:center;font-size:18px;font-weight:bold;padding:18px 20px;">Open site and take survey</a></td></tr>
<tr><td style="padding-top:20px;font-size:12px;color:#777777;line-height:1.5;">You get this because you opted in to email reminders on the Franklin Survey Hub. To stop them, sign in and uncheck the box at the top of the page.</td></tr>
</table></td></tr></table></body></html>`;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
    const { data: { user } } = await admin.auth.getUser(token);
    if (!user || (user.email ?? "").toLowerCase() !== ADMIN) return json({ error: "not allowed" }, 403);

    const resendKey = Deno.env.get("RESEND_API_KEY");
    if (!resendKey) return json({ error: "RESEND_API_KEY secret is not set" }, 500);

    const { id } = await req.json();
    // Claim the survey first. If it is not approved, or was already emailed, nothing is sent.
    const { data: s } = await admin.from("surveys").update({ notified_at: new Date().toISOString() })
      .eq("id", id).eq("status", "approved").is("notified_at", null).select().maybeSingle();
    if (!s) return json({ sent: 0, note: "already sent or not approved" });

    const { data: rows, error } = await admin.from("email_prefs").select("email").eq("opted_in", true);
    if (error) throw error;
    // Teachers can list students who should not get this survey. They are skipped here.
    const { data: priv } = await admin.from("survey_private").select("exclude_emails").eq("survey_id", id).maybeSingle();
    const skip = new Set(((priv?.exclude_emails ?? []) as string[]).map((e) => e.toLowerCase()));
    const emails = [...new Set((rows ?? []).map((r) => String(r.email).toLowerCase()))].filter((e) => !skip.has(e));
    const html = emailHtml(s);
    const subject = "New survey on the Franklin Survey Hub";

    let sent = 0;
    for (let i = 0; i < emails.length; i += 100) {
      const batch = emails.slice(i, i + 100).map((to) => ({ from: FROM, to: [to], subject, html }));
      const res = await fetch("https://api.resend.com/emails/batch", {
        method: "POST",
        headers: { Authorization: `Bearer ${resendKey}`, "Content-Type": "application/json" },
        body: JSON.stringify(batch),
      });
      if (!res.ok) {
        await admin.from("surveys").update({ notified_at: null }).eq("id", id); // allow a retry
        return json({ error: "email provider refused the send", detail: (await res.text()).slice(0, 300), sent }, 502);
      }
      sent += batch.length;
    }
    return json({ sent });
  } catch (e) {
    return json({ error: String((e as Error).message ?? e) }, 500);
  }
});
