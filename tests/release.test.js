const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const { readFileSync } = require("node:fs");
const test = require("node:test");

test("release versions match manifest, npm, both lockfile locations, runtime fallback and tag", async () => {
  const { checkVersion, verifyVersions } = await import("../scripts/check-version.mjs");
  const version = checkVersion();
  assert.equal(checkVersion("v" + version), version);
  const inputs = {
    manifest: { version },
    pkg: { version },
    lock: { version, packages: { "": { version } } },
    namespace: 'chrome?.runtime?.getManifest?.().version || "' + version + '"'
  };
  assert.equal(verifyVersions(inputs, "v" + version), version);
  for (const tag of [version, "v" + version + "-rc1", "v" + version + ".0", "../", "v1.2.3\n"]) {
    assert.throws(() => verifyVersions(inputs, tag), /release tag/);
  }
  for (const invalid of ["0.0.0", "001.2.3", "1.2.3.4", "1.2.65536", "1.2.x"]) {
    assert.throws(() => verifyVersions({ ...inputs, manifest: { version: invalid } }), /Chromium/);
  }
  for (const wrong of [
    { pkg: {} },
    { lock: { ...inputs.lock, version: "wrong" } },
    { lock: { version, packages: { "": {} } } },
    { namespace: "" }
  ])
    assert.throws(() => verifyVersions({ ...inputs, ...wrong }), /Synchronize/);
});

const publish = readFileSync(".github/workflows/prerelease.yml", "utf8");
test("only new tag pushes reach a separate publisher with no source checkout", () => {
  const validation = readFileSync(".github/workflows/release.yml", "utf8");
  assert.doesNotMatch(validation, /contents: write/);
  assert.match(
    publish,
    /github\.event\.created && !github\.event\.deleted && !github\.event\.forced/
  );
  assert.match(publish, /needs: \[tag, validate\]/);
  assert.equal(publish.match(/contents: write/g)?.length, 1);
  assert.doesNotMatch(publish, /actions\/checkout|npm |workflow_dispatch|pull_request/);
  for (const action of (publish + validation).matchAll(/uses: actions\/[^@\s]+@(\S+)/g)) {
    assert.match(action[1], /^[a-f0-9]{40}$/);
  }
});

// Run the actual isolated publisher step against synthetic files, refs and releases.
// Child processes are mocked before the step starts. No GitHub executable or token is used.
test("publisher rejects stale tags, duplicate releases, extra files and damaged packages", () => {
  const marker = "shell: python3 -I {0}\n        run: |\n";
  assert.ok(publish.includes(marker));
  const step = publish.split(marker)[1].replace(/^          /gm, "");
  const harness = String.raw`
import hashlib, json, os, pathlib, subprocess, sys, tempfile
from unittest.mock import patch
publisher = compile(sys.stdin.read(), "prerelease.yml", "exec")
tag, commit, obj = "v2.1.0", "a"*40, "b"*40
notes = b"# Example"
with tempfile.TemporaryDirectory() as work:
    os.chdir(work)
    for case in ("success", "duplicate", "newer", "moved", "advanced", "checksum", "zip", "extra", "asset"):
        os.mkdir(case)
        os.chdir(case)
        folder = pathlib.Path("candidate")
        folder.mkdir()
        archive = folder / "chatarchive-2.1.0.zip"
        archive.write_bytes(b"synthetic")
        digest = hashlib.sha256(archive.read_bytes()).hexdigest()
        checksum = folder / (archive.name+".sha256")
        checksum.write_bytes(f"{digest}  {archive.name}\n".encode())
        if case == "checksum": checksum.write_bytes(b"wrong")
        if case == "zip": archive.write_bytes(b"other")
        if case == "extra": (folder / "extra").write_bytes(b"unexpected")
        os.environ.update(GITHUB_REPOSITORY="example/project", GITHUB_REF_NAME=tag, GITHUB_SHA=commit,
                          TAG_OBJECT=obj, EXPECTED_SHA256=digest)
        def read(args):
            assert args[:2] == ["gh","api"] and args[2].startswith("repos/example/project/")
            name = args[2].removeprefix("repos/example/project/")
            if name == "contents/docs/releases/2.1.0.md?ref="+commit: return notes
            if name == "git/ref/heads/main": return json.dumps({"object":{"sha":"c"*40 if case=="advanced" else commit}})
            if name == "git/ref/tags/"+tag: return json.dumps({"object":{"sha":"d"*40 if case=="moved" else obj}})
            if name == "releases?per_page=100":
                previous = {"duplicate":tag,"newer":"v2.10.0"}.get(case,"v2.0.9")
                return json.dumps([[],[{"tag_name":previous}]])
            if name == "releases/tags/"+tag:
                return json.dumps({"prerelease":True,"draft":False,"assets":[
                    {"name":p.name,"state":"uploaded","digest":"sha256:"+hashlib.sha256(p.read_bytes()).hexdigest()}
                    for p in ([archive] if case=="asset" else [archive,checksum])
                ]})
            raise AssertionError(name)
        with patch.object(subprocess,"check_output",side_effect=read), patch.object(subprocess,"run") as create:
            try:
                exec(publisher,{})
            except SystemExit as error:
                assert error.code and case!="success", (case,error)
            else:
                assert case=="success",case
            if case in ["success","asset"]:
                args=create.call_args.args[0]
                assert args[:6]==["gh","release","create",tag,str(archive),str(checksum)]
                assert args[args.index("--repo")+1]=="example/project"
                assert {"--verify-tag","--prerelease","--latest=false"} <= set(args)
                assert create.call_args.kwargs=={"check":True,"input":notes}
                assert create.call_count==1
            else:
                create.assert_not_called()
        os.chdir(work)
`;
  const result = spawnSync("python3", ["-I", "-c", harness], {
    input: step,
    encoding: "utf8",
    env: { PATH: process.env.PATH }
  });
  assert.equal(result.status, 0, result.stderr);
});
