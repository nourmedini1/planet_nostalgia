"""Exercise the actual runner and VM scripts with offline command doubles."""
import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest
import zipfile

ROOT = Path(__file__).resolve().parents[1]
AZURE = ROOT / "scripts/azure"
REPO = "nourmedini1/planet_nostalgia"
REVISION = "a" * 40
DIGEST = "b" * 64
OLD = "c" * 64


class Deployment(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.work = Path(tmp.name)
        self.log = self.work / "calls"
        self.log.touch()
        self.env = dict(PATH=f"{self.work}:/usr/bin:/bin", PN_HOME=str(self.work), LOG=str(self.log),
                        AZURE_VM_ID="/subscriptions/test/resourceGroups/demo/providers/Microsoft.Compute/virtualMachines/demo",
                        GITHUB_REPOSITORY=REPO, GITHUB_REF="refs/heads/master", GITHUB_ACTOR_ID="124443571",
                        GITHUB_SHA=REVISION, GITHUB_TRIGGERING_ACTOR="nourmedini1", PUBLISHED_SHA=REVISION)
        self.mock("az", """
case "$*" in
  *vmAgent*) echo ProvisioningState/succeeded ;;
  *get-instance-view*) cat "$PN_HOME/power" ;;
  *deallocate*) echo PowerState/deallocated > "$PN_HOME/power" ;;
  *"vm start"*) echo PowerState/running > "$PN_HOME/power" ;;
  *run-command*)
    while [[ $1 != --scripts ]]; do shift; done
    sh -n "${2#@}"
    if [[ -z ${FAILED:-} ]]; then tail -1 "${2#@}"; fi ;;
  *) exit 4 ;;
esac
""")
        self.mock("docker", """
case "$*" in
  "image inspect -f"*) echo "$GITHUB_SHA" ;;
  "compose config --no-path-resolution"*) echo '{"volumes":{},"services":{"mongo":{},"qdrant":{}}}' ;;
  "manifest inspect"*) [[ -z ${PRIVATE:-} ]] ;;
esac
""")
        self.mock("gh", """
case "$*" in
  *branches/master*) echo "$GITHUB_SHA" ;;
  *release.yml/runs*) cat "$PN_HOME/runs" ;;
  */runs/7/artifacts) echo '{"artifacts":[{"id":11,"name":"release-1","expired":false}]}' ;;
  */artifacts/11/zip) cat "$PN_HOME/release.zip" ;;
  *) exit 5 ;;
esac
""")
        self.power("running")
        self.metadata()

    def mock(self, name, body):
        path = self.work / name
        path.write_text('#!/bin/bash\nset -eu\necho "' + name + ' $*" >> "$LOG"\n' + body)
        path.chmod(0o700)

    def metadata(self, digest=DIGEST):
        run = dict(id=7, head_sha=REVISION, run_number=7, head_branch="master", event="push",
                   conclusion="success", head_repository={"full_name": REPO})
        (self.work / "runs").write_text(json.dumps({"workflow_runs": [
            dict(run, id=1, run_number=1), dict(run, id=8, run_number=8, event="pull_request"), run]}))
        with zipfile.ZipFile(self.work / "release.zip", "w") as archive:
            archive.writestr("release.json", json.dumps(dict(revision=REVISION, digest="sha256:" + digest)))

    def power(self, value):
        (self.work / "power").write_text("PowerState/" + value)

    def invoke(self, script, *args, ok=True, **extra):
        result = subprocess.run(["bash", AZURE / script, *args], env={**self.env, **extra},
                                capture_output=True, timeout=10)
        self.assertEqual(result.returncode == 0, ok, result.stderr)
        return self.log.read_text()

    def mock_cloud_setup(self):
        self.mock("az", r"""
vm="$AZURE_VM_ID"
scope=${vm%/providers/*}
case "$*" in
  "account show --query id"*) echo test ;;
  "account show --query tenantId"*) echo tenant ;;
  "group show"*) echo "$scope" ;;
  "vm show -g"*) echo "$vm" ;;
  "vm show --ids"*) echo "${REGION:-francecentral}" ;;
  "rest --method put"*)
    while [[ $1 != --body ]]; do shift; done
    echo "$2" > "$PN_HOME/schedule" ;;
  "rest --method get"*) cat "$PN_HOME/schedule" ;;
  "identity show"*principalId*) echo principal ;;
  "identity show"*clientId*) echo client ;;
  "identity show"*) [[ -f $PN_HOME/identity ]] ;;
  "identity create"*) touch "$PN_HOME/identity" ;;
  "identity "*) : ;;
  "role definition list --name Planet"*) : ;;
  "role definition create"*) echo "$5" > "$PN_HOME/role"; echo role-id ;;
  "role definition list --name role-id"*) jq '[{roleType:"CustomRole",assignableScopes:.AssignableScopes,permissions:[{actions:.Actions,dataActions:[]}]}]' "$PN_HOME/role" ;;
  "role assignment list"*)
    if [[ -f $PN_HOME/assigned ]]; then
      jq -nc --arg vm "$vm" '[{principalId:"principal",scope:$vm,roleDefinitionId:"/roles/role-id"}]'
    else echo '[]'; fi ;;
  "role assignment create"*) touch "$PN_HOME/assigned" ;;
  *) exit 7 ;;
esac
""")

    def test_cloud_setup_limits_permissions_and_schedules_paris_shutdown(self):
        self.mock_cloud_setup()
        calls = self.invoke("connect.sh", "demo", "demo")
        self.assertIn("repo:nourmedini1@124443571/planet_nostalgia@1485930096:environment:production", calls)
        self.assertIn("--scope " + self.env["AZURE_VM_ID"], calls)
        self.assertNotIn("Contributor", calls)
        permissions = json.loads((self.work / "role").read_text())["Actions"]
        self.assertEqual({action.split("virtualMachines/")[-1] for action in permissions},
                         {"read", "instanceView/read", "start/action", "deallocate/action", "runCommand/action"})
        schedule = json.loads((self.work / "schedule").read_text())["properties"]
        self.assertEqual(schedule["dailyRecurrence"]["time"], "2300")
        self.assertEqual(schedule["timeZoneId"], "Romance Standard Time")

    def test_manual_shutdown_skips_schedule_and_still_connects_github(self):
        self.mock_cloud_setup()
        calls = self.invoke("connect.sh", "demo", "demo", "--manual-shutdown", REGION="spaincentral")
        self.assertNotIn("az rest", calls)
        self.assertFalse((self.work / "schedule").exists())
        self.assertIn("identity create -g demo -n planet-actions-demo -l spaincentral", calls)
        self.assertIn("identity federated-credential create", calls)
        self.assertIn("role assignment create --role role-id --assignee-object-id principal "
                      "--assignee-principal-type ServicePrincipal --scope " + self.env["AZURE_VM_ID"], calls)

    def test_invalid_shutdown_option_stops_before_azure(self):
        self.assertEqual(self.invoke("connect.sh", "demo", "demo", "--manual", ok=False), "")

    def test_owner_branch_and_rerun_checks_precede_azure(self):
        for changed in [dict(GITHUB_ACTOR_ID="1"), dict(GITHUB_TRIGGERING_ACTOR="another-user"),
                        dict(GITHUB_REF="refs/heads/feature"), dict(GITHUB_REPOSITORY="other/repo")]:
            self.assertEqual(self.invoke("control.sh", "start", ok=False, **changed), "")

    def test_merge_while_off_costs_no_compute(self):
        self.power("deallocated")
        calls = self.invoke("control.sh", "auto")
        self.assertEqual(len(calls.splitlines()), 1)
        self.assertIn("get-instance-view", calls)

    def test_auto_rollout_requires_current_master_and_guest_success(self):
        calls = self.invoke("control.sh", "auto", PUBLISHED_SHA="0" * 40)
        self.assertNotIn("run-command", calls)
        self.assertIn("run-command", self.invoke("control.sh", "auto"))
        self.invoke("control.sh", "auto", FAILED="1", ok=False)

    def test_start_requires_public_verified_release_before_power_on(self):
        self.power("deallocated")
        self.invoke("control.sh", "start", PRIVATE="1", ok=False)
        self.metadata("invalid")
        calls = self.invoke("control.sh", "start", ok=False)
        self.assertNotIn("vm start", calls)
        self.metadata()
        calls = self.invoke("control.sh", "start")
        self.assertLess(calls.index("manifest inspect"), calls.index("vm start"))
        self.assertIn("run-command", calls)

    def test_stop_confirms_power_off_and_rollback_stays_off(self):
        self.assertIn("vm deallocate", self.invoke("control.sh", "stop"))
        calls = self.invoke("control.sh", "rollback", ok=False)
        self.assertNotIn("vm start", calls)

    def prepare_vm(self):
        for name in [".env", "demo.htpasswd"]:
            (self.work / name).write_text("fixture")
        (self.work / "state").write_text(f"{OLD} - 6\n")
        for digest in [OLD, DIGEST]:
            base = self.work / "releases" / digest
            (base / "scripts").mkdir(parents=True)
            (base / "deploy").mkdir()
            (base / "scripts/compose-check.sh").write_text('echo "$PN_IMAGE" >> "$LOG"\n')
            for name in ["storage-version", "init.cjs", "mongo-init.js", "serve-qdrant.sh"]:
                (base / "deploy" / name).write_text("same")

    def test_stale_release_and_database_change_leave_stack_alone(self):
        self.prepare_vm()
        self.invoke("rollout.sh", "deploy", DIGEST, REVISION, "4", ok=False)
        (self.work / "releases" / DIGEST / "deploy/storage-version").write_text("2")
        calls = self.invoke("rollout.sh", "deploy", DIGEST, REVISION, "7", ok=False)
        self.assertNotIn("compose up", calls)
        self.assertNotIn("compose run", calls)

    def test_unhealthy_release_recovers_previous_digest_and_keeps_volumes(self):
        self.prepare_vm()
        (self.work / "releases" / DIGEST / "scripts/compose-check.sh").write_text("exit 1\n")
        calls = self.invoke("rollout.sh", "deploy", DIGEST, REVISION, "7", ok=False)
        self.assertIn("@sha256:" + OLD, calls)
        self.assertNotIn(" down", calls)
        self.assertNotIn("volume rm", calls)
        self.assertEqual((self.work / "state").read_text(), f"{OLD} - 6\n")

    def test_manual_rollback_keeps_high_water_mark(self):
        self.prepare_vm()
        self.invoke("rollout.sh", "deploy", DIGEST, REVISION, "7")
        self.invoke("rollout.sh", "rollback")
        self.assertEqual((self.work / "state").read_text(), f"{OLD} {DIGEST} 7\n")


if __name__ == "__main__":
    unittest.main()
