import { NextRequest, NextResponse } from 'next/server';
import { sanitizePaymentReturnTarget } from '@/lib/request-origin';

function escapeHtmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function buildReturnBridgeResponse(req: NextRequest, rawFormTarget?: string | null): NextResponse {
  const queryTarget = req.nextUrl.searchParams.get('to');
  const safePath = sanitizePaymentReturnTarget(rawFormTarget || queryTarget, '/dashboard/billing');
  const escapedAttrPath = escapeHtmlAttr(safePath);
  const jsonSafePath = JSON.stringify(safePath).replace(/</g, '\\u003c');

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta http-equiv="refresh" content="0;url=${escapedAttrPath}" />
  <title>Returning to Masdika Cloud...</title>
  <style>
    body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#09090b;color:#f8fafc;font-family:system-ui,-apple-system,sans-serif;padding:24px}
    .card{max-width:420px;width:100%;background:#111114;border:1px solid rgba(34,211,238,.25);border-radius:16px;padding:28px;text-align:center}
    h1{font-size:18px;margin:0 0 8px}
    p{font-size:13px;color:#94a3b8;margin:0 0 20px;line-height:1.5}
    a{display:inline-block;padding:10px 18px;border-radius:10px;background:#22d3ee;color:#020617;font-size:13px;font-weight:700;text-decoration:none}
  </style>
</head>
<body>
  <div class="card">
    <h1>Payment Redirect Complete</h1>
    <p>Redirecting you back to your Masdika Cloud dashboard...</p>
    <a href="${escapedAttrPath}">Continue to Dashboard</a>
  </div>
  <script>window.location.replace(${jsonSafePath});</script>
</body>
</html>`;

  return new NextResponse(html, {
    status: 200,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
      'X-Robots-Tag': 'noindex, nofollow',
    },
  });
}

/**
 * Handles external payment gateway redirects (both GET query-string returns and cross-site POST
 * form submissions) on the exact active origin so SameSite=Lax session cookies remain intact
 * when navigating back to /dashboard/billing or /invoice/[id].
 */
export async function GET(req: NextRequest) {
  return buildReturnBridgeResponse(req);
}

export async function POST(req: NextRequest) {
  let formTarget: string | null = null;
  try {
    const contentType = req.headers.get('content-type') || '';
    if (contentType.includes('application/x-www-form-urlencoded')) {
      const bodyText = await req.text();
      formTarget = new URLSearchParams(bodyText).get('to');
    } else if (contentType.includes('multipart/form-data')) {
      const formData = await req.formData();
      const rawTo = formData.get('to');
      if (typeof rawTo === 'string') formTarget = rawTo;
    }
  } catch {
    // Ignore malformed external POST body; safely fall back to query param or /dashboard/billing
  }
  return buildReturnBridgeResponse(req, formTarget);
}
