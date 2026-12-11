# Change requests (RFCs) - see skills/wfeo-align/SKILL.md s4
Newest at the bottom. A change to a shared file or interface is not done until its RFC is `status: accepted` with all affected members in `approved:`.

## RFC-0 Initial split into member folders (v4 kit)
status: accepted
from: M1   affects: M1 M2 M3   touches: repository layout, shared/contracts.yaml, shared/INTERFACES.md
why: three people need parallel folders and a checkable contract
change: member1_sim_shield/, member2_rl/, member3_web_writing/, shared/, skills/wfeo-align/; arm directory names fixed (contracts.yaml arms); kpis.json gains params_sha, git_hash, sensing
rerun: none
approved: M1 M2 M3

## RFC-1 replay_index schema arm pattern rejects the GreenWave arms
status: proposed
from: M3   affects: M1 M2 M3   touches: shared/replay_index.schema.json
why: M2's replay handoffs name the trained-policy arms GreenWave_v1.1 / GreenWave_v2, which fail the schema's arm pattern `^A[0-7]_[a-z0-9_]+$`; results/handoff/replays_index.json (36 entries) is valid against every other keyword
change: widen the pattern to `^(A[0-7]_[a-z0-9_]+|GreenWave_v[0-9.]+)$`, or map the GreenWave arms onto contract arm names and keep the pattern
rerun: none
approved:

## RFC-2 Judge-facing README rewrite
status: proposed
from: M3   affects: M1 M2 M3   touches: README.md
why: the old README was a 35-line kit setup note; a judge needs the product story, the dashboard walkthrough, and the exact local run command in one place
change: replace the root README with the project/problem/solution/architecture/setup/roadmap sections and a page-by-page website guide; no code or interface changes
rerun: none
approved:
