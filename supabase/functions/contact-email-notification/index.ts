import { withSupabase } from "npm:@supabase/server@1";

type ContactRecord = {
  name: string;
  email: string;
  message: string;
};

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isContactRecord(value: unknown): value is ContactRecord {
  if (!isObject(value)) return false;
  const { name, email, message } = value;
  return typeof name === "string"
    && name.trim().length > 0
    && name.length <= 100
    && typeof email === "string"
    && email.length <= 254
    && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
    && typeof message === "string"
    && message.trim().length > 0
    && message.length <= 5000;
}

export default {
  fetch: withSupabase({ auth: "secret" }, async (request) => {
    if (request.method !== "POST") {
      return Response.json({ error: "Method not allowed." }, { status: 405 });
    }

    let payload: unknown;
    try {
      payload = await request.json();
    } catch {
      return Response.json({ error: "Invalid JSON payload." }, { status: 400 });
    }

    if (!isObject(payload)
      || payload.type !== "INSERT"
      || payload.schema !== "public"
      || payload.table !== "contact_messages"
      || !isContactRecord(payload.record)) {
      return Response.json({ error: "Invalid contact-message event." }, { status: 400 });
    }

    const apiKey = Deno.env.get("RESEND_API_KEY");
    const recipient = Deno.env.get("CONTACT_NOTIFICATION_EMAIL");
    const sender = Deno.env.get("CONTACT_FROM_EMAIL");
    if (!apiKey || !recipient || !sender) {
      console.error("Contact email notification secrets are not configured.");
      return Response.json({ error: "Email notifications are not configured." }, { status: 500 });
    }

    const { name, email, message } = payload.record;
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        from: sender,
        to: [recipient],
        reply_to: email,
        subject: "New website message - Harmony Hackers",
        text: `Name: ${name}\nEmail: ${email}\n\nMessage:\n${message}`
      })
    });

    if (!response.ok) {
      console.error("Resend rejected a contact-message notification.", response.status);
      return Response.json({ error: "Email notification delivery failed." }, { status: 502 });
    }

    return Response.json({ sent: true });
  })
};
