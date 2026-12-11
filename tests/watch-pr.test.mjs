import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildCheckpoint,
  computeEvents,
  normalizeGitHubSnapshot,
  normalizeGitLabSnapshot,
  parseArgs,
  parsePrRef,
  parseRemoteUrl,
} from "../skills/babysit-pr/scripts/watch-pr.mjs";

describe("parsePrRef", () => {
  it("parses GitHub PR URLs including subpaths and enterprise hosts", () => {
    assert.deepEqual(parsePrRef("https://github.com/acme/web/pull/42/files"), {
      vcs: "github",
      host: "github.com",
      repo: "acme/web",
      id: "42",
    });
    assert.deepEqual(parsePrRef("https://git.corp.io/org/svc/pull/7"), {
      vcs: "github",
      host: "git.corp.io",
      repo: "org/svc",
      id: "7",
    });
  });

  it("parses GitLab MR URLs including nested groups and legacy paths", () => {
    assert.deepEqual(
      parsePrRef("https://gitlab.com/org/sub/team/app/-/merge_requests/99#note_1"),
      {
        vcs: "gitlab",
        host: "gitlab.com",
        repo: "org/sub/team/app",
        id: "99",
      }
    );
    assert.deepEqual(
      parsePrRef("https://gitlab.internal.net/platform/api/merge_requests/12"),
      {
        vcs: "gitlab",
        host: "gitlab.internal.net",
        repo: "platform/api",
        id: "12",
      }
    );
  });

  it("parses numeric PR/MR references", () => {
    assert.deepEqual(parsePrRef("#15"), { id: "15", vcs: null, host: null, repo: null });
    assert.deepEqual(parsePrRef("!23"), { id: "23", vcs: "gitlab", host: null, repo: null });
    assert.deepEqual(parsePrRef("88"), { id: "88", vcs: null, host: null, repo: null });
  });
});

describe("parseRemoteUrl", () => {
  it("handles SSH and HTTPS remotes for GitHub and GitLab", () => {
    assert.deepEqual(parseRemoteUrl("git@github.com:acme/skills.git"), {
      host: "github.com",
      repo: "acme/skills",
      vcs: "github",
    });
    assert.deepEqual(
      parseRemoteUrl("ssh://git@gitlab.example.com:2222/group/sub/proj.git"),
      {
        host: "gitlab.example.com",
        repo: "group/sub/proj",
        vcs: "gitlab",
      }
    );
    assert.deepEqual(parseRemoteUrl("https://gitlab.com/myorg/app.git"), {
      host: "gitlab.com",
      repo: "myorg/app",
      vcs: "gitlab",
    });
  });
});

describe("parseArgs", () => {
  it("parses options and validates bounds", () => {
    const opts = parseArgs([
      "https://github.com/a/b/pull/3",
      "--interval",
      "15",
      "--timeout",
      "600",
      "--ignore-authors",
      "BotA, BotB",
      "--require-approval",
      "--once",
    ]);
    assert.equal(opts.prRef, "https://github.com/a/b/pull/3");
    assert.equal(opts.interval, 15);
    assert.equal(opts.timeout, 600);
    assert.deepEqual(opts.ignoreAuthors, ["bota", "botb"]);
    assert.equal(opts.requireApproval, true);
    assert.equal(opts.once, true);

    assert.throws(() => parseArgs(["--vcs", "svn"]), /Unsupported --vcs/);
    assert.throws(() => parseArgs(["--interval", "0"]), /positive number/);
  });
});

describe("normalizeGitHubSnapshot", () => {
  it("deduplicates re-run checks, merges commit statuses, and maps resolved threads", () => {
    const snap = normalizeGitHubSnapshot({
      repo: "acme/app",
      pr: {
        number: 10,
        html_url: "https://github.com/acme/app/pull/10",
        title: "Add feature",
        state: "open",
        draft: false,
        mergeable: true,
        mergeable_state: "clean",
        user: { login: "dev" },
        head: { sha: "sha1", ref: "feat/x" },
        base: { ref: "main" },
      },
      checkRuns: [
        { id: 1, name: "test", status: "completed", conclusion: "failure", html_url: "https://gh/1" },
        { id: 2, name: "test", status: "completed", conclusion: "success", html_url: "https://gh/2" },
        { id: 3, name: "lint", status: "completed", conclusion: "success" },
      ],
      commitStatus: {
        statuses: [
          { id: 5, context: "lint", state: "failure" }, // duplicate of check run -> skipped
          { id: 6, context: "deploy/preview", state: "success" },
        ],
      },
      reviewComments: [
        {
          id: 101,
          user: { login: "alice" },
          body: "Fix null check",
          path: "src/a.js",
          line: 12,
          updated_at: "2026-01-01T00:00:00Z",
        },
        {
          id: 102,
          user: { login: "bob" },
          body: "Resolved nit",
          path: "src/b.js",
          line: 4,
          updated_at: "2026-01-01T00:01:00Z",
        },
      ],
      threadResolutionMap: new Map([
        [101, false],
        [102, true],
      ]),
      reviewDecision: "CHANGES_REQUESTED",
      viewer: "dev",
    });

    assert.equal(snap.ci.status, "passing");
    assert.equal(snap.ci.passed, 3);
    assert.equal(snap.ci.failed, 0);
    assert.equal(snap.comments.find((c) => c.id === "rc:101").resolved, false);
    assert.equal(snap.comments.find((c) => c.id === "rc:102").resolved, true);
  });
});

describe("normalizeGitLabSnapshot", () => {
  it("ignores allow_failure failed jobs and system notes", () => {
    const snap = normalizeGitLabSnapshot({
      repo: "group/app",
      mr: {
        iid: 7,
        title: "Fix bug",
        state: "opened",
        sha: "glsha1",
        has_conflicts: false,
        draft: false,
        target_branch: "main",
        source_branch: "fix/bug",
        web_url: "https://gitlab.com/group/app/-/merge_requests/7",
        author: { username: "dev" },
      },
      jobs: [
        { id: 1, name: "unit", status: "failed", allow_failure: false, web_url: "https://gl/j1" },
        { id: 2, name: "unit", status: "success", allow_failure: false, web_url: "https://gl/j2" },
        { id: 3, name: "optional-bench", status: "failed", allow_failure: true },
      ],
      discussions: [
        {
          notes: [
            { id: 1, system: true, body: "added 1 commit", author: { username: "dev" } },
            {
              id: 2,
              system: false,
              type: "DiffNote",
              resolvable: true,
              resolved: false,
              body: "Handle empty input",
              author: { username: "reviewer" },
              position: { new_path: "lib/x.py", new_line: 30 },
              updated_at: "2026-01-01T00:02:00Z",
            },
          ],
        },
      ],
      approvals: { approved: true, approvals_left: 0, approved_by: [{ user: { username: "reviewer" } }] },
      viewer: "dev",
    });

    assert.equal(snap.ci.status, "passing");
    assert.equal(snap.ci.passed, 2);
    assert.equal(snap.ci.failed, 0);
    assert.equal(snap.reviewDecision, "APPROVED");
    assert.equal(snap.comments.length, 1);
    assert.equal(snap.comments[0].path, "lib/x.py");
    assert.equal(snap.comments[0].resolved, false);
  });
});

describe("computeEvents", () => {
  function baseSnap(overrides = {}) {
    return {
      vcs: "github",
      host: "github.com",
      repo: "acme/app",
      id: "1",
      url: "https://github.com/acme/app/pull/1",
      title: "Test",
      author: "dev",
      viewer: "dev",
      state: "open",
      draft: false,
      headSha: "sha1",
      baseBranch: "main",
      headBranch: "feat/1",
      mergeable: "clean",
      reviewDecision: "REVIEW_REQUIRED",
      ci: { status: "pending", total: 2, passed: 1, failed: 0, pending: 1, failures: [] },
      comments: [],
      reviews: [],
      ...overrides,
    };
  }

  it("emits no events on initial run while CI is pending and clean", () => {
    const res = computeEvents(null, baseSnap(), { firstPollOfRun: true });
    assert.deepEqual(res.events, []);
    assert.equal(res.ready, false);
  });

  it("emits ci_failed and new_comments on state transitions", () => {
    const s1 = baseSnap();
    const cp1 = buildCheckpoint(s1, false);

    const s2 = baseSnap({
      ci: {
        status: "failing",
        total: 2,
        passed: 1,
        failed: 1,
        pending: 0,
        failures: [{ name: "test", conclusion: "failure", url: "https://ci/1" }],
      },
      comments: [
        {
          id: "rc:1",
          kind: "review_comment",
          author: "coderabbitai[bot]",
          body: "Potential NPE",
          path: "a.ts",
          line: 10,
          resolved: false,
          updatedAt: "2026-01-01T00:05:00Z",
        },
      ],
    });

    const res = computeEvents(cp1, s2, { firstPollOfRun: false });
    assert.ok(res.events.includes("ci_failed"));
    assert.ok(res.events.includes("new_comments"));
    assert.equal(res.ready, false);
    assert.equal(res.unresolvedCount, 1);
  });

  it("absorbs agent's own pre-start reply on firstPollOfRun, but wakes on live user reply", () => {
    const s1 = baseSnap();
    const cp1 = buildCheckpoint(s1, false);

    const withSelfReply = baseSnap({
      comments: [
        {
          id: "rc:9",
          kind: "issue_comment",
          author: "dev",
          body: "Fixed in commit abc",
          path: null,
          line: null,
          resolved: null,
          updatedAt: "2026-01-01T00:06:00Z",
        },
      ],
    });

    // Restarting watcher right after agent replied -> absorbed (no false wake)
    const restartRes = computeEvents(cp1, withSelfReply, { firstPollOfRun: true });
    assert.equal(restartRes.events.includes("new_comments"), false);

    // While watcher is actively waiting -> user comments from phone -> wakes!
    const liveRes = computeEvents(cp1, withSelfReply, { firstPollOfRun: false });
    assert.equal(liveRes.events.includes("new_comments"), true);
  });

  it("emits ready when CI passes, comments resolved, and approval criteria met", () => {
    const s1 = baseSnap();
    const cp1 = buildCheckpoint(s1, false);

    const s2 = baseSnap({
      ci: { status: "passing", total: 2, passed: 2, failed: 0, pending: 0, failures: [] },
      reviewDecision: "APPROVED",
    });

    const res = computeEvents(cp1, s2, { requireApproval: true });
    assert.ok(res.events.includes("ci_passed"));
    assert.ok(res.events.includes("approved"));
    assert.ok(res.events.includes("ready"));
    assert.equal(res.ready, true);
  });

  it("blocks ready if requireApproval is set and PR is not approved", () => {
    const s = baseSnap({
      ci: { status: "passing", total: 1, passed: 1, failed: 0, pending: 0, failures: [] },
      reviewDecision: "REVIEW_REQUIRED",
    });
    const res = computeEvents(null, s, { requireApproval: true });
    assert.equal(res.ready, false);
    assert.ok(res.events.includes("ci_passed"));
    assert.equal(res.events.includes("ready"), false);
  });
});
