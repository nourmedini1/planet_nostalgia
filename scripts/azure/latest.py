"""Read the newest successful master release from GitHub Actions without executing artifacts."""
import io
import json
import os
import re
import subprocess
import zipfile


def api(path):
    return subprocess.check_output(["gh", "api", "repos/nourmedini1/planet_nostalgia/actions/" + path])


def latest():
    runs = json.loads(api("workflows/release.yml/runs?branch=master&event=push&status=success&per_page=100"))
    candidates = [r for r in runs["workflow_runs"] if r["head_branch"] == "master"
                  and r["event"] == "push" and r["conclusion"] == "success"
                  and r["head_repository"]["full_name"] == os.environ["GITHUB_REPOSITORY"]]
    if not candidates:
        raise SystemExit("No successful master publication exists yet.")
    run = max(candidates, key=lambda r: r["run_number"])
    files = json.loads(api(f"runs/{run['id']}/artifacts"))["artifacts"]
    releases = [a for a in files if re.fullmatch(r"release-[0-9]+", a["name"]) and not a["expired"]]
    if not releases:
        raise SystemExit("Release metadata expired. Re-run the master publication.")
    artifact = max(releases, key=lambda a: a["id"])
    with zipfile.ZipFile(io.BytesIO(api(f"artifacts/{artifact['id']}/zip"))) as archive:
        if archive.getinfo("release.json").file_size > 1024:
            raise SystemExit("Invalid release metadata.")
        data = json.loads(archive.read("release.json"))
    if data["revision"] != run["head_sha"] or not re.fullmatch(r"sha256:[0-9a-f]{64}", data["digest"]):
        raise SystemExit("Mismatched release metadata.")
    print(data["digest"], run["head_sha"], run["run_number"])


if __name__ == "__main__":
    latest()
