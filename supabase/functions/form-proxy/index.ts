// Reads a Google Form's questions and submits answers to it for a signed-in Franklin student.
// A take is recorded only when Google itself answers "your response has been recorded".
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, "Content-Type": "application/json" } });
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";
const KINDS: Record<number, string> = { 0: "text", 1: "para", 2: "radio", 3: "select", 4: "check", 5: "scale", 9: "date", 10: "time" };

async function fetchForm(link: string) {
  const res = await fetch(link, { redirect: "follow", headers: { "User-Agent": UA, "Accept-Language": "en-US,en;q=0.9" } });
  const html = await res.text();
  if (!/^https:\/\/docs\.google\.com\/forms\//.test(res.url)) return { reason: "signin" };
  const m = html.match(/FB_PUBLIC_LOAD_DATA_ = ([\s\S]*?);<\/script>/);
  if (!m) return { reason: "signin" };
  let d: any; try { d = JSON.parse(m[1]); } catch { return { reason: "parse" }; }
  const fbzx = (html.match(/name="fbzx" value="([^"]*)"/) || [])[1] ?? "";
  return { d, url: res.url, fbzx };
}

function build(d: any) {
  const items: any[] = d?.[1]?.[1] ?? [];
  const sections: any[] = [{ title: "", description: "", items: [] }];
  const sectionOf: Record<string, number> = {};
  for (const it of items) if (it[3] === 8) { sections.push({ title: it[1] ?? "", description: it[2] ?? "", items: [] }); sectionOf[String(it[0])] = sections.length - 1; }
  let cur = 0;
  for (const it of items) {
    const t = it[3];
    if (t === 8) { cur++; continue; }
    const base = { title: it[1] ?? "", help: it[2] ?? "" };
    if (t === 6) { sections[cur].items.push({ kind: "text-block", ...base }); continue; }
    if (t === 11 || t === 12) continue;
    if (!(t in KINDS) && t !== 7) return null;           // file upload and anything unknown
    const q = it[4]; if (!Array.isArray(q) || !q.length) return null;
    if (t === 7) {
      sections[cur].items.push({ kind: "grid", ...base, multi: q[0]?.[11]?.[0] === 1,
        cols: (q[0][1] ?? []).map((c: any) => c[0]), rows: q.map((r: any) => ({ id: r[0], title: (r[3] ?? [""])[0], required: r[2] === 1 })) });
      continue;
    }
    const f = q[0], o: any = { kind: KINDS[t], ...base, id: f[0], required: f[2] === 1 };
    if (t === 2 || t === 3 || t === 4) {
      o.options = (f[1] ?? []).map((op: any) => {
        const g = op[2];
        const goto = t === 4 || g == null || g === -2 ? null : g === -3 ? "submit" : (sectionOf[String(g)] ?? null);
        return { label: op[0] ?? "", other: op[4] === 1, goto };
      });
    }
    if (t === 5) { o.options = (f[1] ?? []).map((op: any) => op[0]); o.low = f[3]?.[0] ?? ""; o.high = f[3]?.[1] ?? ""; }
    sections[cur].items.push(o);
  }
  return { title: d[3] ?? "", description: d[1]?.[0] ?? "", sections: sections.filter((s, i) => i === 0 ? s.items.length > 0 || sections.length === 1 : true) };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const url = Deno.env.get("SUPABASE_URL")!;
    const userClient = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } } });
    const { data: { user } } = await userClient.auth.getUser();
    if (!user || !(user.email ?? "").toLowerCase().endsWith("@franklinjc.org")) return json({ error: "sign in" }, 401);

    const body = await req.json();
    // The survey is read as the student, so the same rules apply (approved, not excluded).
    const { data: s } = await userClient.from("surveys").select("id,link,close_date").eq("id", body.survey_id).maybeSingle();
    if (!s || s.close_date < new Date().toISOString().slice(0, 10)) return json({ error: "not available" }, 404);
    let form: any = await fetchForm(s.link);
    if (form.reason) form = await fetchForm(s.link);               // Google sometimes answers once with a different page
    if (form.reason) return json({ ok: false, reason: form.reason, detail: { status: "could not read the form", msg: form.reason } });
    const model = build(form.d);
    if (!model) return json({ ok: false, reason: "unsupported", detail: { status: "form has a question type the hub cannot show", msg: "unsupported" } });

    if (body.action === "load") return json({ ok: true, model });

    if (body.action === "submit") {
      const fields: [string, string][] = Array.isArray(body.fields) ? body.fields : [];
      const params = new URLSearchParams();
      for (const [n, v] of fields) {
        if (!/^entry\.\d+(\.other_option_response|_year|_month|_day|_hour|_minute)?$/.test(String(n))) return json({ error: "bad field" }, 400);
        params.append(n, String(v).slice(0, 5000));
      }
      const path = (Array.isArray(body.path) ? body.path : [0]).map((x: unknown) => Number(x) | 0).join(",");
      params.set("fvv", "1"); params.set("pageHistory", path); params.set("fbzx", form.fbzx);
      params.set("partialResponse", `[null,null,"${form.fbzx}"]`);
      // Some links are the form's edit address. The page data holds the real public address ("e/1FAIp...").
      const pub = typeof form.d?.[14] === "string" && /^e\/[\w-]+$/.test(form.d[14]) ? `https://docs.google.com/forms/${form.d[14]}` : form.url.replace(/\/viewform.*$/, "");
      const target = `${pub}/formResponse`;
      const res = await fetch(target, { method: "POST", redirect: "follow", body: params,
        headers: { "Content-Type": "application/x-www-form-urlencoded", "User-Agent": UA, "Referer": `${pub}/viewform` } });
      const text = await res.text();
      // Google answers 200 with its confirmation page when the response is saved, and 400 when something was wrong.
      const complained = /This is a required question|freebirdFormviewerViewItemsItemErrorMessage/i.test(text);
      const recorded = res.ok && !complained;
      if (!recorded) return json({ ok: false, reason: "rejected", detail: { status: res.status, required: complained, url: res.url.slice(0, 90), sent: [...params.keys()].join(" ").slice(0, 200), msg: text.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 160) } });
      const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
      await admin.from("takes").upsert({ survey_id: s.id, user_id: user.id }, { onConflict: "survey_id,user_id", ignoreDuplicates: true });
      await admin.from("opens").update({ submitted_at: new Date().toISOString(), method: "form" }).eq("survey_id", s.id).eq("user_id", user.id).is("submitted_at", null);
      return json({ ok: true });
    }
    return json({ error: "unknown action" }, 400);
  } catch (e) {
    return json({ error: String((e as Error).message ?? e) }, 500);
  }
});
