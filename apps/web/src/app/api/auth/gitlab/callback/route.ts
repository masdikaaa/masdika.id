import { NextRequest, NextResponse } from "next/server";
import { getPublicAppOrigin, setGitLabAccount } from "@/lib/git-accounts";

export async function GET(req: NextRequest) {
  const publicOrigin = getPublicAppOrigin(req);
  const code = req.nextUrl.searchParams.get("code");
  const stateRaw = req.nextUrl.searchParams.get("state");

  let userId: number | null = null;
  let returnTo = "/dashboard/app-platform/new";

  if (stateRaw) {
    try {
      const parsed = JSON.parse(Buffer.from(stateRaw, "base64url").toString("utf8"));
      userId = Number(parsed.userId) || null;
      if (typeof parsed.returnTo === "string" && parsed.returnTo.startsWith("/")) {
        returnTo = parsed.returnTo;
      }
    } catch {}
  }

  if (!code || !userId) {
    return NextResponse.redirect(new URL(`${returnTo}?gitlab_error=invalid_callback`, publicOrigin));
  }

  const clientId = process.env.GITLAB_CLIENT_ID;
  const clientSecret = process.env.GITLAB_CLIENT_SECRET;
  if (!clientId || !clientSecret) {
    return NextResponse.redirect(new URL(`${returnTo}?gitlab_error=oauth_not_configured`, publicOrigin));
  }

  const redirectUri =
    process.env.GITLAB_CALLBACK_URL ||
    `${publicOrigin}/api/auth/gitlab/callback`;

  try {
    const tokenRes = await fetch("https://gitlab.com/oauth/token", {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        client_id: clientId,
        client_secret: clientSecret,
        code,
        grant_type: "authorization_code",
        redirect_uri: redirectUri,
      }),
    });
    const tokenData = await tokenRes.json();
    const accessToken = tokenData?.access_token;

    if (!accessToken) {
      return NextResponse.redirect(new URL(`${returnTo}?gitlab_error=token_exchange_failed`, publicOrigin));
    }

    const userRes = await fetch("https://gitlab.com/api/v4/user", {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: "application/json",
      },
    });
    const glUser = await userRes.json();

    await setGitLabAccount(userId, glUser?.username || "gitlab-user", accessToken, true);

    return NextResponse.redirect(new URL(`${returnTo}?gitlab_connected=1`, publicOrigin));
  } catch (err) {
    console.error("[GitLab OAuth Callback] Error:", err);
    return NextResponse.redirect(new URL(`${returnTo}?gitlab_error=server_error`, publicOrigin));
  }
}
