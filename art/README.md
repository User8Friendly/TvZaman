# The rooms behind the TV

Every region has a living room for each decade: `maghreb`, `egypt` (with Sudan), `levant` (with Iraq) and `gulf` (with Yemen).
For each there is a picture by day, one at night with the lamp lit, and one of the light the screen alone throws.

They start as pictures made with Gemini (the 2000s with FLUX.2, from the same grey layout), kept in `art/photos`. They are doubled in size, and `light.py` then adds the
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

## The sets

The four TV sets are 3D models too, lit like the rooms: by the window on the left, or by the lamp on the right. Each has a
picture for computers and one for phones, by day and at night. The buttons and dials of the page lie on top of them.

    node scripts/build-site.mjs && NODE_PATH=$(npm root -g) node art/rects.mjs                 # where the page has each part
    python art/textures.py                                      # the wood
    for layout in wide phone; do for era in 70 80 90 00; do for light in day night; do
      python art/set.py $era $layout $light 100 48 art/build/set-$era-$layout-$light.png   # percent of full size, samples, output
    done; done; done
    python art/set-pack.py

When a part of the set moves or changes size in `public/tv.css`, make the pictures again.

## Where the set stands

`--span`, `--mid` and `--feet` in `public/style.css` say how large the set is in each picture and where its feet are.
The set must look its real size, 75 to 90 cm wide, next to the furniture, and always stand on something.
Which countries share a region is in `public/room.js`.

## The About page

`python3 art/about.py` puts each set in a room and saves the four small pictures of `public/about.html`.

## The picture of a shared link

`node art/share.mjs` makes `public/img/share.jpg`, which WhatsApp, Facebook and others show beside a link to the site.
It also saves the logo as pictures: `public/img/icon.png` and `art/build/profile.png`, a square one for social pages.

## The logo

`python3 art/logo.py` draws `logo.svg` (the emblem), `logo-line.svg` (one line, for phones and the About page) and
`icon.svg` (the browser tab). Run `node art/share.mjs` after it.
