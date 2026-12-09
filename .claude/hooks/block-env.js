// PreToolUse hook: stops Claude from reading .env files (secrets) through any tool.
// .env.example stays readable. Matches tokens like .env, server/.env, .env.local, --env-file=.env
let input = "";
process.stdin.on("data", (c) => (input += c));
process.stdin.on("end", () => {
  let data = {};
  try { data = JSON.parse(input.replace(/^﻿/, "")); } catch { data = { tool_input: { command: input } }; }
  const t = data.tool_input || {};
  const text = [t.command, t.file_path, t.path, t.glob, t.pattern].filter(Boolean).join(" ");
  const envFile = /(^|[\\/\s"'`=:(,;|])\.env(?!\.example\b)(\.[\w.-]+)?(?=$|[\s"'`),;|*])/i;
  if (envFile.test(text)) {
    process.stdout.write(JSON.stringify({
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        permissionDecision: "deny",
        permissionDecisionReason: "Blocked by project setting: .env files contain secrets and must not be read. Ask the user to check the file themselves.",
      },
    }));
  }
  process.exit(0);
});
