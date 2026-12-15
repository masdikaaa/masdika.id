import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth-middleware";
import { decryptDeterministic, encryptDeterministic } from "@/lib/encryption";
import { sortBranchesNewestFirst } from "@/lib/repo-detector";
import { clearGitLabAccount, getGitLabAccount, setGitLabAccount } from "@/lib/git-accounts";

function getGitLabHeaders(token: string, isOAuth: boolean): Record<string, string> {
  return isOAuth ? { Authorization: `Bearer ${token}` } : { "PRIVATE-TOKEN": token };
}

/**
 * GET /api/user/app-platform/github
 * Lists connected Git providers (GitHub & GitLab), merged repositories, or branches (?repo=owner/name&provider=...)
 */
export async function GET(req: NextRequest) {
  try {
    const authResult = await requireAuth({ allowedRoles: ["USER", "ADMIN"] });
    if (authResult.error) {
      return NextResponse.json({ error: authResult.error }, { status: authResult.status });
    }

    const userId = authResult.user!.id;
    const [user, storedGitLab] = await Promise.all([
      prisma.user.findUnique({
        where: { id: userId },
        select: { id: true, githubUsername: true, githubAccessToken: true },
      }),
      getGitLabAccount(userId),
    ]);

    const githubOauthConfigured = Boolean(process.env.GITHUB_CLIENT_ID && process.env.GITHUB_CLIENT_SECRET);
    const gitlabOauthConfigured = Boolean(process.env.GITLAB_CLIENT_ID && process.env.GITLAB_CLIENT_SECRET);

    let legacyToken = user?.githubAccessToken || "";
    if (legacyToken) {
      try {
        legacyToken = decryptDeterministic(legacyToken) || legacyToken;
      } catch {}
    }

    const legacyIsGitLab = legacyToken.startsWith("gitlab:");
    const legacyIsBitbucket = legacyToken.startsWith("bitbucket:");
    const githubToken = !legacyIsGitLab && !legacyIsBitbucket && legacyToken ? legacyToken : null;
    const bitbucketToken = legacyIsBitbucket ? legacyToken.slice("bitbucket:".length) : null;

    const gitlabAccount = storedGitLab
      ? storedGitLab
      : legacyIsGitLab
      ? {
          username: user?.githubUsername || "gitlab-user",
          token: legacyToken.slice("gitlab:".length),
          isOAuth: false,
        }
      : null;

    const repoParam = req.nextUrl.searchParams.get("repo");
    const providerParam = (req.nextUrl.searchParams.get("provider") || "").toLowerCase();

    // Branch lookup mode
    if (repoParam && /^[^/\s]+(\/[^/\s]+)+$/.test(repoParam)) {
      if ((providerParam === "gitlab" || (!providerParam && gitlabAccount && !githubToken)) && gitlabAccount) {
        const brRes = await fetch(
          `https://gitlab.com/api/v4/projects/${encodeURIComponent(repoParam)}/repository/branches?per_page=100`,
          {
            headers: getGitLabHeaders(gitlabAccount.token, gitlabAccount.isOAuth),
            signal: AbortSignal.timeout(7000),
          }
        );
        if (!brRes.ok) return NextResponse.json({ success: true, branches: ["main", "master"] });
        const branchesData = await brRes.json();
        const branches = sortBranchesNewestFirst(
          Array.isArray(branchesData) ? branchesData.map((b: any) => String(b.name || "")) : ["main"]
        );
        return NextResponse.json({ success: true, branches });
      }

      if (providerParam === "bitbucket" && bitbucketToken) {
        const brRes = await fetch(
          `https://api.bitbucket.org/2.0/repositories/${repoParam}/refs/branches?pagelen=100`,
          { headers: { Authorization: `Bearer ${bitbucketToken}` }, signal: AbortSignal.timeout(7000) }
        );
        if (!brRes.ok) return NextResponse.json({ success: true, branches: ["main", "master"] });
        const branchesData = await brRes.json();
        const rawBranches = Array.isArray(branchesData?.values)
          ? branchesData.values.map((b: any) => String(b.name || ""))
          : ["main"];
        return NextResponse.json({ success: true, branches: sortBranchesNewestFirst(rawBranches) });
      }

      if (githubToken) {
        const brRes = await fetch(
          `https://api.github.com/repos/${repoParam}/branches?per_page=100`,
          {
            headers: {
              Authorization: `Bearer ${githubToken}`,
              Accept: "application/vnd.github.v3+json",
              "User-Agent": "Masdika-Cloud-AppPlatform/1.0",
            },
            signal: AbortSignal.timeout(7000),
          }
        );
        if (!brRes.ok) return NextResponse.json({ success: true, branches: ["main", "master"] });
        const branchesData = await brRes.json();
        const branches = sortBranchesNewestFirst(
          Array.isArray(branchesData) ? branchesData.map((b: any) => String(b.name || "")) : ["main"]
        );
        return NextResponse.json({ success: true, branches });
      }

      return NextResponse.json({ success: true, branches: ["main", "master"] });
    }

    const repos: any[] = [];
    let githubValid = false;
    let gitlabValid = false;
    let bitbucketValid = false;

    await Promise.all([
      githubToken
        ? fetch(
            "https://api.github.com/user/repos?sort=pushed&per_page=100&affiliation=owner,collaborator,organization_member",
            {
              headers: {
                Authorization: `Bearer ${githubToken}`,
                Accept: "application/vnd.github.v3+json",
                "User-Agent": "Masdika-Cloud-AppPlatform/1.0",
              },
              signal: AbortSignal.timeout(8000),
            }
          )
            .then(async (r) => {
              if (!r.ok) return;
              githubValid = true;
              const data = await r.json();
              for (const item of Array.isArray(data) ? data : []) {
                repos.push({
                  id: `github:${item.id}`,
                  provider: "github",
                  fullName: item.full_name,
                  name: item.name,
                  cloneUrl: item.clone_url,
                  defaultBranch: item.default_branch || "main",
                  private: Boolean(item.private),
                  language: item.language || "GitHub",
                  pushedAt: item.pushed_at,
                });
              }
            })
            .catch(() => {})
        : Promise.resolve(),
      gitlabAccount
        ? fetch("https://gitlab.com/api/v4/projects?membership=true&order_by=last_activity_at&per_page=100", {
            headers: getGitLabHeaders(gitlabAccount.token, gitlabAccount.isOAuth),
            signal: AbortSignal.timeout(8000),
          })
            .then(async (r) => {
              if (!r.ok) return;
              gitlabValid = true;
              const data = await r.json();
              for (const item of Array.isArray(data) ? data : []) {
                repos.push({
                  id: `gitlab:${item.id}`,
                  provider: "gitlab",
                  fullName: item.path_with_namespace,
                  name: item.path,
                  cloneUrl: item.http_url_to_repo,
                  defaultBranch: item.default_branch || "main",
                  private: item.visibility !== "public",
                  language: "GitLab",
                  pushedAt: item.last_activity_at,
                });
              }
            })
            .catch(() => {})
        : Promise.resolve(),
      bitbucketToken
        ? fetch("https://api.bitbucket.org/2.0/repositories?role=member&sort=-updated_on&pagelen=50", {
            headers: { Authorization: `Bearer ${bitbucketToken}` },
            signal: AbortSignal.timeout(8000),
          })
            .then(async (r) => {
              if (!r.ok) return;
              bitbucketValid = true;
              const data = await r.json();
              for (const item of Array.isArray(data?.values) ? data.values : []) {
                const httpsLink = Array.isArray(item.links?.clone)
                  ? item.links.clone.find((l: any) => l.name === "https")?.href
                  : null;
                repos.push({
                  id: `bitbucket:${item.uuid || item.full_name}`,
                  provider: "bitbucket",
                  fullName: item.full_name,
                  name: item.slug || item.name,
                  cloneUrl: httpsLink || `https://bitbucket.org/${item.full_name}.git`,
                  defaultBranch: item.mainbranch?.name || "main",
                  private: Boolean(item.is_private),
                  language: item.language || "Bitbucket",
                  pushedAt: item.updated_on,
                });
              }
            })
            .catch(() => {})
        : Promise.resolve(),
    ]);

    repos.sort((a, b) => new Date(b.pushedAt || 0).getTime() - new Date(a.pushedAt || 0).getTime());

    const ghConnected = Boolean(githubToken && githubValid);
    const glConnected = Boolean(gitlabAccount && gitlabValid);
    const bbConnected = Boolean(bitbucketToken && bitbucketValid);
    const anyConnected = ghConnected || glConnected || bbConnected;

    const primaryProvider = ghConnected ? "github" : glConnected ? "gitlab" : bbConnected ? "bitbucket" : null;
    const primaryUsername = ghConnected
      ? user?.githubUsername || null
      : glConnected
      ? gitlabAccount?.username || null
      : bbConnected
      ? user?.githubUsername || null
      : null;

    return NextResponse.json({
      success: true,
      connected: anyConnected,
      provider: primaryProvider,
      oauthConfigured: githubOauthConfigured,
      gitlabOauthConfigured,
      githubUsername: primaryUsername,
      accounts: {
        github: {
          connected: ghConnected,
          username: ghConnected ? user?.githubUsername || null : null,
          oauthConfigured: githubOauthConfigured,
        },
        gitlab: {
          connected: glConnected,
          username: glConnected ? gitlabAccount?.username || null : null,
          oauthConfigured: gitlabOauthConfigured,
        },
      },
      repos,
    });
  } catch (error: any) {
    console.error("[AppPlatform Git] Error:", error);
    return NextResponse.json({ error: error.message || "Internal Server Error" }, { status: 500 });
  }
}

/**
 * POST /api/user/app-platform/github
 * Connect GitHub, GitLab, or Bitbucket account using a Personal Access Token (PAT)
 */
export async function POST(req: NextRequest) {
  try {
    const authResult = await requireAuth({ allowedRoles: ["USER", "ADMIN"] });
    if (authResult.error) {
      return NextResponse.json({ error: authResult.error }, { status: authResult.status });
    }

    const body = await req.json().catch(() => null);
    const token = typeof body?.token === "string" ? body.token.trim() : "";
    const requestedProvider = typeof body?.provider === "string" ? body.provider.trim().toLowerCase() : "auto";
    if (!token) {
      return NextResponse.json({ error: "Git Personal Access Token is required" }, { status: 400 });
    }

    const resolvedProvider =
      requestedProvider === "gitlab" || (requestedProvider === "auto" && token.startsWith("glpat-"))
        ? "gitlab"
        : requestedProvider === "bitbucket"
        ? "bitbucket"
        : "github";

    if (resolvedProvider === "gitlab") {
      const glRes = await fetch("https://gitlab.com/api/v4/user", {
        headers: { "PRIVATE-TOKEN": token },
        signal: AbortSignal.timeout(6000),
      });
      if (!glRes.ok) {
        return NextResponse.json(
          { error: "Invalid GitLab token. Please check permissions (read_api / read_repository)." },
          { status: 400 }
        );
      }
      const glUser = await glRes.json();
      await setGitLabAccount(authResult.user!.id, glUser.username || "gitlab-user", token, false);
      return NextResponse.json({
        success: true,
        provider: "gitlab",
        githubUsername: glUser.username,
      });
    }

    if (resolvedProvider === "bitbucket") {
      const bbRes = await fetch("https://api.bitbucket.org/2.0/user", {
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(6000),
      });
      if (!bbRes.ok) {
        return NextResponse.json(
          { error: "Invalid Bitbucket token. Please use a Repository/Workspace Access Token with repository:read scope." },
          { status: 400 }
        );
      }
      const bbUser = await bbRes.json();
      const bbUsername = bbUser.username || bbUser.nickname || bbUser.display_name || "bitbucket-user";
      await prisma.user.update({
        where: { id: authResult.user!.id },
        data: {
          githubUsername: bbUsername,
          githubAccessToken: encryptDeterministic(`bitbucket:${token}`),
        },
      });
      return NextResponse.json({
        success: true,
        provider: "bitbucket",
        githubUsername: bbUsername,
      });
    }

    const userRes = await fetch("https://api.github.com/user", {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/vnd.github.v3+json",
        "User-Agent": "Masdika-Cloud-AppPlatform/1.0",
      },
      signal: AbortSignal.timeout(6000),
    });

    if (!userRes.ok) {
      return NextResponse.json({ error: "Invalid GitHub token. Please check permissions (repo scope)." }, { status: 400 });
    }

    const ghUser = await userRes.json();
    await prisma.user.update({
      where: { id: authResult.user!.id },
      data: {
        githubUsername: ghUser.login || "github-user",
        githubAccessToken: encryptDeterministic(token),
      },
    });

    return NextResponse.json({
      success: true,
      provider: "github",
      githubUsername: ghUser.login,
    });
  } catch (error: any) {
    return NextResponse.json({ error: error.message || "Internal Server Error" }, { status: 500 });
  }
}

/**
 * DELETE /api/user/app-platform/github?provider=github|gitlab
 * Disconnect Git provider account(s)
 */
export async function DELETE(req: NextRequest) {
  try {
    const authResult = await requireAuth({ allowedRoles: ["USER", "ADMIN"] });
    if (authResult.error) {
      return NextResponse.json({ error: authResult.error }, { status: authResult.status });
    }

    const provider = (req.nextUrl.searchParams.get("provider") || "").toLowerCase();
    const userId = authResult.user!.id;

    if (!provider || provider === "github" || provider === "bitbucket") {
      const existingUser = await prisma.user.findUnique({
        where: { id: userId },
        select: { githubAccessToken: true },
      });
      if (existingUser?.githubAccessToken) {
        let rawToken = existingUser.githubAccessToken;
        try {
          rawToken = decryptDeterministic(rawToken) || rawToken;
        } catch {}
        const ghClientId = process.env.GITHUB_CLIENT_ID;
        const ghClientSecret = process.env.GITHUB_CLIENT_SECRET;
        if (rawToken && !rawToken.startsWith("gitlab:") && !rawToken.startsWith("bitbucket:") && ghClientId && ghClientSecret) {
          const basic = Buffer.from(`${ghClientId}:${ghClientSecret}`).toString("base64");
          await fetch(`https://api.github.com/applications/${ghClientId}/grant`, {
            method: "DELETE",
            headers: {
              Authorization: `Basic ${basic}`,
              Accept: "application/vnd.github.v3+json",
              "Content-Type": "application/json",
              "User-Agent": "Masdika-Cloud-AppPlatform/1.0",
            },
            body: JSON.stringify({ access_token: rawToken }),
            signal: AbortSignal.timeout(3000),
          }).catch(() => {});
        }
      }

      await prisma.user.update({
        where: { id: userId },
        data: {
          githubUsername: null,
          githubAccessToken: null,
        },
      });
    }

    if (!provider || provider === "gitlab") {
      const existingGl = await getGitLabAccount(userId);
      const glClientId = process.env.GITLAB_CLIENT_ID;
      const glClientSecret = process.env.GITLAB_CLIENT_SECRET;
      if (existingGl?.token && existingGl.isOAuth && glClientId && glClientSecret) {
        await fetch("https://gitlab.com/oauth/revoke", {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({
            client_id: glClientId,
            client_secret: glClientSecret,
            token: existingGl.token,
          }),
          signal: AbortSignal.timeout(3000),
        }).catch(() => {});
      }
      await clearGitLabAccount(userId);
    }

    return NextResponse.json({ success: true });
  } catch (error: any) {
    return NextResponse.json({ error: error.message || "Internal Server Error" }, { status: 500 });
  }
}
