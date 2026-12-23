# The rooms behind the TV

The Moroccan living rooms in `public/img/room-*.webp` are 3D models, drawn by code and rendered with Blender.
For each decade there is a picture by day, one at night with the lamp lit, and one of the light the screen alone throws.

    pip install bpy pillow numpy        # Blender as a Python package, needs Python 3.13
    python art/textures.py
    for era in 70 80 90; do
      python art/room.py $era day   80 40 art/build/$era-day.png     # percent of 2400x1450, samples, output
      python art/room.py $era night 80 40 art/build/$era-night.png
      python art/room.py $era glow  50 40 art/build/$era-glow.png
    done
    python art/pack.py

`public/room.js` relies on where the set stands in the picture (1000 of 1450 down) and on its size (1/2.4 of the width).
