# The rooms behind the TV

Every region has a living room for each decade: `maghreb`, `egypt` (with Sudan), `levant` (with Iraq) and `gulf` (with Yemen).
For each there is a picture by day, one at night with the lamp lit, and one of the light the screen alone throws.

They start as pictures made with Gemini, kept in `art/photos`. They are doubled in size, and `light.py` then adds the
shadow of the set, the night with the lamp lit and the light of the screen. A new picture needs a line in `light.py`.

    pip install onnxruntime pillow numpy
    python art/enlarge.py real_esrgan_x2.onnx maghreb-70 maghreb-80 maghreb-90      # and so on
    python art/light.py maghreb-70 maghreb-80 maghreb-90

The cabinet under the set in `gulf-70` is not in the photo. It is a 3D model, which must be rendered before `light.py gulf-70`:

    pip install bpy                     # Blender as a Python package, needs Python 3.13
    python art/textures.py && python art/room.py stand day 100 64 art/build/stand.png

`room.py` and `pack.py` also hold the first Moroccan rooms, which were 3D models too. The site no longer uses them.

A photo by night, taken from the same spot, can replace the computed one: save it as `art/photos/gulf-80-night.jpg` and enlarge it too.
`enlarge.py` then writes `gulf-80-night-big.png`, which `light.py` picks up.

## Where the set stands

`--span`, `--mid` and `--feet` in `public/style.css` say how large the set is in each picture and where its feet are.
The set must look its real size, 75 to 90 cm wide, next to the furniture, and always stand on something.
Which countries share a region is in `public/room.js`.
