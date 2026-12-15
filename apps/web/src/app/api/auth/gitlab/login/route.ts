import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth-middleware";
import { getPublicAppOrigin } from "@/lib/git-accounts";

export async function GET(req: NextRequest) {
  const publicOrigin = getPublicAppOrigin(req);
  const authResult = await requireAuth({ allowedRoles: ["USER", "ADMIN"] });
  if (authResult.error) {
    return NextResponse.redirect(new URL("/login", publicOrigin));
  }

  const returnTo = req.nextUrl.searchParams.get("returnTo") || "/dashboard/app-platform/new";
  const safeReturnTo = returnTo.startsWith("/") ? returnTo : "/dashboard/app-platform/new";

  const clientId = process.env.GITLAB_CLIENT_ID;
  if (!clientId) {
    return NextResponse.redirect(new URL(`${safeReturnTo}?gitlab_error=oauth_not_configured`, publicOrigin));
  }

  const redirectUri =
    process.env.GITLAB_CALLBACK_URL ||
    `${publicOrigin}/api/auth/gitlab/callback`;
  const state = Buffer.from(JSON.stringify({ userId: authResult.user!.id, returnTo: safeReturnTo })).toString(
    "base64url"
  );

  const gitlabAuthUrl = new URL("https://gitlab.com/oauth/authorize");
  gitlabAuthUrl.searchParams.set("client_id", clientId);
  gitlabAuthUrl.searchParams.set("redirect_uri", redirectUri);
  gitlabAuthUrl.searchParams.set("response_type", "code");
  gitlabAuthUrl.searchParams.set("scope", "read_api read_user read_repository");
  gitlabAuthUrl.searchParams.set("prompt", "login");
  gitlabAuthUrl.searchParams.set("state", state);

  return NextResponse.redirect(gitlabAuthUrl.toString());
}
