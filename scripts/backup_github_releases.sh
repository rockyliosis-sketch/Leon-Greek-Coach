#!/bin/bash
# 把 GitHub 上所有 Release（版本号、标题、日期、完整说明）备份成本地 Markdown。
# 每次发版后跑一次:  bash scripts/backup_github_releases.sh
set -e
cd "$(dirname "$0")/.."
REPO=rockyliosis-sketch/Leon-Greek-Coach
OUT=docs/GitHub发布记录备份.md

python3 - <<'PY'
import json
import subprocess
from datetime import datetime
from zoneinfo import ZoneInfo

repo = "rockyliosis-sketch/Leon-Greek-Coach"
out_path = "docs/GitHub发布记录备份.md"

import shutil

all_releases = []
use_gh = shutil.which("gh") is not None
for page in range(1, 5):
    raw = None
    if use_gh:
        try:
            raw = subprocess.check_output(
                ["gh", "api", f"repos/{repo}/releases?per_page=100&page={page}"],
                stderr=subprocess.DEVNULL,
                text=True,
            )
        except Exception:
            raw = None
    if raw is None:
        raw = subprocess.check_output(
            [
                "curl",
                "-fsSL",
                "-H",
                "Accept: application/vnd.github+json",
                f"https://api.github.com/repos/{repo}/releases?per_page=100&page={page}",
            ],
            text=True,
        )
    items = json.loads(raw)
    if not items:
        break
    all_releases.extend(items)
    if len(items) < 100:
        break

if not all_releases:
    raise SystemExit("未获取到任何 GitHub Release，取消覆盖写入。")

now_gr = datetime.now(ZoneInfo("Europe/Athens")).strftime("%Y-%m-%d %H:%M")
lines = [
    "# GitHub 发布记录备份",
    "",
    f"> 自动生成，请勿手改。来源：https://github.com/{repo}/releases",
    f"> 生成时间：{now_gr}（希腊时间）· 重新生成：`bash scripts/backup_github_releases.sh`",
    "",
    "| 版本 | 标记日期 | 标题 |",
    "| --- | --- | --- |",
]

for r in all_releases:
    tag = r.get("tag_name", "")
    name = (r.get("name") or tag).replace("|", "／")
    try:
        d = subprocess.check_output(
            ["git", "log", "-1", "--format=%ad", "--date=short", tag],
            stderr=subprocess.DEVNULL,
            text=True,
        ).strip()
    except Exception:
        d = (r.get("published_at") or "")[:10]
    lines.append(f"| {tag} | {d} | {name} |")

lines.append("")
for r in all_releases:
    tag = r.get("tag_name", "")
    name = r.get("name") or tag
    pub = (r.get("published_at") or "")[:10]
    body = (r.get("body") or "").replace("\r\n", "\n")
    shifted_body = "\n".join(
        ("#" + ln if ln.startswith("#") else ln) for ln in body.split("\n")
    )
    lines.extend(
        [
            "---",
            "",
            f"## {name}",
            "",
            f"- 版本：`{tag}` · 发布：{pub}",
            "",
            shifted_body,
            "",
        ]
    )

with open(out_path, "w", encoding="utf-8") as f:
    f.write("\n".join(lines))

print(f"已写入 {out_path}（共 {len(all_releases)} 个版本，{len(lines)} 行）")
PY
