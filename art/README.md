# The rooms behind the TV

The Moroccan living rooms, `public/img/room-70-*.webp` to `room-90-*.webp`, are 3D models, drawn by code and rendered with Blender.
For each decade there is a picture by day, one at night with the lamp lit, and one of the light the screen alone throws.

    pip install bpy pillow numpy        # Blender as a Python package, needs Python 3.13
    python art/textures.py
    for era in 70 80 90; do
      python art/room.py $era day   80 40 art/build/$era-day.png     # percent of 2400x1450, samples, output
      python art/room.py $era night 80 40 art/build/$era-night.png
      python art/room.py $era glow  50 40 art/build/$era-glow.png
    done
    python art/pack.py

## The rooms of the other regions

These start as pictures made with Gemini, kept in `art/photos`. They are doubled in size, and `light.py` then adds the
shadow of the set, the night with the lamp lit and the light of the screen.

    pip install onnxruntime pillow numpy
    python art/enlarge.py real_esrgan_x2.onnx gulf-70 gulf-80 gulf-90
    python art/textures.py && python art/room.py stand day 100 64 art/build/stand.png   # the cabinet under the 70s set
    python art/light.py gulf-70 gulf-80 gulf-90

A photo by night, taken from the same spot, can replace the computed one: save it as `art/photos/gulf-80-night.jpg` and enlarge it too.
`enlarge.py` then writes `gulf-80-night-big.png`, which `light.py` picks up.

## Where the set stands

`--span`, `--mid` and `--feet` in `public/style.css` say how large the set is in each picture and where its feet are.
The set must look its real size, 75 to 90 cm wide, next to the furniture, and always stand on something.
Which countries share a region is in `public/room.js`.
