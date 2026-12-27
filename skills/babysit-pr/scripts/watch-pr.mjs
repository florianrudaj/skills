#!/usr/bin/env node
/**
 * Cross-VCS event-driven PR/MR monitor for the `babysit-pr` skill.
 * Zero external dependencies. Requires Node.js >= 18.
 * Supports GitHub (gh CLI or GITHUB_TOKEN/GH_TOKEN) and GitLab (glab CLI or GITLAB_TOKEN/GL_TOKEN).
 */

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const EXIT_EVENT = 0;
const EXIT_ERROR = 1;
const EXIT_TIMEOUT = 10;

const GH_PASS_CONCLUSIONS = new Set(["success", "neutral", "skipped"]);
const GH_FAIL_CONCLUSIONS = new Set([
  "failure",
  "timed_out",
  "action_required",
  "startup_failure",
  "cancelled",
]);

const GL_PASS_STATUSES = new Set(["success", "skipped", "manual"]);
const GL_FAIL_STATUSES = new Set(["failed", "canceled"]);
const GL_PENDING_STATUSES = new Set([
  "created",
  "waiting_for_resource",
  "preparing",
  "pending",
  "running",
  "scheduled",
]);

// Who may steer the agent. On a public repo anyone can comment, so only people with a role in the
// repo (and bots, which need to be installed on it) count; see classifyGitHubAuthor.
const GH_TRUSTED_ASSOCIATIONS = new Set(["OWNER", "MEMBER", "COLLABORATOR"]);
const GL_DEVELOPER_ACCESS = 30;

const PAGE_SIZE = 100;
const MAX_PAGES = 50;
const MAX_UNTRUSTED_LISTED = 10;
const MAX_FAILED_POLLS = 3;
const MAX_CLI_OUTPUT_BYTES = 64 * 1024 * 1024;

export function parseArgs(argv) {
  const opts = {
    prRef: null,
    vcs: null,
    repo: null,
    host: null,
    interval: 30,
    timeout: 1800,
    grace: 0,
    once: false,
    reset: false,
    stateFile: null,
    ignoreAuthors: [],
    trustAuthors: [],
    requireApproval: false,
    includeSelf: false,
    help: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "-h" || arg === "--help") {
      opts.help = true;
    } else if (arg === "--once") {
      opts.once = true;
    } else if (arg === "--reset") {
      opts.reset = true;
    } else if (arg === "--require-approval") {
      opts.requireApproval = true;
    } else if (arg === "--include-self") {
      opts.includeSelf = true;
    } else if (arg === "--vcs") {
      opts.vcs = argv[++i]?.toLowerCase() ?? null;
    } else if (arg === "--repo") {
      opts.repo = argv[++i] ?? null;
    } else if (arg === "--host") {
      opts.host = argv[++i] ?? null;
    } else if (arg === "--state-file") {
      opts.stateFile = argv[++i] ?? null;
    } else if (arg === "--interval") {
      opts.interval = Number(argv[++i]);
    } else if (arg === "--timeout") {
      opts.timeout = Number(argv[++i]);
    } else if (arg === "--grace") {
      opts.grace = Number(argv[++i]);
    } else if (arg === "--ignore-authors") {
      opts.ignoreAuthors = parseLoginCsv(arg, argv[++i]);
    } else if (arg === "--trust-authors") {
      opts.trustAuthors = parseLoginCsv(arg, argv[++i]);
    } else if (!arg.startsWith("-") && !opts.prRef) {
      opts.prRef = arg;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  if (Number.isNaN(opts.interval) || opts.interval < 1) {
    throw new Error("--interval must be a positive number of seconds");
  }
  if (Number.isNaN(opts.timeout) || opts.timeout < 0) {
    throw new Error("--timeout must be >= 0");
  }
  if (Number.isNaN(opts.grace) || opts.grace < 0) {
    throw new Error("--grace must be >= 0");
  }
  if (opts.vcs && !["github", "gitlab"].includes(opts.vcs)) {
    throw new Error(`Unsupported --vcs "${opts.vcs}". Supported: github, gitlab`);
  }

  return opts;
}

function parseLoginCsv(flag, value) {
  if (value === undefined || value.startsWith("-")) {
    throw new Error(`${flag} needs a comma-separated list of logins`);
  }
  return value
    .split(",")
    .map((s) => s.trim().replace(/^@/, "").toLowerCase())
    .filter(Boolean);
}

export function parseRemoteUrl(remoteUrl) {
  if (!remoteUrl) return null;
  const trimmed = remoteUrl.trim();

  // Standard URL first: https://..., ssh://git@host:port/owner/repo.git
  if (trimmed.includes("://")) {
    try {
      const parsed = new URL(trimmed);
      const host = parsed.hostname.toLowerCase();
      const repo = parsed.pathname.replace(/^\/+|\/+$/g, "").replace(/\.git$/, "");
      return { host, repo, vcs: inferVcsFromHost(host) };
    } catch {
      return null;
    }
  }

  // SSH SCP-like: git@github.com:owner/repo.git
  const scpMatch = trimmed.match(/^[^@]+@([^:]+):(.+?)(?:\.git)?$/);
  if (scpMatch) {
    const host = scpMatch[1].toLowerCase();
    const repo = scpMatch[2].replace(/^\/+|\/+$/g, "");
    return { host, repo, vcs: inferVcsFromHost(host) };
  }

  return null;
}

export function inferVcsFromHost(host) {
  const h = (host || "").toLowerCase();
  if (h.includes("gitlab")) return "gitlab";
  if (h.includes("github")) return "github";
  return null;
}

export function parsePrRef(prRef) {
  if (!prRef) return null;
  const trimmed = String(prRef).trim();

  // Bare number or #123 or !123
  const numMatch = trimmed.match(/^[#!]?(\d+)$/);
  if (numMatch) {
    const vcsHint = trimmed.startsWith("!") ? "gitlab" : null;
    return { id: numMatch[1], vcs: vcsHint, host: null, repo: null };
  }

  // Full URL
  try {
    const u = new URL(trimmed);
    const host = u.hostname.toLowerCase();
    const path = u.pathname;

    // GitHub: /owner/repo/pull/123...
    const ghMatch = path.match(/^\/([^/]+\/[^/]+)\/pull\/(\d+)(?:\/|$)/);
    if (ghMatch) {
      return { vcs: "github", host, repo: ghMatch[1], id: ghMatch[2] };
    }

    // GitLab: /group[/sub...]/project/-/merge_requests/123 or /group/project/merge_requests/123
    const glMatch = path.match(/^\/(.+?)(?:\/-)?\/merge_requests\/(\d+)(?:\/|$)/);
    if (glMatch) {
      return { vcs: "gitlab", host, repo: glMatch[1], id: glMatch[2] };
    }
  } catch {
    // Not a URL
  }

  throw new Error(
    `Cannot parse PR/MR reference "${prRef}". Pass a full GitHub/GitLab URL, a PR/MR number, or omit to auto-detect.`
  );
}

function runCmd(cmd, args, opts = {}) {
  try {
    return execFileSync(cmd, args, {
      encoding: "utf8",
      stdio: ["pipe", "pipe", "pipe"],
      maxBuffer: MAX_CLI_OUTPUT_BYTES,
      ...opts,
    }).trim();
  } catch (err) {
    const stderr = err.stderr ? String(err.stderr).trim() : err.message;
    const error = new Error(`${cmd} ${args.join(" ")} failed: ${stderr}`);
    error.code = err.code;
    error.stderr = stderr;
    error.status = parseCliHttpStatus(stderr);
    throw error;
  }
}

/** gh and glab end a failed API call with e.g. "gh: Not Found (HTTP 404)". */
export function parseCliHttpStatus(stderr) {
  const match = stderr.match(/\(HTTP (\d{3})\)\s*$/);
  return match ? Number(match[1]) : null;
}

const knownCommands = new Map();

function commandExists(cmd) {
  if (!knownCommands.has(cmd)) {
    try {
      runCmd(cmd, ["--version"]);
      knownCommands.set(cmd, true);
    } catch {
      knownCommands.set(cmd, false);
    }
  }
  return knownCommands.get(cmd);
}

function detectGitContext() {
  try {
    const remoteUrl = runCmd("git", ["remote", "get-url", "origin"]);
    const branch = runCmd("git", ["rev-parse", "--abbrev-ref", "HEAD"]);
    const remote = parseRemoteUrl(remoteUrl);
    return { ...remote, branch };
  } catch {
    return null;
  }
}

async function httpJson(url, headers = {}, method = "GET", body = undefined) {
  const res = await fetch(url, {
    method,
    headers: { Accept: "application/json", ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    const error = new Error(`HTTP ${res.status} ${url}: ${text.slice(0, 300)}`);
    error.status = res.status;
    throw error;
  }
  return res.json();
}

/** Fetches every page of a REST list. Reading only the first would miss late failures and comments. */
export async function fetchAllPages(request, endpoint, pick = (res) => res) {
  const items = [];
  const sep = endpoint.includes("?") ? "&" : "?";
  for (let page = 1; page <= MAX_PAGES; page++) {
    const batch = pick(await request(`${endpoint}${sep}per_page=${PAGE_SIZE}&page=${page}`)) || [];
    items.push(...batch);
    if (batch.length < PAGE_SIZE) return items;
  }
  throw new Error(`More than ${MAX_PAGES * PAGE_SIZE} items at ${endpoint}; refusing to report a partial state.`);
}

/** Uses fallback if the server says the data isn't available to us. Any other error is passed on. */
async function orIfUnavailable(promise, fallback) {
  try {
    return await promise;
  } catch (err) {
    if (err.status === 403 || err.status === 404) return fallback;
    throw err;
  }
}

/** Retries a failed poll. A snapshot is all or nothing: missing data must never look like "all clear". */
export async function fetchWithRetry(fetchSnapshot, attempts, wait) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await fetchSnapshot();
    } catch (err) {
      if (attempt >= attempts) throw err;
      await wait();
    }
  }
}

// ============================================================================
// GitHub Provider
// ============================================================================

function ghApiCli(endpoint, host, extraArgs = []) {
  const args = ["api"];
  if (host && host !== "github.com") {
    args.push("--hostname", host);
  }
  args.push(...extraArgs, endpoint);
  const out = runCmd("gh", args);
  return out ? JSON.parse(out) : null;
}

async function ghRequest(endpoint, host, { method = "GET", body, graphql = false } = {}) {
  const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;
  const hasGh = commandExists("gh");

  if (hasGh) {
    try {
      if (graphql) {
        const args = ["api", "graphql"];
        if (host && host !== "github.com") args.push("--hostname", host);
        args.push("-f", `query=${body.query}`);
        for (const [k, v] of Object.entries(body.variables || {})) {
          if (typeof v === "number") args.push("-F", `${k}=${v}`);
          else args.push("-f", `${k}=${v}`);
        }
        return JSON.parse(runCmd("gh", args));
      }
      return ghApiCli(endpoint, host, method !== "GET" ? ["-X", method] : []);
    } catch (err) {
      if (!token) throw err;
      // Fall back to token-based REST/GraphQL
    }
  }

  if (!token) {
    throw new Error("GitHub auth unavailable: install & login with `gh` CLI or set GITHUB_TOKEN.");
  }

  const base =
    !host || host === "github.com"
      ? "https://api.github.com"
      : `https://${host}/api/v3`;
  const headers = {
    Authorization: `Bearer ${token}`,
    "User-Agent": "babysit-pr-watch",
    "X-GitHub-Api-Version": "2022-11-28",
  };

  if (graphql) {
    const gqlUrl =
      !host || host === "github.com"
        ? "https://api.github.com/graphql"
        : `https://${host}/api/graphql`;
    return httpJson(gqlUrl, { ...headers, "Content-Type": "application/json" }, "POST", body);
  }

  const url = endpoint.startsWith("http") ? endpoint : `${base}${endpoint.startsWith("/") ? "" : "/"}${endpoint}`;
  return httpJson(url, headers, method, body);
}

async function detectGitHubPrId(host, repo, branch) {
  if (commandExists("gh")) {
    try {
      const out = runCmd("gh", ["pr", "view", "--json", "number"]);
      const data = JSON.parse(out);
      if (data?.number) return String(data.number);
    } catch {
      // Fallback to API query
    }
  }
  if (!repo || !branch) {
    throw new Error("Cannot auto-detect GitHub PR: pass PR URL/number or run inside a git repo with an open PR.");
  }
  const owner = repo.split("/")[0];
  const prs = await ghRequest(`/repos/${repo}/pulls?state=open&head=${encodeURIComponent(`${owner}:${branch}`)}`, host);
  if (!Array.isArray(prs) || prs.length === 0) {
    throw new Error(`No open GitHub PR found for branch "${branch}" in ${repo}.`);
  }
  return String(prs[0].number);
}

/** "trusted": has a role in the repo. "bot": an app. "untrusted": anyone else, e.g. a passer-by. */
function classifyGitHubAuthor(item, viewer, trustAuthors) {
  const login = (item.user?.login || "").toLowerCase();
  if (login && (login === viewer?.toLowerCase() || trustAuthors.includes(login))) return "trusted";
  if (GH_TRUSTED_ASSOCIATIONS.has(item.author_association)) return "trusted";
  return item.user?.type === "Bot" ? "bot" : "untrusted";
}

export function normalizeGitHubSnapshot({
  host = "github.com",
  repo,
  pr,
  checkRuns = [],
  commitStatus = null,
  reviews = [],
  reviewComments = [],
  issueComments = [],
  threadResolutionMap = new Map(),
  reviewDecision = null,
  viewer = null,
  trustAuthors = [],
}) {
  // Deduplicate check runs by name, keeping highest id (latest rerun)
  const latestChecks = new Map();
  for (const run of checkRuns) {
    const prev = latestChecks.get(run.name);
    if (!prev || (run.id ?? 0) > (prev.id ?? 0)) {
      latestChecks.set(run.name, run);
    }
  }

  // Deduplicate legacy commit statuses by context
  const latestStatuses = new Map();
  for (const st of commitStatus?.statuses || []) {
    const prev = latestStatuses.get(st.context);
    if (!prev || (st.id ?? 0) > (prev.id ?? 0)) {
      latestStatuses.set(st.context, st);
    }
  }

  let passed = 0;
  let failed = 0;
  let pending = 0;
  const failures = [];

  for (const run of latestChecks.values()) {
    if (run.status !== "completed") {
      pending++;
    } else if (GH_PASS_CONCLUSIONS.has(run.conclusion)) {
      passed++;
    } else if (GH_FAIL_CONCLUSIONS.has(run.conclusion)) {
      failed++;
      failures.push({
        name: run.name,
        conclusion: run.conclusion,
        url: run.html_url || run.details_url || null,
      });
    } else {
      pending++;
    }
  }

  for (const st of latestStatuses.values()) {
    if (latestChecks.has(st.context)) continue; // Avoid double counting checks also mirrored as status
    if (st.state === "success") {
      passed++;
    } else if (st.state === "pending") {
      pending++;
    } else {
      failed++;
      failures.push({
        name: st.context,
        conclusion: st.state,
        url: st.target_url || null,
      });
    }
  }

  const total = passed + failed + pending;
  const ciStatus =
    failed > 0 ? "failing" : pending > 0 ? "pending" : total > 0 ? "passing" : "none";

  let state = "open";
  if (pr.merged || pr.merged_at) state = "merged";
  else if (pr.state === "closed") state = "closed";

  let mergeable = "unknown";
  if (pr.mergeable === false || pr.mergeable_state === "dirty") mergeable = "conflicting";
  else if (pr.mergeable === true || pr.mergeable_state === "clean" || pr.mergeable_state === "unstable" || pr.mergeable_state === "blocked") {
    mergeable = "clean";
  }

  const comments = [];
  for (const c of reviewComments) {
    const resolved = threadResolutionMap.has(c.id) ? threadResolutionMap.get(c.id) : null;
    comments.push({
      id: `rc:${c.id}`,
      kind: "review_comment",
      author: c.user?.login || "unknown",
      trust: classifyGitHubAuthor(c, viewer, trustAuthors),
      body: truncate(c.body || "", 600),
      path: c.path || null,
      line: c.line ?? c.original_line ?? null,
      resolved,
      updatedAt: c.updated_at || c.created_at || "",
      url: c.html_url || null,
    });
  }
  for (const c of issueComments) {
    comments.push({
      id: `ic:${c.id}`,
      kind: "issue_comment",
      author: c.user?.login || "unknown",
      trust: classifyGitHubAuthor(c, viewer, trustAuthors),
      body: truncate(c.body || "", 600),
      path: null,
      line: null,
      resolved: null,
      updatedAt: c.updated_at || c.created_at || "",
      url: c.html_url || null,
    });
  }

  const normalizedReviews = reviews
    .filter((r) => r.state && r.state !== "PENDING")
    .map((r) => ({
      id: `rev:${r.id}`,
      author: r.user?.login || "unknown",
      trust: classifyGitHubAuthor(r, viewer, trustAuthors),
      state: r.state,
      body: truncate(r.body || "", 600),
      submittedAt: r.submitted_at || "",
      url: r.html_url || null,
    }));

  // Derive the decision if GitHub gives none (no required reviews).
  // Anyone can submit an approving review on a public repo, so strangers' reviews don't count.
  let derivedDecision = reviewDecision;
  if (!derivedDecision && normalizedReviews.length > 0) {
    const latestByAuthor = new Map();
    for (const r of normalizedReviews) {
      if (r.trust === "untrusted") continue;
      if (r.trust === "bot" && r.state === "APPROVED") continue; // Approving is up to people
      if (r.state === "APPROVED" || r.state === "CHANGES_REQUESTED") {
        latestByAuthor.set(r.author, r.state);
      }
    }
    const vals = [...latestByAuthor.values()];
    if (vals.includes("CHANGES_REQUESTED")) derivedDecision = "CHANGES_REQUESTED";
    else if (vals.includes("APPROVED")) derivedDecision = "APPROVED";
  }

  return {
    vcs: "github",
    host,
    repo,
    id: String(pr.number),
    url: pr.html_url || `https://${host}/${repo}/pull/${pr.number}`,
    title: pr.title || "",
    author: pr.user?.login || null,
    viewer,
    state,
    draft: Boolean(pr.draft),
    headSha: pr.head?.sha || "",
    baseBranch: pr.base?.ref || "",
    headBranch: pr.head?.ref || "",
    mergeable,
    reviewDecision: derivedDecision || "REVIEW_REQUIRED",
    ci: { status: ciStatus, total, passed, failed, pending, failures },
    comments,
    reviews: normalizedReviews,
  };
}

export async function fetchGitHubSnapshot(
  { host = "github.com", repo, id },
  { trustAuthors = [], request = ghRequest } = {}
) {
  const [owner, name] = repo.split("/");
  const get = (endpoint) => request(endpoint, host);
  const pr = await get(`/repos/${repo}/pulls/${id}`);
  const sha = pr.head?.sha;

  const [checkRuns, statuses, reviews, reviewComments, issueComments] = await Promise.all([
    sha ? fetchAllPages(get, `/repos/${repo}/commits/${sha}/check-runs`, (res) => res?.check_runs) : [],
    sha ? fetchAllPages(get, `/repos/${repo}/commits/${sha}/status`, (res) => res?.statuses) : [],
    fetchAllPages(get, `/repos/${repo}/pulls/${id}/reviews`),
    fetchAllPages(get, `/repos/${repo}/pulls/${id}/comments`),
    fetchAllPages(get, `/repos/${repo}/issues/${id}/comments`),
  ]);

  // Thread resolution, reviewDecision, and viewer are only available via GraphQL
  const threadResolutionMap = new Map();
  let reviewDecision = null;
  let viewer = null;
  let after = null;
  let page = 0;
  do {
    if (++page > MAX_PAGES) throw new Error(`More than ${MAX_PAGES} pages of review threads on ${repo}#${id}.`);
    const gql = await request(null, host, {
      graphql: true,
      body: {
        query: `query($owner:String!,$name:String!,$num:Int!,$after:String){
        viewer { login }
        repository(owner:$owner,name:$name){
          pullRequest(number:$num){
            reviewDecision
            reviewThreads(first:100,after:$after){
              pageInfo{ hasNextPage endCursor }
              nodes{
                isResolved
                isOutdated
                comments(first:50){ nodes{ databaseId } }
              }
            }
          }
        }
      }`,
        variables: { owner, name, num: Number(id), ...(after ? { after } : {}) },
      },
    });
    viewer = gql?.data?.viewer?.login || null;
    const prNode = gql?.data?.repository?.pullRequest;
    if (!prNode) throw new Error(`GraphQL returned no data for ${repo}#${id}: ${JSON.stringify(gql?.errors ?? null)}`);
    reviewDecision = prNode.reviewDecision || null;
    for (const thread of prNode.reviewThreads?.nodes || []) {
      const resolved = Boolean(thread.isResolved || thread.isOutdated);
      for (const c of thread.comments?.nodes || []) {
        if (c.databaseId != null) threadResolutionMap.set(c.databaseId, resolved);
      }
    }
    const pageInfo = prNode.reviewThreads?.pageInfo;
    after = pageInfo?.hasNextPage ? pageInfo.endCursor : null;
  } while (after);

  return normalizeGitHubSnapshot({
    host,
    repo,
    pr,
    checkRuns,
    commitStatus: { statuses },
    reviews,
    reviewComments,
    issueComments,
    threadResolutionMap,
    reviewDecision,
    viewer,
    trustAuthors,
  });
}

// ============================================================================
// GitLab Provider
// ============================================================================

async function glRequest(path, host) {
  const token = process.env.GITLAB_TOKEN || process.env.GL_TOKEN;
  const effectiveHost = host || process.env.GITLAB_HOST || "gitlab.com";
  const hasGlab = commandExists("glab");

  if (hasGlab) {
    try {
      const args = ["api"];
      if (effectiveHost !== "gitlab.com") {
        args.push("--hostname", effectiveHost);
      }
      args.push(path.replace(/^\/api\/v4\//, ""));
      const out = runCmd("glab", args);
      return out ? JSON.parse(out) : null;
    } catch (err) {
      if (!token) throw err;
    }
  }

  if (!token) {
    throw new Error("GitLab auth unavailable: install & login with `glab` CLI or set GITLAB_TOKEN.");
  }

  const normalizedPath = path.startsWith("/api/v4") ? path : `/api/v4/${path.replace(/^\/+/, "")}`;
  const url = `https://${effectiveHost}${normalizedPath}`;
  return httpJson(url, { "PRIVATE-TOKEN": token, "User-Agent": "babysit-pr-watch" });
}

async function detectGitLabMrId(host, repo, branch) {
  if (commandExists("glab")) {
    try {
      const out = runCmd("glab", ["mr", "view", "-F", "json"]);
      const data = JSON.parse(out);
      if (data?.iid) return String(data.iid);
    } catch {
      // Fallback
    }
  }
  if (!repo || !branch) {
    throw new Error("Cannot auto-detect GitLab MR: pass MR URL/number or run inside a git repo with an open MR.");
  }
  const encoded = encodeURIComponent(repo);
  const mrs = await glRequest(
    `projects/${encoded}/merge_requests?state=opened&source_branch=${encodeURIComponent(branch)}`,
    host
  );
  if (!Array.isArray(mrs) || mrs.length === 0) {
    throw new Error(`No open GitLab MR found for branch "${branch}" in ${repo}.`);
  }
  return String(mrs[0].iid);
}

export function normalizeGitLabSnapshot({
  host = "gitlab.com",
  repo,
  mr,
  pipelines = [],
  jobs = [],
  discussions = [],
  approvals = null,
  viewer = null,
  memberAccess = new Map(),
  trustAuthors = [],
}) {
  const classify = (username) => {
    const login = (username || "").toLowerCase();
    if (login && (login === viewer?.toLowerCase() || trustAuthors.includes(login))) return "trusted";
    return (memberAccess.get(username) ?? 0) >= GL_DEVELOPER_ACCESS ? "trusted" : "untrusted";
  };

  const headSha = mr.sha || mr.diff_refs?.head_sha || "";
  const headPipeline =
    mr.head_pipeline ||
    pipelines.find((p) => !headSha || p.sha === headSha) ||
    pipelines[0] ||
    null;

  // Deduplicate jobs by name keeping highest id
  const latestJobs = new Map();
  for (const job of jobs) {
    const prev = latestJobs.get(job.name);
    if (!prev || (job.id ?? 0) > (prev.id ?? 0)) {
      latestJobs.set(job.name, job);
    }
  }

  let passed = 0;
  let failed = 0;
  let pending = 0;
  const failures = [];

  if (latestJobs.size > 0) {
    for (const job of latestJobs.values()) {
      if (GL_PASS_STATUSES.has(job.status)) {
        passed++;
      } else if (GL_FAIL_STATUSES.has(job.status)) {
        if (job.allow_failure) {
          passed++;
        } else {
          failed++;
          failures.push({
            name: job.name,
            conclusion: job.status,
            url: job.web_url || null,
          });
        }
      } else if (GL_PENDING_STATUSES.has(job.status)) {
        pending++;
      } else {
        pending++;
      }
    }
  } else if (headPipeline) {
    if (GL_PASS_STATUSES.has(headPipeline.status)) passed = 1;
    else if (GL_FAIL_STATUSES.has(headPipeline.status)) {
      failed = 1;
      failures.push({
        name: `pipeline#${headPipeline.id}`,
        conclusion: headPipeline.status,
        url: headPipeline.web_url || null,
      });
    } else {
      pending = 1;
    }
  }

  const total = passed + failed + pending;
  const ciStatus =
    failed > 0 ? "failing" : pending > 0 ? "pending" : total > 0 ? "passing" : "none";

  let state = "open";
  if (mr.state === "merged") state = "merged";
  else if (mr.state === "closed") state = "closed";

  let mergeable = "clean";
  if (mr.has_conflicts || mr.detailed_merge_status === "conflict") {
    mergeable = "conflicting";
  } else if (mr.detailed_merge_status === "checking" || mr.merge_status === "checking") {
    mergeable = "unknown";
  }

  const comments = [];
  for (const d of discussions) {
    const notes = Array.isArray(d.notes) ? d.notes : [];
    for (const n of notes) {
      if (n.system) continue;
      comments.push({
        id: `gl:${n.id}`,
        kind: n.type === "DiffNote" ? "review_comment" : "issue_comment",
        author: n.author?.username || "unknown",
        trust: classify(n.author?.username),
        body: truncate(n.body || "", 600),
        path: n.position?.new_path || n.position?.old_path || null,
        line: n.position?.new_line ?? n.position?.old_line ?? null,
        resolved: n.resolvable ? Boolean(n.resolved) : null,
        updatedAt: n.updated_at || n.created_at || "",
        url: mr.web_url ? `${mr.web_url}#note_${n.id}` : null,
      });
    }
  }

  const reviews = [];
  let reviewDecision = "REVIEW_REQUIRED";
  if (approvals) {
    for (const entry of approvals.approved_by || []) {
      const login = entry.user?.username || "unknown";
      reviews.push({
        id: `gl-app:${login}`,
        author: login,
        trust: "trusted", // GitLab only lets eligible members approve
        state: "APPROVED",
        body: "",
        submittedAt: "",
      });
    }
    if (approvals.approved === true || (approvals.approvals_left === 0 && (approvals.approved_by || []).length > 0)) {
      reviewDecision = "APPROVED";
    }
  }

  return {
    vcs: "gitlab",
    host,
    repo,
    id: String(mr.iid),
    url: mr.web_url || `https://${host}/${repo}/-/merge_requests/${mr.iid}`,
    title: mr.title || "",
    author: mr.author?.username || null,
    viewer,
    state,
    draft: Boolean(mr.draft || mr.work_in_progress),
    headSha,
    baseBranch: mr.target_branch || "",
    headBranch: mr.source_branch || "",
    mergeable,
    reviewDecision,
    ci: { status: ciStatus, total, passed, failed, pending, failures },
    comments,
    reviews,
  };
}

/** Access level per comment author. GitLab notes don't carry the author's role, so look each one up. */
async function fetchGitLabMemberAccess(get, encoded, discussions, cache) {
  const authors = new Map();
  for (const note of discussions.flatMap((disc) => disc.notes || [])) {
    if (!note.system && note.author?.id != null) authors.set(note.author.username, note.author.id);
  }
  for (const [username, userId] of authors) {
    if (cache.has(username)) continue;
    // GitLab answers 404 for someone who isn't a member
    const member = await orIfUnavailable(get(`projects/${encoded}/members/all/${userId}`), null);
    cache.set(username, member?.access_level ?? 0);
  }
  return cache;
}

export async function fetchGitLabSnapshot(
  { host = "gitlab.com", repo, id },
  { trustAuthors = [], request = glRequest, memberCache = new Map() } = {}
) {
  const encoded = encodeURIComponent(repo);
  const get = (path) => request(path, host);
  const [mr, pipelines, discussions, approvals, user] = await Promise.all([
    get(`projects/${encoded}/merge_requests/${id}`),
    // Unavailable if CI/CD or approvals are turned off or hidden
    orIfUnavailable(get(`projects/${encoded}/merge_requests/${id}/pipelines?per_page=5`), []),
    fetchAllPages(get, `projects/${encoded}/merge_requests/${id}/discussions`),
    orIfUnavailable(get(`projects/${encoded}/merge_requests/${id}/approvals`), null),
    orIfUnavailable(get("user"), null),
  ]);

  const headSha = mr.sha || mr.diff_refs?.head_sha || "";
  const headPipeline =
    mr.head_pipeline ||
    (Array.isArray(pipelines) ? pipelines.find((p) => !headSha || p.sha === headSha) || pipelines[0] : null);

  const jobs = headPipeline?.id
    ? await orIfUnavailable(fetchAllPages(get, `projects/${encoded}/pipelines/${headPipeline.id}/jobs`), [])
    : [];

  return normalizeGitLabSnapshot({
    host,
    repo,
    mr,
    pipelines: Array.isArray(pipelines) ? pipelines : [],
    jobs,
    discussions,
    approvals,
    viewer: user?.username || null,
    memberAccess: await fetchGitLabMemberAccess(get, encoded, discussions, memberCache),
    trustAuthors,
  });
}

// ============================================================================
// Event Diff Engine (Pure & Unit-Testable)
// ============================================================================

/** Unset trust counts as untrusted, so a provider that forgets to set it fails closed. */
function isTrusted(item) {
  return item.trust === "trusted" || item.trust === "bot";
}

/** Points at open feedback from strangers without quoting it, so its text can't reach the agent. */
function summarizeUntrusted(curr, ignoreSet) {
  const items = [
    ...curr.comments.filter((c) => c.resolved !== true),
    ...curr.reviews.filter((r) => r.body || r.state === "CHANGES_REQUESTED"),
  ].filter((i) => !isTrusted(i) && !ignoreSet.has((i.author || "").toLowerCase()));
  const when = (i) => i.updatedAt || i.submittedAt || "";
  items.sort((a, b) => when(b).localeCompare(when(a)));
  return {
    count: items.length,
    latest: items.slice(0, MAX_UNTRUSTED_LISTED).map((i) => ({ author: i.author, url: i.url ?? null })),
  };
}

export function computeEvents(prev, curr, opts = {}) {
  const ignoreSet = new Set((opts.ignoreAuthors || []).map((a) => a.toLowerCase()));
  const selfLogin = (!opts.includeSelf ? (curr.viewer || curr.author || "") : "").toLowerCase();
  const firstPollOfRun = Boolean(opts.firstPollOfRun);
  const requireApproval = Boolean(opts.requireApproval);
  const allowNoCi = Boolean(opts.allowNoCi);

  const events = new Set();

  // 1. Terminal states
  if (curr.state === "merged") events.add("pr_merged");
  else if (curr.state === "closed") events.add("pr_closed");

  // 2. Merge conflicts
  if (curr.state === "open" && curr.mergeable === "conflicting") {
    if (!prev || prev.mergeable !== "conflicting" || prev.headSha !== curr.headSha) {
      events.add("merge_conflict");
    }
  }

  // 3. CI transitions
  const prevFailedNames = new Set((prev?.ci?.failures || []).map((f) => f.name));
  const newFailureAppeared = curr.ci.failures.some((f) => !prevFailedNames.has(f.name));
  const shaChanged = Boolean(prev && prev.headSha && prev.headSha !== curr.headSha);

  if (curr.ci.status === "failing") {
    if (!prev || prev.ci.status !== "failing" || newFailureAppeared || shaChanged) {
      events.add("ci_failed");
    }
  } else if (curr.ci.status === "passing") {
    if (!prev || prev.ci.status !== "passing" || shaChanged) {
      events.add("ci_passed");
    }
  }

  // 4. Comments diff
  const prevComments = new Map(Object.entries(prev?.comments || {}));
  const newComments = [];

  for (const c of curr.comments) {
    const authorLower = (c.author || "").toLowerCase();
    if (ignoreSet.has(authorLower) || !isTrusted(c)) continue;

    const prevUpdated = prevComments.get(c.id);
    const isUnseenOrEdited = prevUpdated === undefined || prevUpdated !== c.updatedAt;

    if (!isUnseenOrEdited) continue;

    if (!prev) {
      // First run with no checkpoint: surface unresolved non-self review comments
      const isSelf = selfLogin && authorLower === selfLogin;
      if (!isSelf && c.resolved === false) {
        newComments.push(c);
      }
    } else {
      // Subsequent run/poll: absorb pre-start self replies on firstPollOfRun only
      const isSelf = selfLogin && authorLower === selfLogin;
      if (firstPollOfRun && isSelf) continue;
      newComments.push(c);
    }
  }

  if (newComments.length > 0) {
    events.add("new_comments");
  }

  // 5. Reviews diff
  const prevReviewIds = new Set(prev?.reviewIds || []);
  const newReviews = [];
  for (const r of curr.reviews) {
    const authorLower = (r.author || "").toLowerCase();
    if (ignoreSet.has(authorLower) || !isTrusted(r)) continue;
    if (!prevReviewIds.has(r.id)) {
      if (!prev) {
        if (r.state === "CHANGES_REQUESTED") newReviews.push(r);
      } else {
        newReviews.push(r);
      }
    }
  }

  if (
    newReviews.some((r) => r.state === "CHANGES_REQUESTED") ||
    (!prev && curr.reviewDecision === "CHANGES_REQUESTED")
  ) {
    events.add("changes_requested");
  }
  if (
    newReviews.some((r) => r.state === "APPROVED" && r.trust === "trusted") ||
    (prev && prev.reviewDecision !== "APPROVED" && curr.reviewDecision === "APPROVED")
  ) {
    events.add("approved");
  }

  // 6. Unresolved count & readiness
  const unresolvedCount = curr.comments.filter((c) => {
    const authorLower = (c.author || "").toLowerCase();
    if (ignoreSet.has(authorLower) || !isTrusted(c)) return false;
    return c.resolved === false;
  }).length;

  const ciReady = curr.ci.status === "passing" || (allowNoCi && curr.ci.status === "none");
  const approvalReady = !requireApproval || curr.reviewDecision === "APPROVED";
  const ready =
    curr.state === "open" &&
    !curr.draft &&
    curr.mergeable !== "conflicting" &&
    ciReady &&
    unresolvedCount === 0 &&
    curr.reviewDecision !== "CHANGES_REQUESTED" &&
    approvalReady;

  if (ready && (!prev || !prev.ready || shaChanged)) {
    events.add("ready");
  }

  return {
    events: [...events],
    ready,
    newComments,
    newReviews,
    unresolvedCount,
    untrustedComments: summarizeUntrusted(curr, ignoreSet),
  };
}

export function buildCheckpoint(curr, ready) {
  // Leave untrusted items out, so they show up as new if their author is trusted later.
  const comments = {};
  for (const c of curr.comments.filter(isTrusted)) {
    comments[c.id] = c.updatedAt;
  }
  return {
    savedAt: new Date().toISOString(),
    headSha: curr.headSha,
    state: curr.state,
    mergeable: curr.mergeable,
    reviewDecision: curr.reviewDecision,
    ready,
    ci: curr.ci,
    comments,
    reviewIds: curr.reviews.filter(isTrusted).map((r) => r.id),
  };
}

function getDefaultStateFile(vcs, host, repo, id) {
  const hash = createHash("sha256")
    .update(`${vcs}:${host}:${repo}:${id}`)
    .digest("hex")
    .slice(0, 16);
  return join(tmpdir(), "babysit-pr-state", `${hash}.json`);
}

function loadState(filePath) {
  if (!existsSync(filePath)) return null;
  try {
    return JSON.parse(readFileSync(filePath, "utf8"));
  } catch {
    return null;
  }
}

function saveState(filePath, state) {
  mkdirSync(dirname(filePath), { recursive: true });
  writeFileSync(filePath, JSON.stringify(state, null, 2), "utf8");
}

function truncate(str, max) {
  if (str.length <= max) return str;
  return `${str.slice(0, max - 1)}…`;
}

function formatOutput(curr, diff) {
  return {
    events: diff.events,
    ready: diff.ready,
    pr: {
      vcs: curr.vcs,
      repo: curr.repo,
      id: curr.id,
      url: curr.url,
      state: curr.state,
      draft: curr.draft,
      headSha: curr.headSha,
      baseBranch: curr.baseBranch,
      headBranch: curr.headBranch,
      mergeable: curr.mergeable,
      reviewDecision: curr.reviewDecision,
    },
    ci: curr.ci,
    unresolvedCount: diff.unresolvedCount,
    newComments: diff.newComments,
    newReviews: diff.newReviews,
    untrustedComments: diff.untrustedComments,
  };
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function printHelp() {
  console.log(`Usage: node watch-pr.mjs [pr-ref] [options]

Monitor an open GitHub PR or GitLab MR and exit with compact JSON on actionable events.

Options:
  --vcs <github|gitlab>   Explicit VCS provider (auto-detected from URL/remote)
  --repo <owner/repo>     Repository/project slug (auto-detected from URL/remote)
  --host <hostname>       Custom host for GHE or self-hosted GitLab. Needed for a PR/MR URL on a
                          host that isn't this repo's remote, so credentials don't go astray
  --interval <sec>        Poll interval in seconds (default: 30)
  --timeout <sec>         Max wait seconds before exit 10 (default: 1800, 0=unlimited)
  --grace <sec>           Seconds before treating ci=none as ready (default: 0)
  --once                  Print current state/delta immediately and exit 0
  --reset                 Clear saved checkpoint state before polling
  --state-file <path>     Custom checkpoint JSON path
  --ignore-authors <csv>  Comma-separated author logins to ignore
  --trust-authors <csv>   Also act on these authors. By default only the viewer, people with a
                          role in the repo (GitHub owner/member/collaborator, GitLab developer
                          or higher) and GitHub apps count; others are only listed by URL
  --require-approval      Require approval before emitting 'ready'
  --include-self          Do not auto-absorb pre-start viewer comments
  -h, --help              Show this help

Exit codes:
  0  Actionable event occurred (or --once)
  10 Timeout reached with no new events
  1  Error`);
}

/**
 * Stops a lookalike URL (https://github.evil.example/o/r/pull/1) from receiving the user's token:
 * gh, glab, and the env tokens would all be used against whatever host the URL names.
 */
export function assertKnownHost(host, { explicitHost, originHost, env = process.env } = {}) {
  const known = ["github.com", "gitlab.com", env.GH_HOST, env.GITLAB_HOST, explicitHost, originHost]
    .filter(Boolean)
    .map((h) => h.toLowerCase().replace(/^https?:\/\//, "").replace(/[:/].*$/, ""));
  if (!known.includes(host.toLowerCase().replace(/:.*$/, ""))) {
    throw new Error(
      `Refusing to send credentials to "${host}": it is not this repo's remote. If the user trusts it, pass --host ${host}.`
    );
  }
}

async function resolveTarget(opts) {
  const parsedRef = opts.prRef ? parsePrRef(opts.prRef) : null;
  const gitCtx = detectGitContext();

  const host = opts.host || parsedRef?.host || gitCtx?.host || null;
  const vcs =
    opts.vcs ||
    parsedRef?.vcs ||
    inferVcsFromHost(host) ||
    gitCtx?.vcs ||
    null;

  if (!vcs) {
    throw new Error("Could not detect VCS provider. Pass a full PR/MR URL or specify --vcs github|gitlab.");
  }

  const resolvedHost = host || (vcs === "gitlab" ? process.env.GITLAB_HOST || "gitlab.com" : "github.com");
  assertKnownHost(resolvedHost, { explicitHost: opts.host, originHost: gitCtx?.host });
  const repo = opts.repo || parsedRef?.repo || gitCtx?.repo || null;
  if (!repo) {
    throw new Error("Could not detect repository slug. Pass a full PR/MR URL or specify --repo <owner/repo>.");
  }

  let id = parsedRef?.id || null;
  if (!id) {
    id =
      vcs === "github"
        ? await detectGitHubPrId(resolvedHost, repo, gitCtx?.branch)
        : await detectGitLabMrId(resolvedHost, repo, gitCtx?.branch);
  }

  return { vcs, host: resolvedHost, repo, id };
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    printHelp();
    process.exit(EXIT_EVENT);
  }

  const target = await resolveTarget(opts);
  const stateFile = opts.stateFile || getDefaultStateFile(target.vcs, target.host, target.repo, target.id);

  if (opts.reset && existsSync(stateFile)) {
    unlinkSync(stateFile);
  }

  let prev = loadState(stateFile);
  const startedAt = Date.now();
  let firstPollOfRun = true;

  const fetchOpts = { trustAuthors: opts.trustAuthors, memberCache: new Map() };
  const fetchSnapshot = () =>
    target.vcs === "github" ? fetchGitHubSnapshot(target, fetchOpts) : fetchGitLabSnapshot(target, fetchOpts);

  while (true) {
    // Fail at once on the first poll (likely a setup problem); later, ride out a brief outage.
    const attempts = opts.once || firstPollOfRun ? 1 : MAX_FAILED_POLLS;
    const curr = await fetchWithRetry(fetchSnapshot, attempts, () => sleep(opts.interval * 1000));
    const elapsedSec = (Date.now() - startedAt) / 1000;
    const allowNoCi = opts.once || elapsedSec >= Math.max(opts.grace, 15);

    const diff = computeEvents(prev, curr, {
      ignoreAuthors: opts.ignoreAuthors,
      requireApproval: opts.requireApproval,
      includeSelf: opts.includeSelf,
      firstPollOfRun,
      allowNoCi,
    });

    const nextCheckpoint = buildCheckpoint(curr, diff.ready);
    saveState(stateFile, nextCheckpoint);

    if (opts.once || diff.events.length > 0) {
      console.log(JSON.stringify(formatOutput(curr, diff), null, 2));
      process.exit(EXIT_EVENT);
    }

    if (opts.timeout > 0 && elapsedSec >= opts.timeout) {
      console.log(
        JSON.stringify(
          {
            events: ["timeout"],
            ready: diff.ready,
            pr: formatOutput(curr, diff).pr,
            ci: curr.ci,
            unresolvedCount: diff.unresolvedCount,
            untrustedComments: diff.untrustedComments,
          },
          null,
          2
        )
      );
      process.exit(EXIT_TIMEOUT);
    }

    prev = nextCheckpoint;
    firstPollOfRun = false;
    await sleep(opts.interval * 1000);
  }
}

// install.mjs links the skill folders. Node resolves links for import.meta.url but not for argv[1],
// so compare the real paths.
const isDirectRun =
  Boolean(process.argv[1]) &&
  existsSync(process.argv[1]) &&
  realpathSync.native(process.argv[1]) === realpathSync.native(fileURLToPath(import.meta.url));

if (isDirectRun) {
  main().catch((err) => {
    console.error(JSON.stringify({ error: err.message }));
    process.exit(EXIT_ERROR);
  });
}
