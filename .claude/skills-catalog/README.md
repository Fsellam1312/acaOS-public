# Skills catalog

Goal packs this OS does not need right now live here: Claude does not load
them, so they cost no context and trigger nothing. They are parked, not
retired (retired skills go to `.claude/skills-archive/`).

A pack is a skill folder with a `pack.yaml` (see `lib/acaos/packs.py`). The
onboarding (`hello-baby`) installs the packs that serve the user's goals and
parks the others here. By hand:

```bash
python scripts/skills.py list
python scripts/skills.py install <pack>   # back into .claude/skills/
python scripts/skills.py park <pack>      # out of the way, data untouched
```
