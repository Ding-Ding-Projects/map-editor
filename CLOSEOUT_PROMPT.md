# Closeout prompt

Copy the block below into a new session to pick this project up where it stands.

```text
You are continuing work on Ding-Ding-Projects/map-editor (branch main). Read HANDOFF.md, ROADMAP.md and
docs/features/INVENTORY.md first; the inventory is the honest list of what is built, partial and unbuilt.

State on 2026-11-28:
- The editor map is drawn from kept tiles (src/ui/maptiles.ts), so it no longer turns black while it is dragged
  and it fills the view at every zoom. Checked in headless Edge and in the unpackaged desktop app.
- The desktop app asks for no account; a key made at each start keeps other programs out. The web app and the
  appliance keep their sign-in. The installed package was not run.
- Twelve tests in eight files fail on a Windows checkout (they did before these changes); run the checks on
  Linux for the record. Check the newest Build and release run before relying on a release.

Next, in this order:
1. The goal is the original Amulet editor. Stage one (3D fly view, src/ui/fly3d.ts and src/core/mesh.ts) and
   Minecraft textures (src/core/textures.ts, src/ui/atlas.ts) and block shapes (src/core/shapes.ts) are built.
   Do stage two, box selection by clicking in 3D, then the later stages listed in ROADMAP.md. Put each screen
   on the design canvas (design/canvas), written by an Opus agent, before building it. The Amulet source may
   sit next to this repository.
2. Try the desktop top bar's window dragging and hidden menu shortcuts, and the installed package.
3. The editor shows a sideways scrollbar and a cut-off version line at 1440 px wide, and logs
   "Identifier 'intermediateBody' has already been declared".

Rules: run node scripts/local-checks.mjs record before every commit; never write private vocabulary into this
public repository; never delete a release, a world or user data without the maintainer saying so; tick
ROADMAP.md only after trying the built result.
```
