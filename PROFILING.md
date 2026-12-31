# Profiling Parrock workflows with one pytest bug

Run the same task four times in Claude Code to see what Ponytail and Superpowers each contribute. This pilot checks whether the comparison works. One run per configuration cannot establish which setup performs best.

The task is [SWE-bench Verified, pytest-dev__pytest-10356](https://huggingface.co/datasets/princeton-nlp/SWE-bench_Verified/viewer/default/test?row=332). Pytest loses markers when a class inherits from multiple marked bases. The dataset rates this as 1–4 hours of human work. It exercises code navigation, inheritance semantics and regression testing while keeping local grading quick.

| Directory | Workflow | Ponytail |
|---|---|---|
| `baseline` | None | Off |
| `ponytail` | None | On |
| `superpowers` | Superpowers | Off |
| `combined` | Superpowers | On |

## 1. Prepare the host

Use Bash with Git, curl, tar, Python 3, Podman and Parrock. Configure Git's author identity before starting. Rebuild Parrock once if needed. Keep the same image, Claude Code version, model, effort setting and time limit across runs. Use a fresh benchmark directory for each repetition.

Run the following blocks in the same host shell. Only the four project directories will be mounted for the agents. Keep the task data, evaluation patch and results in their parent directory. Never give the agent the dataset row or this guide.

```bash
mkdir -p ~/benchmarks
pilot=$(mktemp -d ~/benchmarks/pytest-10356.XXXXXX)
cd "$pilot" || exit 1
pwd
parrock --version > versions.txt
parrock --versions >> versions.txt
podman image inspect --format '{{.Id}}' parrock-sandbox >> versions.txt
cat versions.txt

base=3c1534944cbd34e8a41bc9e76818018fadefc9a1
curl -fsSL "https://codeload.github.com/pytest-dev/pytest/tar.gz/$base" -o pytest.tar.gz
curl -fsSL 'https://datasets-server.huggingface.co/rows?dataset=princeton-nlp%2FSWE-bench_Verified&config=default&split=test&offset=332&length=1' -o row.json
python3 - "$base" <<'PY'
import json, pathlib, sys
row = json.loads(pathlib.Path("row.json").read_text())["rows"][0]["row"]
assert row["instance_id"] == "pytest-dev__pytest-10356"
assert row["base_commit"] == sys.argv[1]
prompt = """Resolve the following issue in the current repository. Implement the necessary changes, add appropriate regression tests, and verify your solution. Work autonomously until complete. Do not consult external solutions, GitHub issues or upstream repository history. The Python virtual environment is available at .venv.

"""
pathlib.Path("task.txt").write_text(prompt + row["problem_statement"])
pathlib.Path("held-out.patch").write_text(row["test_patch"])
PY
```

Stop if either download or assertion fails. The row number may change in a future dataset revision. The commit and instance ID identify the intended task.

## 2. Create independent starting points

The source archive excludes later Git history. Make a local baseline commit so that changes remain measurable even if the agent makes commits.

```bash
(
  set -e
  for variant in baseline ponytail superpowers combined; do
    mkdir "$variant"
    tar -xzf pytest.tar.gz --strip-components=1 -C "$variant"
    git -C "$variant" init -q
    git -C "$variant" add .
    git -C "$variant" commit -qm 'Benchmark starting point'
    git -C "$variant" rev-parse HEAD > "$variant.base"
  done
)

cat > setup.sh <<'SH'
set -e
uv venv --python 3.11
SETUPTOOLS_SCM_PRETEND_VERSION=7.2.0 uv pip install -e . 'pluggy<1.6' py hypothesis
SH

parrock --path baseline -- bash -s < setup.sh
parrock --path ponytail --ponytail -- bash -s < setup.sh
parrock --path superpowers --workflow superpowers -- bash -s < setup.sh
parrock --path combined --workflow superpowers --ponytail -- bash -s < setup.sh
```

Check that all four setups finished successfully. The editable install points pytest at the working tree. The version override supplies the metadata missing from the source archive. Leave these containers running so subsequent commands reuse their settings.

## 3. Run the task

Run one variant at a time. Set `variant` to the directory name for each trial. Authenticate before timing and use a fresh Claude Code conversation each time. Record the actual model and effort setting.

```bash
variant=baseline
parrock --path "$variant" -- printenv PARROCK_WORKFLOW PARROCK_PONYTAIL
parrock --path "$variant" -- claude --version
cat task.txt
parrock --path "$variant" -- bash -c 'source .venv/bin/activate && exec cla'
```

Paste the entire contents of `task.txt` unchanged. Start timing at submission and stop when the agent declares completion or reaches the agreed limit. Exclude sign-in, installation and grading time. Give no hints. Record any questions, answers or manual assistance. Capture usage and observed skill or subagent activity before exiting. Mark unavailable metrics as unknown.

Back in the host shell, save the changes before moving on. The diff includes committed and uncommitted changes to tracked files. The status file also lists untracked files, which need separate review.

```bash
git -C "$variant" status --short > "$variant.status"
git -C "$variant" diff --stat "$(cat "$variant.base")" > "$variant.stat"
git -C "$variant" diff "$(cat "$variant.base")" > "$variant.diff"
```

Repeat for the other three directories. Keep the finished trees intact and wait until all four runs are complete before opening the grading materials.

## 4. Grade the results

Use a fresh directory for each evaluation. For this pytest task, copy the candidate's entire `src/` tree onto the original tests and configuration. This includes new source files and deletions while preventing edits to the existing test file from interfering with the hidden patch. Review any required changes outside `src/` separately. This is a focused local check, not an official SWE-bench harness score.

```bash
(
  set -eo pipefail
  for variant in control baseline ponytail superpowers combined; do
    grade="grade-$variant"
    mkdir "$grade"
    tar -xzf pytest.tar.gz --strip-components=1 -C "$grade"
    if [[ $variant != control ]]; then
      mv "$grade/src" "$variant.original-src"
      cp -a "$variant/src" "$grade/src"
    fi
    git -C "$grade" apply "$pilot/held-out.patch"
    parrock --path "$grade" -- bash -s < setup.sh
    if parrock --path "$grade" -- .venv/bin/python -m pytest -q testing/test_mark.py > "$variant.log" 2>&1; then
      echo "$variant passed"
    else
      echo "$variant failed or encountered an error"
    fi
    tail -n 6 "$variant.log"
    parrock --path "$grade" --down
  done
)
```

The unmodified control should fail only `testing/test_mark.py::test_mark_mro`. In the pilot environment the control produced **1 failed, 88 passed, 1 expected failure**. The reference fix produced **89 passed, 1 expected failure**. If the control differs, investigate the environment before comparing agents. Inspect logs for skipped tests or collection errors. Run the agent's own regression tests in its original tree separately.

## 5. Record and interpret

| Metric | Baseline | Ponytail | Superpowers | Combined |
|---|---|---|---|---|
| Held-out test passed | | | | |
| New failures or skips | | | | |
| Agent added a useful regression test | | | | |
| Elapsed seconds | | | | |
| Input / output tokens | | | | |
| Skills used / subagents launched | | | | |
| Files changed / lines added and removed | | | | |
| Human interventions | | | | |

Compare baseline with Superpowers, then Ponytail with combined, to estimate the workflow's effect with Ponytail held constant. Compare baseline with Ponytail and Superpowers with combined to examine Ponytail's effect. Prioritize correctness, then compare time, usage and review effort among successful runs. Enabling Superpowers alone does not demonstrate delegation.

Once results are saved, stop the four agent containers. This discards their container homes and sign-ins. The project files and logs remain on the host.

```bash
for variant in baseline ponytail superpowers combined; do
  parrock --path "$variant" --down
done
```

For a larger study, sample multiple repositories and difficulty levels, repeat each condition, randomize run order within each task and freeze dependencies. Record timeouts and failures alongside successes. Public tasks may have appeared in training data.
