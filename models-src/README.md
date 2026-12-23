# Model sources

Editable sources of the 3D models in `public/models/`. They are not served by the app.

| Source | Exported to | |
| --- | --- | --- |
| `cat.blend` (Blender 5.3) | `public/models/cat.glb` | The study cat: rig `CatRig`, actions `Idle`, `Typing`, `Wave`; fur texture packed in the file |

To update the cat: edit `cat.blend`, then File → Export → glTF 2.0 (.glb) to `public/models/cat.glb`,
with animations included.
