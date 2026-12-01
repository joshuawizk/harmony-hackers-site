# Harmony Hackers Entertainment

Static website for Harmony Hackers Entertainment, with published music and events powered by Supabase.

## Deploy with GitHub Pages

The `Deploy static site to GitHub Pages` workflow publishes the repository root whenever a change is pushed to `main`.

1. In GitHub, open **Settings → Pages** and set the build and deployment source to **GitHub Actions**.
2. Wait for the Pages workflow to finish. For this repository, the public site URL is `https://joshuawizk.github.io/harmony-hackers-site/`.
3. In Supabase, open **Authentication → URL Configuration**. Set the **Site URL** to `https://joshuawizk.github.io/harmony-hackers-site/` and add `https://joshuawizk.github.io/harmony-hackers-site/**` to the allowed redirect URLs.
4. Resend the admin invitation after updating the redirect settings. Invitation links created while the Site URL pointed at localhost will still redirect to localhost.

The private content editor is at `https://joshuawizk.github.io/harmony-hackers-site/admin.html`. It is intentionally not linked from the public site; Supabase Auth and the `admin_users` allowlist protect editing.

## Supabase

- `supabase-schema.sql` defines the music/events tables, Row Level Security policies, and the public media bucket.
- `supabase-config.js` contains the project URL and browser-safe publishable key. These values are public by design; never put a database password, service-role key, or secret key in browser files.
- Create admin accounts privately in Supabase Auth and add only their Auth user UUIDs to `public.admin_users`.
- Public email/password sign-up should remain disabled.

## Music Hub setup

1. Run `supabase-schema.sql` in the Supabase SQL Editor after creating the project.
2. Create approved admin accounts in Supabase Auth, then insert their Auth UUIDs into `public.admin_users`.
3. Keep public email/password sign-up disabled.
4. The public Music Hub is available at `/music.html`.
5. The private editor is available at `/admin.html` and is protected by Supabase Auth plus the `admin_users` allowlist.
6. Upload audio and artwork through the admin editor. Supported audio types are MP3, MP4, OGG, WAV, AAC, and FLAC; supported artwork types are JPEG, PNG, and WebP. Individual uploads are limited to 50 MB by the current browser implementation and storage bucket.
7. Run the schema migration before using new music metadata fields or stream analytics.

The `music-assets` bucket is private. The public site requests temporary signed URLs only for assets referenced by published tracks and events; admin access is still checked by the `admin_users` allowlist. `public.stream_count` and `public.record_music_stream(track_id)` provide aggregate analytics. Artists, albums, genres, playlists, and stream events are included in the migration for library organization.

The browser checks selected file MIME types and size, and Storage enforces the configured MIME allowlist and 50 MB limit. These checks do not inspect file signatures; strict binary-content validation requires a trusted server-side upload function and is not provided by direct browser uploads.

## Contact messages

The public contact form submits directly to Supabase using the browser-safe publishable key. The REST API resource is `https://jzjhzjofjvmrmespkxpq.supabase.co/rest/v1/contact_messages`; use the Supabase client in `contact-form.js` rather than putting a service-role key in the site.

1. Run the updated `supabase-schema.sql` in the Supabase SQL Editor. It creates `public.contact_messages`, enables Row Level Security, allows validated public inserts, and limits reading, updating, and deleting messages to approved admins.
2. Install the [Supabase CLI](https://supabase.com/docs/guides/local-development/cli/getting-started). From the repository root, run `supabase login`, `supabase link --project-ref jzjhzjofjvmrmespkxpq`, then `supabase functions deploy contact-email-notification`.
3. Create a Resend account and verify a sender domain. In **Supabase → Edge Functions → Secrets**, set `RESEND_API_KEY`, `CONTACT_NOTIFICATION_EMAIL`, and `CONTACT_FROM_EMAIL`. Use the API key from Resend, the inbox that should receive alerts, and a sender address on your verified domain (for example, `Harmony Hackers <notifications@your-domain.com>`). Do not commit these values or put them in browser files.
4. In **Supabase → Integrations → Database Webhooks**, create a webhook for `public.contact_messages` on **INSERT**, choose **Supabase Edge Functions**, select `contact-email-notification`, and add a Supabase secret key under **HTTP Headers**. The function accepts Supabase secret-key authentication; it does not accept public browser calls.
5. Submit a test message through the public form. Confirm it appears in the admin inbox and that the notification arrives at `CONTACT_NOTIFICATION_EMAIL`. The webhook sends alerts asynchronously, so the inbox remains the source of truth if email delivery is delayed; inspect the Edge Function and Database Webhook logs if the email does not arrive.
6. Sign in at `/admin.html` to view the latest 100 messages. New submissions appear through Supabase Realtime; use **Refresh** if live updates are unavailable.
7. **Reply by email** opens the visitor’s address in the device’s configured email app with a prepared reply. After sending, set the message status to **Replied**.
8. To show **Open Messenger**, set `facebookMessengerUrl` in `supabase-config.js` to the Facebook Page’s public `https://m.me/<page-username>` URL. The form collects email, not a Messenger identity, so the Page can only reply to visitors who have started a Messenger conversation under Meta’s messaging rules.

Contact-message details are sent to Resend for notification delivery. Before a high-traffic launch, add server-side rate limiting and CAPTCHA protection to reduce automated spam. Never put provider keys or Supabase secret keys in browser code.

## Local preview

Serve this folder using a local web server (ES modules do not work when opening the HTML files directly with `file://`). For example:

```powershell
python -m http.server 8000
```

Then open `http://localhost:8000/`.
