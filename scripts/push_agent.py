"""Build the full agent payload from the project files and PUT it to Bolna.
Usage: python3 -I put_agent.py <project_dir> <agent_id> [--dry-run]"""
import json, sys, os, urllib.request, urllib.error

proj, agent_id = sys.argv[1], sys.argv[2]
dry = "--dry-run" in sys.argv
read = lambda p: open(os.path.join(proj, p), encoding="utf-8").read().strip()

body = json.load(open(os.path.join(proj, "agents/admissions-outreach.agent.json"), encoding="utf-8"))
en, hi, hangup = read("agents/prompts/admissions-outreach.en.md"), read("agents/prompts/admissions-outreach.hi.md"), read("agents/prompts/admissions-outreach.hangup.md")
task = body["agent_config"]["tasks"][0]
langs = task["tools_config"]["multilingual_config"]["languages"]
langs["en"]["system_prompt"] = en
langs["hi"]["system_prompt"] = hi
task["task_config"]["call_cancellation_prompt"] = hangup
body["agent_prompts"]["task_1"]["system_prompt"] = en
assert "SEE agents/" not in json.dumps(body, ensure_ascii=False), "unfilled placeholder"

if dry:
    print("transcriber:", task["tools_config"]["transcriber"])
    print("task_config:", {k: v for k, v in task["task_config"].items() if k != "call_cancellation_prompt"})
    print("prompt chars: en", len(en), "hi", len(hi), "hangup", len(hangup))
    sys.exit(0)

cfg = json.load(open(os.path.expanduser("~/.claude.json")))
auth = cfg["mcpServers"]["bolna"]["headers"]["Authorization"]
req = urllib.request.Request(f"https://api.bolna.ai/v2/agent/{agent_id}", method="PUT",
    data=json.dumps(body, ensure_ascii=False).encode("utf-8"),
    headers={"Authorization": auth, "Content-Type": "application/json"})
try:
    with urllib.request.urlopen(req, timeout=30) as r:
        print(r.status, r.read().decode()[:500])
except urllib.error.HTTPError as e:
    print("HTTP", e.code, e.read().decode()[:1000])
